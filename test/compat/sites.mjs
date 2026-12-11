// Compatibility regression cases. Each case loads a page through a proxy and
// evaluates `check` in the page; a truthy result counts as a pass.
//
// `act` (optional) runs after the page has loaded, for click / submit flows.
// The check is polled until it passes or times out (10 s, or 30 s when `slow`).

const text = (s) => `!!document.body && document.body.innerText.includes(${JSON.stringify(s)})`;
const count = (sel, min = 1) => `document.querySelectorAll(${JSON.stringify(sel)}).length >= ${min}`;
const clickLink = (re) => async (p) => {
    await p.getByRole("link", { name: re }).first().click({ timeout: 15000 });
};

export const SITES = [
    // Plain pages and search
    { name: "example", url: "https://example.com/", check: `document.title === "Example Domain" && document.body.innerText.includes("documentation examples")` },
    { name: "wikipedia", url: "https://en.wikipedia.org/wiki/Cloudflare", check: `(document.querySelector('#mw-content-text')?.innerText.length || 0) > 20000` },
    { name: "wiki-click", url: "https://en.wikipedia.org/wiki/Cloudflare", act: clickLink(/^content delivery network$/i), check: `location.href.includes('Content_delivery_network')` },
    { name: "mdn", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript", check: `(document.querySelector('main')?.innerText.length || 0) > 2000` },
    { name: "bing", url: "https://www.bing.com/search?q=cloudflare+workers", check: count("#b_results h2 a", 3) },
    { name: "duckduckgo", url: "https://duckduckgo.com/?q=cloudflare+workers", check: count("[data-testid=result-title-a]", 3) },
    { name: "ddg-html", url: "https://html.duckduckgo.com/html/?q=cloudflare+workers", check: count("a.result__a", 3) },
    {
        name: "ddg-search-box",
        url: "https://duckduckgo.com/",
        act: async (p) => {
            const q = p.locator("input[name=q], textarea[name=q]").first();
            await q.fill("hono framework", { timeout: 15000 });
            await q.press("Enter");
        },
        check: count("[data-testid=result-title-a]", 3)
    },
    {
        name: "ddg-result-click",
        url: "https://duckduckgo.com/?q=hono+framework",
        act: async (p) => { await p.locator("[data-testid=result-title-a]").first().click({ timeout: 15000 }); },
        check: `document.title.includes('Hono') && !document.title.includes('404')`
    },
    // Client-routed apps (the cases that needed Relay's manual real-path mode)
    { name: "github-repo", url: "https://github.com/cloudflare/workerd", check: `(document.querySelector('article.markdown-body')?.innerText.length || 0) > 1000` },
    { name: "github-search", url: "https://github.com/search?q=workerd&type=repositories", check: count("[data-testid=results-list] h3, .search-title", 3) },
    { name: "github-issues-click", url: "https://github.com/cloudflare/workerd", act: clickLink(/^Issues/), check: `location.href.includes('/issues') && document.title.includes('Issues')` },
    { name: "react-dev", url: "https://react.dev/learn", check: `(document.querySelector('article, main')?.innerText.length || 0) > 5000` },
    { name: "react-nav", url: "https://react.dev/learn", act: clickLink(/^Thinking in React$/), check: `document.querySelector('h1')?.innerText === 'Thinking in React'` },
    { name: "hono-dev", url: "https://hono.dev/", check: `document.title.includes('Hono') && !document.title.includes('404')` },
    { name: "bbc", url: "https://www.bbc.com/news", check: count("h2", 20) },
    { name: "x-profile", url: "https://x.com/elonmusk", check: text("@elonmusk"), slow: true },
    { name: "gemini", url: "https://gemini.google.com/app", check: `!!document.querySelector('rich-textarea')`, slow: true },
    { name: "medium", url: "https://medium.com/tag/javascript", check: `document.title.includes('JavaScript') && !document.title.includes('Error')` },
    { name: "perplexity", url: "https://www.perplexity.ai/", check: `!!document.querySelector('textarea, [contenteditable=true]')`, slow: true },
    { name: "google-translate", url: "https://translate.google.com/?sl=en&tl=zh-CN&text=hello&op=translate", check: text("你好"), slow: true },
    { name: "youtube", url: "https://www.youtube.com/results?search_query=cloudflare", check: count("ytd-video-renderer", 3), slow: true },
    { name: "reddit", url: "https://www.reddit.com/r/programming/", check: count("shreddit-post, article", 5) },
    { name: "huggingface", url: "https://huggingface.co/models", check: count("article", 10) },
    { name: "notion", url: "https://www.notion.so/", check: `document.body.innerText.length > 500` },
    { name: "npm", url: "https://www.npmjs.com/package/hono", check: text("Weekly Downloads") },
    { name: "claude-login", url: "https://claude.ai/", check: `/Claude/.test(document.title) && document.body.innerText.length > 300` },
    { name: "twitch", url: "https://www.twitch.tv/directory", check: `document.title.startsWith('All Categories')`, slow: true },
    // Chinese sites, including legacy charsets
    { name: "csdn", url: "https://blog.csdn.net/", check: `document.body.innerText.length > 1000` },
    { name: "douban", url: "https://movie.douban.com/", check: `document.body.innerText.length > 1000` },
    { name: "sina", url: "https://www.sina.com.cn/", check: text("新浪") },
    { name: "gbk-newsmth", url: "https://www.newsmth.net/", check: text("水木") },
    { name: "gbk-zol", url: "https://www.zol.com.cn/", check: `document.title.includes('中关村在线')` },
    // Protocol plumbing
    { name: "httpbin-post", url: "https://httpbin.org/forms/post", act: async (p) => { await p.fill("input[name=custname]", "fp"); await p.click("button"); }, check: text('"custname": "fp"') },
    { name: "httpbin-redirect", url: "https://httpbin.org/redirect/3", check: `location.href.includes('/get') && document.body.innerText.includes('"url"')` },
    {
        name: "httpbin-cookie",
        url: "https://httpbin.org/cookies/set?k=v&long=1",
        act: async (p, wrap) => { await p.goto(wrap("https://httpbin.org/cookies"), { waitUntil: "load" }); },
        check: text('"k": "v"')
    },
    {
        name: "ws-echo",
        url: "https://echo.websocket.org/.ws",
        act: async (p) => {
            await p.waitForTimeout(2000);
            await p.fill("#content, input[type=text], textarea", "ping-fp-123").catch(() => {});
            await p.click('#send, button:has-text("Send")').catch(() => {});
            await p.waitForTimeout(2000);
        },
        check: `document.body.innerText.split('ping-fp-123').length - 1 >= 2`
    },
    // Workers / MTProto over WebSocket inside a Worker
    // The QR code appears only after the MTProto handshake succeeds (15-20 s).
    { name: "telegram-k", url: "https://web.telegram.org/k/", check: `!!document.querySelector("canvas[class*=qrCanvas]")`, slow: true, timeout: 50000 },
    { name: "telegram-a", url: "https://web.telegram.org/a/", check: `[...document.querySelectorAll(".qr-container svg")].some((e) => e.getBoundingClientRect().width > 150)`, slow: true }
];
