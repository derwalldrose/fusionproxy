import assert from "node:assert/strict";
import test from "node:test";
import {
    isDashManifest,
    isHlsManifest,
    rewriteDashManifest,
    rewriteHlsManifest
} from "../src/rewrite/manifest.mjs";

const proxyPrefix = "https://proxy.example/default/";

test("manifest types are detected by MIME and extension", () => {
    assert.equal(isHlsManifest("application/vnd.apple.mpegurl", "/play"), true);
    assert.equal(isHlsManifest("", "/play/segment.m3u8"), true);
    assert.equal(isDashManifest("application/dash+xml", "/play"), true);
    assert.equal(isDashManifest("", "/play/manifest.mpd"), true);
    assert.equal(isHlsManifest("text/plain", "/readme"), false);
});

test("absolute HLS entries are routed through the proxy and relative entries are preserved", () => {
    const playlist = [
        "#EXTM3U",
        "#EXT-X-KEY:METHOD=AES-128,URI=\"https://keys.example/key\"",
        "https://cdn.example/segment0.ts",
        "segment1.ts",
        "/segment2.ts"
    ].join("\n");
    const output = rewriteHlsManifest(playlist, "https://media.example/path/live.m3u8", proxyPrefix);
    assert.match(
        output,
        /URI="https:\/\/proxy\.example\/default\/https\/keys\.example\/key"/
    );
    assert.match(
        output,
        /https:\/\/proxy\.example\/default\/https\/cdn\.example\/segment0\.ts/
    );
    assert.match(output, /\nsegment1\.ts/);
    assert.match(output, /https:\/\/proxy\.example\/default\/https\/media\.example\/segment2\.ts/);
});

test("DASH BaseURL and media attributes are routed through the proxy", () => {
    const manifest =
        '<MPD><BaseURL>https://cdn.example/root/</BaseURL><Representation media="video.mp4" initialization="init.mp4"/></MPD>';
    const output = rewriteDashManifest(
        manifest,
        "https://media.example/manifest.mpd",
        proxyPrefix
    );
    assert.match(output, /proxy\.example\/default\/https\/cdn\.example\/root\//);
    assert.match(output, /media="video\.mp4"/);
    assert.match(output, /initialization="init\.mp4"/);
});
