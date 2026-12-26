# WordDrill Web · QA 验收报告（v2.0.0-rc3）

> 执行时间：2026-12-25 ~ 2026-12-26（Asia/Shanghai）
> 构建环境：Windows 11 · Node v24.22.0 · npm 11.19.1 · Microsoft Edge（Playwright channel `msedge`）· Playwright 1.66.1
> 运行环境：Vite 8.4.6 生产构建 + `vite preview`（http://127.0.0.1:4178）；GH Pages 子路径校验使用本地静态服务（http://127.0.0.1:4180/worddrill/）
> 浏览器数据：真实 Chromium IndexedDB、localStorage、Service Worker；E2E 每个用例独立浏览器上下文（首次启动真实 seed 8,389 词）。

## 1. 结论

| 项目 | 结果 |
| --- | --- |
| 类型检查 `npm run typecheck`（含测试） | ✅ 通过（0 error） |
| 类型检查 `npm run typecheck:app`（仅 src） | ✅ 通过 |
| 单元测试 `npm test` | ✅ **262 / 262 通过**（18 文件，~8s） |
| 生产构建 `npm run build` | ✅ 通过（首屏 JS 398 KB / gzip 129 KB；首屏 CSS 64 KB / gzip 15 KB；懒加载 chunk 按需；字体 5 个 woff2） |
| E2E（桌面 1440×1000） | ✅ **19 / 19 通过** |
| E2E（移动 390×844） | ✅ **7 / 7 通过**（共 26 passed / 12 skipped / 0 failed） |
| GitHub Pages 子路径校验 `npm run verify:gh-pages` | ✅ PASS（`/worddrill/` 加载、数据、Hash 路由、SW 作用域、旧版 `/legacy/`、断网刷新、新旧 SW 缓存隔离） |
| 旧版升级迁移校验 `npm run verify:migration` | ✅ PASS（旧缓存不劫持新版、旧 `localStorage` 在 `/legacy/` 仍可读、新旧离线共存） |
| 启动性能基准 `npm run bench`（200ms RTT / 50KB/s） | ✅ 冷启动 21.0s → **11.1s**；FCP 5.17s → **0.60s**；首访传输 981KB → **502KB**；二次启动 0.96s / 传输 0KB；见 `docs/performance.md` |
| 线上部署（GitHub Actions → Pages → 自定义域名） | ✅ Actions 多次 success（最新见 §4.2）；`https://wordrill.zzlltt.xyz/` 与 `/legacy/` 均 200，真实浏览器启动 0 error |
| 截图验收 | ✅ 58 张（桌面/移动、浅/深、5 套配色、GH Pages、旧版 web-3.0、我的旧版入口、迁移后旧版） |
| Impeccable 机械检测 | 文件扫描 5 条 advisory（bounce-easing，设计系统有意保留）；URL 扫描（桌面 + 移动）**0 warning**，各 2 条 bounce-easing advisory；见 §7 |
| 阻断级缺陷 | 0 |

> 说明：E2E 在最终源码（含 `--text-hint` 微调与文案/布局修正）上运行；最后一轮完整 E2E 结果见 §3。

## 2. 单元 / 集成测试

### 2.1 领域算法（`src/domain/*.test.ts`，12 文件 / 145 用例）

