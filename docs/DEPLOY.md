# 部署到 GitHub Pages（以及任意静态托管）

> 结论：**本项目可以直接部署到 GitHub Pages 项目站点（`https://<user>.github.io/<repo>/`）、用户站点（`https://<user>.github.io/`）或任意子路径静态托管**，无需改代码。
> 仓库已内置 GitHub Actions 工作流 `.github/workflows/deploy-pages.yml`，推送到 `main` / `master` 即自动构建并发布。
>
> 当前线上仓库：<https://github.com/SpeakerC/worddrill-web>；**线上地址：<https://wordrill.zzlltt.xyz/>**（GitHub Pages 自定义域名；`https://speakerc.github.io/worddrill-web/` 会 302 到该域名）。旧版 web-3.0 同源保留在 `/legacy/`，历史 `main` 备份在分支 `legacy/web-3.0` 与标签 `web-3.0-legacy`（见 §9）。

## 1. 为什么可以直接部署（关键设计）

| 需求 | 实现 |
| --- | --- |
| 子路径资源正确加载（`/repo/assets/...`、`/repo/data/...`） | `vite.config.ts` 设置 `base: './'`；`index.html` 使用相对 `./icons`、`./manifest.webmanifest`；`assets.ts` 用 `import.meta.env.BASE_URL` 拼 `/data` |
| 刷新/深链不 404（GitHub Pages 不支持 SPA history fallback） | 使用 **`HashRouter`**：路由为 `/#/practice`、`/#/review`、`/#/library`、`/#/mine`、`/#/session` 等；服务端始终只需返回 `index.html` |
| Service Worker 作用域正确 | `pwa.ts` 以 `new URL('sw.js', document.baseURI)` 注册，`scope: './'`；`sw.js` 内全部 URL 相对 `self.registration.scope` 解析 |
| PWA manifest 在子路径可用 | `manifest.webmanifest` 的 `start_url` / `scope` / 图标全部为相对路径 `./` |
| 离线刷新仍可启动 | Service Worker 预缓存 App Shell + 懒加载 chunk 清单（`dist/sw-assets.json`）+ 小数据；导航 stale-while-revalidate；词表由页面拉取后经消息写入 SW 缓存；`caches.match(..., { cacheName, ignoreVary: true })` 兼容静态服务 `Vary` 并隔离旧版缓存 |
| 弱网首访速度 | 首屏静态启动页 + 非阻塞 CSS + 预取高中 3500 + 四级词表后台加载 + 路由懒加载；见 `docs/performance.md` |

> 如果改用 `BrowserRouter` 部署到 GitHub Pages，刷新 `/practice` 会 404；本项目刻意选择 Hash 路由来保证"推上去就能用"。如必须使用干净路径，可改用 `BrowserRouter` + 生成 `404.html`（复制 `index.html`）或使用 Cloudflare Pages / Netlify 的 SPA 回退。

## 2. 方式 A：GitHub Actions 自动发布（推荐）

1. 在 GitHub 新建仓库（例如 `worddrill-web`），把本项目推送上去：

   ```bash
   cd worddrill-web-rebuild
   git init
   git add .
git commit -m "WordDrill Web v2.0.0-rc5"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/worddrill-web.git
   git push -u origin main
   ```

   > `.gitignore` 已忽略 `node_modules/`、`dist/`、测试产物与 `deliverables/*.zip`。`handoff/`、`design/` 为原始输入包，可按需保留或移出仓库（不影响构建）。

2. 打开仓库 **Settings → Pages → Build and deployment**：
   - **Source** 选择 **GitHub Actions**（不要选 Deploy from a branch）。
3. 推送后 Actions 会运行 `.github/workflows/deploy-pages.yml`：
   - `npm ci` → `npm run typecheck` → `npm test` → `npm run build` → 上传 `dist/` → 部署 Pages。
4. 完成后访问：
   - 项目站点：`https://<你的用户名>.github.io/<仓库名>/`（会自动进入 `/#/practice`）
   - 用户站点（仓库名为 `<user>.github.io`）：`https://<你的用户名>.github.io/`
