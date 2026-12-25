# 部署到 GitHub Pages（以及任意静态托管）

> 结论：**本项目可以直接部署到 GitHub Pages 项目站点（`https://<user>.github.io/<repo>/`）、用户站点（`https://<user>.github.io/`）或任意子路径静态托管**，无需改代码。
> 仓库已内置 GitHub Actions 工作流 `.github/workflows/deploy-pages.yml`，推送到 `main` / `master` 即自动构建并发布。

## 1. 为什么可以直接部署（关键设计）

| 需求 | 实现 |
| --- | --- |
| 子路径资源正确加载（`/repo/assets/...`、`/repo/data/...`） | `vite.config.ts` 设置 `base: './'`；`index.html` 使用相对 `./icons`、`./manifest.webmanifest`；`assets.ts` 用 `import.meta.env.BASE_URL` 拼 `/data` |
| 刷新/深链不 404（GitHub Pages 不支持 SPA history fallback） | 使用 **`HashRouter`**：路由为 `/#/practice`、`/#/review`、`/#/library`、`/#/mine`、`/#/session` 等；服务端始终只需返回 `index.html` |
| Service Worker 作用域正确 | `pwa.ts` 以 `new URL('sw.js', document.baseURI)` 注册，`scope: './'`；`sw.js` 内全部 URL 相对 `self.registration.scope` 解析 |
| PWA manifest 在子路径可用 | `manifest.webmanifest` 的 `start_url` / `scope` / 图标全部为相对路径 `./` |
| 离线刷新仍可启动 | Service Worker 安装时预缓存核心数据 + 解析 `index.html` 缓存带 hash 的 JS/CSS + 解析 CSS 缓存字体；`caches.match(..., { ignoreVary: true })` 兼容静态服务的 `Vary: Accept-Encoding` |

> 如果改用 `BrowserRouter` 部署到 GitHub Pages，刷新 `/practice` 会 404；本项目刻意选择 Hash 路由来保证"推上去就能用"。如必须使用干净路径，可改用 `BrowserRouter` + 生成 `404.html`（复制 `index.html`）或使用 Cloudflare Pages / Netlify 的 SPA 回退。

## 2. 方式 A：GitHub Actions 自动发布（推荐）

1. 在 GitHub 新建仓库（例如 `worddrill-web`），把本项目推送上去：

   ```bash
   cd worddrill-web-rebuild
   git init
   git add .
   git commit -m "WordDrill Web v2.0.0-rc3"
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
- 等待预缓存后断网刷新，验证仍能进入练习页；
- 截图保存到 `docs/screenshots/gh-pages-subpath.png`。

## 6. 更新发布

- 代码更新推送到 `main` 即自动发布；
- **若改动静态资源/缓存策略**：修改 `public/sw.js` 顶部的 `VERSION`（例如 `worddrill-web-v2.0.0-rc3-5`），否则已安装用户可能继续命中旧缓存；新版本激活后会自动清理旧缓存；
- 若更新内置词库 JSON：已安装用户需在「我的 → 词库管理 → 重新部署内置词库」或等待手动重建；新用户自动使用最新词库。

## 7. 已知限制（与部署相关）

- **HTTPS**：GitHub Pages 默认提供 HTTPS；Service Worker / 安装 PWA 需要 HTTPS（`localhost` 除外）。
- **AI 智能解析 / AI 例句**：由浏览器直接请求 `api.zzlltt.xyz` / `worddrill-ai.netlify.app`；若服务端未允许 GitHub Pages 来源的 CORS，会提示失败，不影响本地导入/练习。可在设置中配置其他服务地址（`smartParseUrl`）。
- **复习提醒通知**：浏览器通知需用户授权；页面或已安装 PWA 打开时才会检查与触发；这是 Web 平台限制，非部署问题。
- **仓库体积**：`public/data` 约 1.8 MB，`handoff/` + `design/` 约 4 MB；如希望仓库更轻，可将 `handoff/`、`design/` 移出仓库（它们不参与构建）。
- **子路径修改**：如站点挂在非目录根路径且使用自定义域名，仍无需改动（`base: './'` 相对解析）。

## 8. 发布后自检清单

- [ ] `https://<user>.github.io/<repo>/` 首屏加载并自动进入 `/#/practice`
- [ ] 刷新任意 `/#/xxx` 路由不 404
- [ ] 两个内置词库计数为 3846 / 4543
- [ ] DevTools → Application → Manifest 可读取，Service Workers 显示 activated 且 scope 为 `/repo/`
- [ ] 断网刷新可进入练习并作答（首次访问后等待 SW 完成预缓存）
- [ ] 「我的 → 安装到桌面（PWA）」可安装（Chrome / Edge）
- [ ] 完成一题后刷新，今日已练 / 已学过 / 错题本数据仍在
- [ ] 导出 JSON 备份可下载，重新导入提示"新增词库 0 个、单词 0 个"
- [ ] 手机浏览器访问布局正常（无横向滚动、底部 Dock 可用）