| 测试文件 | 用例数 | 覆盖 |
| --- | ---: | --- |
| `models.test.ts` | 10 | 元数据/枚举/默认值、`createWord`/`makeQuizItem`、日期/词库 ID 约定 |
| `scheduler.test.ts` | 10 | SM-2 变体等级/间隔/ease/三档自评；`nextDueAt` 用当前 ease；边界 clamp |
| `streak.test.ts` | 8 | 连续打卡（今日未打卡回溯昨日）、封顶 3650、日期工具 |
| `text.test.ts` | 6 | `Pos` 归一化/词性匹配；编辑距离/长度相似 |
| `confusable.test.ts` | 29 | 归一化、coreGloss、posUnits、Damerau-Levenshtein、同族、正交/释义评分、歧义、干扰项与形近词、`Pool` 索引 |
| `quizEngine.test.ts` | 39 | 12 模式出题、选项/正确项对齐、MIXED 稳定、TTS/rich 回退、拼写诊断/hint/accept/fast、CONFUSABLE/FLASHCARD/EX_SPELL/FORM |
| `wordForms.test.ts` | 4 | 不规则过去式/复数 + 规则推导 |
| `queue.test.ts` | 8 | `plannedTotal`、requeue、insert/remove、`next()` 状态机 |
| `specialPractice.test.ts` | 15 | 真实资产 60 组 / 207 条；负 ID；词库匹配复用正 ID；僻义干扰项排除 |
| `markdown.test.ts` | 5 | 表头/分隔/序号列/2–3 列/去重 |
| `achievements.test.ts` | 5 | 8 项定义、阈值、进度 |
| `performance.test.ts` | 6 | 8.4k 词库：Pool 索引、CONFUSABLE/MIXED/EN_ZH 构建性能与等价性 |

### 2.2 数据层（`tests/unit/data/*.test.ts`，3 文件 / 37 用例）

| 文件 | 用例数 | 覆盖 |
| --- | ---: | --- |
| `store.test.ts` | 21 | 首次 seed、幂等、answerWord 五表、错题连对 2 次移出、直接掌握、负数 ID、快照回滚（含 daily 行恢复/删除、event 删除）、setKnown/rateWord、星标/笔记/例句/屏蔽、导入富化、删库、成就、备份合并/覆盖、自动快照保留数、内置重部署（ID 复用/新增/删除） |
| `selectors.test.ts` | 10 | 可见序号、范围抽词、每日包去重、掌握度五桶、已学分层、7 种组卷范围、学习摘要/预测/题型/平均用时、成就快照、错题 4 排序、CSV 三格式（BOM/表头/转义） |
| `backup.test.ts` | 6 | 导出字段（仅自建书 + 跨库进度/笔记）、Android 样例导入合并、改名映射、known/blocked 清理、roundtrip、覆盖恢复清空自建与旧进度、非法 JSON 中文报错 |

### 2.3 练习会话（`tests/unit/session/practiceSession.test.ts`，55 用例）

覆盖：标准/每日包/到期/指定词/词组/僻义启动；首轮 4 题 + 后台分块；闪卡不重练 + 不限步数撤销（记得/忘了/太简单）+ 异步快照 LIFO 恢复；非闪卡每词每轮重排一次；KnownBehavior 三档；拼写诊断/提示；形近词；自评；星标/笔记；TTS 自动/显式朗读与失败提示；结算等待写入 + 成就检查 + 清空撤销栈；`start()` 重置与并发保护；负 ID 合成题不污染进度。

### 2.4 次级页面（`tests/unit/ui-secondary/`，2 文件 / 25 用例）

- `texts.test.ts`（15）：AI 提示词与 Android `strings.xml` 逐字节一致、帮助/隐私/许可/关于解析、日期/考试/语速/配色预览/URL 拆分。
- `pages.smoke.test.ts`（10）：SSR 渲染 8 个次级页面 + 关键文案/无障碍标签。

## 3. E2E（Playwright + 真实 Edge）

命令：`npx playwright test`（自动先 `npm run build`，复用 `vite preview` 4178；配置见 `playwright.config.ts`）。
结果：**桌面 19 通过、移动 7 通过**（移动端跳过 12 个桌面专用流程用例）。HTML 报告：`docs/playwright-report/index.html`。

### 3.1 桌面用例（19）

