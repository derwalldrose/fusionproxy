/**
 * Optional password gate.
 *
 * token_prefix stays the first lock: without it every request is a 404 or a
 * fallback that needs a proxied Referer. With a PASSWORD secret set, every
 * request (pages, subresources, WebSockets, the client scripts) also needs a
 * session cookie, obtained at {token_prefix}__px/login.
 *
 * The cookie holds SHA-256("fusionproxy\0" + password), never the password, so
 * changing the secret signs everyone out. It is HttpOnly, SameSite=Lax and
 * Path=/ so requests that escaped the token prefix (and are recovered from the
 * Referer) still carry it. Based on Relay's gate (AGPL-3.0).
 */

const AUTH_COOKIE = "__px_auth";
const SESSION_SECONDS = 30 * 24 * 3600;
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;
// Per Worker isolate: a speed bump against guessing, not a global counter.
const failures = new Map();

export function gatePaths(tokenPrefix) {
    const base = (tokenPrefix.endsWith("/") ? tokenPrefix : tokenPrefix + "/") + "__px/";
    return { login: base + "login", logout: base + "logout" };
}

let hashCache = { password: null, hash: "" };
async function passwordHash(password) {
    if (hashCache.password === password) return hashCache.hash;
    const bytes = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fusionproxy\0" + password))
    );
    const hash = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    hashCache = { password, hash };
    return hash;
}

function timingSafeEqual(a, b) {
    a = String(a);
    b = String(b);
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diff === 0;
}

function readCookie(request, name) {
    for (const part of (request.headers.get("cookie") || "").split(";")) {
        const i = part.indexOf("=");
        if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return "";
}

function clientIp(request) {
    return request.headers.get("cf-connecting-ip") || "local";
}

function isLocked(ip) {
    const entry = failures.get(ip);
    if (!entry) return false;
    if (entry.until && entry.until > Date.now()) return true;
    if (entry.until) failures.delete(ip);
    return false;
}

function recordFailure(ip) {
    const entry = failures.get(ip) || { count: 0, until: 0 };
    entry.count++;
    if (entry.count >= MAX_FAILS) {
        entry.count = 0;
        entry.until = Date.now() + LOCK_MS;
    }
    failures.set(ip, entry);
    if (failures.size > 5000) failures.clear();
}

/** A same-origin path to return to after login; anything else falls back to the token root. */
export function safeRedirect(value, tokenPrefix) {
    const v = String(value || "");
    if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || /[\x00-\x1f]/.test(v)) {
        return tokenPrefix;
    }
    return v;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const OWN_HEADERS = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "frame-ancestors 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store"
};

function loginPage(action, redirectTo, message, status = 200) {
    const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>登录</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,sans-serif;background:#f5f5f5;color:#222}
@media (prefers-color-scheme:dark){body{background:#121212;color:#eee}form{background:#1e1e1e!important}input{background:#2a2a2a;color:#eee;border-color:#444!important}}
form{background:#fff;padding:32px;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08);width:min(320px,86vw)}
h1{font-size:20px;margin:0 0 16px}
input{box-sizing:border-box;width:100%;font-size:16px;padding:10px 12px;border:1px solid #ccc;border-radius:8px}
button{margin-top:12px;width:100%;font-size:16px;padding:10px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer}
p{margin:12px 0 0;color:#dc2626;font-size:14px}
</style></head><body>
<form method="POST" action="${escapeHtml(action)}">
<h1>访问密码</h1>
<input type="hidden" name="redirect" value="${escapeHtml(redirectTo)}">
<input type="password" name="password" placeholder="密码" autofocus autocomplete="current-password" required>
<button type="submit">进入</button>
${message ? `<p>${escapeHtml(message)}</p>` : ""}
</form></body></html>`;
    return new Response(html, { status, headers: OWN_HEADERS });
}

function wantsHtml(request) {
    const dest = request.headers.get("sec-fetch-dest");
    if (dest) return dest === "document" || dest === "iframe" || dest === "frame";
    return (request.headers.get("accept") || "").includes("text/html");
}

/**
 * Returns a Response when the gate handles the request (login/logout pages,
 * or a refusal), or null when the request may proceed.
 */
export async function passwordGate(request, { password, tokenPrefix, proxyUrl }) {
    if (!password) return null;
    const url = new URL(request.url);
    const paths = gatePaths(tokenPrefix);
    const secure = url.protocol === "https:" ? "; Secure" : "";
    const expected = await passwordHash(password);

    if (url.pathname === paths.logout) {
        return new Response(null, {
            status: 302,
            headers: {
                Location: paths.login,
                "Set-Cookie": `${AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
                "Cache-Control": "no-store"
            }
        });
    }

    if (url.pathname === paths.login) {
        if (request.method === "POST") {
            // A login form posted from another site is refused (login CSRF).
            const origin = request.headers.get("origin");
            if (origin && origin !== "null" && origin !== new URL(proxyUrl).origin) {
                return new Response("Forbidden", { status: 403 });
            }
            const ip = clientIp(request);
            const form = await request.formData().catch(() => null);
            const redirectTo = safeRedirect(form?.get("redirect"), tokenPrefix);
            if (isLocked(ip)) return loginPage(paths.login, redirectTo, "尝试次数过多，请 15 分钟后再试", 429);
            const given = await passwordHash(String(form?.get("password") || ""));
            if (!timingSafeEqual(given, expected)) {
                recordFailure(ip);
                return loginPage(paths.login, redirectTo, "密码错误", 401);
            }
            failures.delete(ip);
            return new Response(null, {
                status: 303,
                headers: {
                    Location: redirectTo,
                    "Set-Cookie": `${AUTH_COOKIE}=${expected}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; SameSite=Lax${secure}`,
                    "Cache-Control": "no-store"
                }
            });
        }
        return loginPage(paths.login, safeRedirect(url.searchParams.get("redirect"), tokenPrefix), "");
    }

    if (timingSafeEqual(readCookie(request, AUTH_COOKIE), expected)) return null;

    if (request.method === "GET" && wantsHtml(request) && request.headers.get("upgrade") === null) {
        const back = url.pathname + url.search;
        return new Response(null, {
            status: 302,
            headers: { Location: paths.login + "?redirect=" + encodeURIComponent(back), "Cache-Control": "no-store" }
        });
    }
    return new Response("Authentication required", {
        status: 401,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
    });
}