5. 以后每次 `git push` 到 `main`/`master` 自动重新发布；也可在 Actions 页面手动 `Run workflow`。

> 本仓库首次推送时远端已有旧版 web-3.0 的 `main` 历史。发布新版前已把旧 `main` 保存为远端分支 **`legacy/web-3.0`**，再把新版作为新的 `main` 推送；旧版本的静态文件同时打包在 `public/legacy/`，因此即使分支被删，旧版仍随站点发布。

**排查**：
- 首次部署若 Actions 报 Pages 未启用，检查 Settings → Pages → Source 是否为 GitHub Actions；
- 工作流权限需要 `pages: write`、`id-token: write`（已在 workflow 中声明）；
- 若 `npm ci` 失败，确认 `package-lock.json` 已提交；
- 发布后页面空白：打开 DevTools → Network 看是否资源 404；确认没有把 `dist/index.html` 单独放到错误目录（应整个 `dist/` 内容作为站点根）。

## 3. 方式 B：手动发布 `dist/` 到 `gh-pages` 分支

```bash
npm ci
npm run typecheck
npm test
npm run build          # 生成 dist/
```

把 `dist/` 的内容推到 `gh-pages` 分支（任选其一）：

```bash
# 使用 gh-pages 包（npx 临时安装）
npx gh-pages -d dist

# 或手动
git subtree push --prefix dist origin gh-pages
```

然后在 **Settings → Pages → Source** 选择 **Deploy from a branch** → 分支 `gh-pages`、目录 `/ (root)`。

> 手动方式下，每次重新构建后需重新推送 `dist/`。`dist/` 内已包含 `index.html`、`assets/`、`data/`、`icons/`、`manifest.webmanifest`、`sw.js`、`.nojekyll`。

## 4. 方式 C：其他静态托管

| 平台 | 配置 |
| --- | --- |
| Cloudflare Pages / Netlify | Build command `npm run build`，Output directory `dist`；无需额外回退规则（Hash 路由） |
| Vercel | Framework preset 选 Vite；Build `npm run build`；Output `dist` |
| Nginx / 对象存储（OSS、COS、S3 + CDN） | 直接上传 `dist/` 全部内容；站点可挂在任意子路径，只要保持目录结构相对 |
| 自有域名 | 上述方式均可绑定；`manifest`/`sw` 使用相对路径，无需改配置；HTTPS 下 PWA 与 Service Worker 才生效 |

> 不要双击 `dist/index.html` 以 `file://` 打开：浏览器会限制 ES Module、IndexedDB 与 Service Worker；请用任意静态服务器（`npm run preview` 或 `npx serve dist`）。

## 5. 发布前本地验证

```bash
# 1) 构建与单元测试
npm run typecheck && npm test && npm run build

# 2) 生产预览（http://127.0.0.1:4178）
npm run preview

# 3) 模拟 GitHub Pages 子路径（/worddrill/）+ SW 作用域 + 断网刷新
npm run verify:gh-pages
```

`npm run verify:gh-pages` 会：
- 用本地 HTTP 服务把 `dist/` 挂在 `/worddrill/` 下；
- 打开 `http://127.0.0.1:4180/worddrill/`，验证内置词库加载、词库搜索、Hash 路由切换；
- 验证 Service Worker 注册作用域为 `/worddrill/`；
- 校验首页旧版入口的相对链接解析为 `/worddrill/legacy/`；
- 打开旧版 web-3.0（`/worddrill/legacy/`），验证旧版标题/内容与其 SW 作用域 `/worddrill/legacy/`；
- 轮询等待新版 SW 缓存就绪（首屏 + 懒加载 chunk + 两本词表/映射），再断网验证旧版/新版均可重开；
- 截图保存到 `docs/screenshots/gh-pages-subpath.png` 与 `docs/screenshots/legacy-web-3.0.png`。

> 性能基准另见 `npm run bench`（本地 gzip 静态服务 + 200ms RTT / 50KB/s 弱网）与 `docs/performance.md`。

## 6. 更新发布

