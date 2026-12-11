/**
 * Rewriting for HTML in legacy charsets (GBK, Shift_JIS, windows-1251, ...).
 *
 * The main rewriter works on decoded text, and Workers have no encoder for
 * these charsets, so such pages used to pass through untouched: no client
 * script, and every link and subresource escaped the proxy. HTMLRewriter
 * (Cloudflare's streaming lol-html) parses tags in any ASCII-compatible
 * charset and leaves the bytes it does not touch as they were, so URLs in
 * attributes can be rewritten and the bootstrap script injected without
 * re-encoding the page. Inline script text is left alone.
 *
 * Approach taken from Relay (AGPL-3.0).
 */

const URL_ATTRIBUTES = ["src", "href", "action", "formaction", "poster", "data-src", "background"];
const SKIP_SCHEMES = /^(?:data|javascript|mailto|tel|blob|about|#)/i;

// Charsets HTMLRewriter cannot parse as ASCII-compatible bytes.
const NON_ASCII_COMPATIBLE = /^(?:utf-16|utf-32|ucs-2|utf-7)/i;

export function canRewriteLegacyHtml(charset) {
    return typeof HTMLRewriter !== "undefined" && !NON_ASCII_COMPATIBLE.test(String(charset || ""));
}

function makeUrlRewriter(baseUrl, proxyUrlPrefix, tokenPrefix) {
    const proxyOrigin = new URL(proxyUrlPrefix).origin;
    return (value) => {
        const raw = String(value || "").trim();
        if (!raw || SKIP_SCHEMES.test(raw)) return null;
        if (raw.startsWith(proxyUrlPrefix) || raw.startsWith(tokenPrefix)) return null;
        let resolved;
        try {
            resolved = new URL(raw, baseUrl);
        } catch {
            return null;
        }
        if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
        if (resolved.origin === proxyOrigin) return null;
        return (
            proxyUrlPrefix +
            resolved.protocol.slice(0, -1) +
            "/" +
            resolved.host +
            resolved.pathname +
            resolved.search +
            resolved.hash
        );
    };
}

function rewriteSrcsetValue(value, rewrite) {
    return String(value)
        .split(",")
        .map((candidate) => {
            const trimmed = candidate.trim();
            if (!trimmed) return candidate;
            const [url, ...descriptor] = trimmed.split(/\s+/);
            const next = rewrite(url);
            return next ? [next, ...descriptor].join(" ") : trimmed;
        })
        .join(", ");
}

/**
 * Returns a ReadableStream of the rewritten page. `bytes` is the decoded
 * (decompressed) body; `charset` the detected document charset.
 */
export function rewriteLegacyHtml(bytes, { charset, baseUrl, proxyUrlPrefix, tokenPrefix, injectedScript }) {
    const rewrite = makeUrlRewriter(baseUrl, proxyUrlPrefix, tokenPrefix);
    let injected = false;
    const inject = {
        element(element) {
            if (injected) return;
            injected = true;
            element.prepend(injectedScript, { html: true });
        }
    };
    const attributes = {
        element(element) {
            for (const name of URL_ATTRIBUTES) {
                const value = element.getAttribute(name);
                if (value === null) continue;
                const next = rewrite(value);
                if (next) element.setAttribute(name, next);
            }
            for (const name of ["srcset", "imagesrcset"]) {
                const value = element.getAttribute(name);
                if (value !== null) element.setAttribute(name, rewriteSrcsetValue(value, rewrite));
            }
            // Rewritten or not, the proxy serves these bytes; SRI would only block them.
            if (element.hasAttribute("integrity")) element.removeAttribute("integrity");
        }
    };
    const rewriter = new HTMLRewriter()
        .on("head", inject)
        .on("body", inject)
        .on("meta[http-equiv]", {
            element(element) {
                if (/content-security-policy/i.test(element.getAttribute("http-equiv") || "")) element.remove();
            }
        })
        .on(
            "a, area, link, script, img, iframe, frame, source, track, video, audio, embed, input, form, button, base, td, table, body",
            attributes
        );
    const input = new Response(bytes, { headers: { "Content-Type": "text/html; charset=" + charset } });
    return rewriter.transform(input).body;
}
