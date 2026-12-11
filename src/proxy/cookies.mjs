/**
 * Cookie and request/response header helpers.
 *
 * Parses proxy target paths and cookies, and drops hop-by-hop or
 * proxy-identifying request headers. Target cookies live in the jar
 * (src/jar/).
 */

// Parse the first two path segments of `http/host/...`.
function parseProtocolHost(path) {
    let pattern = /^([^:/?#]+)\/([^/?#]+)/;
    let match = path.match(pattern);
    let protocol;
    let host;
    if (match) {
        protocol = match[1];
        host = match[2];
    }
    return {
        protocol: protocol,
        host: host
    };
}
// Parse a Cookie header into a plain name -> value object.
function parseCookieHeader(cookieHeader) {
    let cookies = {};
    if (cookieHeader) {
        cookieHeader.split(";").forEach((part) => {
            let [name, value] = part.trim().split("=");
            if (name && value) {
                cookies[name] = value;
            }
        });
    }
    return cookies;
}
function unproxyUrlString(url, config) {
    let tokenPrefix = config.token_prefix;
    let httpsPrefix = config.proxy_url + tokenPrefix + "https/";
    let httpPrefix = config.proxy_url + tokenPrefix + "http/";
    let result = url;
    let httpsIndex = url.indexOf(httpsPrefix);
    if (httpsIndex !== -1) {
        let httpsStart = httpsIndex + httpsPrefix.length;
        let httpsRest = url.substring(httpsStart);
        result = url.substring(0, httpsIndex) + "https://" + httpsRest;
    }
    let httpIndex = url.indexOf(httpPrefix);
    if (httpIndex !== -1 && httpsIndex === -1) {
        let httpStart = httpIndex + httpPrefix.length;
        let httpRest = url.substring(httpStart);
        result = url.substring(0, httpIndex) + "http://" + httpRest;
    }
    return result;
}
var strippedHeaderNames = new Set([
    "cdn-loop",
    "forwarded",
    "via",
    "x-real-ip",
    "true-client-ip",
    "x-client-ip",
    "x-cluster-client-ip",
    "fastly-client-ip",
    "fly-client-ip"
]);
function stripProxyHeaders(headers) {
    if (!headers) {
        return;
    }
    let namesToDelete = [];
    headers.forEach((_value, name) => {
        let lowerName = name.toLowerCase();
        let isProxyHeader =
            name.startsWith("siteproxy") ||
            lowerName.startsWith("siteproxy") ||
            lowerName.startsWith("x-siteproxy") ||
            lowerName.startsWith("cf-") ||
            lowerName.startsWith("x-forwarded") ||
            strippedHeaderNames.has(lowerName);
        if (isProxyHeader) {
            namesToDelete.push(name);
        }
    });
    namesToDelete.forEach((headerName) => {
        headers.delete(headerName);
    });
}

export { parseProtocolHost, parseCookieHeader, stripProxyHeaders, unproxyUrlString };
