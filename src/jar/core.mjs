/**
 * Cookie jar shared by the Worker and the injected page script.
 *
 * Every proxied site lives on the proxy's single origin, so the browser cannot
 * keep the sites' cookies apart by itself. Each upstream cookie is stored as one
 * proxy cookie named
 *
 *     __pxj_<kind>.<b64u(domain key)>.<b64u(path)>.<b64u(name)>[.<chunk>]
 *
 * where kind is "h" for an upstream HttpOnly cookie (the proxy cookie is HttpOnly
 * too) and "s" for a script-visible one. The value is base64url JSON:
 * [value, expiresMs, secure, hostOnly, sameSite]. One proxy cookie per upstream
 * cookie means parallel responses never overwrite each other's cookies.
 *
 * The Worker turns the matching records into the upstream Cookie header and each
 * upstream Set-Cookie into proxy Set-Cookie lines; the page script exposes the
 * "s" records through document.cookie. Both sides import this module, so the
 * name scheme and record format cannot drift apart.
 *
 * Adapted from Relay (AGPL-3.0) `_worker.js` v0.13.0.
 */

export const JAR_PREFIX = "__pxj_";
export const JAR_COOKIE_MAX = 3800; // one proxy cookie, name + value
export const JAR_SITE_MAX = 10000; // all cookies of one domain key together
export const JAR_MAX_CHUNKS = 5; // one large value may span this many proxy cookies
export const JAR_BUDGET = 14000; // all jar cookies; keeps Cookie under Cloudflare's 16 KB header limit
export const JAR_MAX_AGE_MS = 400 * 24 * 3600 * 1000;

// Multi-label public suffixes. There is no full public-suffix list in a Worker;
// these cover the common country registries and shared hosting suffixes, so a
// site can never set a cookie for "co.uk" or "github.io" itself.
const MULTI_LABEL_SUFFIXES = new Set(
    (
        "co.uk org.uk ac.uk gov.uk me.uk ltd.uk plc.uk net.uk sch.uk " +
        "com.au net.au org.au edu.au gov.au asn.au id.au co.jp or.jp ne.jp ac.jp go.jp ed.jp gr.jp " +
        "co.nz org.nz ac.nz govt.nz net.nz school.nz co.in net.in org.in gov.in ac.in edu.in nic.in res.in firm.in gen.in ind.in " +
        "co.kr or.kr ne.kr ac.kr go.kr re.kr pe.kr com.br net.br org.br gov.br edu.br " +
        "com.cn net.cn org.cn gov.cn edu.cn ac.cn com.mx org.mx gob.mx edu.mx net.mx " +
        "com.tr org.tr gov.tr edu.tr net.tr gen.tr web.tr biz.tr com.sg edu.sg gov.sg org.sg net.sg " +
        "com.hk org.hk gov.hk edu.hk net.hk com.tw org.tw edu.tw gov.tw net.tw com.ar org.ar gob.ar net.ar edu.ar " +
        "co.za org.za gov.za ac.za net.za web.za co.id or.id ac.id go.id web.id co.il org.il ac.il gov.il net.il muni.il " +
        "com.my org.my gov.my edu.my net.my com.ph org.ph gov.ph edu.ph net.ph com.vn org.vn gov.vn edu.vn net.vn " +
        "com.ua org.ua gov.ua edu.ua net.ua in.ua kiev.ua com.pl org.pl net.pl edu.pl gov.pl waw.pl " +
        "com.pt org.pt gov.pt edu.pt com.es org.es nom.es gob.es edu.es com.gr org.gr gov.gr edu.gr net.gr " +
        "co.at or.at gv.at ac.at co.hu org.hu co.th or.th ac.th go.th in.th net.th " +
        "com.co org.co net.co edu.co gov.co com.pe org.pe gob.pe edu.pe com.ve org.ve " +
        "com.uy com.ec com.gt com.pa com.do com.py com.bo com.ni com.sv com.hn co.cr co.ve " +
        "com.eg org.eg gov.eg edu.eg com.sa org.sa gov.sa edu.sa com.pk org.pk gov.pk edu.pk net.pk " +
        "com.bd org.bd gov.bd edu.bd net.bd com.ng org.ng gov.ng edu.ng com.gh " +
        "co.ke or.ke go.ke ac.ke co.tz co.ug co.zw co.zm co.bw com.np com.lk com.kh com.mm " +
        "com.kw com.qa com.lb com.jo com.om com.bh com.dz com.tn com.ma co.ma com.cy com.mt " +
        "github.io gitlab.io herokuapp.com vercel.app netlify.app pages.dev workers.dev web.app " +
        "firebaseapp.com appspot.com blogspot.com azurewebsites.net cloudfront.net glitch.me repl.co " +
        "replit.app replit.dev onrender.com fly.dev surge.sh neocities.org webflow.io railway.app " +
        "deno.dev ngrok.io ngrok-free.app trycloudflare.com duckdns.org ddns.net cloudapp.net " +
        "azureedge.net googleusercontent.com bubbleapps.io carrd.co notion.site codesandbox.io csb.app " +
        "stackblitz.io webcontainer.io wixsite.com"
    ).split(" ")
);