| # | 场景 | 关键断言 |
| ---: | --- | --- |
| 1 | 首次启动 seed | 两本内置词库计数 3846 / 4543；6 张精选模式卡；无 console/page error；无横向溢出 |
| 2 | 一级 Tab 切换 | 桌面显示 Rail、隐藏 Dock；四 Tab 路由与标题 |
| 3 | 未知路由 | 404 卡片 → 回到练习 |
| 4 | 全部页面无横向溢出 | 12 条路由逐页检查 `scrollWidth <= clientWidth + 1` |
| 5 | 英译汉完整会话 | 作答 → 反馈 → 下一题；键盘 `1` + `Enter`；答错重排使总题数 ≥20；结算页标签/无撤销；完成回首页 |
| 6 | 闪卡快刷 | 点击翻面；记得 → 撤销（不限步数）；忘了不重练；键盘 Space/→/Ctrl+Z；太简单移出（19）并可撤销回 20 |
| 7 | 非闪卡答错重练 | 10 题全「我不会」→ 结果总题数 10–20 且各词最多重排一次 |
| 8 | 每日学习包 + 词组辨析 + 熟词僻义 | 三种启动均出题并作答；独立题库无需词库 |
| 9 | 拼写模式 | 首字母提示、错误拼写提交、诊断反馈 |
| 10 | 词库完整流程 | 搜索 abandon → 详情 → 星标 → 笔记保存 → 刷新列表星标态 → 屏蔽 → 已屏蔽页恢复 → 星标页可见 |
| 11 | 错题本 | 我不会 → 错题本 (1) → 导出 CSV（BOM/文件名）→ 移出 → 空态 |
| 12 | 导入 Markdown + 备份 | 3 条解析 → 新建词库 → 新词可搜 → 导出 JSON 校验字段 → 再次导入提示新增 0 |
| 13 | 深色 + 配色持久化 | 切深色/极光靛紫 → `html[data-theme]`/`data-palette` → reload 保持 → 恢复默认 |
| 14 | 设置持久化 | 每日目标 50 / KnownBehavior 全部直接掌握 / 语速 1.25× → reload 保持 |
| 15 | 清空练习记录 | 完成一题 → 清空 → 已学过空态 |
| 16 | 报告/成就/自测/组卷 | 报告图表与分享图弹层；成就 0/8；词汇量自测 30 词 → 估算 3846；筛选组卷命中并开练 |
| 17 | KnownBehavior 全部直接掌握 | 答对后进入已掌握筛选 |
| 18 | PWA 离线 | manifest 字段；SW ready + 预缓存 >12 项；断网 reload 仍进入练习并出题 |
| 19 | 旧版入口（新旧共存） | 首页提示条可见、链接 `./legacy/`、无横向溢出；关闭后刷新不再出现；我的 → 访问旧版；旧版渲染「今日学习包 / 快速浏览」、标题「单词练习」；返回新版正常 |

### 3.2 移动端用例（7）

启动 seed 与无溢出、Tab 导航（Dock 可见/Rail 隐藏）、未知路由 404、**旧版入口**、12 路由无横向溢出、闪卡快刷（翻面/记得/撤销/忘了）、深色/配色切换与刷新保持。移动端完整走查另由 `scripts/capture-screenshots.mjs` 覆盖 16 张截图与 0 console error。

### 3.3 覆盖说明（诚实边界）

- 12 种模式在**单元测试**（`quizEngine.test.ts` 等）全部覆盖出题/判分；E2E 真实浏览器覆盖：EN_ZH、FLASHCARD、PHRASE_DISTINCTION、RARE_MEANING、ZH_EN_SPELL、每日学习包（EN_ZH）、筛选组卷、MIXED（单测）、CONFUSABLE（单测 + 控制器）、EX_SPELL/FORM/LISTEN_*（单测 + 模式卡可用性/禁用逻辑）。
- 未逐项 E2E 的交互：AI 智能解析/例句真实网络成功路径（依赖外部服务/CORS，单测覆盖解析/分片/错误处理；E2E 验证了导入与错误提示）、浏览器通知真实弹出（依赖系统权限）、Web Share 系统分享（回退下载已测）。
- 旧版 web-3.0 的**完整功能**不做重测（原样托管，仅验证可加载、可离线、SW 作用域正确、与新版互不干扰）；旧版原项目有自己的测试与历史发布记录（见 `legacy/web-3.0` 分支）。
- 这些在 `docs/acceptance.md` 与 §6 中标注。

## 4. GitHub Pages 部署验证

