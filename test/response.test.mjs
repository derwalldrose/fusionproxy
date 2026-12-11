import assert from "node:assert/strict";
import test from "node:test";
import { buildProxyResponse } from "../src/proxy/response.mjs";

const config = {
    proxy_url: "https://proxy.example",
    token_prefix: "/default/"
};

function proxyRequest(url, method = "GET", headers = {}) {
    const request = new Request(url, { method, headers });
    return {
        method,
        raw: request,
        proxy_real_protocol: "https",
        proxy_real_host: "example.com",
        proxy_target_url: url
    };
}

test("null-body statuses never receive a rewritten body", async () => {
    const upstream = new Response(null, {
        status: 204,
        headers: {
            "Content-Type": "text/html",
            "Content-Length": "10"
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/empty"),
            oversizedHeaders: null
        },
        config
    );
    assert.equal(response.status, 204);
    assert.equal(response.body, null);
    assert.equal(response.headers.has("content-length"), false);
});

test("legacy charset bodies are passed through instead of being relabelled", async () => {
    const original = Uint8Array.from([0x82, 0xa0, 0x82, 0xa2]);
    const upstream = new Response(original, {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=shift_jis",
            "Content-Length": String(original.byteLength)
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/legacy"),
            oversizedHeaders: null
        },
        config
    );
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), original);
    assert.match(response.headers.get("content-type"), /shift_jis/);
});

test("combined MIME types containing JSON are not rewritten as JavaScript", async () => {
    const original = '{"CookieSPAEnabled":true}';
    const upstream = new Response(original, {
        status: 200,
        headers: {
            "Content-Type": "application/x-javascript, application/json, application/json"
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://cdn.example/consent.json"),
            oversizedHeaders: null
        },
        config
    );
    const body = await response.text();
    assert.equal(body, original);
    assert.doesNotMatch(body, /if\(typeof self/);
});

test("rewritten UTF-8 HTML is labelled correctly after decompression", async () => {
    const upstream = new Response('<html><head></head><body><a href="https://example.com/next">next</a></body></html>', {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Encoding": "gzip"
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/"),
            oversizedHeaders: null
        },
        config,
        async (buffer) => buffer
    );
    const body = await response.text();
    assert.match(body, /siteproxy-response-injected\.js/);
    assert.match(body, /proxy\.example\/default\/https\/example\.com\/next/);
    assert.equal(response.headers.has("content-encoding"), false);
    assert.equal(Number(response.headers.get("content-length")), new TextEncoder().encode(body).byteLength);
    assert.equal(response.headers.get("cache-control"), null);
});

test("HLS manifests are rewritten before the response is returned", async () => {
    const upstream = new Response("#EXTM3U\nhttps://cdn.example/segment.ts\n", {
        status: 200,
        headers: {
            "Content-Type": "application/vnd.apple.mpegurl"
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/live.m3u8"),
            oversizedHeaders: null
        },
        config
    );
    const body = await response.text();
    assert.match(body, /https:\/\/proxy\.example\/default\/https\/cdn\.example\/segment\.ts/);
});

test("rewritten CSS keeps the upstream caching policy", async () => {
    const upstream = new Response(".a{background:url(/image.png)}", {
        status: 200,
        headers: {
            "Content-Type": "text/css",
            "Cache-Control": "public, max-age=31536000, immutable"
        }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/style.css"),
            oversizedHeaders: null
        },
        config
    );
    const body = await response.text();
    assert.match(body, /https:\/\/proxy\.example\/default\/https\/example\.com\/image\.png/);
    assert.doesNotMatch(body, /__siteproxy_asset/);
    // The rewrite depends only on the stylesheet bytes, URL and proxy prefix.
    assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
});

test("scheme-relative redirects stay inside the proxy", async () => {
    const upstream = new Response(null, {
        status: 302,
        headers: { Location: "//cdn.example/path" }
    });
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: new Headers(upstream.headers),
            req: proxyRequest("https://example.com/redirect"),
            oversizedHeaders: null
        },
        config
    );
    assert.equal(
        response.headers.get("location"),
        "https://proxy.example/default/https/cdn.example/path"
    );
});

test("subresource responses do not overwrite the document target cookie", async () => {
    const upstream = new Response("body{}", {
        status: 200,
        headers: { "Content-Type": "application/javascript" }
    });
    const headers = new Headers(upstream.headers);
    const response = await buildProxyResponse(
        {
            proxyResponse: upstream,
            newResHeaders: headers,
            req: proxyRequest("https://cdn.example/app.js", "GET", {
                "Sec-Fetch-Dest": "script"
            }),
            oversizedHeaders: null
        },
        config
    );
    assert.equal(response.headers.get("set-cookie"), null);
});