export function b64uEnc(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDec(text) {
    try {
        let t = String(text).replace(/-/g, "+").replace(/_/g, "/");
        while (t.length % 4) t += "=";
        const bin = atob(t);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder().decode(bytes);
    } catch {
        return null;
    }
}

export function parseCookieHeader(header) {
    const out = [];
    if (!header) return out;
    for (const part of String(header).split(";")) {
        const i = part.indexOf("=");
        if (i <= 0) continue;
        out.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
    }
    return out;
}

export function isPublicSuffix(domain) {
    return !domain.includes(".") || MULTI_LABEL_SUFFIXES.has(domain);
}

/** Approximate registrable domain ("site") used for SameSite decisions. */
export function siteOf(host) {
    host = String(host || "").toLowerCase();
    if (/^[\d.]+$/.test(host) || host.includes(":")) return host;
    const labels = host.split(".");
    if (labels.length <= 2) return host;
    const last2 = labels.slice(-2).join(".");
    return MULTI_LABEL_SUFFIXES.has(last2) ? labels.slice(-3).join(".") : last2;
}

function pathMatches(requestPath, cookiePath) {
    if (requestPath === cookiePath) return true;
    if (!requestPath.startsWith(cookiePath)) return false;
    return cookiePath.endsWith("/") || requestPath.charAt(cookiePath.length) === "/";
}

function domainMatches(host, key) {
    return host === key || host.endsWith("." + key);
}

export function jarCookieName(kind, key, path, name) {
    return JAR_PREFIX + kind + "." + b64uEnc(key) + "." + b64uEnc(path) + "." + b64uEnc(name);
}

export function isJarCookieName(name) {
    return String(name).startsWith(JAR_PREFIX);
}

export function parseJarName(rawName) {
    if (!rawName.startsWith(JAR_PREFIX)) return null;
    const parts = rawName.split(".");
    if (parts.length !== 4 && parts.length !== 5) return null;
    const kind = parts[0].slice(JAR_PREFIX.length);
    if (kind !== "h" && kind !== "s") return null;
    const key = b64uDec(parts[1]);
    const path = b64uDec(parts[2]);
    const name = b64uDec(parts[3]);
    if (!key || !path || !name) return null;
    let chunk = 0;
    if (parts.length === 5) {
        if (!/^\d{1,2}$/.test(parts[4])) return null;
        chunk = parseInt(parts[4], 10);
        if (chunk < 1) return null;
    }
    return { kind, key, path, name, chunk, base: parts.slice(0, 4).join(".") };
}

function decodeRecord(text) {
    const json = b64uDec(text);
    if (!json) return null;
    try {
        const v = JSON.parse(json);
        return Array.isArray(v) && typeof v[0] === "string" ? v : null;
    } catch {
        return null;
    }
}

/**
 * Parse the browser's Cookie header into jar records.
 * `forHost` skips decoding other domains' cookies (they still count toward the
 * size budget). `kinds` limits the result to "h", "s" or both.
 */
export function loadJar(cookieHeader, { forHost = "", kinds = "hs" } = {}) {
    const jar = { records: [], raw: new Map(), ops: [], touched: new Set() };
    const bases = new Map();
    for (const [rawName, value] of parseCookieHeader(cookieHeader)) {
        const meta = parseJarName(rawName);
        if (!meta) continue;
        jar.raw.set(rawName, { size: rawName.length + value.length + 3, key: meta.key });
        if (!kinds.includes(meta.kind)) continue;
        if (forHost && !domainMatches(forHost, meta.key)) continue;
        let entry = bases.get(meta.base);
        if (!entry) {
            entry = { meta: null, parts: [] };
            bases.set(meta.base, entry);
        }
        entry.parts[meta.chunk] = value;
        if (meta.chunk === 0) entry.meta = meta;
    }
    for (const [base, entry] of bases) {
        const meta = entry.meta;
        if (!meta) continue;
        let v = null;
        if (entry.parts.length > 1 && entry.parts.every((p) => typeof p === "string")) {
            v = decodeRecord(entry.parts.join(""));
        }
        if (!v) v = decodeRecord(entry.parts[0]);
        if (!v) continue;
        jar.records.push({
            kind: meta.kind,
            key: meta.key,
            path: meta.path,
            name: meta.name,
            value: v[0],
            exp: Number(v[1]) || 0,
            secure: v[2] ? 1 : 0,
            hostOnly: v[3] ? 1 : 0,
            sameSite: v[4] === 0 ? 0 : v[4] === 2 ? 2 : 1,
            rawName: base
        });
    }
    return jar;
}

/** Cookie header value for one request to `target` (a URL object). */
export function jarCookieHeader(jar, target, { crossSite = false, topLevelNav = false } = {}) {
    const host = target.hostname.toLowerCase();
    const path = target.pathname || "/";
    const https = target.protocol === "https:" || target.protocol === "wss:";
    const now = Date.now();
    const picked = [];
    for (const r of jar.records) {
        if (!domainMatches(host, r.key)) continue;
        if (r.key !== host && isPublicSuffix(r.key)) continue;
        if (r.exp && r.exp <= now) continue;
        if (r.hostOnly && host !== r.key) continue;
        if (r.secure && !https) continue;
        if (!pathMatches(path, r.path)) continue;
        if (crossSite) {
            // As a browser would: SameSite=None always, Lax only on top-level navigations.
            if (r.sameSite === 2) continue;
            if (r.sameSite === 1 && !topLevelNav) continue;
        }
        picked.push(r);
    }
    picked.sort((a, b) => b.path.length - a.path.length);
    return picked.map((r) => r.name + "=" + r.value).join("; ");
}

/** One Set-Cookie line to a normalized cookie, or null when a browser would reject it. */
export function parseSetCookie(line, target, now = Date.now()) {
    const parts = String(line).split(";");
    const first = parts.shift() || "";
    const eq = first.indexOf("=");
    if (eq <= 0) return null;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name) return null;
    let domain = "";
    let path = "";
    let maxAge = null;
    let expires = null;
    let secure = false;
    let httpOnly = false;
    let sameSite = 1;
    for (const p of parts) {
        const i = p.indexOf("=");
        const k = (i < 0 ? p : p.slice(0, i)).trim().toLowerCase();
        const v = i < 0 ? "" : p.slice(i + 1).trim();
        if (k === "domain") domain = v;
        else if (k === "path") path = v;
        else if (k === "max-age") {
            const n = parseInt(v, 10);
            if (!Number.isNaN(n)) maxAge = n;
        } else if (k === "expires") expires = v;
        else if (k === "secure") secure = true;
        else if (k === "httponly") httpOnly = true;
        else if (k === "samesite") {
            const sv = v.toLowerCase();
            sameSite = sv === "none" ? 0 : sv === "strict" ? 2 : 1;
        }
    }
    const host = target.hostname.toLowerCase();
    let key = host;
    let hostOnly = true;
    if (domain) {
        const d = domain.replace(/^\./, "").toLowerCase();
        if (!domainMatches(host, d)) return null;
        if (isPublicSuffix(d) && d !== host) return null;
        key = d;
        hostOnly = false;
    }
    if (!path || path.charAt(0) !== "/") {
        const pp = target.pathname || "/";
        const idx = pp.lastIndexOf("/");
        path = idx <= 0 ? "/" : pp.slice(0, idx);
    }
    const https = target.protocol === "https:" || target.protocol === "wss:";
    if (secure && !https) return null;
    if (name.startsWith("__Secure-") && !secure) return null;
    if (name.startsWith("__Host-") && !(secure && path === "/" && hostOnly)) return null;
    let del = false;
    let exp = 0;
    if (maxAge !== null) {
        if (maxAge <= 0) del = true;
        else exp = now + Math.min(maxAge * 1000, JAR_MAX_AGE_MS);
    } else if (expires) {
        const t = Date.parse(expires);
        if (!Number.isNaN(t)) {
            if (t <= now) del = true;
            else exp = Math.min(t, now + JAR_MAX_AGE_MS);
        }
    }
    return { name, value, path, key, hostOnly, secure, httpOnly, sameSite, exp, del };
}

