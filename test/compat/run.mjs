// Browser compatibility regression.
//
//   node test/compat/run.mjs                 # all targets, all sites
//   TARGETS=fp SITES=telegram node test/compat/run.mjs
//
// Targets:
//   fp         this repo under `npm run dev` (FP_ORIGIN, FP_TOKEN)
//   relay      a deployed Relay (RELAY_ORIGIN, RELAY_PASSWORD)
//   siteproxy  a deployed SiteProxy (SP_ORIGIN, SP_TOKEN)
//   direct     no proxy, for reference
//
// Every proxy target runs in a browser that can resolve only the proxy's own
// hostname. A request that escapes the proxy fails with ERR_NAME_NOT_RESOLVED
// and is counted as a leak, so "works" means "works through the proxy".
//
// Requires playwright-core and a Chromium build: PLAYWRIGHT_CORE and
// CHROMIUM_PATH override the defaults.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { SITES } from "./sites.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const OUT = process.env.OUT || path.resolve("test/compat/out");
const PARALLEL = Number(process.env.PARALLEL || 4);

const env = (name, fallback) => process.env[name] || fallback;
const slashed = (token) => (token.endsWith("/") ? token : token + "/");
const tokenWrap = (origin, token) => (url) => {
    const u = new URL(url);
    return origin + slashed(token) + u.protocol.slice(0, -1) + "/" + u.host + u.pathname + u.search + u.hash;
};

const TARGETS = {
    fp: {
        origin: env("FP_ORIGIN", "http://127.0.0.1:8787"),
        get wrap() { return tokenWrap(this.origin, env("FP_TOKEN", "/your-token/")); },
        login: process.env.FP_PASSWORD ? "fp" : null
    },
    relay: {
        origin: env("RELAY_ORIGIN", "https://relay.example.com"),
        get wrap() { return (url) => this.origin + "/" + url; },
        login: "relay"
    },
    siteproxy: {
        origin: env("SP_ORIGIN", "https://siteproxy.example.com"),
        get wrap() { return tokenWrap(this.origin, env("SP_TOKEN", "/your-token/")); }
    },
    direct: { origin: null, wrap: (url) => url }
};

async function login(browser, name, target) {
    const ctx = await browser.newContext({ userAgent: UA });
    const page = await ctx.newPage();
    if (target.login === "relay") {
        await page.goto(target.origin + "/login");
        await page.fill("input[name=password]", env("RELAY_PASSWORD", ""));
        await page.press("input[name=password]", "Enter");
        await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000, waitUntil: "commit" });
    } else if (target.login === "fp") {
        await page.goto(target.wrap("https://example.com/"));
        await page.fill("input[name=password]", process.env.FP_PASSWORD);
        await page.press("input[name=password]", "Enter");
        await page.waitForURL((u) => !u.pathname.includes("__px/login"), { timeout: 30000, waitUntil: "commit" });
    }
    const state = await ctx.storageState();
    await ctx.close();
    return state;
}

