import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { runtimeAssets, workerRuntimeFor } from "../src/runtime-assets.mjs";
import { buildProxyResponse } from "../src/proxy/response.mjs";

runtimeAssets.workerRuntimeSource = fs.readFileSync(new URL("../src/assets/worker-runtime.js", import.meta.url), "utf8");

// A minimal dedicated-Worker global scope that records what the patches pass on.
function workerScope(href, fixedBase = "") {
    const calls = [];
    const scope = {
        location: new URL(href),
        URL,
        Request,
        Proxy,
        Reflect,
        fetch: (input) => calls.push(["fetch", input instanceof Request ? input.url : String(input)]),
        importScripts: (...urls) => calls.push(["importScripts", ...urls]),
        WebSocket: function (url) { calls.push(["WebSocket", url]); },
        EventSource: function (url) { calls.push(["EventSource", url]); },
        XMLHttpRequest: function () {}
    };
    scope.XMLHttpRequest.prototype.open = function (method, url) { calls.push(["xhr", url]); };
    scope.self = scope;
    vm.runInNewContext(workerRuntimeFor("/tok/", fixedBase), scope);
    return { scope, calls };
}

test("network APIs inside a Worker are routed through the proxy", () => {
    const { scope, calls } = workerScope("https://p.example/tok/https/web.telegram.org/a/worker.js");
    scope.fetch("https://api.example.com/x?y=1");
    scope.fetch("/root/path");
    scope.fetch("rel.json");
    scope.fetch("https://p.example/tok/https/already.test/");
    new scope.WebSocket("wss://zws2.web.telegram.org/apiws");
    new scope.EventSource("/events");
    scope.importScripts("lib.js", "https://cdn.test/a.js");
    new scope.XMLHttpRequest().open("GET", "//cdn.test/b");
    assert.deepEqual(calls, [
        ["fetch", "https://p.example/tok/https/api.example.com/x?y=1"],
        ["fetch", "https://p.example/tok/https/web.telegram.org/root/path"],
        ["fetch", "https://p.example/tok/https/web.telegram.org/a/rel.json"],
        ["fetch", "https://p.example/tok/https/already.test/"],
        ["WebSocket", "wss://p.example/tok/https/zws2.web.telegram.org/apiws?__siteproxy_ws=1&__siteproxy_page_origin=https%3A%2F%2Fweb.telegram.org"],
        ["EventSource", "https://p.example/tok/https/web.telegram.org/events"],
        ["importScripts", "https://p.example/tok/https/web.telegram.org/a/lib.js", "https://p.example/tok/https/cdn.test/a.js"],
        ["xhr", "https://p.example/tok/https/cdn.test/b"]
    ]);
});

test("a proxy-origin URL outside the token is re-resolved against the real site", () => {
    const { scope, calls } = workerScope("https://p.example/tok/https/site.test/w.js");
    scope.fetch("https://p.example/api/v1");
    assert.deepEqual(calls, [["fetch", "https://p.example/tok/https/site.test/api/v1"]]);
});

test("blob: Workers use the base URL passed by the page", () => {
    const { scope, calls } = workerScope("blob:https://p.example/1234", "https://site.test/app/");
    scope.fetch("data.json");
    scope.fetch("blob:https://p.example/5678");
    assert.deepEqual(calls, [
        ["fetch", "https://p.example/tok/https/site.test/app/data.json"],
        ["fetch", "blob:https://p.example/5678"]
    ]);
});

test("the runtime base placeholder cannot break out of its string", () => {
    const source = workerRuntimeFor("/tok/", 'https://x.test/"+alert(1)+"</script>');
    assert.match(source, /var FIXED_BASE = "https:\/\/x\.test\/\\"\+alert\(1\)\+\\"<\\\/script>";/);
});

test("scripts fetched as Workers get the runtime prepended, page scripts do not", async () => {
    const config = { proxy_url: "https://p.example", token_prefix: "/tok/" };
    const build = async (dest) => {
        const upstream = new Response("postMessage(location.href);", { headers: { "Content-Type": "text/javascript" } });
        const raw = new Request("https://p.example/tok/https/site.test/w.js", { headers: { "Sec-Fetch-Dest": dest } });
        const req = { raw, method: "GET", proxy_real_protocol: "https", proxy_real_host: "site.test", proxy_target_url: "https://site.test/w.js" };
        return (await buildProxyResponse({ proxyResponse: upstream, newResHeaders: new Headers(upstream.headers), req, oversizedHeaders: null }, config)).text();
    };
    assert.match(await build("worker"), /__fpWorkerRuntime[\s\S]*postMessage\(___location\.href\)/);
    assert.match(await build("sharedworker"), /__fpWorkerRuntime/);
    assert.doesNotMatch(await build("script"), /__fpWorkerRuntime/);
});

test("the Worker copy is never stored by the browser and scripts carry no Vary: Sec-Fetch-Dest", async () => {
    const config = { proxy_url: "https://p.example", token_prefix: "/tok/" };
    const build = async (dest) => {
        const upstream = new Response("self.x = 1;", { headers: { "Content-Type": "text/javascript", "Cache-Control": "public, max-age=600" } });
        const raw = new Request("https://p.example/tok/https/site.test/w.js", { headers: { "Sec-Fetch-Dest": dest } });
        const req = { raw, method: "GET", proxy_real_protocol: "https", proxy_real_host: "site.test", proxy_target_url: "https://site.test/w.js" };
        return buildProxyResponse({ proxyResponse: upstream, newResHeaders: new Headers(upstream.headers), req, oversizedHeaders: null }, config);
    };
    const worker = await build("worker");
    assert.equal(worker.headers.get("cache-control"), "no-store");
    const script = await build("script");
    assert.equal(script.headers.get("cache-control"), "public, max-age=600");
    assert.doesNotMatch(script.headers.get("vary") || "", /sec-fetch-dest/i);
});
