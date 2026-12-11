/**
 * Recover a proxied target from a Referer URL.
 *
 * Parsing the pathname separately is essential: a root document may have no
 * slash before its query, for example `/default/https/example.com?foo=bar`.
 * String splitting would leak `?foo=bar` into the target host.
 */
import { parseProtocolHost } from "./cookies.mjs";

export function targetFromProxyReferer(referer, proxyPrefix) {
    try {
        const refererUrl = new URL(referer);
        const proxyUrl = new URL(proxyPrefix);
        if (refererUrl.origin !== proxyUrl.origin) {
            return null;
        }
        const proxyPath = proxyUrl.pathname.endsWith("/")
            ? proxyUrl.pathname
            : proxyUrl.pathname + "/";
        if (!refererUrl.pathname.startsWith(proxyPath)) {
            return null;
        }
        const targetPath = refererUrl.pathname.slice(proxyPath.length);
        const target = parseProtocolHost(targetPath);
        if (
            (target.protocol === "http" || target.protocol === "https") &&
            target.host
        ) {
            return target;
        }
    } catch {
        // A malformed or non-http Referer is not a usable target hint.
    }
    return null;
}
