// Debug probe: load one page through the local proxy and log failures, console errors and leaks.
//   node probe.mjs <target-url> [waitSeconds]
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const target = process.argv[2];
const wait = Number(process.argv[3] || 15) * 1000;
const origin = process.env.FP_ORIGIN || "http://127.0.0.1:8787";
const token = process.env.FP_TOKEN || "/your-token/";
const u = new URL(target);
const url = origin + token + u.protocol.slice(0, -1) + "/" + u.host + u.pathname + u.search + u.hash;

const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox", `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${new URL(origin).hostname}`]
});
const ctx = await browser.newContext({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    locale: "en-US"
});
const page = await ctx.newPage();
const t0 = Date.now();
const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5);
ctx.on("requestfailed", (r) => console.log(ts(), "FAIL", r.failure()?.errorText, r.method(), r.url().slice(0, 160)));
ctx.on("response", (r) => { if (r.status() >= 400) console.log(ts(), "HTTP", r.status(), r.request().method(), r.url().slice(0, 160)); });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(ts(), "CONSOLE", m.type(), m.text().slice(0, 240)); });
page.on("pageerror", (e) => console.log(ts(), "PAGEERROR", String(e.stack || e).slice(0, 400)));
page.on("framenavigated", (f) => { if (f === page.mainFrame()) console.log(ts(), "NAV", f.url().slice(0, 160)); });
await page.goto(url, { waitUntil: "load", timeout: 45000 }).catch((e) => console.log("GOTO", e.message.split("\n")[0]));
await page.waitForTimeout(wait);
if (process.env.EVAL) console.log("EVAL", await page.evaluate(process.env.EVAL).catch((e) => e.message));
await page.screenshot({ path: "/tmp/probe.png" });
await browser.close();
