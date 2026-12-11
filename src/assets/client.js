/*
 * Deobfuscated from siteproxy 2.7.11 (bundle.mjs).
 * Generated with Node 22.14.0 + webcrack 2.15.1 plus a local string-array prepass.
 * This is a reverse-engineered equivalent, not the original source.
 * See README.md in this directory for scope and limitations.
 */
(function () {
    if (!window.siteproxy_injected_flag) {
        window.siteproxy_injected_flag = true;
        try {
            console.log("[SiteProxy] Injected script start");
            if (window.siteproxyLog) {
                window.siteproxyLog("[SiteProxy] injected script starting");
            }
            window.addEventListener("popstate", function (event) {
                if (window.siteproxyLog) {
                    window.siteproxyLog("[SiteProxy] popstate", window.location.href);
                }
            });
            window.addEventListener("hashchange", function (event) {
                if (window.siteproxyLog) {
                    window.siteproxyLog("[SiteProxy] hashchange", event.newURL);
                }
            });
            window.___URL = window.URL;
            (function () {
                if (typeof Proxy === "undefined") {
                    window.Proxy = function (target, handler) {
                        console.warn("Proxy unsupported; falling back to direct overrides");
                        return target;
                    };
                }
                function rewriteUrlFallback(url) {
                    if (!url || url.startsWith(proxy_url_prefix)) {
                        return url;
                    }
                    const proxyHost = config_proxy_url.substring(config_proxy_url.indexOf("//") + 2);
                    let strippedProxy = false;
                    if (url.startsWith(config_proxy_url)) {
                        url = url.substring(config_proxy_url.length);
                        strippedProxy = true;
                    } else if (url.startsWith(config_proxy_url.replace("http://", "https://"))) {
                        url = url.substring(config_proxy_url.replace("http://", "https://").length);
                        strippedProxy = true;
                    } else if (url.startsWith("//" + proxyHost)) {
                        url = url.substring(("//" + proxyHost).length);
                        strippedProxy = true;
                    }
                    if (url.match(new RegExp("^[a-z]+://", "i"))) {
                        const protocol = url.split("://")[0].toLowerCase();
                        if (protocol !== "http" && protocol !== "https" && protocol !== "ftp") {
                            return url;
                        }
                    }
                    if (url.startsWith("data:")) {
                        return url;
                    }
                    if (url.match(new RegExp("ftp://", "i"))) {
                        return url;
                    }
                    if (url.match(new RegExp("^https?://", "i"))) {
                        return url;
                    }
                    const absoluteUrlPattern = new RegExp("()(https?://|//)([^\\s]+)", "g");
                    let result = "";
                    let lastIndex = 0;
                    let match;
                    let replaced = false;
                    while ((match = absoluteUrlPattern.exec(url)) !== null) {
                        replaced = true;
                        const matchIndex = match.index;
                        const scheme = match[2];
                        const rest = match[3];
                        result += url.substring(lastIndex, matchIndex);
                        const normalizedProtocol = scheme === "//" ? "https" : scheme.replace("://", "").toLowerCase();
                        const rewritten = proxy_url_prefix + normalizedProtocol + "/" + rest;
                        result += rewritten;
                        lastIndex = absoluteUrlPattern.lastIndex;
                    }
                    result += url.substring(lastIndex);
                    url = result;
                    let proxyBase = proxy_url_prefix + proxy_real_protocol + "/" + proxy_real_host;
                    let proxyPrefix = proxy_url_prefix;
                    if (url.startsWith("//")) {
                        url = proxyPrefix + "/https/" + url.slice(2);
                        url = url.replace("//https", "/https");
                    } else if (url.startsWith("/") && !strippedProxy) {
                        url = proxyBase + url;
                    }
                    if (url.match(new RegExp("^[a-z]+://", "i")) && !replaced) {
                        return url;
                    }
                    return url;
                }
                window.siteproxyRegReplacementFallback = rewriteUrlFallback;
                function removeProxyPrefixFallback(url) {
                    if (!url) {
                        return url;
                    }
                    if (url.startsWith(proxy_url_prefix)) {
                        url = url.replace(proxy_url_prefix, "");
                    }
                    if (url.match(new RegExp("^[a-z]+://", "i"))) {
                        return url;
                    }
                    let tokenPrefix = config_token_prefix;
                    if (tokenPrefix.startsWith("/")) {
                        tokenPrefix = tokenPrefix.substring(1);
                    }
                    if (url.startsWith(tokenPrefix)) {
                        url = url.substring(tokenPrefix.length);
                    }
                    let protocol = url.split("/")[0].toLowerCase();
                    if (protocol === "http" || protocol === "https") {
                        url = url.replace(protocol + "/", protocol + "://");
                    } else {
                        url = proxy_real_protocol + "://" + proxy_real_host + "/" + url;
                    }
                    return url;
                }
                window.removeProxyPrefixFallback = removeProxyPrefixFallback;
                window.removeProxyPrefix = (url) => window.urlMeta.unrewrite(url);
                function stripRepeatedPrefix(value, prefix) {
                    if (!prefix) {
                        return value;
                    }
                    while (value.startsWith(prefix) || value.startsWith("/" + prefix)) {
                        if (value.startsWith(prefix)) {
                            value = value.substring(prefix.length);
                        } else {
                            value = value.substring(prefix.length + 1);
                        }
                    }
                    return value;
                }
                function rewriteUrl(url, protocol, host) {
                    if (!url.startsWith(config_proxy_url)) {
                        return removeProxyPrefixFallback(url);
                    }
                    let path = url.replace(config_proxy_url, "").replace(new RegExp("^/+", ""), "");
                    path = stripRepeatedPrefix(path, "p");
                    let tokenPrefix = config_token_prefix ? config_token_prefix.substring(1) : "";
                    path = stripRepeatedPrefix(path, tokenPrefix);
                    path = path.replace(new RegExp("^/+", ""), "");
                    if (!path) {
                        return protocol + "://" + host + "/";
                    }
                    const protocolMatch = path.match(
                        new RegExp(
                            "^(http|https|ftp|file|data|javascript|mailto|tel|sms|ssh|vbscript|about|chrome|view-source|webcal|content)/",
                            "i"
                        )
                    );
                    if (protocolMatch) {
                        const scheme = protocolMatch[1].toLowerCase();
                        let rest = path.substring(protocolMatch[0].length).replace(new RegExp("^/+", ""), "");
                        const absoluteUrl = scheme + "://" + rest;
                        try {
                            const parsedUrl = new URL(absoluteUrl);
                            if (parsedUrl.hostname === "localhost") {
                                return url;
                            }
                            return parsedUrl.href;
                        } catch (error) {
                            console.error("URL unrewrite inner error:", error);
                            const pathStart = rest.indexOf("/") !== -1 ? rest.indexOf("/") : rest.length;
                            const hostPart = rest.substring(0, pathStart);
                            const pathPart =
                                pathStart < rest.length
                                    ? "/" + rest.substring(pathStart).replace(new RegExp("^/+", ""), "")
                                    : "";
                            return scheme + "://" + hostPart + pathPart;
                        }
                    } else {
                        const rootPath = "/" + path.replace(new RegExp("^/+", ""), "");
                        return protocol + "://" + host + rootPath;
                    }
                }
                window.getRefererFromLocation = rewriteUrl;
                // Trusted Types exist only in secure contexts, so pages served over
                // HTTPS (any real deployment) hand URL sinks TrustedScriptURL objects
                // instead of strings. The upstream CSP is removed, so the plain
                // string is accepted by the sink.
                function trustedToString(value) {
                    try {
                        if (
                            value &&
                            typeof value === "object" &&
                            window.trustedTypes &&
                            (window.trustedTypes.isScriptURL(value) ||
                                window.trustedTypes.isHTML(value) ||
                                window.trustedTypes.isScript(value))
                        ) {
                            return value.toString();
                        }
                    } catch (error) {
                        // Fall through with the original value.
                    }
                    return value;
                }
                class URLMeta {
                    constructor(href = window.location.href, frameName = "") {
                        this.baseUrl = new URL(removeProxyPrefixFallback(href));
                        this.frameName = frameName;
                    }
                    refreshBaseUrl() {
                        this.baseUrl = new URL(removeProxyPrefixFallback(window.location.href));
                        return this.baseUrl;
                    }
                    rewrite(input) {
                        input = trustedToString(input);
                        const originalValue = input;
                        if (input && typeof input === "object" && input.href && typeof input.href === "string") {
                            input = input.href;
                        } else if (input instanceof URL) {
                            input = input.href;
                        }
                        if (typeof input !== "string") {
                            return originalValue;
                        }
                        this.refreshBaseUrl();
                        const value = input;
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[URLMeta.rewrite] input:", input);
                        }
                        if (input.startsWith("data:")) {
                            return input;
                        }
                        if (input.match(new RegExp("^data:", "i"))) {
                            return input;
                        }
                        try {
                            if (!input || input.startsWith(proxy_url_prefix)) {
                                return input;
                            }
                            if (config_token_prefix && input.startsWith(config_token_prefix)) {
                                return input;
                            }
                            if (input.includes(" ")) {
                                return rewriteUrlFallback(input);
                            }
                            if (input.match(new RegExp("^[a-z]+://", "i"))) {
                                const protocol = input.split("://")[0].toLowerCase();
                                if (!["http", "https"].includes(protocol)) {
                                    return input;
                                }
                            }
                            if (input.startsWith("//")) {
                                const proxyHost = config_proxy_url.substring(config_proxy_url.indexOf("//") + 2);
                                if (input.startsWith("//" + proxyHost)) {
                                    return value;
                                }
                                input = "https:" + input;
                            }
                            let host = "";
                            const schemeIndex = input.indexOf("://");
                            if (schemeIndex !== -1) {
                                host = input.slice(schemeIndex + 3);
                            } else if (input.startsWith("//")) {
                                host = input.slice(2);
                            }
                            if (host) {
                                const pathStart = host.search(new RegExp("[/?#]", ""));
                                if (pathStart !== -1) {
                                    host = host.slice(0, pathStart);
                                }
                            }
                            let portMatch = host ? host.match(new RegExp(":(\\d{1,5})$", "")) : null;
                            let port = portMatch ? portMatch[1] : "";
                            let parsedUrl = new URL(input, this.baseUrl.href);
                            let proxyUrlHost = config_proxy_url.substring(config_proxy_url.indexOf("//") + 2);
                            if (proxyUrlHost.endsWith("/")) {
                                proxyUrlHost = proxyUrlHost.slice(0, -1);
                            }
                            if (parsedUrl.origin === window.location.origin || parsedUrl.host === proxyUrlHost) {
                                const tokenPrefix = config_token_prefix || "";
                                if (tokenPrefix && parsedUrl.pathname.startsWith(tokenPrefix)) {
                                    return value;
                                }
                                if (window.siteproxyLog) {
                                    window.siteproxyLog(
                                        "[URLMeta.rewrite] proxy origin missing token prefix",
                                        parsedUrl.href,
                                        tokenPrefix
                                    );
                                }
                                if (parsedUrl.protocol === "blob:") {
                                    return value;
                                }
                                const proxyProtocol = proxy_real_protocol;
                                const proxyRealHost = proxy_real_host;
                                const path = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
                                const hostPath = proxyRealHost + path;
                                const rewritten = proxy_url_prefix + proxyProtocol + "/" + hostPath;
                                if (window.siteproxyLog) {
                                    window.siteproxyLog("[URLMeta.rewrite] output:", rewritten);
                                }
                                return rewritten;
                            }
                            if (this.isSpecialScheme(parsedUrl.protocol)) {
                                return value;
                            }
                            let targetProtocol = parsedUrl.protocol.replace(":", "");
                            let targetHost = parsedUrl.hostname;
                            const defaultPort = targetProtocol === "http" ? "80" : "443";
                            if (port) {
                                targetHost += ":" + port;
                            } else if (parsedUrl.port && parsedUrl.port !== defaultPort) {
                                targetHost += ":" + parsedUrl.port;
                            }
                            const targetPath = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
                            const targetHostAndPath = targetHost + targetPath;
                            const proxiedUrl = proxy_url_prefix + targetProtocol + "/" + targetHostAndPath;
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[URLMeta.rewrite] output:", proxiedUrl);
                            }
                            return proxiedUrl;
                        } catch (error) {
                            console.error("URL rewrite error:", error);
                            return rewriteUrlFallback(value);
                        }
                    }
                    isSpecialScheme(url) {
                        return [
                            "blob:",
                            "javascript:",
                            "mailto:",
                            "#",
                            "about:",
                            "chrome:",
                            "data:",
                            "ftp:",
                            "file:",
                            "tel:",
                            "sms:",
                            "view-source:",
                            "webcal:",
                            "content:",
                            "ssh:",
                            "vbscript:"
                        ].some((prefix) => url.startsWith(prefix));
                    }
                    unrewrite(input) {
                        input = trustedToString(input);
                        try {
                            const originalValue = input;
                            if (input && typeof input === "object" && input.href && typeof input.href === "string") {
                                input = input.href;
                            } else if (input instanceof URL) {
                                input = input.href;
                            }
                            if (typeof input !== "string") {
                                return originalValue;
                            }
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[URLMeta.unrewrite] input:", input);
                            }
                            if (!input.startsWith(proxy_url_prefix)) {
                                if (!/^[a-z][a-z0-9+.-]*:/i.test(input)) {
                                    return input;
                                }
                                try {
                                    const parsedUrl = new URL(input);
                                    if (parsedUrl.origin === window.location.origin) {
                                        const path = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
                                        const absoluteUrl = proxy_real_protocol + "://" + proxy_real_host + path;
                                        if (window.siteproxyLog) {
                                            window.siteproxyLog("[URLMeta.unrewrite] output (base path):", absoluteUrl);
                                        }
                                        return absoluteUrl;
                                    }
                                } catch (error) {
                                    console.error("URL origin check error:", error);
                                }
                                return input;
                            }
                            let url = input.replace(proxy_url_prefix, "");
                            let tokenPrefix = config_token_prefix ? config_token_prefix.substring(1) : "";
                            if (window.siteproxyLog) {
                                window.siteproxyLog(
                                    "[URLMeta.unrewrite] proxy_url_prefix:",
                                    proxy_url_prefix,
                                    "tokenShort:",
                                    tokenPrefix
                                );
                            }
                            url = stripRepeatedPrefix(url, tokenPrefix);
                            url = url.replace(new RegExp("^/+", ""), "");
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[URLMeta.unrewrite] clean after stripping:", url);
                            }
                            if (!url) {
                                return proxy_real_protocol + "://" + proxy_real_host + "/";
                            }
                            const protocolMatch = url.match(
                                new RegExp(
                                    "^(http|https|ftp|file|data|javascript|mailto|tel|sms|ssh|vbscript|about|chrome|view-source|webcal|content)/",
                                    "i"
                                )
                            );
                            if (protocolMatch) {
                                const scheme = protocolMatch[1].toLowerCase();
                                const rest = url.substring(protocolMatch[0].length);
                                const absoluteUrl = scheme + "://" + rest;
                                try {
                                    const parsedUrl = new URL(absoluteUrl);
                                    if (parsedUrl.hostname === "localhost") {
                                        return input;
                                    }
                                    const href = parsedUrl.href;
                                    if (window.siteproxyLog) {
                                        window.siteproxyLog("[URLMeta.unrewrite] output:", href);
                                    }
                                    return href;
                                } catch (error) {
                                    console.error("URL unrewrite inner error:", error);
                                    const pathStart = rest.indexOf("/") !== -1 ? rest.indexOf("/") : rest.length;
                                    const host = rest.substring(0, pathStart);
                                    const path =
                                        pathStart < rest.length
                                            ? "/" + rest.substring(pathStart).replace(new RegExp("^/+", ""), "")
                                            : "";
                                    const url = scheme + "://" + host + path;
                                    if (window.siteproxyLog) {
                                        window.siteproxyLog("[URLMeta.unrewrite] output fallback:", url);
                                    }
                                    return url;
                                }
                            } else {
                                const rootPath = "/" + url.replace(new RegExp("^/+", ""), "");
                                const defaultUrl = proxy_real_protocol + "://" + proxy_real_host + rootPath;
                                if (window.siteproxyLog) {
                                    window.siteproxyLog("[URLMeta.unrewrite] output default:", defaultUrl);
                                }
                                return defaultUrl;
                            }
                        } catch (error) {
                            console.error("URL unrewrite error:", error);
                            return removeProxyPrefixFallback(input);
                        }
                    }
                }
                window.urlMeta = new URLMeta();
                function getHostFromProxyPrefixedURL(url) {
                    return new URLMeta().unrewrite(url).split("/")[2] || proxy_real_host;
                }
                window.getHostFromProxyPrefixedURL = getHostFromProxyPrefixedURL;
                function getPathnameFromProxyPrefixedURL(url) {
                    if (!url || typeof url !== "string") {
                        return "/";
                    }
                    if (!url.startsWith(proxy_url_prefix)) {
                        return "/";
                    }
                    try {
                        const unrewritten = window.urlMeta.unrewrite(url);
                        if (unrewritten.startsWith(proxy_url_prefix)) {
                            return "/";
                        }
                        const parsedUrl = new URL(unrewritten);
                        return parsedUrl.pathname || "/";
                    } catch (error) {
                        console.error("getPathnameFromProxyPrefixedURL error:", error);
                        const rest = url.substring(proxy_url_prefix.length);
                        const parts = rest.split("/");
                        if (parts.length > 2) {
                            const path = parts.slice(2).join("/").replace(new RegExp("^/+", ""), "");
                            return "/" + path;
                        }
                        return "/";
                    }
                }
                window.getPathnameFromProxyPrefixedURL = getPathnameFromProxyPrefixedURL;
                function getProtocolFromProxyPrefixedURL(url) {
                    if (!url || typeof url !== "string") {
                        return proxy_real_protocol;
                    }
                    const unrewritten = new URLMeta().unrewrite(url);
                    if (unrewritten.startsWith(proxy_url_prefix)) {
                        return proxy_real_protocol;
                    }
                    try {
                        return new URL(unrewritten).protocol.replace(":", "");
                    } catch (error) {
                        console.error("getProtocolFromProxyPrefixedURL error:", error);
                        return proxy_real_protocol;
                    }
                }
                window.getProtocolFromProxyPrefixedURL = getProtocolFromProxyPrefixedURL;
                function setProtocolFromProxyPrefixedURL(url, protocol) {
                    if (!url || typeof url !== "string") {
                        return url;
                    }
                    if (!url.startsWith(proxy_url_prefix)) {
                        return url;
                    }
                    try {
                        const unrewritten = window.urlMeta.unrewrite(url);
                        const parsedUrl = new URL(unrewritten);
                        if (protocol) {
                            if (protocol !== "http" && protocol !== "https") {
                                throw new Error("Invalid protocol: " + protocol);
                            }
                            parsedUrl.protocol = protocol + ":";
                        }
                        const host = parsedUrl.hostname + (parsedUrl.port ? ":" + parsedUrl.port : "");
                        const path = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
                        return proxy_url_prefix + parsedUrl.protocol.replace(":", "") + "/" + host + path;
                    } catch (error) {
                        console.error("setProtocol error:", error);
                        const rest = url.substring(proxy_url_prefix.length);
                        const parts = rest.split("/");
                        if (parts.length >= 1) {
                            parts[0] = protocol || parts[0];
                            return proxy_url_prefix + parts.join("/");
                        }
                        return url;
                    }
                }
                window.setProtocolFromProxyPrefixedURL = setProtocolFromProxyPrefixedURL;
            })();
            (function () {
                var originalWindowOpen = window.open;
                window.open = new Proxy(originalWindowOpen, {
                    apply(callback, thisArg, args) {
                        try {
                            let [url, target, features] = args;
                            args[0] = window.urlMeta.rewrite(url);
                            return Reflect.apply(callback, thisArg, args);
                        } catch (error) {
                            console.error("window.open trap error:", error);
                            return originalWindowOpen.apply(thisArg, args);
                        }
                    }
                });
                var originalPushState = History.prototype.pushState;
                var originalReplaceState = History.prototype.replaceState;
                function historyUrl(url) {
                    if (url === undefined || url === null) {
                        return url;
                    }
                    return window.urlMeta.rewrite(url);
                }
                if (window.siteproxyLog) {
                    window.siteproxyLog("[SiteProxy] Overriding History.pushState/replaceState");
                }
                console.log("[SiteProxy] Overriding History.pushState/replaceState");
                if (window.self === window.top) {
                    History.prototype.pushState = function (state, title, url) {
                        try {
                            console.log("[SiteProxy] pushState called", url);
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[pushState] original url:", url);
                            }
                            url = historyUrl(url);
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[pushState] rewritten url:", url);
                            }
                            return originalPushState.call(this, state, title, url);
                        } catch (error) {
                            console.error("pushState trap error:", error);
                            return;
                        }
                    };
                    History.prototype.replaceState = function (state, title, url) {
                        try {
                            console.log("[SiteProxy] replaceState called", url);
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[replaceState] original url:", url);
                            }
                            url = historyUrl(url);
                            if (window.siteproxyLog) {
                                window.siteproxyLog("[replaceState] rewritten url:", url);
                            }
                            return originalReplaceState.call(this, state, title, url);
                        } catch (error) {
                            console.error("replaceState trap error:", error);
                            return;
                        }
                    };
                }
                History.prototype.___pushState = originalPushState;
                History.prototype.___replaceState = originalReplaceState;
                const originalLocation = window.location;
                function isInvalidLocationValue(value) {
                    if (value == null) {
                        return true;
                    }
                    if (typeof value === "object" && !(value instanceof URL)) {
                        try {
                            return String(value) === "[object Object]";
                        } catch (error) {
                            return true;
                        }
                    }
                    if (
                        typeof value === "string" &&
                        (value === "[object Object]" || value === "undefined" || value === "null")
                    ) {
                        return true;
                    }
                    return false;
                }
                class LocationWrapper {
                    constructor(location) {
                        this.originalLocation = location;
                    }
                    toString() {
                        return window.urlMeta.unrewrite(this.originalLocation.href);
                    }
                    assign(value) {
                        if (isInvalidLocationValue(value)) {
                            console.warn("[LocationWrapper.assign] rejecting non-URL value:", value);
                            return;
                        }
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.assign] original url:", value);
                        }
                        const rewritten = window.urlMeta.rewrite(value);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.assign] rewritten url:", rewritten);
                        }
                        if (rewritten === this.originalLocation.href) {
                            return;
                        }
                        this.originalLocation.assign(rewritten);
                    }
                    reload(force = false) {
                        this.originalLocation.reload(force);
                    }
                    replace(value) {
                        if (isInvalidLocationValue(value)) {
                            console.warn("[LocationWrapper.replace] rejecting non-URL value:", value);
                            return;
                        }
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.replace] original url:", value);
                        }
                        const rewritten = window.urlMeta.rewrite(value);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.replace] rewritten url:", rewritten);
                        }
                        if (rewritten === this.originalLocation.href) {
                            return;
                        }
                        this.originalLocation.replace(rewritten);
                    }
                    get href() {
                        const href = window.urlMeta.unrewrite(this.originalLocation.href);
                        return href;
                    }
                    set href(value) {
                        if (isInvalidLocationValue(value)) {
                            console.warn("[LocationWrapper.set href] rejecting non-URL value:", value);
                            return;
                        }
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.set href] original value:", value);
                        }
                        const rewritten = window.urlMeta.rewrite(value);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[LocationWrapper.set href] rewritten:", rewritten);
                        }
                        if (rewritten === this.originalLocation.href) {
                            return;
                        }
                        this.originalLocation.href = rewritten;
                    }
                    get origin() {
                        return proxy_real_protocol + "://" + proxy_real_host;
                    }
                    get protocol() {
                        return getProtocolFromProxyPrefixedURL(this.originalLocation.href) + ":";
                    }
                    set protocol(value) {
                        const protocol = value.replace(":", "");
                        const newHref = setProtocolFromProxyPrefixedURL(this.originalLocation.href, protocol);
                        if (newHref === this.originalLocation.href) {
                            return;
                        }
                        this.originalLocation.href = newHref;
                    }
                    get pathname() {
                        return getPathnameFromProxyPrefixedURL(this.originalLocation.href);
                    }
                    set pathname(value) {}
                    get host() {
                        return getHostFromProxyPrefixedURL(this.originalLocation.href);
                    }
                    set host(value) {}
                    get search() {
                        return this.originalLocation.search;
                    }
                    set search(value) {
                        this.originalLocation.search = value;
                    }
                    get hash() {
                        return this.originalLocation.hash;
                    }
                    set hash(value) {
                        this.originalLocation.hash = value;
                    }
                    get hostname() {
                        let host = getHostFromProxyPrefixedURL(this.originalLocation.href);
                        const colonIndex = host.indexOf(":");
                        if (colonIndex !== -1) {
                            host = host.substring(0, colonIndex);
                        }
                        return host;
                    }
                    set hostname(value) {}
                    get port() {
                        const host = getHostFromProxyPrefixedURL(this.originalLocation.href);
                        const colonIndex = host.indexOf(":");
                        let port = "";
                        if (colonIndex !== -1) {
                            port = host.substring(colonIndex + 1);
                        }
                        return port;
                    }
                    set port(value) {}
                }
                let locationWrapper = new LocationWrapper(originalLocation);
                if (window.siteproxyLog) {
                    window.siteproxyLog("[SiteProxy] Creating LocationWrapper and assigning to window.___location");
                }
                console.log("[SiteProxy] Creating LocationWrapper and assigning to window.___location");
                const proxiedLocation = new Proxy(locationWrapper, {
                    get(target, property) {
                        if (property in target) {
                            const value = target[property];
                            return typeof value === "function" ? value.bind(target) : value;
                        }
                        return originalLocation[property];
                    },
                    set(target, property, value) {
                        if (property in target) {
                            target[property] = value;
                        } else {
                            originalLocation[property] = value;
                        }
                        return true;
                    }
                });
                Object.defineProperty(window, "___location", {
                    set: function (value) {
                        if (isInvalidLocationValue(value)) {
                            console.warn("[window.___location setter] rejecting non-URL value:", value);
                            return;
                        }
                        const stringValue = String(value);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[window.___location setter] original:", stringValue);
                        }
                        const rewritten = window.urlMeta.rewrite(stringValue);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[window.___location setter] rewritten:", rewritten);
                        }
                        if (rewritten === locationWrapper.originalLocation.href) {
                            return;
                        }
                        locationWrapper.originalLocation.href = rewritten;
                    },
                    get: function () {
                        return proxiedLocation;
                    },
                    configurable: true
                });
                Object.defineProperty(document, "___location", {
                    set: function (value) {
                        if (isInvalidLocationValue(value)) {
                            console.warn("[document.___location setter] rejecting non-URL value:", value);
                            return;
                        }
                        const stringValue = String(value);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[document.___location setter] original:", stringValue);
                        }
                        const rewritten = window.urlMeta.rewrite(stringValue);
                        if (window.siteproxyLog) {
                            window.siteproxyLog("[document.___location setter] rewritten:", rewritten);
                        }
                        if (rewritten === locationWrapper.originalLocation.href) {
                            return;
                        }
                        locationWrapper.originalLocation.href = rewritten;
                    },
                    get: function () {
                        return proxiedLocation;
                    },
                    configurable: true
                });
                // Rewritten scripts read `x.___location` for every `x.location`
                // (src/rewrite/index.mjs). For this window and document the own
                // ___location properties above answer; for any other object
                // this accessor forwards to its own `location`, and for another
                // same-origin window (an iframe the page drives, a window.open
                // result) it returns a view that keeps navigations on the proxy.
                function isWindowLike(value) {
                    try {
                        return !!value && value.window === value && value !== window;
                    } catch (error) {
                        return false;
                    }
                }
                function foreignLocation(win) {
                    const real = () => win.location;
                    const realHref = () => {
                        try {
                            return window.urlMeta.unrewrite(real().href);
                        } catch (error) {
                            return real().href;
                        }
                    };
                    const go = (method, value) => {
                        if (isInvalidLocationValue(value)) {
                            return;
                        }
                        const target = window.urlMeta.rewrite(String(value));
                        if (method === "href") {
                            real().href = target;
                        } else {
                            real()[method](target);
                        }
                    };
                    const parsed = () => {
                        try {
                            return new URL(realHref());
                        } catch (error) {
                            return real();
                        }
                    };
                    const view = {
                        assign: (value) => go("assign", value),
                        replace: (value) => go("replace", value),
                        reload: () => real().reload(),
                        toString: () => realHref()
                    };
                    ["origin", "protocol", "host", "hostname", "port", "pathname", "search", "hash"].forEach((name) => {
                        Object.defineProperty(view, name, { get: () => parsed()[name], enumerable: true });
                    });
                    Object.defineProperty(view, "href", {
                        get: realHref,
                        set: (value) => go("href", value),
                        enumerable: true
                    });
                    return view;
                }
                function installLocationAccessor(realmObject) {
                    try {
                        Object.defineProperty(realmObject.prototype, "___location", {
                            configurable: true,
                            enumerable: false,
                            get() {
                                if (this === window || this === document) {
                                    return proxiedLocation;
                                }
                                if (isWindowLike(this)) {
                                    return foreignLocation(this);
                                }
                                if (this && this.nodeType === 9 && isWindowLike(this.defaultView)) {
                                    return foreignLocation(this.defaultView);
                                }
                                return this.location;
                            },
                            set(value) {
                                if (this === window || this === document) {
                                    window.___location = value;
                                } else if (isWindowLike(this)) {
                                    foreignLocation(this).href = value;
                                } else if (this && this.nodeType === 9 && isWindowLike(this.defaultView)) {
                                    foreignLocation(this.defaultView).href = value;
                                } else {
                                    this.location = value;
                                }
                            }
                        });
                    } catch (error) {
                        console.warn("[fusionproxy] location accessor:", error);
                    }
                }
                installLocationAccessor(Object);
                // A same-origin frame has its own Object.prototype; give it the
                // accessor as soon as the page reaches into the frame.
                ["HTMLIFrameElement", "HTMLFrameElement"].forEach((name) => {
                    const proto = window[name] && window[name].prototype;
                    const descriptor = proto && Object.getOwnPropertyDescriptor(proto, "contentWindow");
                    if (!descriptor || !descriptor.get) {
                        return;
                    }
                    Object.defineProperty(proto, "contentWindow", {
                        configurable: true,
                        enumerable: descriptor.enumerable,
                        get() {
                            const frameWindow = descriptor.get.call(this);
                            try {
                                if (frameWindow && frameWindow.Object && frameWindow.Object !== Object) {
                                    const own = Object.getOwnPropertyDescriptor(frameWindow.Object.prototype, "___location");
                                    if (!own || !own.get || own.get.toString().indexOf("isWindowLike") === -1) {
                                        installLocationAccessor(frameWindow.Object);
                                    }
                                }
                            } catch (error) {
                                // Cross-origin frame: nothing to install.
                            }
                            return frameWindow;
                        }
                    });
                });
                const boundWindowFunctions = new WeakMap();
                const proxiedWindow = new Proxy(window, {
                    get(target, property) {
                        if (property === "location") {
                            return proxiedLocation;
                        }
                        if (
                            property === "window" ||
                            property === "self" ||
                            property === "globalThis" ||
                            ((property === "top" || property === "parent") &&
                                window.self === window.top)
                        ) {
                            return proxiedWindow;
                        }
                        const value = Reflect.get(target, property, target);
                        if (typeof value !== "function") {
                            return value;
                        }
                        // Methods must run with the real window as `this`, or native
                        // code throws "Illegal invocation". That includes inherited
                        // methods a page has patched with ordinary functions (Angular's
                        // zone.js wraps EventTarget.prototype.addEventListener).
                        // Own globals with a prototype (constructors, libraries such as
                        // jQuery with static members) are returned as they are.
                        const inherited = !Object.prototype.hasOwnProperty.call(target, property);
                        if ("prototype" in value && !inherited) {
                            return value;
                        }
                        let bound = boundWindowFunctions.get(value);
                        if (!bound) {
                            bound = value.bind(target);
                            boundWindowFunctions.set(value, bound);
                        }
                        return bound;
                    },
                    set(target, property, value) {
                        return Reflect.set(target, property, value, target);
                    }
                });
                Object.defineProperty(document, "defaultView", {
                    get() {
                        return proxiedWindow;
                    },
                    configurable: true
                });
                Object.defineProperty(window, "___window", {
                    value: proxiedWindow,
                    configurable: true
                });
                Object.defineProperty(document, "URL", {
                    get() {
                        return window.___location.href;
                    },
                    set(value) {
                        window.___location.href = value;
                    },
                    configurable: true
                });
                try {
                    delete document.___domain;
                    Object.defineProperty(document, "___domain", {
                        get: function () {
                            return getHostFromProxyPrefixedURL(document.URL);
                        },
                        set: function (value) {},
                        configurable: true
                    });
                } catch (domainError) {
                    console.warn("Failed to define document.___domain:", domainError);
                }
                try {
                    Object.defineProperty(document, "domain", {
                        get: function () {
                            return getHostFromProxyPrefixedURL(document.URL);
                        },
                        set: function (value) {},
                        configurable: true
                    });
                } catch (documentDomainError) {
                    console.warn("Failed to define document.domain:", documentDomainError);
                }
                try {
                    delete navigator.___serviceWorker;
                    Object.defineProperty(navigator, "___serviceWorker", {
                        value: (() => {
                            const blockedError = new DOMException(
                                "Service worker registration blocked by proxy",
                                "NotAllowedError"
                            );
                            const neverPromise = new Promise((resolve, reject) => {});
                            neverPromise.catch(() => {});
                            const serviceWorkerStub = {
                                controller: null,
                                ready: neverPromise,
                                onmessage: null,
                                oncontrollerchange: null,
                                register: function (scriptURL, options) {
                                    return Promise.reject(blockedError);
                                },
                                getRegistrations: function () {
                                    return Promise.resolve([]);
                                },
                                addEventListener: function (eventType, listener, options) {},
                                removeEventListener: function (eventType, listener, options) {},
                                dispatchEvent: function (event) {
                                    return true;
                                }
                            };
                            Object.defineProperty(serviceWorkerStub, "controller", {
                                value: null,
                                writable: false,
                                configurable: false
                            });
                            return serviceWorkerStub;
                        })(),
                        writable: false,
                        configurable: true
                    });
                } catch (serviceWorkerError) {
                    console.warn("Failed to define navigator.___serviceWorker:", serviceWorkerError);
                }
                try {
                    delete document.___requestStorageAccessFor;
                    Object.defineProperty(document, "___requestStorageAccessFor", {
                        value: function () {
                            return Promise.reject(
                                new DOMException("requestStorageAccessFor blocked by proxy", "NotAllowedError")
                            );
                        },
                        writable: false,
                        configurable: true
                    });
                } catch (storageAccessError) {
                    console.warn("Failed to define document.___requestStorageAccessFor:", storageAccessError);
                }
                ["HTMLScriptElement", "HTMLImageElement", "HTMLIFrameElement"].forEach((elementName) => {
                    const prototype = window[elementName]?.prototype;
                    if (prototype) {
                        const descriptor = Object.getOwnPropertyDescriptor(prototype, "src");
                        if (descriptor && descriptor.set) {
                            Object.defineProperty(prototype, "src", {
                                get: descriptor.get,
                                set: function (value) {
                                    const rewritten = window.urlMeta.rewrite(value);
                                    descriptor.set.call(this, rewritten);
                                },
                                configurable: true,
                                enumerable: descriptor.enumerable
                            });
                        }
                    }
                });
                // Copy a Request's options onto a new URL; `body` is a buffered body or undefined.
                function requestFromTemplate(url, template, body) {
                    const options = {
                        method: template.method,
                        headers: template.headers,
                        mode: template.mode === "navigate" ? "same-origin" : template.mode,
                        credentials: template.credentials,
                        cache: template.cache,
                        redirect: template.redirect,
                        referrer: template.referrer,
                        referrerPolicy: template.referrerPolicy,
                        integrity: template.integrity,
                        keepalive: template.keepalive,
                        signal: template.signal
                    };
                    if (body !== undefined && !/^(GET|HEAD)$/i.test(template.method)) {
                        options.body = body;
                    }
                    return new Request(url, options);
                }
                if (typeof window.fetch === "function") {
                    var originalFetch = window.fetch;
                    window.fetch = new Proxy(originalFetch, {
                        apply(callback, thisArg, args) {
                            try {
                                let [input, init] = args;
                                const referer = getRefererFromLocation(
                                    window.location.href,
                                    proxy_real_protocol,
                                    proxy_real_host
                                );
                                const headers = new Headers();
                                if (input instanceof Request) {
                                    input.headers.forEach((value, key) => headers.append(key, value));
                                }
                                if (init && init.headers) {
                                    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
                                }
                                headers.set("siteproxy-target-protocol", proxy_real_protocol);
                                headers.set("siteproxy-target-host", proxy_real_host);
                                headers.set("siteproxy-real-referer", referer);
                                headers.set("siteproxy-window-location-pathname", window.___location.pathname);
                                let requestInput = input;
                                try {
                                    if (typeof input === "string") {
                                        requestInput = window.urlMeta.rewrite(input);
                                    } else if (input instanceof Request) {
                                        const rewrittenUrl = window.urlMeta.rewrite(input.url);
                                        if (rewrittenUrl !== input.url) {
                                            // A Request with a body cannot simply be re-created
                                            // from itself: its body would be copied as a stream,
                                            // turning the call into a streaming upload (HTTP/2
                                            // only in Chromium, unsupported elsewhere). Buffer it.
                                            const hasBody = !/^(GET|HEAD)$/i.test(input.method) && input.body;
                                            const finish = (body) => {
                                                const rebuilt = requestFromTemplate(rewrittenUrl, input, body);
                                                return Reflect.apply(callback, thisArg, [rebuilt, Object.assign({}, init || {}, { headers: headers })]);
                                            };
                                            if (hasBody && !(init && "body" in init)) {
                                                return input.clone().arrayBuffer().then(finish);
                                            }
                                            requestInput = requestFromTemplate(rewrittenUrl, input, undefined);
                                        }
                                    } else if (input instanceof URL) {
                                        requestInput = window.urlMeta.rewrite(input.href);
                                    }
                                } catch (error) {
                                    requestInput = input;
                                }
                                args[0] = requestInput;
                                if (init) {
                                    init.headers = headers;
                                } else {
                                    args[1] = {
                                        headers: headers
                                    };
                                }
                                return Reflect.apply(callback, thisArg, args);
                            } catch (error) {
                                console.error("fetch trap error:", error);
                                if (args[1]) {
                                    const headers = args[1].headers ? new Headers(args[1].headers) : new Headers();
                                    headers.set("siteproxy-target-protocol", proxy_real_protocol);
                                    headers.set("siteproxy-target-host", proxy_real_host);
                                    args[1].headers = headers;
                                } else {
                                    args[1] = {
                                        headers: new Headers()
                                    };
                                    args[1].headers.set("siteproxy-target-protocol", proxy_real_protocol);
                                    args[1].headers.set("siteproxy-target-host", proxy_real_host);
                                }
                                return Reflect.apply(callback, thisArg, args);
                            }
                        }
                    });
                }
                var originalXhrOpen = XMLHttpRequest.prototype.open;
                XMLHttpRequest.prototype.open = function (method, url, ...args) {
                    try {
                        url = window.urlMeta.rewrite(url);
                        originalXhrOpen.call(this, method, url, ...args);
                        this.setRequestHeader("siteproxy-target-protocol", proxy_real_protocol);
                        this.setRequestHeader("siteproxy-target-host", proxy_real_host);
                        const referer = getRefererFromLocation(
                            window.location.href,
                            proxy_real_protocol,
                            proxy_real_host
                        );
                        this.setRequestHeader("siteproxy-real-referer", referer);
                        this.setRequestHeader("siteproxy-window-location-pathname", window.___location.pathname);
                    } catch (error) {
                        console.error("XHR open trap error:", error);
                        originalXhrOpen.call(this, method, url, ...args);
                    }
                };
                if (typeof navigator.sendBeacon === "function") {
                    var originalSendBeacon = navigator.sendBeacon;
                    navigator.sendBeacon = function (url, ...data) {
                        try {
                            return originalSendBeacon.call(navigator, window.urlMeta.rewrite(String(url)), ...data);
                        } catch (error) {
                            console.error("sendBeacon trap error:", error);
                            return originalSendBeacon.call(navigator, url, ...data);
                        }
                    };
                }
                if (typeof window.EventSource === "function") {
                    var OriginalEventSource = window.EventSource;
                    window.EventSource = new Proxy(OriginalEventSource, {
                        construct(target, args) {
                            try {
                                args[0] = window.urlMeta.rewrite(String(args[0]));
                            } catch (error) {
                                console.error("EventSource trap error:", error);
                            }
                            return Reflect.construct(target, args);
                        }
                    });
                }
                function rewriteWebSocketUrl(value) {
                    const rawValue = String(value);
                    const proxyOrigin = new URL(config_proxy_url);
                    proxyOrigin.protocol = proxyOrigin.protocol === "https:" ? "wss:" : "ws:";
                    const tokenPrefix = config_token_prefix.startsWith("/")
                        ? config_token_prefix
                        : "/" + config_token_prefix;
                    if (rawValue.startsWith(proxyOrigin.origin + tokenPrefix)) {
                        return rawValue;
                    }
                    let target;
                    try {
                        target = new URL(rawValue, window.urlMeta.unrewrite(window.location.href));
                    } catch (error) {
                        return value;
                    }
                    if (target.protocol !== "ws:" && target.protocol !== "wss:") {
                        return value;
                    }
                    const targetProtocol = target.protocol === "wss:" ? "https" : "http";
                    const targetPath =
                        tokenPrefix +
                        targetProtocol +
                        "/" +
                        target.host +
                        target.pathname +
                        (target.search || "");
                    const proxyUrl = new URL(targetPath, proxyOrigin.origin);
                    proxyUrl.searchParams.set("__siteproxy_ws", "1");
                    proxyUrl.searchParams.set("__siteproxy_page_origin", proxy_real_protocol + "://" + proxy_real_host);
                    return proxyUrl.href;
                }
                if (typeof window.WebSocket === "function") {
                    var OriginalWebSocket = window.WebSocket;
                    window.WebSocket = new Proxy(OriginalWebSocket, {
                        construct(target, args) {
                            try {
                                args[0] = rewriteWebSocketUrl(args[0]);
                            } catch (error) {
                                console.error("WebSocket trap error:", error);
                            }
                            return Reflect.construct(target, args);
                        }
                    });
                }
                // Worker scripts fetched over the network get the Worker runtime
                // prepended by the proxy (Sec-Fetch-Dest: worker). A blob: Worker
                // never reaches the proxy, so it is wrapped in a small blob that
                // loads the runtime first and then the original blob.
                const keptBlobUrls = new Set();
                const blobWrappers = new Map();
                if (typeof URL.revokeObjectURL === "function") {
                    const originalRevoke = URL.revokeObjectURL;
                    URL.revokeObjectURL = function (url) {
                        // The wrapper loads the original blob after the page may
                        // have revoked it; give the Worker time to load it.
                        if (keptBlobUrls.has(String(url))) {
                            setTimeout(() => originalRevoke.call(URL, url), 60000);
                            return;
                        }
                        return originalRevoke.call(URL, url);
                    };
                }
                function workerRuntimeUrl() {
                    const token = config_token_prefix.endsWith("/") ? config_token_prefix : config_token_prefix + "/";
                    return (
                        new URL(config_proxy_url).origin +
                        token +
                        "__px/worker-rt.js?base=" +
                        encodeURIComponent(window.urlMeta.unrewrite(window.location.href))
                    );
                }
                function workerScriptUrl(url, options) {
                    const raw = String(url);
                    if (/^data:/i.test(raw)) {
                        return raw;
                    }
                    if (!/^blob:/i.test(raw)) {
                        return window.urlMeta.rewrite(raw);
                    }
                    const isModule = !!(options && typeof options === "object" && options.type === "module");
                    const cacheKey = (isModule ? "m:" : "c:") + raw;
                    if (blobWrappers.has(cacheKey)) {
                        return blobWrappers.get(cacheKey);
                    }
                    const runtime = JSON.stringify(workerRuntimeUrl());
                    const original = JSON.stringify(raw);
                    const code = isModule
                        ? "import " + runtime + ";\nimport " + original + ";\n"
                        : "importScripts(" + runtime + ");\nimportScripts(" + original + ");\n";
                    keptBlobUrls.add(raw);
                    const wrapper = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
                    blobWrappers.set(cacheKey, wrapper);
                    return wrapper;
                }
                ["Worker", "SharedWorker"].forEach((name) => {
                    const Original = window[name];
                    if (typeof Original !== "function") {
                        return;
                    }
                    const Patched = new Proxy(Original, {
                        construct(target, args, newTarget) {
                            try {
                                if (args.length) {
                                    args[0] = workerScriptUrl(args[0], args[1]);
                                }
                            } catch (error) {
                                console.error(name + " trap error:", error);
                            }
                            return Reflect.construct(target, args, newTarget === Patched ? target : newTarget);
                        }
                    });
                    window[name] = Patched;
                });
            })();
            (function () {
                if (!window.navigation || typeof window.navigation.addEventListener !== "function") {
                    return;
                }
                const guardedNavigations = [];
                window.navigation.addEventListener("navigate", (event) => {
                    try {
                        if (
                            !event.cancelable ||
                            event.downloadRequest ||
                            event.navigationType === "form_submit"
                        ) {
                            return;
                        }
                        const destination = new URL(event.destination.url);
                        const keepAsHistoryUpdate =
                            !event.userInitiated &&
                            !event.sourceElement &&
                            (event.destination.sameDocument || event.navigationType === "replace");
                        if (keepAsHistoryUpdate) {
                            const rewritten = window.urlMeta.rewrite(destination.href);
                            // The re-issued pushState fires navigate again with the
                            // rewritten URL as destination (location.href is still
                            // the old URL then); let that one through.
                            if (
                                rewritten !== destination.href &&
                                rewritten !== window.location.href &&
                                rewritten.startsWith(proxy_url_prefix)
                            ) {
                                event.preventDefault();
                                event.stopImmediatePropagation();
                                const historyMethod =
                                    event.navigationType === "replace"
                                        ? History.prototype.___replaceState
                                        : History.prototype.___pushState;
                                historyMethod.call(window.history, window.history.state, "", rewritten);
                                return;
                            }
                        }
                        if (
                            (destination.protocol !== "http:" && destination.protocol !== "https:") ||
                            destination.href === window.location.href
                        ) {
                            return;
                        }
                        const tokenPrefix = config_token_prefix.endsWith("/")
                            ? config_token_prefix
                            : config_token_prefix + "/";
                        if (
                            destination.origin === window.location.origin &&
                            destination.pathname.startsWith(tokenPrefix)
                        ) {
                            return;
                        }
                        const now = Date.now();
                        while (guardedNavigations.length && now - guardedNavigations[0] > 10000) {
                            guardedNavigations.shift();
                        }
                        event.preventDefault();
                        if (guardedNavigations.length >= 4) {
                            console.warn("[SiteProxy] navigation loop guard stopped a redirect");
                            return;
                        }
                        guardedNavigations.push(now);
                        window.___location.href = destination.href;
                    } catch (error) {
                        console.error("Navigation guard error:", error);
                    }
                });
            })();
            (function () {
                const observedAttributes = [
                    "src",
                    "href",
                    "action",
                    "data-url",
                    "srcset",
                    "imagesrcset",
                    "data-src",
                    "poster",
                    "cite",
                    "manifest",
                    "style"
                ];
                const observerOptions = {
                    attributes: true,
                    childList: true,
                    subtree: true,
                    attributeOldValue: true,
                    characterDataOldValue: true,
                    attributeFilter: observedAttributes
                };
                const rewriteStyleUrl = (value) =>
                    String(value).replace(
                        /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi,
                        (fullMatch, quote, url) => "url(" + quote + window.urlMeta.rewrite(url.trim()) + quote + ")"
                    );
                const srcsetAttributes = ["srcset", "imagesrcset"];
                const mapSrcset = (srcset, mapper) => {
                    const isBlank = (value) => value.trim() === "";
                    let result = "";
                    let index = 0;
                    while (index < srcset.length) {
                        const start = index;
                        while (index < srcset.length && (isBlank(srcset[index]) || srcset[index] === ",")) {
                            index++;
                        }
                        result += srcset.slice(start, index);
                        if (index >= srcset.length) {
                            break;
                        }
                        const tokenStart = index;
                        while (index < srcset.length && !isBlank(srcset[index])) {
                            index++;
                        }
                        let candidate = srcset.slice(tokenStart, index);
                        let trailingCommas = "";
                        while (candidate.endsWith(",")) {
                            candidate = candidate.slice(0, -1);
                            trailingCommas += ",";
                        }
                        result += mapper(candidate) + trailingCommas;
                        if (trailingCommas) {
                            continue;
                        }
                        const commaStart = index;
                        while (index < srcset.length && srcset[index] !== ",") {
                            index++;
                        }
                        result += srcset.slice(commaStart, index);
                    }
                    return result;
                };
                const rewriteSrcset = (srcset) =>
                    mapSrcset(srcset, (candidate) => window.urlMeta.rewrite(candidate));
                const unrewriteSrcset = (srcset) =>
                    mapSrcset(srcset, (candidate) => window.urlMeta.unrewrite(candidate));
                const rewriteAttributeValue = (name, value) => {
                    const lowerName = String(name).toLowerCase();
                    if (lowerName === "style") {
                        if (typeof value === "string") {
                            return rewriteStyleUrl(value);
                        } else {
                            return value;
                        }
                    }
                    if (srcsetAttributes.indexOf(lowerName) === -1) {
                        return window.urlMeta.rewrite(value);
                    }
                    return rewriteSrcset(String(value));
                };
                // <a>/<area> URL parts follow the virtualized href. Pages parse URLs
                // with an anchor (`a.href = script.src; a.hostname`); Bing's
                // anti-malware appendChild wrapper drops every script whose
                // anchor-parsed host differs from location.hostname, which left
                // the result list hidden. The href getter already returns the
                // real URL; the parts are derived from it, and setting a part
                // edits the real URL and stores it back through the href setter.
                function patchHyperlinkParts() {
                    ["HTMLAnchorElement", "HTMLAreaElement"].forEach((className) => {
                        const prototype = window[className] && window[className].prototype;
                        if (!prototype) {
                            return;
                        }
                        ["origin", "protocol", "host", "hostname", "port", "pathname", "search", "hash"].forEach((part) => {
                            const descriptor = Object.getOwnPropertyDescriptor(prototype, part);
                            if (!descriptor || !descriptor.get) {
                                return;
                            }
                            const realUrl = (element) => {
                                try {
                                    const href = element.href;
                                    return href && /^https?:/i.test(href) ? new URL(href) : null;
                                } catch (error) {
                                    return null;
                                }
                            };
                            Object.defineProperty(prototype, part, {
                                configurable: true,
                                enumerable: descriptor.enumerable,
                                get() {
                                    const url = realUrl(this);
                                    return url ? url[part] : descriptor.get.call(this);
                                },
                                set: descriptor.set
                                    ? function (value) {
                                          const url = realUrl(this);
                                          if (!url) {
                                              return descriptor.set.call(this, value);
                                          }
                                          url[part] = value;
                                          this.href = url.href;
                                      }
                                    : undefined
                            });
                        });
                    });
                }
                (function () {
                    const urlAttributes = [
                        "src",
                        "href",
                        "action",
                        "poster",
                        "data",
                        "cite",
                        "srcset",
                        "imagesrcset",
                        "data-src",
                        "manifest",
                        "style"
                    ];
                    const elementClasses = [
                        "HTMLElement",
                        "HTMLImageElement",
                        "HTMLAnchorElement",
                        "HTMLScriptElement",
                        "HTMLLinkElement",
                        "HTMLFormElement",
                        "HTMLSourceElement",
                        "HTMLVideoElement",
                        "HTMLObjectElement",
                        "HTMLQuoteElement",
                        "HTMLModElement"
                    ];
                    elementClasses.forEach((className) => {
                        const prototype = window[className] ? window[className].prototype : null;
                        if (!prototype) {
                            return;
                        }
                        urlAttributes.forEach((attribute) => {
                            const descriptor = Object.getOwnPropertyDescriptor(prototype, attribute);
                            if (descriptor && descriptor.set) {
                                Object.defineProperty(prototype, attribute, {
                                    set(value) {
                                        const rewritten = rewriteAttributeValue(attribute, value);
                                        return descriptor.set.call(this, rewritten);
                                    },
                                    get() {
                                        const value = descriptor.get.call(this);
                                        if (
                                            typeof value === "string" &&
                                            srcsetAttributes.indexOf(attribute) !== -1
                                        ) {
                                            return unrewriteSrcset(value);
                                        }
                                        if (
                                            typeof value === "string" &&
                                            attribute !== "style" &&
                                            attribute !== "srcset"
                                        ) {
                                            return window.urlMeta.unrewrite(value);
                                        }
                                        return value;
                                    },
                                    configurable: true,
                                    enumerable: descriptor.enumerable
                                });
                            }
                        });
                    });
                })();
                patchHyperlinkParts();
                const OriginalImage = window.Image;
                window.Image = function (...args) {
                    const image = new OriginalImage(...args);
                    return image;
                };
                const originalCreateElement = Document.prototype.createElement;
                Document.prototype.createElement = function (tagName, options) {
                    const element = originalCreateElement.call(this, tagName, options);
                    return element;
                };
                function debounce(fn, delay) {
                    let timer;
                    return (...args) => {
                        clearTimeout(timer);
                        timer = setTimeout(() => fn(...args), delay);
                    };
                }
                var originalSetAttribute = Element.prototype.setAttribute;
                var originalGetAttribute = Element.prototype.getAttribute;
                Element.prototype.getAttribute = function (attribute) {
                    const value = originalGetAttribute.call(this, attribute);
                    const lowerAttribute = String(attribute).toLowerCase();
                    if (
                        typeof value === "string" &&
                        observedAttributes.includes(lowerAttribute) &&
                        lowerAttribute !== "style"
                    ) {
                        if (srcsetAttributes.indexOf(lowerAttribute) !== -1) {
                            return unrewriteSrcset(value);
                        }
                        const wasProxyUrl = value.startsWith(proxy_url_prefix);
                        const unrewritten = window.urlMeta.unrewrite(value);
                        if (wasProxyUrl) {
                            try {
                                const targetUrl = new URL(unrewritten);
                                const targetOrigin =
                                    proxy_real_protocol + "://" + proxy_real_host;
                                if (targetUrl.origin === targetOrigin) {
                                    return (
                                        targetUrl.pathname +
                                        targetUrl.search +
                                        targetUrl.hash
                                    );
                                }
                            } catch {
                                // Preserve the unrewritten value for non-URL attributes.
                            }
                        }
                        return unrewritten;
                    }
                    return value;
                };
                Element.prototype.setAttribute = new Proxy(originalSetAttribute, {
                    apply(callback, thisArg, args) {
                        const attribute = args[0];
                        const attributeName = String(attribute).toLowerCase();
                        let value = args[1];
                        if (observedAttributes.includes(attributeName) && value) {
                            try {
                                value = rewriteAttributeValue(attributeName, value);
                            } catch (error) {
                                console.error("setAttribute rewrite error:", error);
                            }
                            if (
                                thisArg.tagName &&
                                thisArg.tagName.toLowerCase() === "script" &&
                                thisArg.hasAttribute("integrity")
                            ) {
                                thisArg.removeAttribute("integrity");
                            }
                        }
                        args[1] = value;
                        try {
                            return Reflect.apply(callback, thisArg, args);
                        } catch (error) {
                            if (error && error.name === "InvalidCharacterError") {
                                return;
                            }
                            throw error;
                        }
                    }
                });
                var innerHtmlDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
                if (innerHtmlDescriptor && innerHtmlDescriptor.set) {
                    Object.defineProperty(Element.prototype, "innerHTML", {
                        set: function (value) {
                            innerHtmlDescriptor.set.call(this, value);
                            for (let child of this.children) {
                                traverseAndModifyNode(child);
                            }
                        },
                        get: innerHtmlDescriptor.get,
                        configurable: true,
                        enumerable: innerHtmlDescriptor.enumerable
                    });
                }
                var outerHtmlDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "outerHTML");
                if (outerHtmlDescriptor && outerHtmlDescriptor.set) {
                    Object.defineProperty(Element.prototype, "outerHTML", {
                        set: function (value) {
                            outerHtmlDescriptor.set.call(this, value);
                        },
                        get: outerHtmlDescriptor.get,
                        configurable: true,
                        enumerable: outerHtmlDescriptor.enumerable
                    });
                }
                var originalCloneNode = Node.prototype.cloneNode;
                Node.prototype.cloneNode = function (deep) {
                    var clone = originalCloneNode.call(this, deep);
                    traverseAndModifyNode(clone);
                    return clone;
                };
                var originalInsertAdjacentHTML = Element.prototype.insertAdjacentHTML;
                Element.prototype.insertAdjacentHTML = function (position, html) {
                    var container = document.createElement("div");
                    container.innerHTML = html;
                    traverseAndModifyNode(container);
                    var rewrittenHtml = container.innerHTML;
                    return originalInsertAdjacentHTML.call(this, position, rewrittenHtml);
                };
                function createObserver(callback) {
                    return debounce((mutations, observer) => {
                        observer.disconnect();
                        mutations.forEach((mutation) => {
                            if (mutation.type === "attributes" && observedAttributes.includes(mutation.attributeName)) {
                                let attributeValue = mutation.target.getAttribute(mutation.attributeName);
                                let rewrittenValue = rewriteAttributeValue(mutation.attributeName, attributeValue);
                                if (rewrittenValue !== attributeValue) {
                                    mutation.target.setAttribute(mutation.attributeName, rewrittenValue);
                                }
                                if (
                                    mutation.attributeName === "src" &&
                                    mutation.target.tagName.toLowerCase() === "script"
                                ) {
                                    mutation.target.removeAttribute("integrity");
                                }
                            } else if (mutation.type === "childList") {
                                mutation.addedNodes.forEach((node) => traverseAndModifyNode(node));
                            }
                        });
                        observer.observe(callback, observerOptions);
                    }, 10);
                }
                window.debouncedAttributeChanged = createObserver(document.documentElement);
                function traverseAndModifyNode(node) {
                    if (node._traversed) {
                        return;
                    }
                    node._traversed = true;
                    node.childNodes.forEach(traverseAndModifyNode);
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        observedAttributes.forEach((attribute) => {
                            if (node.hasAttribute(attribute)) {
                                let value = node.getAttribute(attribute);
                                let rewritten = rewriteAttributeValue(attribute, value);
                                if (rewritten !== value) {
                                    node.setAttribute(attribute, rewritten);
                                }
                                if (attribute === "src" && node.tagName.toLowerCase() === "script") {
                                    node.removeAttribute("integrity");
                                }
                            }
                        });
                    }
                    if (node.tagName && node.tagName.toLowerCase() === "iframe" && !node._loadListenerAdded) {
                        node._loadListenerAdded = true;
                        node.addEventListener("load", () => {
                            if (node.contentDocument && !node.contentDocument._observerSet) {
                                node.contentDocument._observerSet = true;
                                traverseAndModifyNode(node.contentDocument);
                                if (node.contentDocument.documentElement) {
                                    let observer = new MutationObserver(
                                        createObserver(node.contentDocument.documentElement)
                                    );
                                    observer.observe(node.contentDocument.documentElement, observerOptions);
                                }
                            }
                        });
                    }
                    if (node.tagName && node.tagName.toLowerCase() === "iframe") {
                        const contentDocument = node.contentDocument;
                        if (contentDocument && !contentDocument._observerSet) {
                            contentDocument._observerSet = true;
                            traverseAndModifyNode(contentDocument);
                            if (contentDocument.documentElement) {
                                let observer = new MutationObserver(createObserver(contentDocument.documentElement));
                                observer.observe(contentDocument.documentElement, observerOptions);
                            }
                        }
                    }
                }
                window.traverseAndModifyNode = traverseAndModifyNode;
            })();
            (function () {
                console.log("[SiteProxy] Service Worker section starting");
                function postCurrentLocation() {
                    if (!proxy_real_protocol || window.self !== window.top) {
                        return;
                    }
                    if (window.proxy_worker_registration && window.proxy_worker_registration.active) {
                        window.proxy_worker_registration.active.postMessage({
                            type: "PROXY_CUR_LOCATION",
                            data: {
                                protocol: proxy_real_protocol,
                                host: proxy_real_host
                            }
                        });
                    }
                }
                if ("serviceWorker" in navigator) {
                    const serviceWorkerPrefix = config_token_prefix.endsWith("/")
                        ? config_token_prefix
                        : config_token_prefix + "/";
                    const serviceWorkerPath = serviceWorkerPrefix + "siteproxy_service_worker.js";
                    const serviceWorkerUrl = serviceWorkerPath + "?v=25";
                    navigator.serviceWorker
                        .getRegistrations()
                        .then(function (registrations) {
                            registrations.forEach(function (registration) {
                                let registrationScope = "";
                                try {
                                    registrationScope = new URL(registration.scope).pathname;
                                } catch (error) {
                                    return;
                                }
                                const isProxyWorker =
                                    registration.active &&
                                    registration.active.scriptURL.indexOf("siteproxy_service_worker.js") !== -1;
                                if (isProxyWorker && registrationScope !== serviceWorkerPrefix) {
                                    registration.unregister().catch(function (error) {
                                        console.warn("Failed to unregister stale proxy service worker:", error);
                                    });
                                }
                            });
                            return navigator.serviceWorker.register(serviceWorkerUrl, {
                                scope: serviceWorkerPrefix
                            });
                        })
                        .then(function (registration) {
                            window.proxy_worker_registration = registration;
                            if (registration.waiting) {
                                registration.waiting.postMessage({ type: "SKIP_WAITING" });
                            }
                            postCurrentLocation();
                        })
                        .catch(function (error) {
                            console.error("siteproxy_service_worker registration failed:", error);
                        });
                    navigator.serviceWorker.addEventListener("controllerchange", postCurrentLocation);
                }
            })();
            (function () {
                // Cookie jar shim (see src/jar/core.mjs). The Worker keeps every
                // upstream cookie as its own __pxj_* proxy cookie; document.cookie
                // shows the page only the script-visible cookies of its real URL.
                window.cookieInterceptionRan = true;
                const jarApi = window.__pxJar;
                const cookieDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
                if (!jarApi || !cookieDescriptor || !cookieDescriptor.get || !cookieDescriptor.set) {
                    return;
                }
                const proxySecure = config_proxy_url.startsWith("https:");
                function pageUrl() {
                    return window.urlMeta.unrewrite(window.location.href);
                }
                Object.defineProperty(document, "cookie", {
                    get: function () {
                        try {
                            return jarApi.get(cookieDescriptor.get.call(document), pageUrl());
                        } catch (error) {
                            return "";
                        }
                    },
                    set: function (value) {
                        try {
                            const raw = cookieDescriptor.get.call(document);
                            for (const line of jarApi.set(raw, String(value), pageUrl(), proxySecure)) {
                                cookieDescriptor.set.call(document, line);
                            }
                        } catch (error) {
                            console.warn("[fusionproxy] cookie setter error:", error);
                        }
                    },
                    configurable: true,
                    enumerable: cookieDescriptor.enumerable
                });
            })();
            (function () {
                function delay(milliseconds) {
                    return new Promise((resolve) => setTimeout(resolve, milliseconds));
                }
                window.delay = delay;
                window.addEventListener("load", () => {
                    const pathname = window.___location.pathname;
                    const search = window.___location.search;
                    const hash = window.___location.hash;
                    const href = window.___location.href;
                    if (
                        window.self === window.top &&
                        pathname === "/" &&
                        search === "" &&
                        hash === "" &&
                        !href.endsWith("/")
                    ) {
                        window.___location.href = href + "/";
                    }
                });
                document.addEventListener("DOMContentLoaded", () => {
                    traverseAndModifyNode(document.documentElement);
                });
                window.siteproxyAttributeChanged = window.debouncedAttributeChanged;
                window.removeProxyPrefix = (url) => window.urlMeta.unrewrite(url);
                window.siteproxyRegReplacement = (url) => window.urlMeta.rewrite(url);
            })();
        } catch (error) {
            console.error("siteproxy injection error", error, error && error.stack, "typeof:", typeof error);
        }
    }
}).call(typeof window !== "undefined" ? window : globalThis);