- 代码更新推送到 `main` 即自动发布；
- **Service Worker 版本自动注入**：`vite.config.ts` 在构建结束时按 `package.json version` + 构建产物 hash 生成 `worddrill-web-<version>-<hash>` 写入 `dist/sw.js`（当前形如 `worddrill-web-2.0.0-rc5-xxxxxxxx`），无需手动改 `public/sw.js`；构建同时生成 `dist/sw-assets.json`（懒加载 chunk 清单）；
- **发版升级与旧页面兼容（重要）**：懒加载 chunk 名带内容 hash，新部署后旧 hash 文件会被移除。为避免「旧页面 + 新 SW」时点击懒加载路由 404，采取三层保护：
  1. 新 SW 激活时**保留最近 2 个旧版本缓存**（`worddrill-web-*`；旧版 `worddrill-3.0.0` 永不清理），仅删除更早缓存；
  2. 新 SW 对 `/assets/*`（带 hash）未命中当前缓存时**回退查询保留的旧版本缓存**，旧页面可继续取到旧 JS/CSS/字体；
  3. 新页面监听 Vite `vite:preloadError` 与动态 import 失败，在线时**自动刷新一次**（15 秒节流，离线不刷新），刷新后由新 SW 提供新 index；新 SW 接管后（页面原本受旧 SW 控制）：若用户尚未操作、不在 `#/session`、无弹层/输入框聚焦，约 0.7 秒后**自动刷新**到新版本；若用户已操作或在会话中，则不打断，等下一次离开 `#/session` 的路由切换时刷新（包装 `history.pushState`/`replaceState` 派发 `wd:routechange`，同时监听 `popstate`/`hashchange`，覆盖 React Router 的 SPA 导航）。
  - 本地回归：`WD_OLD_DIST=<上一版本 dist> npm run verify:upgrade`（模拟旧页面跨部署点击复习/我的；要求旧 chunk 200、旧缓存保留、刷新后加载新 index）；E2E「发版后 chunk 恢复」覆盖 404 自动刷新；`verify:gh-pages` / `verify:migration` 覆盖离线与新旧共存。
  - 排查线上旧版本：`GET /sw.js` 的 `const VERSION`；SW 支持 `{type:'WD_GET_VERSION'}` 消息回复 `{type:'WD_VERSION', version}`；`caches.keys()` 应包含当前版本与最多 2 个旧 `worddrill-web-*`。
  - 页面 meta：`index.html` 同时提供 `mobile-web-app-capable` 与 `apple-mobile-web-app-capable`（兼容 Chrome 新标准与 iOS）。
- 若更新内置词库 JSON：同步递增 `store.ts` 的 `BUILTIN_DATA_VERSION` 并在 `word_renames.json` 登记改名/删除；已安装用户下次启动后台自动迁移（保留 ID/进度，失败下次重试），也可在「我的 → 词库管理 → 重新部署内置词库」手动重建；新用户直接使用最新词库；
- `package-lock.json` 的 `resolved` 统一指向 `https://registry.npmjs.org/`（不使用镜像源）；工作流 `npm ci` 可复现构建；

## 7. 已知限制（与部署相关）

- **HTTPS**：GitHub Pages 默认提供 HTTPS；Service Worker / 安装 PWA 需要 HTTPS（`localhost` 除外）。
- **AI 智能解析 / AI 例句**：由浏览器直接请求 `api.zzlltt.xyz` / `worddrill-ai.netlify.app`；若服务端未允许 GitHub Pages 来源的 CORS，会提示失败，不影响本地导入/练习。可在设置中配置其他服务地址（`smartParseUrl`）。
- **复习提醒通知**：浏览器通知需用户授权；页面或已安装 PWA 打开时才会检查与触发；这是 Web 平台限制，非部署问题。
- **仓库体积**：`public/data` 约 1.8 MB，`handoff/` + `design/` 约 4 MB；如希望仓库更轻，可将 `handoff/`、`design/` 移出仓库（它们不参与构建）。
- **子路径修改**：如站点挂在非目录根路径且使用自定义域名，仍无需改动（`base: './'` 相对解析）。

