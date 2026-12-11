import assert from "node:assert/strict";
import test from "node:test";

const { default: workerEntry } = await import("../worker.js");
const env = { token_prefix: "/default/" };
const appFetch = (request) => workerEntry.fetch(request, env);

test("health endpoint is not exposed", async () => {
    const response = await appFetch(new Request("http://localhost/healthz"));
    assert.notEqual(response.status, 200);
});

test("token homepage and client script are served", async () => {
    const home = await appFetch(new Request("http://localhost/default/"));
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    assert.match(home.headers.get("content-security-policy"), /frame-ancestors 'self'/);
    assert.equal(home.headers.get("x-content-type-options"), "nosniff");
    assert.ok(home.headers.get("x-siteproxy-request-id"));

    const client = await appFetch(new Request("http://localhost/siteproxy-response-injected.js"));
    assert.equal(client.status, 200);
    assert.equal(client.headers.get("content-type"), "application/javascript");
});

test("service worker uses a target-independent cache version", async () => {
    const worker = await appFetch(
        new Request("http://localhost/default/siteproxy_service_worker.js?v=25")
    );
    assert.equal(worker.status, 200);
    const source = await worker.text();
    assert.match(source, /const proxy_real_host = ""/);
    assert.match(source, /service worker upstream request failed/);
    assert.doesNotMatch(source, /service worker network fallback failed/);
    assert.match(source, /event\.request\.mode === "navigate"\) \{\s*return;\s*\}/);
    // Already-proxied paths are left to the network so their destination survives.
    assert.match(source, /pathname\.startsWith\(tokenRoot\)\) \{\s*return;\s*\}\s*\}\s*event\.respondWith/);
    // Static routes left parser-inserted scripts pending after a reload (Chromium).
    assert.doesNotMatch(source, /event\.addRoutes\(/);
    assert.doesNotMatch(source, /self\.proxy_target_/);
    assert.match(source, /requestUrl\.pathname === "\/cdn-cgi\/speculation"/);
    assert.match(source, /application\/speculationrules\+json/);
});

test("stale service worker cleanup page is outside the proxy scope", async () => {
    const cleanup = await appFetch(new Request("http://localhost/__siteproxy_unregister"));
    assert.equal(cleanup.status, 200);
    assert.match(await cleanup.text(), /getRegistrations/);
});

test("Worker WebSocket requests reject private targets before upgrading", async () => {
    const response = await workerEntry.fetch(
        new Request("https://proxy.example/default/https/127.0.0.1/socket", {
            headers: {
                Upgrade: "websocket",
                Connection: "Upgrade"
            }
        }),
        { token_prefix: "/default/" }
    );
    assert.equal(response.status, 403);
});

test("HTTP proxy requests reject private targets", async () => {
    const response = await appFetch(
        new Request("http://localhost/default/https/169.254.169.254/latest/meta-data/")
    );
    assert.equal(response.status, 403);
    assert.match(await response.text(), /not allowed/i);
});
