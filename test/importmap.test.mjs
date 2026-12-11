import assert from "node:assert/strict";
import test from "node:test";

import { proxyImportMapTag, rewriteImportMapJson, rewriteImportMaps } from "../src/rewrite/importmap.mjs";
import { buildProxyResponse } from "../src/proxy/response.mjs";

const prefix = "https://p.example/tok/";

test("the proxy import map maps absolute module URLs and leaves proxy URLs alone", () => {
    const map = JSON.parse(proxyImportMapTag(prefix).replace(/^<script type="importmap">|<\/script>$/g, ""));
    assert.deepEqual(map.imports, {
        "https://": "https://p.example/tok/https/",
        "http://": "https://p.example/tok/http/",
        "https://p.example/": "https://p.example/"
    });
});

test("a page's own import map is proxied and merged", () => {
    const json = rewriteImportMapJson(
        JSON.stringify({
            imports: { react: "https://esm.sh/react@19", "lib/": "./vendor/lib/" },
            scopes: { "https://cdn.test/": { dep: "https://cdn.test/dep.js" } },
            integrity: { "https://esm.sh/react@19": "sha384-x" }
        }),
        "https://site.test/app/",
        prefix
    );
    const map = JSON.parse(json);
    assert.equal(map.imports.react, "https://p.example/tok/https/esm.sh/react@19");
    assert.equal(map.imports["lib/"], "https://p.example/tok/https/site.test/app/vendor/lib/");
    assert.equal(map.imports["https://"], "https://p.example/tok/https/");
    assert.deepEqual(map.scopes, {
        "https://p.example/tok/https/site.test/": { "https://p.example/": "https://p.example/tok/https/site.test/", "https://p.example/tok/": "https://p.example/tok/" },
        "https://p.example/tok/https/cdn.test/": { dep: "https://p.example/tok/https/cdn.test/dep.js" }
    });
    assert.equal(map.integrity, undefined);
});

test("documents get the proxy import map unless they carry one", async () => {
    const config = { proxy_url: "https://p.example", token_prefix: "/tok/" };
    const page = async (html) => {
        const upstream = new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
        const raw = new Request("https://p.example/tok/https/site.test/", { headers: { "Sec-Fetch-Dest": "document" } });
        const req = { raw, method: "GET", proxy_real_protocol: "https", proxy_real_host: "site.test", proxy_target_url: "https://site.test/" };
        return (await buildProxyResponse({ proxyResponse: upstream, newResHeaders: new Headers(upstream.headers), req, oversizedHeaders: null }, config)).text();
    };
    const plain = await page('<html><head></head><body><script type="module">import "https://cdn.test/a.js";</script></body></html>');
    assert.equal(plain.match(/type="importmap"/g).length, 1);
    assert.ok(plain.indexOf('type="importmap"') < plain.indexOf('type="module"'));
    const own = await page('<html><head><script type="importmap">{"imports":{"a":"https://cdn.test/a.js"}}</script></head></html>');
    assert.equal(own.match(/importmap/g).length, 1);
    assert.match(own, /"a":"https:\/\/p\.example\/tok\/https\/cdn\.test\/a\.js"/);
    assert.equal(rewriteImportMaps("<p>no map</p>", "https://s.test/", prefix).found, false);
});

test("root-relative module specifiers inside the page's site map to that site (one module instance)", () => {
    const map = JSON.parse(proxyImportMapTag(prefix, "https://site.test/app/").replace(/^<script type="importmap">|<\/script>$/g, ""));
    assert.deepEqual(map.scopes, {
        "https://p.example/tok/https/site.test/": {
            "https://p.example/": "https://p.example/tok/https/site.test/",
            "https://p.example/tok/": "https://p.example/tok/"
        }
    });
});