## 8. 自定义域名（如 `wordrill.zzlltt.xyz`）

- 旧版曾在 GitHub Pages 设置里绑定自定义域名；**Actions 部署不会清除该设置**。实际验证：`https://speakerc.github.io/worddrill-web/` 已 302 到 **<https://wordrill.zzlltt.xyz/>**，新站根路径 `/` 与旧版 `/legacy/` 均 200，旧版数据所在来源（`wordrill.zzlltt.xyz`）保持不变。
- 若需重新绑定：**Settings → Pages → Custom domain** 填域名并保存，按提示在 DNS 添加 CNAME 记录（`<domain> → speakerc.github.io`），等待校验后勾选 **Enforce HTTPS**。
- 由于所有资源、SW、旧版入口都是相对路径，自定义域名下无需改任何代码或构建配置；`/legacy/` 也随域名自动生效。
- 旧版数据只保存在用户访问过的那个来源（origin）下：老用户以前用 `wordrill.zzlltt.xyz`，发布后仍访问该域名（GitHub Pages 会自动跳转回自定义域名），旧数据可继续读到；若强制改用 `speakerc.github.io/worddrill-web/` 访问，则属于不同来源，旧数据不会出现。**因此务必保留原自定义域名。**

## 9. 旧版 web-3.0 共存与旧数据保留（已上线）

### 9.1 为什么这样做

新版是完全重写的数据结构（IndexedDB `worddrill_web`，备份格式对齐 Android `worddrill-backup` v2），**不会读取旧版 web-3.0 的 `localStorage`（`worddrill.*`）数据**。为防老用户升级后"数据丢失"，旧版整站原样保留在同一来源的 `/legacy/`，旧数据仍在浏览器里，老用户可随时切回旧版继续使用。

### 9.2 实现

- 旧版文件：`public/legacy/`（原 `origin/main:public/` 的完整静态站：`index.html`、`app.js`、`js/*`、`assets/*`、`style.css`、`sw.js`、`manifest.webmanifest`、图标），构建后位于 `dist/legacy/`。
- 旧版全部使用相对路径，且 SW 注册为 `new URL('sw.js', import.meta.url)` + `scope: './'` → 在 `/legacy/` 下作用域自动变为 `/legacy/`，无需改写资源路径；manifest 的 `start_url`/`scope`/`id` 均为 `./`。
- **新旧 SW 共存**（关键）：
  - 新版 SW（scope 根路径）在 `fetch` 中完全放行路径 `legacy` 与 `legacy/*`，不缓存旧版资源，也绝不会把 `/legacy/` 的导航响应写入新版 `INDEX_URL`；
  - 新版 SW 的所有 `caches.match` 都带 `{ cacheName: VERSION }`：老用户从根路径旧版升级时，旧缓存 `worddrill-3.0.0` 里也存有根 `/index.html`、`/style.css`、`/manifest.webmanifest`，若跨缓存查找会把新站"劫持"回旧版；限定自身缓存后不会命中旧版条目；
  - 旧版 SW 只控制 `/legacy/` 作用域；缓存名 `worddrill-3.0.0`；
  - 新版 SW 激活清理缓存时只删 `worddrill-web-*`；旧版 SW 激活清理时只删 `worddrill-*` 且排除 `worddrill-web-*`（对旧版文件的唯一一处最小修改）；
  - 结果：两版可同时离线使用，互不删除缓存。
- **旧版入口**：
  1. 首页提示条「旧版记录还在，可随时切回 → 访问旧版」（首次访问显示，可关闭；`localStorage['worddrill-web-legacy-notice']='off'` 后不再自动出现）；
  2. 我的 → 数据与备份 → 「访问旧版（保留旧数据）」；
  3. 我的 → 关于 → 「访问旧版（v3.0）」；
  4. 使用帮助「六、数据与备份」中的文字说明。