function cookieAttrs(kind, exp, now, proxySecure) {
    let attrs = "; Path=/; SameSite=Lax" + (proxySecure ? "; Secure" : "") + (kind === "h" ? "; HttpOnly" : "");
    if (exp) attrs += "; Max-Age=" + Math.max(1, Math.floor((exp - now) / 1000));
    return attrs;
}

export function jarExpireLine(name, proxySecure) {
    return name + "=; Path=/; Max-Age=0; SameSite=Lax" + (proxySecure ? "; Secure" : "");
}

/** All proxy cookie names (base and chunks) of one upstream cookie. */
function family(jar, base) {
    const out = [];
    for (const n of jar.raw.keys()) {
        if (n === base || (n.startsWith(base + ".") && /^\d{1,2}$/.test(n.slice(base.length + 1)))) out.push(n);
    }
    return out;
}

/**
 * Record one normalized cookie (from parseSetCookie) in the jar, queuing the
 * proxy Set-Cookie lines in jar.ops. Returns false when it had to be dropped.
 */
export function storeCookie(jar, c, { proxySecure = true, now = Date.now() } = {}) {
    const kind = c.httpOnly ? "h" : "s";
    const nameK = jarCookieName(kind, c.key, c.path, c.name);
    const nameO = jarCookieName(kind === "h" ? "s" : "h", c.key, c.path, c.name);
    if (c.del) {
        // Expire both flavours: a concurrent response may have set the other one.
        for (const base of [nameK, nameO]) {
            const names = new Set([base, ...family(jar, base)]);
            for (const n of names) {
                jar.ops.push(jarExpireLine(n, proxySecure));
                jar.raw.delete(n);
            }
        }
        jar.touched.add(c.key);
        return true;
    }
    for (const n of family(jar, nameO)) {
        jar.ops.push(jarExpireLine(n, proxySecure));
        jar.raw.delete(n);
    }
    const full = b64uEnc(JSON.stringify([c.value, c.exp, c.secure ? 1 : 0, c.hostOnly ? 1 : 0, c.sameSite]));
    const room = JAR_COOKIE_MAX - nameK.length - 8;
    if (room < 200) return false;
    const pieces = [];
    for (let i = 0; i < full.length; i += room) pieces.push(full.slice(i, i + room));
    if (pieces.length > JAR_MAX_CHUNKS) return false;
    const names = pieces.map((_, i) => (i === 0 ? nameK : nameK + "." + i));
    let total = 0;
    names.forEach((n, i) => {
        total += n.length + pieces[i].length + 3;
    });
    const own = new Set(family(jar, nameK));
    let siteSize = 0;
    for (const [n, m] of jar.raw) if (m.key === c.key && !own.has(n)) siteSize += m.size;
    if (siteSize + total > JAR_SITE_MAX) return false;
    for (const n of own) {
        if (!names.includes(n)) {
            jar.ops.push(jarExpireLine(n, proxySecure));
            jar.raw.delete(n);
        }
    }
    const attrs = cookieAttrs(kind, c.exp, now, proxySecure);
    names.forEach((n, i) => {
        jar.ops.push(n + "=" + pieces[i] + attrs);
        jar.raw.set(n, { size: n.length + pieces[i].length + 3, key: c.key });
    });
    jar.touched.add(c.key);
    return true;
}