`npm run verify:gh-pages`（`scripts/verify-gh-pages.mjs`）：
1. 本地 HTTP 服务将 `dist/` 挂载于 `/worddrill/`（模拟 `https://<user>.github.io/worddrill/`）。
2. 打开 `http://127.0.0.1:4180/worddrill/` → 自动跳转 `/#/practice`，内置词库 3846 词加载成功。
3. SW 注册作用域 = `http://127.0.0.1:4180/worddrill/`，active。
4. 子路径下 `/#/library` 搜索 abandon 正常。
5. 首页旧版入口解析为 `/worddrill/legacy/`。
6. 打开旧版 `/worddrill/legacy/`：标题「单词练习」、内容「今日学习包」、旧版 SW scope 为 `/worddrill/legacy/`。
7. 断网：旧版重载成功；新开标签打开新版成功（新版 `index.html` 缓存未被旧版响应污染、旧版 SW 未删除新版缓存）。
8. 截图：`docs/screenshots/gh-pages-subpath.png`、`docs/screenshots/legacy-web-3.0.png`。

另外，Actions 工作流 `.github/workflows/deploy-pages.yml` 执行 `npm ci → typecheck → test → build → upload artifact → deploy-pages`；完整部署说明见 `docs/DEPLOY.md`。

线上仓库：<https://github.com/SpeakerC/worddrill-web>（旧 `main` 备份于分支 `legacy/web-3.0` 与标签 `web-3.0-legacy`；新版部署于 `main`，旧版随站点发布在 `/legacy/`）。

### 4.1 线上部署实测（2026-12-26）

