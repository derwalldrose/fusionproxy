/*
 * FusionProxy Worker runtime.
 *
 * Prepended by the proxy to every script fetched as a dedicated or shared
 * Worker (Sec-Fetch-Dest: worker / sharedworker), and loaded first by the
 * wrapper the page script builds around blob: Workers. The page script's
 * network patches do not reach a Worker's global scope, so without this a
 * Worker's fetch / XHR / WebSocket / EventSource / importScripts calls went
 * straight to the real site (Telegram Web A opens its MTProto WebSocket from a
 * Worker).
 *
 * Placeholders filled in by the Worker: __FP_TOKEN__ (token prefix, with
 * slashes) and __FP_BASE__ (the real URL for blob: Workers, else "").
 * Must stay valid in strict mode: it also runs at the top of module Workers.
 */
(function () {
    "use strict";
    if (typeof self === "undefined" || self.__fpWorkerRuntime) {
        return;
    }
    self.__fpWorkerRuntime = true;
    var TOKEN = "__FP_TOKEN__";
    var FIXED_BASE = "__FP_BASE__";
    var ORIGIN = self.location.origin;
    var PREFIX = ORIGIN + TOKEN;

    // Real URL of this Worker's script, recovered from its proxy URL.
    function realBase() {
        if (FIXED_BASE) return FIXED_BASE;
        var href = String(self.location.href);
        if (href.indexOf(PREFIX) !== 0) return href;
        var m = /^(https?)\/([^\/?#]+)(.*)$/.exec(href.slice(PREFIX.length));
        return m ? m[1] + "://" + m[2] + (m[3] || "/") : href;
    }

    function wrap(abs) {
        return PREFIX + abs.protocol.slice(0, -1) + "/" + abs.host + abs.pathname + abs.search + abs.hash;
    }

    function toProxy(input) {
        var raw = String(input);
        if (/^(data|blob|about|javascript):/i.test(raw)) return raw;
        if (raw.indexOf(PREFIX) === 0) return raw;
        var abs;
        try {
            abs = new URL(raw, realBase());
        } catch (e) {
            return raw;
        }
        // An absolute proxy-origin URL outside the token prefix: the path
        // belongs to the real site (a root-relative URL resolved too early).
        if (abs.origin === ORIGIN) {
            if (abs.pathname.indexOf(TOKEN) === 0) return abs.href;
            try {
                abs = new URL(abs.pathname + abs.search + abs.hash, realBase());
            } catch (e) {
                return raw;
            }
        }
        if (abs.protocol !== "http:" && abs.protocol !== "https:") return raw;
        return wrap(abs);
    }

    function toProxyWebSocket(input) {
        var raw = String(input);
        var proxyWs = ORIGIN.replace(/^http/, "ws");
        if (raw.indexOf(proxyWs + TOKEN) === 0) return raw;
        var abs;
        try {
            abs = new URL(raw, realBase().replace(/^http/, "ws"));
        } catch (e) {
            return raw;
        }
        if (abs.protocol === "http:" || abs.protocol === "https:") {
            abs.protocol = abs.protocol === "https:" ? "wss:" : "ws:";
        }
        if (abs.protocol !== "ws:" && abs.protocol !== "wss:") return raw;
        var target = new URL(
            TOKEN + (abs.protocol === "wss:" ? "https" : "http") + "/" + abs.host + abs.pathname + abs.search,
            proxyWs
        );
        target.searchParams.set("__siteproxy_ws", "1");
        try {
            target.searchParams.set("__siteproxy_page_origin", new URL(realBase()).origin);
        } catch (e) {}
        return target.href;
    }

    try {
        var origFetch = self.fetch;
        if (typeof origFetch === "function") {
            var copyRequest = function (url, template, body) {
                var options = {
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
                if (body !== undefined) options.body = body;
                return new Request(url, options);
            };
            self.fetch = function (input, init) {
                var self_ = this;
                try {
                    if (typeof Request !== "undefined" && input instanceof Request) {
                        var next = toProxy(input.url);
                        if (next !== input.url) {
                            // Buffer the body: re-creating a Request from itself would
                            // turn it into a streaming upload.
                            if (!/^(GET|HEAD)$/i.test(input.method) && input.body && !(init && "body" in init)) {
                                var template = input;
                                return template.clone().arrayBuffer().then(function (buf) {
                                    return origFetch.call(self_, copyRequest(next, template, buf), init);
                                });
                            }
                            input = copyRequest(next, input, undefined);
                        }
                    } else if (input !== undefined && input !== null) {
                        input = toProxy(input);
                    }
                } catch (e) {}
                return origFetch.call(this, input, init);
            };
        }
    } catch (e) {}

    try {
        if (typeof XMLHttpRequest !== "undefined") {
            var origOpen = XMLHttpRequest.prototype.open;
            XMLHttpRequest.prototype.open = function (method, url) {
                var args = Array.prototype.slice.call(arguments);
                try {
                    args[1] = toProxy(url);
                } catch (e) {}
                return origOpen.apply(this, args);
            };
        }
    } catch (e) {}

    function patchConstructor(name, rewrite) {
        try {
            var Orig = self[name];
            if (typeof Orig !== "function") return;
            var Patched = new Proxy(Orig, {
                construct: function (target, args, newTarget) {
                    try {
                        if (args.length) args[0] = rewrite(args[0]);
                    } catch (e) {}
                    return Reflect.construct(target, args, newTarget === Patched ? target : newTarget);
                }
            });
            self[name] = Patched;
        } catch (e) {}
    }
    patchConstructor("WebSocket", toProxyWebSocket);
    patchConstructor("EventSource", toProxy);
    // Nested workers: Chromium allows `new Worker` inside dedicated workers.
    patchConstructor("Worker", toProxy);

    try {
        if (typeof self.importScripts === "function") {
            var origImport = self.importScripts;
            self.importScripts = function () {
                var urls = Array.prototype.slice.call(arguments).map(function (u) {
                    try {
                        return toProxy(u);
                    } catch (e) {
                        return u;
                    }
                });
                return origImport.apply(self, urls);
            };
        }
    } catch (e) {}

    try {
        if (self.navigator && typeof self.navigator.sendBeacon === "function") {
            var origBeacon = self.navigator.sendBeacon;
            self.navigator.sendBeacon = function (url, data) {
                return origBeacon.call(self.navigator, toProxy(url), data);
            };
        }
    } catch (e) {}

    self.__fpToProxy = toProxy;
})();