/** Store every upstream Set-Cookie line of one response. */
export function storeSetCookies(jar, target, lines, options = {}) {
    const now = Date.now();
    for (const line of lines) {
        const c = parseSetCookie(line, target, now);
        if (c) storeCookie(jar, c, { ...options, now });
    }
}

/** Expire every jar cookie whose domain key covers `host` (Clear-Site-Data: "cookies"). */
export function clearHost(jar, host, { proxySecure = true } = {}) {
    host = host.toLowerCase();
    for (const [n, m] of [...jar.raw]) {
        if (domainMatches(host, m.key) || domainMatches(m.key, host)) {
            jar.ops.push(jarExpireLine(n, proxySecure));
            jar.raw.delete(n);
        }
    }
}

/**
 * The proxy Set-Cookie lines for this request. Also keeps the total jar size
 * inside JAR_BUDGET by expiring the largest untouched domains, so a long
 * browsing history can never push the Cookie header past what Cloudflare
 * accepts (which would lock the visitor out of the proxy).
 */
export function jarSetCookieLines(jar, { proxySecure = true } = {}) {
    const out = jar.ops.slice();
    let total = 0;
    const byKey = new Map();
    for (const [n, m] of jar.raw) {
        total += m.size;
        if (jar.touched.has(m.key)) continue;
        const g = byKey.get(m.key) || { size: 0, names: [] };
        g.size += m.size;
        g.names.push(n);
        byKey.set(m.key, g);
    }
    if (total > JAR_BUDGET) {
        for (const g of [...byKey.values()].sort((a, b) => b.size - a.size)) {
            if (total <= JAR_BUDGET) break;
            for (const n of g.names) out.push(jarExpireLine(n, proxySecure));
            total -= g.size;
        }
    }
    return out;
}

