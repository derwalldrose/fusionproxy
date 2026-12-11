/**
 * One-time browser-side cleanup for stale SiteProxy service workers.
 *
 * This route intentionally lives outside the token scope so an old worker
 * controlling /{token}/ cannot intercept its own unregister page.
 */

import { getConfig } from "../config.mjs";

const UNREGISTER_PATH = "/__siteproxy_unregister";

const PAGE = `<!doctype html>
<html lang="zh-Hans">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SiteProxy Service Worker Cleanup</title>
<style>
body{font:16px/1.6 system-ui,sans-serif;max-width:700px;margin:50px auto;padding:0 20px}
pre{padding:12px;background:#eee;white-space:pre-wrap}
</style>
<h1>SiteProxy Service Worker Cleanup</h1>
<p>此页面会注销当前浏览器中所有 SiteProxy Service Worker。</p>
<pre id="result">正在清理…</pre>
<p><a href="__TOKEN_ROOT__">返回 SiteProxy</a></p>
<script>
(async () => {
  const out = document.getElementById("result");
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const targets = registrations.filter((registration) =>
      [registration.active, registration.waiting, registration.installing]
        .filter(Boolean)
        .some((worker) => worker.scriptURL.includes("siteproxy_service_worker.js"))
    );
    await Promise.all(targets.map((registration) => registration.unregister()));
    out.textContent = "已注销 " + targets.length + " 个 SiteProxy Service Worker。\\n请关闭旧标签页，然后重新打开目标网站。";
  } catch (error) {
    out.textContent = "清理失败：" + error;
  }
})();
</script>
</html>`;

export const serveUnregister = async (context, next) => {
    if (context.req.path !== UNREGISTER_PATH) {
        return next();
    }
    const tokenRoot = encodeURI(getConfig().token_prefix);
    return context.html(PAGE.replace("__TOKEN_ROOT__", tokenRoot), 200, {
        "Cache-Control": "no-store"
    });
};

export { UNREGISTER_PATH };
