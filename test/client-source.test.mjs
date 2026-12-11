import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const clientSource = fs.readFileSync(new URL("../src/assets/client.js", import.meta.url), "utf8");

test("history URLs are always converted through the proxy", () => {
    assert.match(
        clientSource,
        /function historyUrl\(url\) \{\s*if \(url === undefined \|\| url === null\) \{\s*return url;\s*\}\s*return window\.urlMeta\.rewrite\(url\);/
    );
    assert.doesNotMatch(clientSource, /__siteproxyRealPath/);
});

test("the location proxy is created before the protected property is defined", () => {
    const proxyIndex = clientSource.indexOf("const proxiedLocation = new Proxy");
    const propertyIndex = clientSource.indexOf('Object.defineProperty(window, "___location"');
    assert.ok(proxyIndex > 0);
    assert.ok(propertyIndex > proxyIndex);
    assert.doesNotMatch(clientSource, /window\.___location = new Proxy\(window\.___location/);
});

test("service worker registration is not tied to a stale target host", () => {
    assert.match(clientSource, /serviceWorkerPath \+ "\?v=25"/);
    assert.doesNotMatch(
        clientSource,
        /serviceWorkerPath \+[\s\S]{0,300}proxy_real_host=/
    );
});

test("same-origin navigation outside the token prefix is routed back to the target", () => {
    assert.match(
        clientSource,
        /destination\.origin === window\.location\.origin &&\s*destination\.pathname\.startsWith\(tokenPrefix\)/
    );
});

test("non-user replace navigation stays an in-page history update", () => {
    assert.match(
        clientSource,
        /!event\.userInitiated &&\s*!event\.sourceElement &&\s*\(event\.destination\.sameDocument \|\| event\.navigationType === "replace"\)/
    );
    assert.match(
        clientSource,
        /History\.prototype\.___replaceState/
    );
    assert.match(
        clientSource,
        /historyMethod\.call\(window\.history, window\.history\.state, "", rewritten\)/
    );
});

test("relative URLs use the current proxied location instead of the initial page URL", () => {
    assert.match(clientSource, /refreshBaseUrl\(\) \{\s*this\.baseUrl = new URL\(/);
    assert.match(clientSource, /this\.refreshBaseUrl\(\);\s*const value = input;/);
});

test("assigning a new query string updates the proxied location", () => {
    assert.match(
        clientSource,
        /set search\(value\) \{\s*this\.originalLocation\.search = value;\s*\}/
    );
});

test("document.defaultView exposes the proxied location", () => {
    assert.match(
        clientSource,
        /const proxiedWindow = new Proxy\(window,[\s\S]*?property === "location"[\s\S]*?Object\.defineProperty\(document, "defaultView"/
    );
});

test("router history fallbacks can access the proxied window", () => {
    assert.match(
        clientSource,
        /Object\.defineProperty\(window, "___window", \{\s*value: proxiedWindow,/
    );
});

test("window constructors keep their prototypes while methods remain bound", () => {
    assert.match(
        clientSource,
        /if \(typeof value !== "function"\) \{\s*return value;\s*\}[\s\S]{0,800}if \("prototype" in value && !inherited\) \{\s*return value;\s*\}/
    );
});

test("no warning bar is injected into proxied pages", () => {
    assert.doesNotMatch(clientSource, /showTopBar|SiteProxy proxied website/);
});

test("URL attributes read back as target URLs rather than proxy URLs", () => {
    assert.match(
        clientSource,
        /Element\.prototype\.getAttribute = function \(attribute\)[\s\S]*?window\.urlMeta\.unrewrite\(value\)/
    );
    assert.match(
        clientSource,
        /if \(wasProxyUrl\) \{\s*try \{\s*const targetUrl = new URL\(unrewritten\)[\s\S]*?return \(\s*targetUrl\.pathname \+/
    );
    assert.match(
        clientSource,
        /if \(!\/\^\[a-z\]\[a-z0-9\+\.\-\]\*:\/i\.test\(input\)\) \{\s*return input;\s*\}/
    );
    assert.match(
        clientSource,
        /get\(\) \{\s*const value = descriptor\.get\.call\(this\);[\s\S]*?return window\.urlMeta\.unrewrite\(value\);/
    );
});

test("srcset values are mapped per candidate", () => {
    assert.match(clientSource, /const mapSrcset = \(srcset, mapper\)/);
    assert.match(
        clientSource,
        /const rewriteSrcset = \(srcset\) =>\s*mapSrcset\(srcset, \(candidate\) => window\.urlMeta\.rewrite\(candidate\)\)/
    );
    assert.match(
        clientSource,
        /const unrewriteSrcset = \(srcset\) =>\s*mapSrcset\(srcset, \(candidate\) => window\.urlMeta\.unrewrite\(candidate\)\)/
    );
    assert.match(clientSource, /return rewriteSrcset\(String\(value\)\)/);
    assert.match(clientSource, /return unrewriteSrcset\(value\)/);
    assert.doesNotMatch(
        clientSource,
        /mapSrcset\([^\n]+, window\.urlMeta\.(?:rewrite|unrewrite)\)/
    );
});

test("setAttribute ignores malformed native attribute names", () => {
    assert.match(
        clientSource,
        /const attributeName = String\(attribute\)\.toLowerCase\(\)/
    );
    assert.match(
        clientSource,
        /if \(error && error\.name === "InvalidCharacterError"\) \{\s*return;\s*\}/
    );
    assert.doesNotMatch(clientSource, /setAttribute trap error/);
    assert.doesNotMatch(clientSource, /originalSetAttribute\.call\(thisArg, attr, value\)/);
});

test("the injected client contains no site-specific behavior patches", () => {
    assert.doesNotMatch(clientSource, /decodeTrackingRedirectClient/);
    assert.doesNotMatch(clientSource, /cloudflareinsights|data-cf-beacon/);
    assert.doesNotMatch(clientSource, /netptop\.com\/youtube|ytRedirected/);
    assert.doesNotMatch(clientSource, /pathname\.includes\("github\.com"\)|b_content/);
});

test("URL rewriting accepts Trusted Types values (HTTPS pages)", () => {
    assert.match(clientSource, /function trustedToString\(value\)/);
    assert.match(clientSource, /rewrite\(input\) \{\s*input = trustedToString\(input\);/);
    assert.match(clientSource, /unrewrite\(input\) \{\s*input = trustedToString\(input\);/);
});

test("re-issued history updates are not intercepted again (no navigate recursion)", () => {
    assert.match(clientSource, /rewritten !== destination\.href &&\s*rewritten !== window\.location\.href/);
});
