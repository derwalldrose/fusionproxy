import assert from "node:assert/strict";
import test from "node:test";

import {
    JAR_BUDGET,
    documentCookieGet,
    documentCookieSet,
    jarCookieHeader,
    jarSetCookieLines,
    loadJar,
    parseSetCookie,
    storeSetCookies
} from "../src/jar/core.mjs";
import { proxySetCookieLines, upstreamCookieHeader } from "../src/jar/server.mjs";

// Apply proxy Set-Cookie lines to a fake browser cookie store (name -> value).
function applyLines(store, lines) {
    for (const line of lines) {
        const [pair] = line.split(";");
        const i = pair.indexOf("=");
        const name = pair.slice(0, i);
        if (/Max-Age=0\b/.test(line)) store.delete(name);
        else store.set(name, pair.slice(i + 1));
    }
    return store;
}
const header = (store, httpOnlyVisible = true) =>
    [...store]
        .filter(([n]) => httpOnlyVisible || !n.startsWith("__pxj_h."))
        .map(([n, v]) => n + "=" + v)
        .join("; ");

test("server-set cookies round-trip to the upstream and to document.cookie", () => {
    const target = new URL("https://www.example.com/app/page");
    const store = applyLines(new Map(), proxySetCookieLines("", target, new Headers([
        ["Set-Cookie", "sid=s1; Path=/; Domain=example.com; HttpOnly; Secure"],
        ["Set-Cookie", "theme=dark; Path=/"],
        ["Set-Cookie", "deep=1; Path=/other"]
    ]), { proxySecure: true }));
    assert.equal(upstreamCookieHeader(header(store), new URL("https://api.example.com/x")), "sid=s1");
    assert.equal(upstreamCookieHeader(header(store), target), "sid=s1; theme=dark");
    // Script-visible only; HttpOnly proxy cookies are invisible to page scripts anyway.
    assert.equal(documentCookieGet(header(store, false), target.href), "theme=dark");
});

test("document.cookie writes are readable by the Worker and respect deletion", () => {
    const page = "https://site.test/a/b";
    const store = new Map();
    applyLines(store, documentCookieSet(header(store), "k=v; path=/", page, true));
    applyLines(store, documentCookieSet(header(store), "tmp=1", page, true));
    // Longer paths first, as browsers order them: tmp was set with the default path /a.
    assert.equal(documentCookieGet(header(store), page), "tmp=1; k=v");
    assert.equal(upstreamCookieHeader(header(store), new URL("https://site.test/")), "k=v");
    applyLines(store, documentCookieSet(header(store), "k=; max-age=0; path=/", page, true));
    assert.equal(documentCookieGet(header(store), page), "tmp=1");
});

test("large cookies are chunked and reassembled", () => {
    const target = new URL("https://big.test/");
    const value = "z".repeat(6000);
    const store = applyLines(new Map(), proxySetCookieLines("", target, new Headers([["Set-Cookie", "big=" + value]]), { proxySecure: true }));
    assert.ok(store.size >= 2);
    assert.equal(upstreamCookieHeader(header(store), target), "big=" + value);
    assert.equal(documentCookieGet(header(store), target.href), "big=" + value);
});

test("cookies for public suffixes or foreign domains are rejected", () => {
    const target = new URL("https://a.example.co.uk/");
    assert.equal(parseSetCookie("x=1; Domain=co.uk", target), null);
    assert.equal(parseSetCookie("x=1; Domain=evil.test", target), null);
    assert.equal(parseSetCookie("__Host-x=1; Path=/", target), null);
    assert.ok(parseSetCookie("__Host-x=1; Path=/; Secure", target));
});

test("SameSite is judged against the real page site", () => {
    const target = new URL("https://api.provider.test/");
    const store = applyLines(new Map(), proxySetCookieLines("", target, new Headers([
        ["Set-Cookie", "lax=1; Secure"],
        ["Set-Cookie", "none=1; Secure; SameSite=None"],
        ["Set-Cookie", "strict=1; Secure; SameSite=Strict"]
    ]), { proxySecure: true }));
    const raw = header(store);
    assert.equal(upstreamCookieHeader(raw, target, { pageUrl: "https://other.test/" }), "none=1");
    assert.equal(upstreamCookieHeader(raw, target, { pageUrl: "https://other.test/", mode: "navigate", dest: "document" }), "lax=1; none=1");
    assert.equal(upstreamCookieHeader(raw, target, { pageUrl: "https://www.provider.test/" }), "lax=1; none=1; strict=1");
});

test("Clear-Site-Data cookies expires the site's jar cookies", () => {
    const target = new URL("https://example.com/");
    const store = applyLines(new Map(), proxySetCookieLines("", target, new Headers([["Set-Cookie", "a=1"]]), { proxySecure: true }));
    const after = applyLines(new Map(store), proxySetCookieLines(header(store), target, new Headers([["Clear-Site-Data", '"cookies"']]), { proxySecure: true }));
    assert.equal(after.size, 0);
});

test("the jar stays inside its total budget", () => {
    let store = new Map();
    for (let i = 0; i < 12; i++) {
        const target = new URL(`https://site${i}.test/`);
        const jar = loadJar(header(store));
        storeSetCookies(jar, target, ["a=" + "q".repeat(2500)], { proxySecure: true });
        store = applyLines(store, jarSetCookieLines(jar, { proxySecure: true }));
    }
    const total = header(store).length;
    assert.ok(total <= JAR_BUDGET + 4000, "total " + total);
    // The most recent site survived.
    assert.equal(jarCookieHeader(loadJar(header(store)), new URL("https://site11.test/")), "a=" + "q".repeat(2500));
});

test("proxy cookies are not Secure on a plain-http local proxy", () => {
    const lines = proxySetCookieLines("", new URL("https://x.test/"), new Headers([["Set-Cookie", "a=1"]]), { proxySecure: false });
    assert.doesNotMatch(lines[0], /Secure/);
});
