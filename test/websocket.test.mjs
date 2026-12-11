import assert from "node:assert/strict";
import test from "node:test";
import { BlockedTargetError } from "../src/security/target.mjs";
import { parseWebSocketTarget } from "../src/proxy/websocket.mjs";

const config = {
    proxy_url: "https://proxy.example",
    token_prefix: "/default/"
};

test("WebSocket targets use the normal target path and strip bridge parameters", async () => {
    const requestUrl = new URL(
        "https://proxy.example/default/https/example.com/socket?room=1&__siteproxy_ws=1&__siteproxy_page_origin=https%3A%2F%2Fexample.com"
    );
    const target = await parseWebSocketTarget(requestUrl, config);
    assert.equal(target.targetUrl.href, "https://example.com/socket?room=1");
    assert.equal(target.pageOrigin, "https://example.com");
});

test("WebSocket targets cannot point at private addresses", async () => {
    await assert.rejects(
        parseWebSocketTarget(
            new URL("https://proxy.example/default/https/127.0.0.1/socket"),
            config
        ),
        BlockedTargetError
    );
});
