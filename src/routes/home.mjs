/**
 * Built-in homepage route.
 *
 * Serves the token root (with or without a trailing slash): the SiteProxy
 * homepage with an address box and groups of sample sites. The groups come from
 * the HOME_SITES variable (JSON) or DEFAULT_HOME_SITES, and their links are
 * rendered server-side as proxy URLs, so they work without JavaScript.
 *
 * HOME_SITES format:
 *   [{"group": "搜索引擎", "sites": [{"name": "DuckDuckGo", "url": "https://duckduckgo.com"}]}]
 */
import { getConfig } from "../config.mjs";
import { homePageHtml } from "../embedded/index.mjs";
import { gatePaths } from "../security/gate.mjs";
import { directSitesFor, isDirectHost } from "./direct.mjs";

// Sites that passed the browser compatibility regression (test/compat) through
// a Cloudflare Workers deployment. Google Search and ChatGPT are left out: they
// refuse Cloudflare's egress addresses.
export const DEFAULT_HOME_SITES = [
    {
        group: "搜索引擎",
        sites: [
            { name: "DuckDuckGo", url: "https://duckduckgo.com/" },
            { name: "Bing", url: "https://www.bing.com/" },
            { name: "Brave Search", url: "https://search.brave.com/" },
            { name: "Yahoo", url: "https://search.yahoo.com/" }
        ]
    },
    {
        group: "常用网站",
        sites: [
            { name: "GitHub", url: "https://github.com/" },
            { name: "Wikipedia", url: "https://zh.wikipedia.org/" },
            { name: "YouTube", url: "https://www.youtube.com/" },
            { name: "Reddit", url: "https://www.reddit.com/" },
            { name: "X", url: "https://x.com/" },
            { name: "Hugging Face", url: "https://huggingface.co/" },
            { name: "Duck.ai", url: "https://duck.ai/" }
        ]
    }
];

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Proxy path for a target URL, or null when it is not http(s). */
export function proxyPathFor(targetUrl, tokenPrefix) {
    let u;
    try {
        u = new URL(targetUrl);
    } catch {
        return null;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const root = tokenPrefix.endsWith("/") ? tokenPrefix : tokenPrefix + "/";
    return root + u.protocol.slice(0, -1) + "/" + u.host + u.pathname + u.search + u.hash;
}

/** Parse and validate HOME_SITES; falls back to the defaults when it is absent or malformed. */
export function parseHomeSites(raw) {
    if (!raw) return DEFAULT_HOME_SITES;
    let value = raw;
    if (typeof raw === "string") {
        try {
            value = JSON.parse(raw);
        } catch (error) {
            console.warn("HOME_SITES is not valid JSON; using the default sites:", error.message);
            return DEFAULT_HOME_SITES;
        }
    }
    if (!Array.isArray(value)) return DEFAULT_HOME_SITES;
    const groups = [];
    for (const group of value) {
        if (!group || typeof group !== "object" || !Array.isArray(group.sites)) continue;
        const sites = group.sites
            .filter((s) => s && typeof s.name === "string" && typeof s.url === "string" && /^https?:\/\//i.test(s.url))
            .map((s) => ({ name: s.name.slice(0, 60), url: s.url }));
        if (sites.length) groups.push({ group: String(group.group || "").slice(0, 60), sites });
    }
    return groups.length ? groups : DEFAULT_HOME_SITES;
}

export function renderHomePage(config = getConfig(), directSites = directSitesFor("", config)) {
    const groups = parseHomeSites(config.home_sites);
    const sitesHtml = groups
        .map((g) => {
            const tiles = g.sites
                .map((s) => {
                    const proxied = proxyPathFor(s.url, config.token_prefix);
                    if (!proxied) return "";
                    // Direct sites open without the proxy (see direct.mjs).
                    const direct = isDirectHost(new URL(s.url).host, directSites);
                    const href = direct ? new URL(s.url).href : proxied;
                    // Favicon through the proxy itself (DuckDuckGo's icon service), so
                    // the page makes no direct third-party request; the letter shows
                    // when the icon fails.
                    const host = new URL(s.url).hostname;
                    const icon = proxyPathFor(`https://icons.duckduckgo.com/ip3/${host}.ico`, config.token_prefix);
                    const letter = escapeHtml(Array.from(s.name.trim())[0] || "?");
                    return (
                        `            <a class="tile" href="${escapeHtml(href)}" title="${escapeHtml(s.name)}${direct ? "（直连）" : ""}"` +
                        (direct ? ` target="_blank" rel="noopener">` : ">") +
                        `<i>${letter}<img src="${escapeHtml(icon)}" alt="" loading="lazy" onerror="this.remove()"></i>` +
                        `<b>${escapeHtml(s.name)}</b></a>`
                    );
                })
                .join("\n");
            const heading = g.group ? `        <h3>${escapeHtml(g.group)}</h3>\n` : "";
            return `        <section class="group">\n${heading}        <div class="tiles">\n${tiles}\n        </div>\n        </section>`;
        })
        .join("\n");
    const topLinks = config.password
        ? `        <a href="${escapeHtml(gatePaths(config.token_prefix).logout)}">退出登录</a>`
        : "";
    const toJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
    return homePageHtml
        .replace("{{SITES}}", sitesHtml)
        .replace("{{TOPLINKS}}", topLinks)
        .replace("{{DIRECT_SITES}}", toJson(directSites))
        .replace("{{DEFAULT_DIRECT_SITES}}", toJson(directSitesFor("", config)));
}

export const serveHomePage = async (context, next) => {
    const config = getConfig();
    let requestUrl = new URL(context.req.url);
    if (context.req.extractedUrl) {
        requestUrl = new URL(context.req.extractedUrl);
    }

    const tokenPrefix = config.token_prefix.endsWith("/") ? config.token_prefix : config.token_prefix + "/";
    const isHomeRequest = requestUrl.pathname === tokenPrefix || requestUrl.pathname === tokenPrefix.slice(0, -1);
    const isReadMethod = context.req.method === "GET" || context.req.method === "HEAD";

    if (isHomeRequest && isReadMethod) {
        return context.html(renderHomePage(config, directSitesFor(context.req.header("cookie"), config)));
    }
    return next();
};