async function runCase(browser, targetName, target, state, site) {
    const ctx = await browser.newContext({
        userAgent: UA,
        viewport: { width: 1280, height: 900 },
        locale: "en-US",
        storageState: state
    });
    const page = await ctx.newPage();
    const proxyHost = target.origin ? new URL(target.origin).host : null;
    const leaks = new Set();
    const failures = [];
    page.on("requestfailed", (r) => {
        const err = r.failure()?.errorText || "";
        let host = "";
        try { host = new URL(r.url()).host; } catch {}
        if (proxyHost && host && host !== proxyHost && /^(https?|wss?):/.test(r.url())) leaks.add(host);
        else if (!/ERR_ABORTED/.test(err)) failures.push(err + " " + r.url().slice(0, 120));
    });
    page.on("websocket", (ws) => {
        try {
            const host = new URL(ws.url()).host;
            if (proxyHost && host !== proxyHost) leaks.add("ws:" + host);
        } catch {}
    });
    page.on("response", (r) => { if (r.status() >= 500) failures.push(r.status() + " " + r.url().slice(0, 120)); });
    const result = { target: targetName, site: site.name };
    const t0 = Date.now();
    try {
        const resp = await page.goto(target.wrap(site.url), { timeout: 45000, waitUntil: "commit" });
        result.status = resp?.status();
        await page.waitForLoadState("load", { timeout: 30000 }).catch(() => {});
        result.loadMs = Date.now() - t0;
        if (site.act) {
            await page.waitForTimeout(3000);
            await site.act(page, target.wrap);
            await page.waitForLoadState("load", { timeout: 20000 }).catch(() => {});
        }
        result.pass = await pollCheck(page, site.check, site.timeout || (site.slow ? 30000 : 10000));
        result.title = (await page.title()).slice(0, 60);
    } catch (error) {
        result.pass = false;
        result.error = error.message.split("\n")[0].slice(0, 140);
    }
    result.url = page.url().slice(0, 140);
    result.onProxy = target.origin ? page.url().startsWith(target.origin) : true;
    result.leaks = [...leaks].slice(0, 8);
    result.failures = failures.slice(0, 6);
    fs.mkdirSync(path.join(OUT, "shots"), { recursive: true });
    await page.screenshot({ path: path.join(OUT, "shots", `${site.name}.${targetName}.png`), timeout: 10000 }).catch(() => {});
    await ctx.close();
    return result;
}

// Evaluate `expression` once a second until it is truthy or `timeoutMs` passes.
// A navigation in the middle of an evaluation is retried, not a failure.
async function pollCheck(page, expression, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        try {
            if (await page.evaluate(expression)) return true;
        } catch (error) {
            if (!/Execution context was destroyed|navigation|Target closed/.test(error.message)) throw error;
        }
        if (Date.now() > deadline) return false;
        await page.waitForTimeout(1000);
    }
}

const wantedTargets = env("TARGETS", "fp,relay,siteproxy,direct").split(",").filter((t) => TARGETS[t]);
const siteFilter = process.env.SITES ? new RegExp(process.env.SITES) : null;
const sites = SITES.filter((s) => !siteFilter || siteFilter.test(s.name));
const executablePath = process.env.CHROMIUM_PATH || undefined;
const results = [];

for (const targetName of wantedTargets) {
    const target = TARGETS[targetName];
    const args = ["--no-sandbox", "--disable-blink-features=AutomationControlled"];
    if (target.origin) {
        const host = new URL(target.origin).hostname;
        args.push(`--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${host}`);
    }
    const browser = await chromium.launch({ executablePath, args });
    const state = target.login ? await login(browser, targetName, target) : undefined;
    const queue = [...sites];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
        while (queue.length) {
            const site = queue.shift();
            const r = await runCase(browser, targetName, target, state, site);
            results.push(r);
            console.error(`${r.pass ? "PASS" : "FAIL"} ${targetName.padEnd(9)} ${site.name.padEnd(20)} ${r.status ?? ""} leaks=${r.leaks.length} ${r.error || ""}`);
        }
    }));
    await browser.close();
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));

const byPair = new Map(results.map((r) => [r.site + "|" + r.target, r]));
const lines = ["| site | " + wantedTargets.join(" | ") + " |", "|---|" + wantedTargets.map(() => "---").join("|") + "|"];
for (const site of sites) {
    const cells = wantedTargets.map((t) => {
        const r = byPair.get(site.name + "|" + t);
        if (!r) return "";
        const leak = r.leaks.length ? ` leak:${r.leaks.length}` : "";
        return (r.pass ? "✅" : "❌") + leak;
    });
    lines.push(`| ${site.name} | ${cells.join(" | ")} |`);
}
const totals = wantedTargets.map((t) => results.filter((r) => r.target === t && r.pass).length + "/" + sites.length);
lines.push(`| **pass** | ${totals.join(" | ")} |`);
fs.writeFileSync(path.join(OUT, "summary.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
