import assert from "node:assert/strict";
import test from "node:test";
import { rewriteInlineScript } from "../src/rewrite/index.mjs";

const rewriteOptions = {
    proxy_real_host: "github.com",
    proxy_real_protocol: "https",
    proxy_url_prefix: "https://proxy.example/default/",
    base_url: "https://github.com/",
    token_prefix: "/default/"
};

test("rewriteInlineScript proxies URL attributes", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: '<a href="https://example.com/path?q=1">link</a>'
    });
    assert.match(output, /href="https:\/\/proxy\.example\/default\/https\/example\.com\/path\?q=1"/);
});

test("rewriteInlineScript leaves Turbo action flags unchanged", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: '<div data-turbo-action="advance"></div>'
    });
    assert.match(output, /data-turbo-action="advance"/);
});

test("framework-bound URL attributes are not rewritten as static HTML attributes", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: [
            '<a x-bind:href="alpinePath">Alpine</a>',
            '<a v-bind:href="vuePath">Vue</a>',
            '<a :href="shorthandPath">Shorthand</a>',
            '<a [href]="angularPath">Angular</a>',
            '<svg><use xlink:href="/icons.svg#logo"></use></svg>',
            '<a href="/static-path">Static</a>'
        ].join("")
    });
    assert.match(output, /x-bind:href="alpinePath"/);
    assert.match(output, /v-bind:href="vuePath"/);
    assert.match(output, /:href="shorthandPath"/);
    assert.match(output, /\[href\]="angularPath"/);
    assert.match(output, /xlink:href="\/icons\.svg#logo"/);
    assert.match(
        output,
        /href="https:\/\/proxy\.example\/default\/https\/github\.com\/static-path"/
    );
});

test("custom data attributes and JSON scripts are not treated as navigable URLs", () => {
    const json = JSON.stringify({
        path: "/home",
        items: [{ href: "/features" }],
        location: "footer"
    });
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: [
            '<react-app initial-path="/home">',
            '<script type="application/json">' + json + "</script>",
            '<img src="/icon.png">',
            "</react-app>"
        ].join("")
    });
    assert.match(output, /initial-path="\/home"/);
    assert.match(output, /"path":"\/home"/);
    assert.match(output, /"href":"\/features"/);
    assert.match(output, /"location":"footer"/);
    assert.match(
        output,
        /src="https:\/\/proxy\.example\/default\/https\/github\.com\/icon\.png"/
    );
});

test("location rewriting leaves member names and object keys intact", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: [
            "const href = location.href;",
            "const winHref = window.location.href;",
            "const selfHref = self.location.href;",
            "const globalHref = globalThis.location.href;",
            "const docHref = document.location.href;",
            "const worker = navigator.serviceWorker;",
            "const other = analytics.location;",
            'const metadata = { location: "footer", nested: other.location };',
            "const { location: analyticsLocation } = metadata;",
            "const history = { get location() { return analytics.location; }, location() {} };"
        ].join("\n"),
        skipUrlRewrite: true
    });
    assert.match(output, /const href = ___location\.href;/);
    assert.match(output, /const winHref = window\.___location\.href;/);
    assert.match(output, /const selfHref = self\.___location\.href;/);
    assert.match(output, /const globalHref = globalThis\.___location\.href;/);
    assert.match(output, /const docHref = document\.___location\.href;/);
    assert.match(output, /const worker = navigator\.___serviceWorker;/);
    // Member access goes through Object.prototype.___location (see client.js).
    assert.match(output, /const other = analytics\.___location;/);
    assert.match(output, /location: "footer"/);
    assert.match(output, /nested: other\.___location/);
    assert.match(output, /\{ location: analyticsLocation \}/);
    assert.match(output, /get location\(\) \{ return analytics\.___location; \}/);
    assert.match(output, /\}, location\(\) \{\}/);
});

test("router history window fallbacks retain the target location semantics", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: [
            "const browserWindow = supported ? window : fallback;",
            "const nativeWindow = window;"
        ].join("\n"),
        skipUrlRewrite: true
    });
    assert.match(output, /const browserWindow = supported \?___window : fallback;/);
    assert.match(output, /const nativeWindow = window;/);
});

test("search redirect links are proxied without site-specific decoding", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: '<a href="https://www.google.com/url?q=https%3A%2F%2Fexample.org%2Fresult">result</a>'
    });
    assert.match(
        output,
        /href="https:\/\/proxy\.example\/default\/https\/www\.google\.com\/url\?q=https%3A%2F%2Fexample\.org%2Fresult"/
    );
    assert.doesNotMatch(output, /default\/https\/example\.org/);
});

test("relative asset URLs resolve against the target document path", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        proxy_real_host: "hlsjs.video-dev.org",
        base_url: "https://hlsjs.video-dev.org/demo/?src=stream",
        body: '<script src="../dist/hls.js"></script><link href="style.css">'
    });
    assert.match(
        output,
        /src="https:\/\/proxy\.example\/default\/https\/hlsjs\.video-dev\.org\/dist\/hls\.js"/
    );
    assert.match(
        output,
        /href="https:\/\/proxy\.example\/default\/https\/hlsjs\.video-dev\.org\/demo\/style\.css"/
    );
});

test("srcset candidates are proxied independently", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        proxy_real_host: "www.reddit.com",
        body: '<img srcset="https://preview.redd.it/a.jpeg?width=320 320w, https://preview.redd.it/a.jpeg?width=640 640w">'
    });
    assert.match(
        output,
        /https:\/\/proxy\.example\/default\/https\/preview\.redd\.it\/a\.jpeg\?width=320 320w/
    );
    assert.match(
        output,
        /https:\/\/proxy\.example\/default\/https\/preview\.redd\.it\/a\.jpeg\?width=640 640w/
    );
    assert.equal(
        output.match(/https:\/\/proxy\.example\/default\//g)?.length,
        2
    );
});

test("inline SVG XML namespaces are not treated as navigable URLs", () => {
    const output = rewriteInlineScript({
        ...rewriteOptions,
        body: '<svg xmlns="http://www.w3.org/2000/svg"><use href="/icons.svg#logo"></use></svg>'
    });
    assert.match(output, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(
        output,
        /href="https:\/\/proxy\.example\/default\/https\/github\.com\/icons\.svg#logo"/
    );
});

test("CSS data SVG fragment references are not rewritten", () => {
    const css = `[data-icon]:before{content:"";--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill='url(%23paint)'/%3E%3C/svg%3E")}`;
    const output = rewriteInlineScript({
        ...rewriteOptions,
        proxy_real_host: "vuejs.org",
        base_url: "https://vuejs.org/assets/style.css",
        body: css,
        skipIdentifierRewrite: true
    });
    assert.equal(output, css);
});
