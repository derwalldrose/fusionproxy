import assert from "node:assert/strict";
import test from "node:test";

const { default: workerEntry } = await import("../worker.js");
const env = { token_prefix: "/tok/", PASSWORD: "s3cret" };
const call = (url, init) => workerEntry.fetch(new Request(url, init), env);

test("without PASSWORD the gate is off", async () => {
    const res = await workerEntry.fetch(new Request("https://p.example/tok/"), { token_prefix: "/tok/" });
    assert.equal(res.status, 200);
});

test("navigations redirect to the login page and keep their destination", async () => {
    const res = await call("https://p.example/tok/https/example.com/a?b=1", { headers: { "Sec-Fetch-Dest": "document" } });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/tok/__px/login?redirect=" + encodeURIComponent("/tok/https/example.com/a?b=1"));
});

test("subresources and WebSockets get 401 without the session", async () => {
    assert.equal((await call("https://p.example/tok/https/example.com/app.js", { headers: { "Sec-Fetch-Dest": "script" } })).status, 401);
    assert.equal((await call("https://p.example/tok/https/example.com/ws", { headers: { Upgrade: "websocket" } })).status, 401);
});

test("login page renders, wrong password fails, right password sets the cookie", async () => {
    const page = await call("https://p.example/tok/__px/login?redirect=/tok/https/example.com/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /value="\/tok\/https\/example.com\/"/);

    const form = (password, redirect) => new URLSearchParams({ password, redirect });
    const wrong = await call("https://p.example/tok/__px/login", { method: "POST", body: form("nope", "/tok/") });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get("set-cookie"), null);

    const ok = await call("https://p.example/tok/__px/login", { method: "POST", body: form("s3cret", "/tok/https/example.com/") });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get("location"), "/tok/https/example.com/");
    const cookie = ok.headers.get("set-cookie");
    assert.match(cookie, /^__px_auth=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/);
    assert.doesNotMatch(cookie, /s3cret/);

    const home = await call("https://p.example/tok/", { headers: { Cookie: cookie.split(";")[0] } });
    assert.equal(home.status, 200);
});

test("open redirects and cross-site login posts are refused", async () => {
    const evil = await call("https://p.example/tok/__px/login", {
        method: "POST",
        body: new URLSearchParams({ password: "s3cret", redirect: "//evil.test/" })
    });
    assert.equal(evil.headers.get("location"), "/tok/");
    const csrf = await call("https://p.example/tok/__px/login", {
        method: "POST",
        headers: { Origin: "https://evil.test" },
        body: new URLSearchParams({ password: "s3cret", redirect: "/tok/" })
    });
    assert.equal(csrf.status, 403);
});

test("logout expires the session cookie", async () => {
    const res = await call("https://p.example/tok/__px/logout");
    assert.equal(res.status, 302);
    assert.match(res.headers.get("set-cookie"), /__px_auth=; Path=\/; Max-Age=0/);
});