- 推送 `main`（`d7b7e83`）触发 Actions run [`51862008451`](https://github.com/SpeakerC/worddrill-web/actions/runs/51862008451) → **success**（约 1 分钟）；旧缓存隔离修复 `b665757` 触发 run [`51863100686`](https://github.com/SpeakerC/worddrill-web/actions/runs/51863100686) → **success**（约 1 分钟）。
- `https://speakerc.github.io/worddrill-web/` → **302 → `https://wordrill.zzlltt.xyz/`**（旧版绑定的自定义域名被 Pages 保留，新版直接沿用；这是旧数据来源不变的**关键**）。
- `https://wordrill.zzlltt.xyz/`、`/legacy/`、`/sw.js` 均 200。
- 真实 Edge 访问线上：新版启动、`h1=单词练习`、两本词库 `高中 3500 词 · 3846` / `大学英语四级 · 4543`、旧版提示条可见、链接解析为 `https://wordrill.zzlltt.xyz/legacy/`、新版 SW scope 为 `https://wordrill.zzlltt.xyz/`；点击进入旧版后标题「单词练习」、旧版内容「今日学习包」、旧版 SW scope 为 `https://wordrill.zzlltt.xyz/legacy/`；**0 console/page error**。
- 线上断网实测：进入过旧版后断网重载旧版成功；新开标签断网打开新版成功（两本词库正常加载）——新旧缓存互不破坏在真实自定义域名上成立。线上截图：`live-custom-domain-new.png`、`live-custom-domain-legacy.png`。
- 旧数据保留：新版与旧版同源 `wordrill.zzlltt.xyz`，旧版 `localStorage['worddrill.*']` 原样保留；`verify:migration` 已在本地证明旧标记在升级后仍可被 `/legacy/` 读取。
- 旧缓存隔离：首次部署后补上"新版 SW `caches.match` 限定 `cacheName`"修复（`-6`）；`verify:migration` 证明从根路径旧版升级后，旧缓存 `worddrill-3.0.0` 不会把新站劫持回旧版，且新旧缓存并存。

### 4.2 性能优化部署与线上实测（2026-12-26 晚）

- 提交 `9c0a308`（Actions run [`51948732180`](https://github.com/SpeakerC/worddrill-web/actions/runs/51948732180) success）上线：首屏静态启动页 + 非阻塞 CSS、预取高中 3500、四级词表后台加载、路由懒加载、SW 导航缓存优先 + 后台更新、SW 不再重复下载词表/首屏资源、二次启动跳过词表 JSON。随后 `f503862`（run [`51950367443`](https://github.com/SpeakerC/worddrill-web/actions/runs/51950367443) success）补了单请求 40s 超时、后台四级词表重试与文档。
- 线上实测（`scripts/bench-live.mjs`，当晚网络 TTFB 2.7–7.2s、有效吞吐约 10–20KB/s，第二轮冷启动出现 180s 网络层超时）：二次启动 **0.43–1.24s**（FCP 0.10–0.42s、传输 0KB、TTFB 6–7ms；优化前 1.2–1.4s 且可能被网络拖死）；断网启动 **0.40–1.01s**；冷启动 34.5–37.7s（受链路吞吐限制，传输 503–529KB；本地受控弱网基准 21.0s→11.0s、FCP 5.17s→0.56s、传输 981KB→502KB）；四级词库后台出现时间本地 11.2s、线上 11–47.7s。
- 结论：二次/离线路径显著改善且稳定；冷启动绝对耗时仍受 GitHub Pages 国内链路限制，建议加 Cloudflare 代理或迁移 CDN（`docs/performance.md §5`）。

## 5. 构建产物

| 产物 | 大小 |
| --- | --- |
| `dist/index.html` | 4.2 KB（内联启动页样式 + 预加载脚本，gzip ~1.8 KB） |
| `dist/assets/index-*.js`（首屏） | 398 KB（gzip 129 KB） |
| `dist/assets/index-*.css`（首屏） | 64 KB（gzip 15 KB） |
| 懒加载页面 chunk（会话/我的/报告/导入等 19 个 JS + 4 个 CSS） | 合计约 150 KB（gzip ~45 KB）+ 71 KB CSS（gzip ~19 KB），首屏不加载，就绪后预取 |
| `dist/sw-assets.json` | 1.2 KB（懒加载 chunk 清单，供 SW 预缓存） |
| 字体（5 个 woff2） | 8–25 KB |
| `public/data/*` | 词库 794 KB + 945 KB；题库 39 KB + 41 KB；文档/映射 ~18 KB |
| `dist/` 总体 | 约 5.35 MB（未压缩，含 1.8 MB 新词库数据 + 2.6 MB 旧版 web-3.0 静态文件） |

> 首屏关键传输（gzip）：JS 129 KB + CSS 15 KB + 字体 24 KB + 高中 3500 词表 330 KB ≈ 498 KB；四级词表 387 KB 与懒加载 chunk 在应用就绪后后台加载。启动性能诊断与前后对比见 `docs/performance.md`。

## 6. QA 过程中发现并修复的问题

| # | 问题 | 严重度 | 修复 |
| ---: | --- | --- | --- |
| 1 | **结算页 Hero 被压扁**：`.result-view__scroll` 为可滚动 flex 列，子项默认 `flex-shrink:1`，正确率/环形图被挤到 50px 高 | 高（视觉阻断） | `session.css` 增加 `.result-view__scroll > * { flex: 0 0 auto; }`；复测 Hero 高 183px，截图 `desktop-07-result.png` |
| 2 | **离线刷新资源 MISS**：SW 预缓存 JS/CSS 但 `caches.match(request)` 因静态服务 `Vary: Accept-Encoding` 不匹配，断网白屏 | 高（PWA 阻断） | SW 全部 `caches.match(..., { ignoreVary: true })`；预缓存解析 `index.html` 中 hash 资源与 CSS 字体；版本 `-4`；E2E PWA 与 GH Pages 离线均通过 |
| 3 | **移动端词库页头部挤压**：「组卷」竖排换行、副标题「词」掉行 | 中（移动视觉） | `.min-w-0` 工具类、`.tab-page-header > :first-child { flex:1 }`、副标题单行省略；≤520px「组卷」收为图标按钮（aria-label/title 保留）；截图 `mobile-03-library.png` |
| 4 | **词库卡片释义重复词性**（`v.` 徽章 + 正文又 `v. ...`） | 中 | 词库卡片与详情正文在 `pos` 非空时显示原始 `meaning`（与 Android Library 一致），徽章单独承载词性 |
| 5 | **词详情标题与正文重复释义** | 低 | 详情弹层移除副标题释义，正文仅显示一次 |
| 6 | **闪卡撤销按钮文本断言**：徽章 `aria-hidden`，按钮 innerText 为空 | 测试问题 | 改为断言 `aria-label` 含「还可撤 1 步」；并确认「太简单」按 Android 语义移出本轮（19）且可撤销回 20 |
| 7 | **E2E 不稳定**：`CONFUSABLE` 小词池随机选中无搭档词导致只出 1 题（Android 同语义） | 测试问题 | 测试词池改为 3 个互为形近的词；控制器语义保持 Android 一致 |
| 8 | **辅助文字对比度 / 过小字号**（检测器报 hint 3.4:1、11.5px 正文、<11px 功能文字） | 低（可访问性） | light `--text-secondary #565e70 → #4f5769`、`--text-hint #687084 → #565e70`；`.rail-version` 去掉 0.9 透明度；全部 10/10.5px 功能文字提到 11px；练习页脚注 12px + secondary；URL 扫描 0 warning，见 §7 |
| 9 | 词库页 `a` 卡片词性重复（数据中 `pos=art.` 而正文 `art. 一（个…）`） | 低 | 同 #4 修复 |
| 10 | 旧 SW 版本与构建 hash 不一致导致离线测试读旧资源 | 测试环境 | SW `VERSION` 升级；预缓存按当前 index 解析；`verify:gh-pages` 独立端口避免串缓存 |
| 11 | **新旧版 SW 互相清缓存**：旧版 SW 激活会删除除 `worddrill-3.0.0` 外的全部缓存（含新版 `worddrill-web-*`）；新版 SW 也会删旧版缓存 → 访问旧版后新版无法离线、或反之 | 高（旧版共存核心） | 新版 SW 只清理 `worddrill-web-*`；旧版 SW 只清理 `worddrill-*` 且排除 `worddrill-web-*`；新版 SW 放行 `/legacy/` 前缀；`verify:gh-pages` 断网同时验证旧版重开 + 新开标签新版启动 |
| 12 | **`/legacy/` 导航响应可能污染新版 `INDEX_URL`**：新版 SW 的导航处理会把任何导航响应写入根 `index.html` 缓存 | 高（离线污染） | 新版 SW 在 `fetch` 最前对 `legacy` / `legacy/*` 直接 `return`；验证旧版访问后新版离线仍为 3500 词库首页 |
| 13 | **旧版目录导航的离线切换**：同一标签页断网从旧版跳回新版失败 | 浏览器语义（非缺陷） | 旧版/新版分属 `/legacy/` 与根两个 SW 作用域，新标签或 PWA 窗口可离线打开新版；文档已说明 |
| 14 | **KnownBehavior E2E 偶发失败**：原逻辑每题随机点第一个选项、最多 8 题，全错的概率约 10% | 测试稳定性 | 改为答错后从反馈/`aria-label` 记住正确答案，错词重排到队尾后按记忆作答（首轮全错概率 0.3%，第二轮必对）；`--repeat-each=3` 连续 3 次通过 |
| 15 | **旧根缓存可能"劫持"新站**：老用户旧版 SW 在根作用域留下 `worddrill-3.0.0`，其中也缓存了 `/index.html`、`/style.css`、`/manifest.webmanifest`；新版 SW 若跨缓存 `caches.match` 可能命中旧文件 | 高（升级数据/体验） | 新版 SW 全部 `caches.match` 加 `cacheName: VERSION`；`verify:migration` 模拟旧版升级后断网刷新仍为新版 |
| 16 | **首访词表预取被重复下载**：预加载用 `crossorigin=anonymous`，但 `fetch` 带 `cache:'no-cache'` 导致不命中 preload 缓存，1.7MB 词表下载两遍（弱网 +15s） | 高（性能） | `fetchText` 改为 `{ credentials:'omit' }`（默认 cache 模式）与 preload 完全匹配；基准确认 `serverHits=1`、fetch 资源 `transferSize=0` |
| 17 | **旧 SW 升级时中断新站请求**：旧版根 SW 被新 SW 替换瞬间，在途 `word_renames.json` 请求被中止，首访直接进入错误页 | 高（升级首访） | 资源请求 3 次短退避重试；监听 `controllerchange` 把已加载数据重新交给新 SW 缓存；`verify:migration` 通过 |
| 18 | **离线覆盖回退风险**：首访只缓存首屏资源后，未访问的懒加载页面/题库在离线时不可用 | 中（离线完整性） | 构建生成 `sw-assets.json`；页面就绪后 `WD_PREFETCH_CHUNKS` 后台补齐懒加载 chunk；词组/僻义/文档小数据随 SW 安装预缓存；E2E/verify 轮询确认缓存完整后再断网 |
| 19 | **重复/无效的首次加载**：SW 安装用 `cache:'reload'` 重下 JS/CSS/字体/词表；二次启动仍读 1.8MB 词表；会话页与全部次级页面打包进首屏 | 高（性能） | 安装只缓存 index/首屏（命中 HTTP 缓存）；词表由页面拉取后消息缓存；二次启动跳过词表只读 1KB 映射；会话/复习/词库/我的/报告/导入等路由懒加载；详见 `docs/performance.md` |

## 7. Impeccable 机械检测

命令（按技能要求，UI 完成后执行一次）：

```bash
# 文件扫描
impeccable detect worddrill-web-rebuild/src --json
# URL 扫描（生产预览；桌面 1440×1000 与移动 390×844 各一次）
impeccable detect http://127.0.0.1:4178 --viewport 1440x1000 --json
impeccable detect http://127.0.0.1:4178 --viewport 390x844 --json
```

- **文件扫描**：5 条，全部为 `advisory / bounce-easing`（`--ease-spring` 用于 Tab 图标微弹、开关 thumb、按压回弹、闪卡翻面）。
  - 判定：**有意保留**。来源设计系统 `pressScale`（`Spring(StiffnessMediumLow, dampingRatio=0.8)`）与 Dock 选中 `Spring(DampingRatioMediumBouncy)` 的微弹；幅度 ≤1.18×、时长 180–380ms，不产生位移/布局抖动；`prefers-reduced-motion` 下全部停用。属于产品触感而非"弹跳噱头"。
- **URL 扫描**（桌面 + 移动，最终）：**0 warning**；各仅 2 条 `advisory / bounce-easing`（同文件扫描的设计系统微弹）。
  - 迭代记录：初扫曾报 `low-contrast 3.4:1`（`#687084` on 渐变估算底 `#d0d7eb`；实际底 4.54–4.95）与过小字号（11.5px 正文 / 10–10.5px 功能标签）。最终把 light secondary/hint 压深为 `#4f5769` / `#565e70`（最坏估算底上 5.04 / 4.52，白底 7.24 / 6.50），`.rail-version` 去掉 0.9 透明度，所有 10px/10.5px 功能文字提到 11px；复扫 warning 清零。正文仍 13–16px、按钮 13–15px、移动输入 ≥16px、元信息标签 11–12px。
- 原始输出：`docs/impeccable-detect.json`、`docs/impeccable-detect-url.json`、`docs/impeccable-detect-url-mobile.json`（留档）。

## 8. 已知限制与未覆盖项

1. **Web Speech**：依赖系统/浏览器英语语音；无语音环境会提示诊断信息；自动朗读可能被自动播放策略拦截（点读按钮强制触发）。无 Android 离线语音包。
2. **复习提醒**：仅页面或已安装 PWA 打开时检查（每分钟），无法在浏览器关闭后定时；设置页与帮助中明确说明。
3. **AI 接口**：`api.zzlltt.xyz` / `worddrill-ai.netlify.app` 需允许站点来源 CORS；失败有中文提示，不影响本地导入/练习；未在 E2E 中依赖真实网络。
4. **会话恢复**：刷新会丢失进行中的队列（启动参数存 sessionStorage 可恢复启动，但进度/撤销栈在内存）；结算页不可撤销（与 Android 一致）。
5. **未迁移**：APK 更新/签名/ABI、离线语音包、桌面小组件、旧版 SQLite 迁移（仅 `worddrill-backup` v2 互通）；见 `docs/acceptance.md` §H。
6. **E2E 覆盖**：见 §3.3；12 模式逻辑由单测覆盖，E2E 覆盖核心用户旅程与关键不变量。
7. **真实设备**：E2E 使用 Edge 桌面与移动视口模拟（390×844 + 触摸），未在真实 iOS Safari / Android Chrome 上做人工走查；Safari 的 `backdrop-filter`、Web Speech、IndexedDB 行为理论兼容但未实测。
8. **旧版 web-3.0 数据**：旧版记录保存在旧版自有键（`localStorage` 的 `worddrill.*` 等），新版不会读取也不会自动迁移；仅保证旧版页在同一浏览器、同一站点来源下可继续访问旧数据。旧版功能未做改造（仅 SW 缓存清理范围兼容）。
9. **GitHub Pages 远程部署**：已推送到 <https://github.com/SpeakerC/worddrill-web> 并由 Actions 部署；旧 `main` 保留在分支 `legacy/web-3.0` 与标签 `web-3.0-legacy`，旧版同时随站点发布在 `/legacy/`。自定义域名 `wordrill.zzlltt.xyz` 实测生效（`speakerc.github.io/worddrill-web/` 302 到该域名），新版与旧版同源，旧数据保留在同一来源。真实 iOS Safari / Android Chrome 设备未人工走查。
10. **首访仍需下载约 500KB（gzip）**：JS 129KB + CSS 15KB + 字体 24KB + 高中 3500 词表 330KB；在 TTFB 4–5s、10–50KB/s 的网络上仍需数秒至十余秒，这是 GitHub Pages 链路问题，代码优化已将本地弱网冷启动从 21.0s 降到 11.1s、FCP 从 5.17s 降到 0.60s。若需进一步到 1–3s，建议 Cloudflare 代理或迁移 CDN 托管（见 `docs/performance.md §5`）。
11. **四级词表后台加载**：首访时先可练高中 3500，四级词库随后出现（弱网可能数秒）；在此之前若立刻断网，四级词库需等下次联网补齐；下次启动会继续 seed。离线完整可用需等首访缓存完成（SW 就绪 + 两本词表 + 懒加载 chunk，`verify`/E2E 均轮询确认）。

## 9. 复现步骤

```bash
cd worddrill-web-rebuild
npm ci
npm run typecheck
npm test
npm run build
npm run preview          # 终端 A：http://127.0.0.1:4178
npm run test:e2e         # 终端 B：桌面 + 移动 E2E（自动 build）
npm run verify:gh-pages  # 子路径 + 旧版 /legacy/ + 新旧 SW 缓存隔离 + 离线
npm run verify:migration # 模拟旧版用户升级（旧缓存不劫持新版 + 旧数据可读 + 双版本离线）
npm run screenshots      # 需 preview 运行中
npm run bench            # 启动性能基准（200ms RTT / 50KB/s 弱网，自动起 gzip 静态服务）
npm run bench:live       # 线上真实网络性能实测（需联网）
```

## 10. 产物索引

- 截图：`docs/screenshots/`（58 张；命名见 `docs/visual-review.md`）
- E2E HTML 报告：`docs/playwright-report/index.html`
- 检测输出：`docs/impeccable-detect.json`、`docs/impeccable-detect-url.json`、`docs/impeccable-detect-url-mobile.json`
- 验收对照：`docs/acceptance.md`
- 视觉审查：`docs/visual-review.md`
- 性能报告：`docs/performance.md`
- 部署说明：`docs/DEPLOY.md`
- 交付包：`deliverables/WordDrill-Web-v2.0.0-rc3.zip`