- **历史备份**：远端分支 `legacy/web-3.0` 保留旧 `main` 全部历史与旧源码；旧 `main` 的 tags（如 `ios`、`ios-1.6`）未改动。
- **线上验证（2026-12-26）**：Actions run `51862008451`（`d7b7e83`）部署成功；真实浏览器访问 `https://wordrill.zzlltt.xyz/`：新版启动、3500 词库加载、提示条可见、`/legacy/` 打开旧版且旧 SW scope 为 `/legacy/`、0 console/page error。
- **旧版记录范围**：仅同一浏览器、同一站点来源（origin）下可见；清站点数据/换浏览器不会保留。旧版首页/数据在 `/legacy/` 下照常可用（旧版导入、备份、练习数据仍写旧键）。

### 9.3 验证

- `npm run verify:gh-pages`：旧版在 `/worddrill/legacy/` 加载成功、旧版 SW scope 正确、断网重开成功；新开标签断网打开新版成功（证明缓存未被旧版 SW 清掉）。
- `npm run verify:migration`（`scripts/verify-migration.mjs`）：模拟**老用户升级**——先在根路径运行旧版并落旧 SW/旧缓存 + 写旧 `localStorage` 标记 → 同端口切换为新版 → 新版正确上线（旧缓存不劫持）→ 断网刷新仍为新版 → 进入 `/legacy/` 旧版可打开且旧标记仍在 → 断网旧版/新版均可打开。实测 PASS。
- E2E「旧版入口」：首页提示条可关闭且刷新保持关闭；我的入口 `href="./legacy/"`；点击后旧版渲染「今日学习包 / 快速浏览」、标题「单词练习」；返回新版正常。
- 旧版原功能未做改动（仅 SW 清理范围）：页面加载 0 console/page error。
- 线上截图：`docs/screenshots/live-custom-domain-legacy.png`（真实 Edge 访问 `https://wordrill.zzlltt.xyz/legacy/`）。
- 线上断网实测：旧版重载成功；新开标签断网打开新版成功（真实自定义域名）。

### 9.4 注意事项

- 同一标签页内**断网**从旧版跳回新版会失败（浏览器对跨 SW 作用域的导航不会交给目标 SW）；这是浏览器 SW 语义：新开标签/PWA 窗口即可离线打开新版，联网后同标签切换正常。
- 不要把 `public/legacy/` 与新版 `public/data` 混放；旧版资源使用 `assets/` 旧文件名（`words-cet4.json` 等），与新版 `data/` 互不冲突。
- 旧版 SW 的缓存 `worddrill-3.0.0` 不会被新版清理；如未来修改旧版文件，请同步递增其 `sw.js` 内 `VERSION`，避免旧缓存不更新。

## 10. 发布后自检清单

- [x] `https://speakerc.github.io/worddrill-web/`（302 → `https://wordrill.zzlltt.xyz/`）首屏加载并自动进入 `/#/practice`（2026-12-26 实测）
- [ ] 刷新任意 `/#/xxx` 路由不 404
- [x] 两个内置词库计数为 3846 / 4542（rc5 线上实测）
- [x] Service Workers 显示 activated 且 scope 为自定义域名根 `/`（线上实测；本地 `/worddrill/` 子路径由 `verify:gh-pages` 验证）
- [ ] 断网刷新可进入练习并作答（首次访问后等待 SW 完成预缓存）
- [ ] 「我的 → 安装到桌面（PWA）」可安装（Chrome / Edge）
- [ ] 完成一题后刷新，今日已练 / 已学过 / 错题本数据仍在
- [ ] 导出 JSON 备份可下载，重新导入提示"新增词库 0 个、单词 0 个"
- [ ] 手机浏览器访问布局正常（无横向滚动、底部 Dock 可用）
- [x] `/legacy/` 旧版可打开、标题「单词练习」、可正常进入练习；旧版 SW scope 为 `/legacy/`（线上实测）
- [x] 首页旧版提示条可见；「我的 → 数据与备份 → 访问旧版」链接指向 `/legacy/`（E2E 桌面/移动 + 线上链接解析）
- [x] 旧版与新版可同时离线打开（旧版旧数据仍在；新开标签打开新版正常）——本地 `verify:gh-pages` 与 `verify:migration` 实测