/** Strip jar and proxy-internal cookies from a Cookie header (what a site may see of the browser's own jar). */
export function withoutProxyCookies(cookieHeader, isInternal) {
    return parseCookieHeader(cookieHeader)
        .filter(([name]) => !isJarCookieName(name) && !(isInternal && isInternal(name)))
        .map(([n, v]) => n + "=" + v)
        .join("; ");
}

// ---- page side -------------------------------------------------------------

/** document.cookie for a page whose real URL is `pageUrl`: only script-visible records. */
export function documentCookieGet(rawCookie, pageUrl) {
    const u = new URL(pageUrl);
    const jar = loadJar(rawCookie, { forHost: u.hostname.toLowerCase(), kinds: "s" });
    return jarCookieHeader(jar, u);
}

/**
 * document.cookie = str on a page whose real URL is `pageUrl`.
 * Returns the raw proxy cookie strings to assign through the native setter.
 */
export function documentCookieSet(rawCookie, str, pageUrl, proxySecure) {
    const u = new URL(pageUrl);
    const c = parseSetCookie(str, u);
    if (!c) return [];
    c.httpOnly = false; // a script cannot create an HttpOnly cookie
    const jar = loadJar(rawCookie, {});
    // ...nor overwrite or delete one.
    if (jar.raw.has(jarCookieName("h", c.key, c.path, c.name))) return [];
    storeCookie(jar, c, { proxySecure });
    return jar.ops;
}
