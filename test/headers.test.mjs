import assert from "node:assert/strict";
import test from "node:test";
import {
    applyOwnPageHeaders,
    isSiteProxyOwnPath,
    sanitizeResponseHeaders
} from "../src/proxy/headers.mjs";

test("target-issued origin policy and transport headers are removed", () => {
    const headers = new Headers({
        "Content-Security-Policy": "default-src 'none'",
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        "Clear-Site-Data": '"cookies"',
        "Link": "<https://cdn.example/app.js>; rel=preload",
        "Content-Type": "text/html"
    });
    sanitizeResponseHeaders(headers);
    assert.equal(headers.has("content-security-policy"), false);
    assert.equal(headers.has("strict-transport-security"), false);
    assert.equal(headers.has("clear-site-data"), false);
    assert.equal(headers.has("link"), false);
    assert.equal(headers.get("content-type"), "text/html");
});

test("own paths receive proxy security headers", () => {
    const config = { token_prefix: "/secret/" };
    assert.equal(isSiteProxyOwnPath("/secret/", config), true);
    assert.equal(isSiteProxyOwnPath("/secret/siteproxy_service_worker.js", config), true);
    assert.equal(isSiteProxyOwnPath("/secret/https/example.com/", config), false);
    const headers = new Headers();
    applyOwnPageHeaders(headers);
    assert.match(headers.get("content-security-policy"), /frame-ancestors 'self'/);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("cache-control"), "no-store");
});
