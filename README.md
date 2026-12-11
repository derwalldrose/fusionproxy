# FusionProxy

FusionProxy 是运行在 Cloudflare Workers 上的在线网页代理。它以 [SiteProxy](https://github.com/zzzxxxxxxxxxx/siteproxy)（netptop/siteproxy 2.7.11 的可读重构版）的工程结构和改写引擎为基础，合入了 [Relay](https://github.com/whitedragon-software/relay) v0.13.0 的 Cookie jar、密码登录和 HTML 流式改写，并补上两边都没有的 Worker 内运行时和模块 import map。

访问地址的格式与 SiteProxy 相同：

```
https://<你的域名>{token_prefix}{protocol}/{host}/{path}
例：https://proxy.example.com/your-token/https/github.com/cloudflare/workerd
```

> [!CAUTION]
> 请勿将本项目用于违法用途。通过代理访问第三方网站时，请遵守目标网站的服务条款和当地法律法规。经过代理输入的密码会经过你的 Worker 和 Cloudflare，请只用可以承受泄露的账号。

## 和两个上游的区别

| 方面 | SiteProxy | Relay | FusionProxy |
|---|---|---|---|
| 前端路由站点（X、BBC、React、GitHub） | 服务端改写 JS 里的 `location`，默认可用 | 要在 Settings 里逐站点开“真实路径模式” | 同 SiteProxy，**不需要任何手动设置**；并把 `obj.location` 成员访问也纳入改写（见下文） |
| Cookie | 统一改成 `Max-Age=1800`，所有站点共用 `/{token}/` 路径 | 每个上游 Cookie 存成一个代理 Cookie，按 Domain/Path/SameSite 匹配 | 用 Relay 的 jar，服务端和页面共用同一份实现（`src/jar/core.mjs`） |
| 访问控制 | `token_prefix` | `PASSWORD` 密码页 | 两者都有：`token_prefix` 必填，`PASSWORD` 可选 |
| 改写后的 JS/CSS | 每次重新下载、重新改写，强制 `no-cache` | 不改写 JS | 改写结果按“目标 URL + 改写器版本”存入边缘缓存，保留上游缓存策略 |
| 非 UTF-8 页面（GBK 等） | 原样透传，不注入脚本 | `HTMLRewriter` 改写 | 用 `HTMLRewriter` 改写，保留原字节 |
| Worker 内的请求 | 只改写 `new Worker(url)` 的地址 | 同左 | Worker 脚本前置运行时，补丁 fetch/XHR/WebSocket/EventSource/importScripts；`blob:` Worker 外包一层 |
| ES 模块 `import "https://..."` | 直连原站 | 直连原站 | 注入 import map，模块地址走代理 |
| 部署 | Workers + workerd | Workers | Workers；也可用 workerd 跑在 VPS 上 |

## 部署

需要 Node.js 22+。可以用 Cloudflare 的新 CLI `cf`，也可以继续用 Wrangler，两套配置都在仓库里。

用 `cf`（配置在 `cloudflare.config.ts`）：

```bash
npm ci
npm install --global cf
cf auth login                          # 远程机器加 --no-browser
echo '{"token_prefix":"/your-token/"}' > /tmp/secrets.json   # 可加 "PASSWORD"
npm run build && cf deploy --secrets-file /tmp/secrets.json
rm /tmp/secrets.json
```

`cf deploy` 用 Vite 打包，入口是 `npm run build` 生成的 `worker.js`，所以要先 build。自定义域名在 Dashboard 里绑定（**Settings → Domains & Routes**），可以绑多个；不设 `FP_DOMAIN` 时 `cf deploy` 不动已绑定的域名。设了 `FP_DOMAIN=proxy.example.com`，部署后绑定的域名就只剩这一个，其他的会被解绑。`cloudflare.config.ts` 声明了 `token_prefix` 这个 secret，每次部署都要带 `--secrets-file`。

用 Wrangler（配置在 `wrangler.jsonc`）：

```bash
npm ci
npx wrangler login
npx wrangler secret put token_prefix   # 例如 /your-token/ ，首尾都要有 /
npx wrangler secret put PASSWORD       # 可选，见下文
npm run deploy
```

也可以在 Cloudflare Dashboard 里用 **Workers & Pages → Connect to Git** 连接仓库，构建命令由 `wrangler.jsonc` 指定为 `npm run build`。`token_prefix`、`PASSWORD`、`HOME_SITES` 都在 Worker 的 **Settings → Variables and Secrets** 里设置；`wrangler.jsonc` 开了 `keep_vars`，部署不会清掉它们。

`wrangler.jsonc` 里 `workers_dev` 为 `false`，需要绑定自定义域名（**Settings → Domains & Routes**）。Service Worker 只能在 HTTPS 下注册，所以线上必须用 HTTPS 访问。

### 配置项

| 名称 | 必填 | 说明 |
|---|---|---|
| `token_prefix` | 是 | 访问路径前缀，同时充当第一道密码，例如 `/your-token/`。未设置时所有请求返回 503。 |
| `PASSWORD` | 否 | 设置后，所有请求（页面、子资源、WebSocket）都还要先登录。登录页 `{token_prefix}__px/login`，退出 `{token_prefix}__px/logout`。会话 Cookie 保存密码的 SHA-256，`HttpOnly; SameSite=Lax`，30 天；同一 IP 15 分钟内输错 8 次锁 15 分钟（按 Worker 实例计数）。 |
| `HOME_SITES` | 否 | 首页站点列表（JSON），格式见下文。格式错误时使用默认列表。 |
| `DIRECT_SITES` | 否 | 不经过代理、直接打开的网站，逗号分隔，包含子域名。默认 `google.com, linux.do, nodeseek.com`。用户可在首页右上角“直连站点”里改成自己的列表（存在 Cookie 里，优先于这个变量）。 |

### 直连站点

Google 拒绝 Cloudflare 的出口 IP，用 Cloudflare Turnstile 的网站过不了 Worker 代理，但浏览器自己可能连得上（DoH、Cloudflare 的 IP 没被封）。直连站点列表里的网站：首页的搜索、网址输入和站点图标直接打开真实地址；在代理页面里点到这些网站（顶层导航）时，Worker 返回 302 跳到真实地址。页面内的子资源仍然走代理。

### 首页

访问 `{token_prefix}` 打开首页：居中的搜索框（输入网址直接打开，输入其他内容用选中的搜索引擎搜索，可选 Google、DuckDuckGo、Brave、Bing；Google 不经过代理，直接在浏览器里打开 google.com，因为 Google 拒绝 Cloudflare 的出口 IP）、按分组排列的站点图标、深浅色切换（默认跟随系统）。站点链接由服务端生成为代理地址，图标经代理从 DuckDuckGo 的图标服务取，页面不直接请求第三方。设置了 `PASSWORD` 时右上角有“退出登录”。

自定义站点列表：

```json
[
  {"group": "搜索引擎", "sites": [
    {"name": "DuckDuckGo", "url": "https://duckduckgo.com/"},
    {"name": "Bing", "url": "https://www.bing.com/"}
  ]},
  {"group": "常用网站", "sites": [
    {"name": "GitHub", "url": "https://github.com/"},
    {"name": "Telegram", "url": "https://web.telegram.org/k/"}
  ]}
]
```

只接受 `http://` 和 `https://` 地址，名称和分组名会做 HTML 转义。默认列表只放了兼容性回归里通过的站点；Google 搜索和 ChatGPT 会拒绝 Cloudflare 的出口 IP，没有放进去。

## 工作原理

```
浏览器 ──► Worker
            1. token 前缀 → 可选密码 → 自有路由（首页、客户端脚本、Service Worker、Worker 运行时）
            2. 规范化目标地址（token 路径 / Referer / 兜底 Cookie）
            3. 拒绝私网目标；从 Cookie jar 取出该目标的 Cookie；修正 Referer、Origin、Sec-Fetch-Site
            4. 请求上游（redirect: manual）
            5. 改写响应：Location、Set-Cookie→jar、HTML/JS/CSS、HLS/DASH、Worker 脚本
       ◄── 页面里：客户端脚本（location 包装、网络 API 补丁、document.cookie 垫片）+ Service Worker 兜底
```

### location 虚拟化

服务端用一个小型词法扫描器改写 JS（跳过字符串、注释、正则），把 `location`、`window.location`、`document.location` 换成 `___location`，客户端的 `LocationWrapper` 再返回真实站点的 `pathname`、`host`、`origin`，并把赋值导航改回代理地址。前端路由读到的就是 `/cloudflare/workerd` 而不是 `/your-token/https/github.com/cloudflare/workerd`，所以不需要 Relay 那种逐站点开关。

在此基础上，`x.location` 形式的成员访问也会改写成 `x.___location`。压缩后的代码常把 `window` 存进变量再访问（`var w=window; w.location.pathname`），只认 `window.location` 会漏掉。`Object.prototype` 上装了一个 `___location` 访问器：

- 当前窗口和文档：返回包装后的 location；
- 其他同源窗口（iframe 的 `contentWindow`、`window.open` 的返回值）：返回一个视图，读到真实地址，导航时改回代理地址；
- 其他对象：原样读写它自己的 `location` 属性，`analytics.location` 这类数据字段语义不变。

每个改写过的脚本前面还有一小段兜底代码，在 Worker 或客户端脚本尚未到达的 frame 里把 `___location` 直接映射回 `location`。

### Cookie jar

浏览器只认识代理一个源，不能自己区分各站点的 Cookie。每个上游 Cookie 存成一个代理 Cookie：

```
__pxj_<h|s>.<base64url(域)>.<base64url(路径)>.<base64url(名称)>[.<分片号>]
值：base64url(JSON [value, 过期毫秒, secure, hostOnly, sameSite])
```

`h` 表示上游设了 HttpOnly（代理 Cookie 也是 HttpOnly），`s` 表示页面脚本可见。服务端按 Domain、Path、Secure、过期时间、`__Host-`/`__Secure-` 前缀、以页面真实站点判断的 SameSite 选出 Cookie，拼成发往上游的 `Cookie` 头；浏览器自己的其他 Cookie 从不转发。`Set-Cookie` 的有效期按原站保留（上限 400 天），`Clear-Site-Data: "cookies"` 会清掉该站点的 jar。单个代理 Cookie 约 3.8 KB，超长的值最多拆成 5 片；单站点 10 KB、总计 14 KB，超出时淘汰最大的未改动站点，避免 `Cookie` 头超过 Cloudflare 的限制。

页面里的 `document.cookie` 被替换成垫片，只读写当前真实 URL 可见的 `s` 记录；脚本不能覆盖或删除同名的 HttpOnly Cookie。服务端和垫片 import 同一个 `src/jar/core.mjs`（构建时打包成 IIFE 注入页面），编码格式不会两边不一致。

### Worker 内运行时

页面脚本的补丁到不了 Worker 的全局作用域。浏览器请求 Worker 脚本时带 `Sec-Fetch-Dest: worker`/`sharedworker`，代理据此在脚本前面加上 `src/assets/worker-runtime.js`，补丁 `fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`importScripts`、`sendBeacon` 和嵌套 `Worker`。`blob:` Worker 不经过代理，页面脚本把它包进一个新 blob：先 `importScripts`（模块 Worker 用 `import`）`{token_prefix}__px/worker-rt.js?base=<真实页面地址>`，再加载原 blob。

Service Worker 对已经是代理路径的请求不做处理，否则重发请求会丢掉 `Sec-Fetch-Dest`，Worker 脚本就拿不到运行时。这里没有用 Chromium 的静态路由（`addRoutes`）：它会让 Service Worker 控制下的页面刷新后部分脚本一直挂起。

### ES 模块

`import "https://cdn.example/x.js"` 和 `import()` 由浏览器的模块加载器解析，页面补丁和 Service Worker 都改不了。每个 HTML 页面开头注入：

```html
<script type="importmap">{"imports":{
  "https://": "https://proxy.example.com/your-token/https/",
  "http://":  "https://proxy.example.com/your-token/http/",
  "https://proxy.example.com/": "https://proxy.example.com/"
}}</script>
```

以 `/` 结尾的键是前缀匹配、最长者优先，所以绝对模块地址都走代理，已经在代理上的地址（相对路径解析后就是这种）映射到自身。页面自带 import map 时，改写其中的地址并把这三项合并进去，不另加一个（旧浏览器只接受一个 import map）。

### 改写缓存

JS 的改写只依赖脚本字节，CSS 只依赖字节、地址和代理前缀，所以匿名请求（不带 Cookie 和 Authorization 的 GET）的改写结果存入 `caches.default`，缓存键里带改写器版本。版本是构建时对改写相关源码算的哈希（`scripts/build.mjs`），改了改写逻辑重新部署就不会命中旧结果。上游的 `Cache-Control` 原样保留；`private`、`no-store`、带 `Set-Cookie` 的响应不进共享缓存。客户端脚本按内容哈希加版本号，长期缓存。

### 其他

- **Referer**：页面的 referrer 策略把 `Referer` 裁成代理根地址时，代理用页面脚本上报的真实页面地址替换，不把代理域名发给目标站（Google 翻译的接口会因此返回 403）。
- **`<a>` 解析 URL**：`a.href = script.src; a.hostname` 这类写法读到的是真实站点的主机名。Bing 会拦截主机名和 `location.hostname` 对不上的脚本，以前搜索结果因此一直隐藏。
- **根路径模块**：Vite/Astro 产出的 `import "/_astro/x.js"` 在页面自己站点的作用域里映射到该站点的代理前缀，避免同一个模块以两个 URL 加载两份（www.cloudflare.com 的 React 报 `useState` of null）。
- **浏览器缓存**：改写后的脚本不再带 `Vary: Sec-Fetch-Dest`。Chromium 在页面先用 XHR 预取、再用 `<script>` 加载同一地址时，会让脚本请求一直挂起（Bing、GitHub 加载卡住）。Worker 版本的脚本改为 `Cache-Control: no-store`。
- **Trusted Types**：HTTPS 页面里 Google 等站点给 `script.src` 赋的是 `TrustedScriptURL` 对象而不是字符串（Trusted Types 只在安全上下文存在，本地 HTTP 测不出来），地址改写会先把它转成字符串。上游 CSP 已删除，浏览器接受字符串。
- **带请求体的 `Request`**：`fetch(new Request(url, {body}))` 改地址时先读出请求体再重建，避免变成只有 HTTP/2 才支持的流式上传。
- **`window` 代理对象上的方法**：继承来的方法（包括页面用普通函数打过补丁的 `addEventListener`）绑定到真实 `window` 再返回，避免 `Illegal invocation`（Gemini）。
- 其余行为沿用 SiteProxy：HLS/DASH 清单改写、下载和 Range 透传、超大响应头经 Service Worker 解包、私网目标拦截、删除作用于代理源的 CSP/HSTS 等响应头。

## 部署到 VPS

同一个 `worker.js` 可以用 workerd（Cloudflare 开源的 Workers 运行时）跑在自己的服务器上。好处是出站 IP 变成 VPS 自己的：Cloudflare 不再拒绝 `challenges.cloudflare.com`（Turnstile 能加载），Google 是否放行取决于 VPS 的 IP。代价是没有边缘缓存（改写结果每次重新生成），HTTPS、进程守护要自己管。

需要：Linux x86_64 或 arm64（glibc 2.31 以上，如 Ubuntu 20.04+、Debian 11+），Node.js 22+，一个解析到 VPS 的域名，80/443 端口开放。

```bash
# 1. 代码和依赖（workerd 随 wrangler 一起安装）
sudo useradd --system --home /opt/fusionproxy --shell /usr/sbin/nologin fusionproxy
sudo git clone <仓库地址> /opt/fusionproxy
cd /opt/fusionproxy
sudo npm ci
sudo npm run build                     # 生成 worker.js
sudo chown -R fusionproxy:fusionproxy /opt/fusionproxy

# 2. 配置
sudo cp deploy/fusionproxy.env.example /etc/fusionproxy.env
sudo chmod 600 /etc/fusionproxy.env
sudo nano /etc/fusionproxy.env         # 至少改 FP_TOKEN_PREFIX

# 3. systemd 守护，并在本机确认能访问（应输出 200）
sudo cp deploy/fusionproxy.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fusionproxy
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/your-token/   # 换成你的 token
journalctl -u fusionproxy -n 20       # 启动失败时看日志

# 4. HTTPS（Caddy 自动申请证书）
sudo apt install -y caddy              # 其他发行版见 caddyserver.com/docs/install
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile         # 把 proxy.example.com 改成你的域名
sudo systemctl reload caddy
```

然后访问 `https://你的域名/你的token/`。

说明：

- workerd 只监听 `127.0.0.1:8787`，外部只能经过 Caddy 访问。`deploy/workerd.capnp` 用 `X-Forwarded-Proto` 判断对外是 HTTPS，所以页面里生成的地址是 `https://`；如果改用 Nginx，记得设置 `proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme;` 并转发 WebSocket（`Upgrade`/`Connection` 头）。
- 出站网络只允许公网地址（`deny = ["private", "local"]`），代理不能被用来访问 VPS 本机或内网。
- 国内直连 VPS 不稳定时，可以把域名接入 Cloudflare 并开启代理（橙色云朵），SSL 模式选 Full (strict)。这只影响浏览器到 VPS 这一段，访问目标网站用的仍是 VPS 的 IP。
- 更新：`cd /opt/fusionproxy && sudo git pull && sudo npm ci && sudo npm run build && sudo chown -R fusionproxy:fusionproxy . && sudo systemctl restart fusionproxy`。
- 可以和 Workers 部署同时用：日常网站走 Workers，把 Google 等放到 VPS 实例上打开。

## 开发

```bash
npm ci
npm test               # 构建 + 单元测试
npm run dev            # 构建并以 wrangler dev 启动，http://127.0.0.1:8787
```

本地开发在仓库根目录建 `.dev.vars`：

```text
token_prefix="/your-token/"
# PASSWORD="..."
```

本地是纯 HTTP，代理 Cookie 不带 `Secure`；Service Worker 在 `127.0.0.1` 上可以注册。

### 兼容性回归

`test/compat/` 用 Playwright 驱动 Chromium，把每个站点经代理打开并在页面里执行检查表达式。代理目标在一个**只能解析代理自身域名**的浏览器里运行（`--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE <代理域名>`），任何绕过代理的请求都会解析失败并记为泄漏，所以“通过”表示真的经过了代理。

```bash
npm run dev &   # 另开一个终端
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core \
CHROMIUM_PATH=/path/to/chrome \
TARGETS=fp,relay,siteproxy,direct \
RELAY_ORIGIN=https://relay.example RELAY_PASSWORD=... \
SP_ORIGIN=https://siteproxy.example SP_TOKEN=/token/ \
npm run compat
```

`SITES=<正则>` 只跑匹配的用例。结果写到 `test/compat/out/summary.md`、`results.json` 和截图。`test/compat/probe.mjs <url>` 打印单个页面的失败请求、控制台错误和导航，用来排查。

## 已知限制

- **Cloudflare Turnstile / 人机验证**：Cloudflare 拒绝 Worker 请求 `challenges.cloudflare.com`（直接 403），用 Turnstile 的站点（linux.do 等）的登录和验证过不去。
- **出口 IP**：Google（包括首页，直接 302 到 `/sorry/`）、Startpage、ChatGPT、DeepSeek、Amazon、B 站、知乎、百度搜索等会拦 Cloudflare 的出口 IP 或做人机验证。Worker 的出站 IP 是 Cloudflare 共享的，改请求头解决不了。
- **`x.location` 改写的边界**：用 `Object.create(null)` 创建、又有 `location` 字段的对象，经改写的代码会把它写成 `___location`；跨源 frame（sandbox 且无 `allow-same-origin`）读 `___location` 会抛 SecurityError。
- **Worker 里的 `location`**：Worker 脚本读到的 `self.location` 仍是代理地址；网络请求已经修正，但依赖 `self.location.pathname` 做逻辑的 Worker 可能出错。
- **改写只覆盖可识别的响应**：HTML/JS/CSS、HLS/DASH 之外的类型原样转发；`eval`、`new Function` 里的代码不经服务端改写。
- **CSP 被移除**：为了注入脚本，上游 CSP 不再生效。
- **只有一个源**：所有站点共用代理源的 `localStorage`、IndexedDB。
- **导航保护依赖 Navigation API**：Firefox 和旧版 Safari 中，页面脚本直接赋值未被改写的 `location` 时仍可能离开代理。
- **免费套餐限制**：请求数、CPU 时间、响应体大小和 WebSocket 时长受 Cloudflare 套餐限制。

## 目录结构

```text
src/
  index.mjs              入口：token、密码、自有路由、中间件顺序
  config.mjs             环境变量
  routes/                首页、Service Worker、清理页
  security/gate.mjs      可选密码登录
  security/target.mjs    私网目标拦截
  jar/core.mjs           Cookie jar（服务端与页面共用）
  jar/server.mjs         jar 与请求/响应头的衔接
  client/jar-shim.mjs    页面端 jar 入口（打包成 IIFE）
  proxy/                 请求、响应、WebSocket、改写缓存、响应头策略
  rewrite/index.mjs      HTML/JS/CSS 改写与 location 词法改写
  rewrite/importmap.mjs  模块 import map
  rewrite/legacy-html.mjs 非 UTF-8 HTML 的 HTMLRewriter 改写
  rewrite/manifest.mjs   HLS/DASH
  runtime-assets.mjs     运行时资产注册（Worker 运行时、客户端脚本版本）
  assets/                客户端脚本、Service Worker、Worker 运行时、首页
scripts/build.mjs        esbuild 打包，生成 worker.js
test/                    单元测试；test/compat/ 浏览器兼容性回归
```

## 许可

本项目包含改编自 Relay 的代码（Cookie jar、密码登录、legacy HTML 改写思路），Relay 以 AGPL-3.0 发布，因此本项目整体以 **AGPL-3.0-or-later** 发布，见 [LICENSE](LICENSE)。按 AGPL 第 13 条，若你修改后以网络服务形式提供给他人使用，需要向用户提供对应源码。

SiteProxy 部分原以 MIT 许可发布，其版权声明保留在 [LICENSE-SiteProxy-MIT](LICENSE-SiteProxy-MIT)。`src/assets/client.js` 与 `src/assets/service-worker.js` 由 siteproxy 2.7.11 的混淆包还原而来，是等价的逆向实现。
