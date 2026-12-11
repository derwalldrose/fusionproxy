import assert from "node:assert/strict";
import test from "node:test";

const { default: workerEntry } = await import("../worker.js");
const home = async (env) => (await workerEntry.fetch(new Request("https://p.example/tok/"), { token_prefix: "/tok/", ...env })).text();

test("default homepage lists sample sites as server-rendered proxy links", async () => {
    const html = await home({});
    assert.match(html, /<h3>搜索引擎<\/h3>/);
    assert.match(html, /href="\/tok\/https\/duckduckgo\.com\/"/);
    assert.match(html, /href="\/tok\/https\/github\.com\/"/);
    assert.doesNotMatch(html, /\{\{/);
    assert.doesNotMatch(html, /退出登录/);
});

test("HOME_SITES replaces the groups and is escaped", async () => {
    const html = await home({
        HOME_SITES: JSON.stringify([
            { group: "Mine<b>", sites: [{ name: "A&B", url: "https://example.com/x?y=1#z" }, { name: "bad", url: "javascript:alert(1)" }] }
        ])
    });
    assert.match(html, /<h3>Mine&lt;b&gt;<\/h3>/);
    assert.match(html, /href="\/tok\/https\/example\.com\/x\?y=1#z"[^>]*title="A&amp;B"/);
    assert.match(html, /<b>A&amp;B<\/b>/);
    assert.match(html, /src="\/tok\/https\/icons\.duckduckgo\.com\/ip3\/example\.com\.ico"/);
    assert.doesNotMatch(html, /javascript:alert/);
    assert.doesNotMatch(html, /href="\/tok\/https\/duckduckgo\.com\/"/);
});

test("malformed HOME_SITES falls back to the defaults", async () => {
    assert.match(await home({ HOME_SITES: "{not json" }), /href="\/tok\/https\/duckduckgo\.com\/"/);
});

test("a logout link appears when a password is set", async () => {
    const env = { token_prefix: "/tok/", PASSWORD: "pw" };
    const login = await workerEntry.fetch(
        new Request("https://p.example/tok/__px/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }),
        env
    );
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const res = await workerEntry.fetch(new Request("https://p.example/tok/", { headers: { Cookie: cookie } }), env);
    assert.match(await res.text(), /href="\/tok\/__px\/logout">退出登录/);
});

test("direct sites: homepage links open directly, top-level proxied navigations are redirected", async () => {
    const env = { token_prefix: "/tok/", HOME_SITES: JSON.stringify([{ group: "g", sites: [{ name: "LD", url: "https://linux.do/" }, { name: "GH", url: "https://github.com/" }] }]) };
    const html = await (await workerEntry.fetch(new Request("https://p.example/tok/"), env)).text();
    assert.match(html, /href="https:\/\/linux\.do\/" title="LD（直连）" target="_blank" rel="noopener"/);
    assert.match(html, /var defaultDirectSites = \["google\.com","linux\.do","nodeseek\.com"\]/);
    assert.match(html, /href="\/tok\/https\/github\.com\/"/);
    assert.match(html, /var directSites = \["google\.com","linux\.do","nodeseek\.com"\]/);
    const nav = (url, headers = {}) =>
        workerEntry.fetch(new Request(url, { headers: { "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate", ...headers }, redirect: "manual" }), env);
    const res = await nav("https://p.example/tok/https/www.nodeseek.com/post-1?x=1");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "https://www.nodeseek.com/post-1?x=1");
    // The user's own list (cookie) replaces the default.
    const own = await nav("https://p.example/tok/https/linux.do/", { Cookie: "__px_direct=" + encodeURIComponent("example.org") });
    assert.notEqual(own.status, 302);
    // An empty saved list turns direct opening off.
    const none = await nav("https://p.example/tok/https/www.nodeseek.com/", { Cookie: "__px_direct=%20" });
    assert.notEqual(none.status, 302);
});

test("direct site lists are normalized", async () => {
    const { parseDirectSites } = await import("../src/routes/direct.mjs");
    assert.deepEqual(parseDirectSites("https://Linux.do/t/1, *.nodeseek.com，bad host, google.com:443"), ["linux.do", "nodeseek.com", "google.com"]);
});
