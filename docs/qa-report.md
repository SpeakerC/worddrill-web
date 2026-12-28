# WordDrill Web · QA 验收报告（v2.0.0-rc5）

> 执行时间：2026-12-26 ~ 2026-12-27（Asia/Shanghai）
> 构建环境：Windows 11 · Node v24.22.0 · npm 11.19.1 · Microsoft Edge（Playwright channel `msedge`）· Playwright 1.66.1
> 运行环境：Vite 8.4.6 生产构建 + `vite preview`（http://127.0.0.1:4178）；GH Pages 子路径校验使用本地静态服务（http://127.0.0.1:4180/worddrill/）；升级迁移校验 4182；弱网基准 4185
> 浏览器数据：真实 Chromium IndexedDB、localStorage、Service Worker；E2E 每个用例独立浏览器上下文（首次启动真实 seed 两本内置词库，共 8,388 词）
> 本轮范围：按 `worddrill_v2_ga_audit_report.md`（P0=0、P1 11、P2 10、P3 3）与 `worddrill_dictionary_anomalies.md` 修复 Web 端，并同步 Android `mteacase/worddrill-v2` rc4（`d07d757`）/ rc5（`618814b` + `7381fca`）；逐项对照见 [`docs/audit-fixes.md`](audit-fixes.md)。

## 1. 结论

| 项目 | 结果 |
| --- | --- |
| 类型检查 `npm run typecheck`（含测试） | ✅ 通过（0 error） |
| 单元测试 `npm test` | ✅ **290 / 290 通过**（23 文件；较 rc3 +28 用例；含发版后 chunk 恢复识别 2 例、错题永远存在错题本 5 例） |
| 生产构建 `npm run build` | ✅ 通过（首屏 JS 432.5 KB / gzip 141.5 KB；首屏 CSS 69.8 KB / gzip 15.8 KB；懒加载按需；SW 版本自动注入 `worddrill-web-2.0.0-rc5-8a02aa95`） |
| E2E 全量（Playwright + 真实 Edge，桌面 + 移动） | ✅ **40 passed / 22 skipped / 0 failed**（共 62 条：桌面 31 通过；移动 9 通过、22 个桌面专用用例 skip） |
| 新增审计/rc5/功能 E2E 回归 | ✅ 12 条（F-01、F-03、F-04、F-08、F-09/F-13、F-10、F-11、F-12、F-24、rc5 A–Z/精选/Esc、发版后 chunk 404 自动刷新恢复、错题永远存在错题本）；桌面全部通过，移动按设计 skip（F-08/F-09 桌面，F-24 仅移动通过） |
| 发版后旧 chunk 404 修复（上线后跟进） | ✅ 三层修复（旧缓存保留 2 版 + 旧 chunk 回退 + preloadError 自动刷新）；`verify:upgrade` PASS、E2E chunk 恢复通过、`verify:gh-pages`/`verify:migration` PASS；详见 `docs/audit-fixes.md §4` |
| GitHub Pages 子路径校验 `npm run verify:gh-pages` | ✅ PASS（`/worddrill/` 加载、词库、Hash 路由、SW scope、旧版 `/legacy/`、断网刷新、新旧 SW 缓存隔离） |
| 旧版升级迁移校验 `npm run verify:migration` | ✅ PASS（旧缓存不劫持新版、旧 `localStorage` 在 `/legacy/` 仍可读、新旧离线共存；新 SW 版本 `worddrill-web-2.0.0-rc5-e0a67e4f`） |
| 启动性能基准 `npm run bench`（200ms RTT / 50KB/s） | ✅ rc5 复测：冷启动 **11.37s**、FCP **0.40s**、传输 **510KB**；二次启动 **1.00s** / 传输 0KB；断网 **0.94s**（与 rc3 持平；见 `docs/performance.md §7`） |
| 数据校验 | ✅ 词库 3846 / 4542；P1 词条全部修正；空词性 20（cet4）；词组 60 组（as a result of）；僻义 207 条；`word_renames` 40 条；迁移 v2 单测覆盖 |
| 备份 v3 | ✅ 往返保留 ease / streak / practiceEvents / achievements / settings；v1/v2 兼容；version 校验；replace 清空成就；书名 trim |
| 安全 Markdown / 合规 | ✅ 隐私政策、开源许可重写为 Web/PWA 版并安全渲染（无 raw HTML；仅 http/https/mailto 链接；无裸 `##`/`**`）；AI 例句需二次确认 |
| 线上部署（GitHub Actions → Pages → 自定义域名） | ✅ Actions run [`51975446435`](https://github.com/SpeakerC/worddrill-web/actions/runs/51975446435)（`33e0659`，rc5）、[`52036249907`](https://github.com/SpeakerC/worddrill-web/actions/runs/52036249907)（`af623a4`，旧 chunk 恢复）、[`52039522528`](https://github.com/SpeakerC/worddrill-web/actions/runs/52039522528)（`e62ec20`，自动更新）、[`52316354635`](https://github.com/SpeakerC/worddrill-web/actions/runs/52316354635)（`cebf4c5`，错题永远存在错题本）均 build + deploy success；线上真实 Edge 冒烟与最终核对通过，见 §6 |
| 截图验收 | ✅ 66 张（重新生成基础 58 张 + 新增 6 张 rc5 专项 + 2 张线上 rc5 实测） |
| Impeccable 机械检测 | 文件扫描 6 条 advisory（全部 `bounce-easing`，设计系统有意保留）；URL 扫描（桌面 + 移动）**0 warning**，各 2 条 bounce-easing advisory；见 §7 |
| 阻断级缺陷 | 0 |

## 2. 单元 / 集成测试（283）

### 2.1 领域算法（`src/domain/*.test.ts`，13 文件 / 154 用例）

| 测试文件 | 用例数 | 覆盖 |
| --- | ---: | --- |
| `models.test.ts` | 10 | 元数据/枚举/默认值（含 `practiceOrder`、`featuredModes`）、`APP_VERSION=2.0.0-rc5`、`createWord`/`makeQuizItem` |
| `scheduler.test.ts` | 10 | SM-2 变体等级/间隔/ease/三档自评 |
| `streak.test.ts` | 8 | 连续打卡、日期工具 |
| `text.test.ts` | 6 | `Pos` 归一化/词性匹配、编辑距离 |
| `confusable.test.ts` | 29 | 归一化、gloss、Damerau-Levenshtein、同族、歧义、干扰项/形近词、`Pool` 索引（rc5 tail 阈值 3 与 `a→ad` 已由既有用例与新数据覆盖） |
| `quizEngine.test.ts` | 42 | 12 模式出题、选项对齐、MIXED 稳定、TTS/rich 回退、拼写诊断、CONFUSABLE/FLASHCARD/EX_SPELL/FORM；**rc5+**：FORM accept 备选形（burnt/burned）、`selectWords(shuffle=false)` 保序、ZH_EN 同义干扰项排除 |
| `wordForms.test.ts` | 5 | rc5 完整变形表：35 严格不规则 + 18 尾重读双写 + `-ic→ked` + accept（burn/awake/quit/learn）+ pos token（`n.&v.`） |
| `queue.test.ts` | 8 | `plannedTotal`、requeue、insert/remove、`next()` |
| `specialPractice.test.ts` | 15 | 真实资产 60 组 / 207 条；**始终合成负 ID**（`-(1000+g*10+i)` / `-(10000+idx)`）、不再复用母词；干扰项排除；解析容错 |
| `markdown.test.ts` | 6 | 表头/分隔/序号列/2–3 列/去重；rc5 表头扩展（单词/词汇/word + 释义/翻译/meaning）与纯中文词头拒绝 |
| `achievements.test.ts` | 5 | 8 项定义、文案（「练过 1 个单词」）、阈值、进度 |
| `safeMarkdown.test.ts` | 4 | 标题/段落/列表/表格/代码/粗体/行内代码/链接/裸 URL；raw HTML 仅文本；`javascript:`/`data:` 退化；真实隐私/许可文档无裸语法 |
| `performance.test.ts` | 6 | 8.4k 词库索引/出题性能 |

### 2.2 数据层（`tests/unit/data/*.test.ts`，6 文件 / 53 用例）

| 文件 | 用例数 | 覆盖 |
| --- | ---: | --- |
| `store.test.ts` | 23 | 首次 seed、幂等、answerWord 五表、错题连对 2 次移出、直接掌握、负 ID、快照回滚、导入富化、删库、成就、备份合并/覆盖（v3 导出含 events/settings，恢复后事件 2 条、成就 1 条，replace 文案「恢复完成」）、快照保留、内置重部署；**错题永远存在错题本**：开启后连对/自评/直接掌握/标记掌握/太简单均保留，仅移出/清空/关闭清理删除，关闭时保留未练会错题 |
| `selectors.test.ts` | 12 | 可见序号、范围抽词、每日包、掌握度、已学、组卷 7 范围（新 `order`）、学习摘要/预测/题型、成就快照（已掌握含 known）、错题 4 排序、CSV 三格式 + **公式注入中和**；已掌握词错题可留在错题本但不进每日学习包错题配额 |
| `backup.test.ts` | 9 | v3 导出（ease/streak/events/achievements/settings）、Android 样例合并、改名、roundtrip、replace 清空成就、v3 往返与去重、version 1–3 校验、书名 trim、`restore` 文案 |
| `builtinData.test.ts` | 6 | 3846 / 4542、cigaret 清理、P1 词条、例句修正、`word_renames` 40、P2 数据基线（空词性 20、重复分号/音标/括号）、词组 60（as a result of）/ 僻义 207（game/ring/sharp） |
| `migration.test.ts` | 1 | 内置迁移 v2：acut→acute 保留 ID/星标/错题/复习/练习记录；cigaret 删除并清进度；gesture 例句与释义修正；cigarette 进度保留；幂等 |
| `settings.test.ts` | 2 | `keepMistakesForever` 默认 false、仅接受布尔值；旧设置/备份缺字段回退 base（迁移安全） |

### 2.3 练习会话（`tests/unit/session/practiceSession.test.ts`，56 用例）

覆盖 rc3 全量行为 + 本轮新增：
- **F-01 透题回归**：ZH_EN / CONFUSABLE / EX_SPELL 答前 0 自动朗读、`canShowSpeakButton=false`；答后恢复按钮与朗读；EN_ZH / FLASHCARD 仍自动朗读；`revealsAnswerBeforeAnswer` 全模式断言。
- **F-03**：词组/僻义始终负 ID（即使母词存在），错题/复习不落在母词，答错后仅事件/daily；`markKnownAndSkip` 对负 ID 仅移出队列。
- 其他：F-12 所需的重练数据由结算单测/E2E 覆盖；快照、撤销、队列、并发、TTS 失败提示等保持通过。

### 2.4 次级页面与 PWA（`tests/unit/ui-secondary/` 2 文件 / 25 用例 + `tests/unit/pwa.test.ts` / 2 用例）

- `texts.test.ts`（15）：AI 提示词、帮助/关于/隐私/许可解析；about.txt rc5 版本与架构行；Web 关于行。
- `pages.smoke.test.ts`（10）：SSR 渲染 8 个次级页面 + 关键文案/无障碍标签（版本 rc5、ImportPage 按钮/上限提示等）。
- `pwa.test.ts`（2）：发版后旧 chunk 404 的错误识别（`Unable to preload CSS`、Chrome/Firefox/Safari 动态 import 失败、chunk 加载失败）与普通运行时错误排除。

## 3. E2E（Playwright + 真实 Edge）

命令：`npx playwright test`（复用 `vite preview` 4178；配置 `playwright.config.ts`：desktop-edge 1440×1000 / mobile-edge 390×844）。
结果：**40 passed / 22 skipped / 0 failed**（约 4 分钟）；桌面 31 / 31；移动 9 通过 + 22 skip（均为桌面专用流程或仅移动的 F-24 反向 skip）。
HTML 报告：`docs/playwright-report/index.html`；失败截图/轨迹目录 `docs/test-artifacts/`（本轮 0 失败）。

### 3.1 新增审计 / rc5 / 功能用例（12）

| # | 用例 | 关键断言 |
| ---: | --- | --- |
| 1 | F-01 透题防护 | 汉译英、易混词辨析：答前 `.quiz-ipa` 与「朗读发音」均 0；答后朗读按钮出现 |
| 2 | F-03 词组错题隔离 | 词组辨析「我不会」→ 错题本为空（合成负 ID 不污染母词） |
| 3 | F-04 图例口径 | 总词数 3846；图例含「新词」；四段数字之和 = 总词数 |
| 4 | F-08 报告 CTA | 桌面 + 移动：`.list-cta` computed `position=static`，其顶部不低于热力图底部 |
| 5 | F-09 / F-13 闪卡背面与左滑徽章 | `.flashcard-back__scroll` padding ≥16、`overflowY=auto`、标题不贴边；拖拽出「忘了 · 加入复习」 |
| 6 | F-10 词库勘误 | 搜索 accuse=指责；控告、statue=塑像，雕像、acute=急性的 |
| 7 | F-11 合规 + AI 确认 | 隐私政策渲染 h1/表格/链接、无 `##`/`Android 平台`；许可含 Manrope/SIL/React、无 Jetpack Compose、有代码块；AI 例句点击后出现确认面板，取消后不发送 |
| 8 | rc5 精选 + A–Z + Esc | 编辑精选取 1 → 5 卡，恢复默认 → 6 卡；字母 A→Z + 首字母 A 出题首字母为 A；Esc 确认「继续练习」保留、退出回首页 |
| 9 | F-12 特殊题型结算 | 词组辨析 10 题全错 → 结算页无「重练错题」，有「完成」 |
| 10 | F-24 移动端快捷深浅 | 仅移动：`.dock-theme-btn` 可见，点击切换 `data-theme`，再点还原 |
| 11 | 发版后 chunk 恢复 | 禁用 SW；拦截 `ReviewPage-*.js` 首次 404 → 点击「复习」触发自动刷新一次 → 第二次请求成功 → 复习页渲染、无 pageerror（仅桌面） |
| 12 | 错题永远存在错题本 | 自建 1 词词库：答错→重练答对（streak 1）→ 我的开启开关并刷新保持 → 错题本显示「错题永久保留中」→ 练习错题答对（streak 2）→ 行仍保留并显示「已练会（连对 2 次）」→ 关闭开关 → toast「1 条错题已按默认规则移出」→ 错题本空态与自动移出说明 |

### 3.2 既有用例更新与保持

- 首启词库计数：`大学英语四级 · 4542`；导入页占位符「自建词库」；导出备份 `version=3`。
- 其余 19 条桌面流程（会话、闪卡、词组、僻义、拼写、词库、错题、导入/备份、设置、清空、报告/成就/自测/组卷、KnownBehavior、旧版入口、PWA 离线）全部保持通过。
- PWA 离线用例：等待首屏 + 懒加载 chunk + 词表进入 SW 缓存后断网刷新并开始练习；rc5 数据 SWR 与自动版本注入未破坏离线。

## 4. 审计与数据修复验证摘要

| 范围 | 验证 |
| --- | --- |
| P1 11 项 | 逐项实现并在 `audit-fixes.md` 标注落点；单测（F-01/02/03/04/06/14/17/19）+ E2E（F-01/03/04/08/09/10/11）覆盖 |
| P2 10 项 | F-12~F-21 全部处理；F-21 lockfile 102 处镜像 → 官方源，`npm ci --dry-run` 通过；F-15/16 数据采用 Android rc5（`builtinData.test.ts`） |
| P3 | F-22/F-24 完成；F-23（单 meta 存快照）评估后列入 v2.0.x 优化（见 `audit-fixes.md` 与 §8） |
| 数据 | 3846 / 4542；acut 删除、acute 保留原位；cigaret 删除；phrase_groups 60 组（in the result → as a result of、call on 释义）；rare_meanings 207（game/ring/sharp 词性）；词库迁移 v2 |
| 备份 | v3 字段往返、v1/v2 兼容、version 拒绝、replace 清空成就、书名 trim、失败回滚（事务前保存计数器/设置） |
| 迁移 | 旧 rc3 数据后台重建：复用 ID/进度、改正例句、删词清进度；测试资产注入时不自动触发；失败下次重试 |

### 4.1 新功能：错题永远存在错题本

- **设置项**：我的 → 学习设置 →「错题永远存在错题本」，描述「开启后，除人为删除外，错题不会离开错题本」；`SettingsSnapshot.keepMistakesForever` 默认 `false`；随设置写入 localStorage、v3 备份导出/导入（`sanitizeSettings` 兼容旧设置与旧备份缺字段）。
- **开启语义**：除「移出单条 / 清空错题本」外，错题不会被自动移除——连对 2 次、自评「认识」累计、直接掌握（KnownBehavior）、标记已掌握、闪卡「太简单」均保留错题；已掌握词的错题仍显示在错题本（标记「已掌握」），但每日学习包错题配额仍排除 `known` 词避免重复抽到已掌握词。
- **关闭语义**：恢复默认规则，并立即清理当前已练会（`streak >= 2`）或已掌握（`known`）的错题；未练会且未掌握的错题保留；toast 报告移出条数。
- **错题本 UI**：开启时工具栏显示「错题永久保留中 · N 条」，空态说明改为「除手动移出 / 清空外不会离开」；行内状态：`known` → 已掌握（连对 N 次）；`streak >= 2` → 已练会（连对 N 次）；开启但未到 2 次 → 已连对 N 次；默认 → 已连对 N/2 次。
- **验证**：`settings.test.ts`（2）、`store.test.ts`（2 个场景覆盖保留/清理/直接掌握/标记掌握/太简单/移出/清空）、`selectors.test.ts`（已掌握词错题保留但不进每日包）、E2E 第 12 条（完整用户路径 + 刷新持久化）；帮助文档与 README/PRODUCT 已同步。

## 5. 构建 / PWA / 离线

- 构建：`tsc --noEmit -p tsconfig.app.json && vite build` 通过；生成 `dist/sw-assets.json`、非阻塞 CSS、`dist/sw.js` 注入 `worddrill-web-2.0.0-rc5-8a02aa95`（含旧缓存保留/回退与版本探测消息）；`index.html` 同时包含 `mobile-web-app-capable` 与 `apple-mobile-web-app-capable`。
- SW：安装缓存 App Shell + 小数据；导航 stale-while-revalidate（仅 `ok && basic` 回写）；数据 `/data/*` 走 SWR；懒加载 chunk 后台预取。
- 离线：`verify:gh-pages` 与 E2E 均在 SW 缓存完整后断网刷新并进入练习；`verify:migration` 验证新旧版可同时离线。
- `verify:gh-pages`：新缓存 47 项、旧版 SW scope `/worddrill/legacy/`、旧版/新版断网重载均 PASS。
- `verify:migration`：旧根缓存 `worddrill-3.0.0` 不劫持新版；升级后新缓存 `worddrill-web-2.0.0-rc5-8a02aa95`；旧标记 `keep-me` 仍在；双版本离线 PASS。

## 6. 部署与线上验证

- 提交与部署：`33e0659`（`feat: sync Android rc4/rc5 and fix GA audit P1-P3 (v2.0.0-rc5)`）推送 `main`；GitHub Actions run [`51975446435`](https://github.com/SpeakerC/worddrill-web/actions/runs/51975446435)：`build` success、`deploy` success。
- 线上地址：<https://wordrill.zzlltt.xyz/>；旧版：<https://wordrill.zzlltt.xyz/legacy/>；仓库：<https://github.com/SpeakerC/worddrill-web>。
- HTTP 检查（2026-12-27，真实线上）：`/` 200、`/sw.js` 200、`/data/words3500.json` 200、`/data/words_cet4.json` 200、`/data/privacy.md` 200、`/data/about.txt` 200、`/legacy/` 200。
- 数据核对：`words3500.json` 3846 条（`acute` 1 条、`acut` 0 条）；`words_cet4.json` 4542 条（`cigaret` 0 条）；`about.txt` 版本 `2.0.0-rc5`；`/sw.js` 自动注入 `worddrill-web-2.0.0-rc5-0bfc579e`（与本地构建一致）。
- 真实 Edge 线上冒烟（`https://wordrill.zzlltt.xyz/`，2026-12-27，直连 GitHub Pages 较慢、首次导航 180s 超时后重试成功）：
  - `h1 = 单词练习`；词库 chip `高中 3500 词 · 3846` / `大学英语四级 · 4542`；首页 6 张精选卡；侧 Rail 版本 `v2.0.0-rc5 · WEB`；
  - 范围面板：出题顺序「字母 A→Z」+ 字母 A：`字母 A 开头 · 可用 309 / 共 309 词`；
  - 隐私政策弹层：标题/表格/链接正常渲染，`WordDrill 隐私政策（Web / PWA 版）` 命中，无裸 `##`/`**`；
  - SW：scope `https://wordrill.zzlltt.xyz/`、`controller=true`、版本 `worddrill-web-2.0.0-rc5-0bfc579e`；
  - `errors = []`（0 console / page error）；
  - 截图：`docs/screenshots/live-custom-domain-new.png`（更新）、`live-rc5-range-az.png`、`live-rc5-privacy.png`。
- 网络说明：本机直连 GitHub Pages 自定义域名仍不稳定（本次首次导航 180s 超时、重试后加载成功），与 `docs/performance.md §5` 的 CDN 建议一致；页面代码与缓存策略正常。
- **上线后跟进（旧 chunk 404 修复）**：提交 `af623a4`（`fix(pwa): retain previous SW caches and recover stale lazy chunks after deploy`）推送 `main`；Actions run [`52036249907`](https://github.com/SpeakerC/worddrill-web/actions/runs/52036249907)：`build` success、`deploy` success。部署后线上核对（2026-12-27）：
  - `/sw.js` → `const VERSION = 'worddrill-web-2.0.0-rc5-ee54433a'`，含 `WD_GET_VERSION`、`matchHashedAsset`、`pruneOldCaches`；
  - `/` 引用 `assets/index-C8ISTz9P.js`（新构建，200）；旧 `assets/ReviewPage-DQunNHWL.js` 返回 404（已随旧部署移除，符合预期）；
  - `/data/privacy.md` 200；`verify:gh-pages` / `verify:migration` / `verify:upgrade` 与全量 E2E 均 PASS；
  - 说明：仍停留在旧页面（旧 `index-BdFI9u6U.js`）的标签/PWA 需刷新或重开一次；刷新后加载新 index 与新 SW，后续发版由「旧缓存保留 + 旧 chunk 回退 + preloadError 自动刷新」保护。修复细节与验证见 `docs/audit-fixes.md §4`。
- **二次跟进（旧页面跨版本仍 404 / 自动更新）**：提交 `e62ec20`（`fix(pwa): auto-refresh stale pages on SW takeover/route change; add mobile-web-app-capable`）推送 `main`；Actions run [`52039522528`](https://github.com/SpeakerC/worddrill-web/actions/runs/52039522528)：`build` success、`deploy` success。部署后线上核对（2026-12-27）：
  - `/sw.js` → `worddrill-web-2.0.0-rc5-e0a67e4f`；`/` 引用 `assets/index-Dxz9B9xz.js`（200）；`/assets/ReviewPage-DvWvg2WQ.js`（`ee54433a` 旧 chunk）返回 404（预期）；
  - `index.html` 同时包含 `mobile-web-app-capable` 与 `apple-mobile-web-app-capable`；
  - 新增：新 SW 接管后安全场景 0.7s 自动刷新、交互后/会话中在下一次路由切换（包装 `pushState`/`replaceState`，兼容 React Router）刷新；旧构建页面仍由旧缓存回退兜底；
  - 验证：`verify:upgrade`（旧构建 `9a10ab85` → 最终 `e0a67e4f`）PASS；自动刷新（`auto`）与交互后路由切换（`route`）两条升级路径均 PASS（`docsDelta=1`、新旧缓存同时保留、`errors=[]`）；`verify:gh-pages` / `verify:migration` PASS；全量 E2E **39 passed / 21 skipped / 0 failed**；细节见 `docs/audit-fixes.md §4`；
  - 说明：仍停留在 `0bfc579e` / `ee54433a` 旧页面的标签/PWA 刷新或重开一次即可；`e0a67e4f` 起后续发版会自动/随路由切换更新。
- **新功能上线（错题永远存在错题本）**：提交 `cebf4c5`（`feat(settings): add 错题永远存在错题本 option with permanent mistake retention`）推送 `main`；Actions run [`52316354635`](https://github.com/SpeakerC/worddrill-web/actions/runs/52316354635)：`build` success、`deploy` success。部署后线上核对（2026-12-28）：
  - `/sw.js` → `const VERSION = 'worddrill-web-2.0.0-rc5-8a02aa95'`；`/` 引用 `assets/index-DJ47_Pss.js`（HTTP 200，`Content-Length: 432504`，`Last-Modified: Mon, 28 Dec 2026 14:34:36 GMT`，与本地构建一致）；分段下载的 bundle 内容已包含 `keepMistakesForever` 新设置字段；
  - 本地完整验证：`npm test` **290/290**、E2E **40 passed / 22 skipped / 0 failed**（62 条）、`verify:gh-pages` / `verify:migration` PASS；新增 E2E 第 12 条覆盖设置开关、刷新持久化、连对 2 次保留、已练会状态与关闭清理；
  - 网络说明：本次直连 GitHub Pages 下载 432KB 主包仍极不稳定（150s 仅下 195KB，Range 分段请求部分成功/超时），属链路问题；部署状态、SW 版本、首页引用与资源头均已核对，与本地构建一致。

## 7. Impeccable 机械检测

命令（技能 CLI 位于 `.dsh/skills/impeccable/scripts/impeccable.cmd`）：

```bash
impeccable detect src --json
impeccable detect http://127.0.0.1:4178 --viewport 1440x1000 --json
impeccable detect http://127.0.0.1:4178 --viewport 390x844 --json
```

- **文件扫描**：6 条，全部为 `advisory / bounce-easing`（`--ease-spring` 用于 Tab 图标微弹、开关 thumb、按压回弹、闪卡翻面；`tokens.css` 的 `cubic-bezier(0.34, 1.56, 0.64, 1)` 为既有弹簧 token），本轮新增动画（闪卡撤销回弹、结算 sparkles、成就 shimmer、图表/复习条 reveal、精选/字母条）均未引入新类型问题。
- **URL 扫描**：桌面与移动均 **0 warning**，各 2 条 `bounce-easing` advisory（既有）；无对比度/溢出/触控尺寸 warning。
- 输出：`docs/impeccable-detect.json`、`docs/impeccable-detect-url.json`、`docs/impeccable-detect-url-mobile.json`。

## 8. 已知限制与后续项

1. **F-23（P3）**：自动备份仍把快照列表存在单条 `meta.auto_backup`；默认保留 3 份，仅在用户调到 50 份时 meta 变大（约数十 KB），不影响正确性；拆表/独立记录列入 v2.0.x。
2. **真实设备**：E2E 使用 Edge 桌面与移动视口模拟（390×844 + 触摸），未在真实 iOS Safari / Android Chrome 人工走查；Safari 的 `backdrop-filter`/Web Speech/IndexedDB 理论兼容。
3. **AI 接口**：`api.zzlltt.xyz` / `worddrill-ai.netlify.app` 需 CORS；本轮 E2E 只验证确认面板与取消路径，不消耗线上额度；真实生成依赖网络。
4. **网络**：GitHub Pages 链路 TTFB 4–8s、10–20KB/s 级；本地弱网基准冷启动 11.37s、FCP 0.40s；二次/离线 ~1s；建议 CDN（见 `performance.md §5`）。
5. **Android 专属**：APK 更新、离线语音包、桌面小组件、旧版 SQLite 迁移未搬；备份 v3 与 Android v2 互相兼容读取。
6. **旧版 web-3.0**：数据不自动迁移，旧版入口与旧键保留；同一标签页断网从旧版跳回新版受浏览器 SW 作用域限制。
7. **P2 数据基线**：cet4 仍有 20 条空词性、少量音标异读以 `, ` 分隔；不影响判分，已记录于 `builtinData.test.ts`，后续词库批次可继续收敛。
8. **P2 其余**：F-20 中部分易混词副文案已更新；F-22 备份 10MB 上限为前端保护，非服务端限制（本应用无服务端）。

## 9. 复现步骤

```bash
cd worddrill-web-rebuild
npm ci
npm run typecheck
npm test
npm run build
npm run preview          # 终端 A：http://127.0.0.1:4178
npx playwright test      # 终端 B：桌面 + 移动 E2E（60 条）
npm run verify:gh-pages  # 子路径 + 旧版 /legacy/ + 新旧 SW 缓存隔离 + 离线
npm run verify:migration # 模拟旧版用户升级（旧缓存不劫持新版 + 旧数据可读 + 双版本离线）
WD_OLD_DIST=<上一版本 dist> npm run verify:upgrade  # 旧页面跨部署：旧 chunk 回退 200 + 刷新切新 index
npm run bench            # 启动性能基准（200ms RTT / 50KB/s 弱网）
npm run screenshots      # 需 preview 运行中；基础验收截图
npm run screenshots:rc5  # rc5 专项截图
```

## 10. 产物索引

- 截屏：`docs/screenshots/`（66 张；新增 `desktop-33..36`、`mobile-17/18`、`live-rc5-range-az`、`live-rc5-privacy`）
- E2E HTML 报告：`docs/playwright-report/index.html`
- 检测输出：`docs/impeccable-detect.json`、`docs/impeccable-detect-url.json`、`docs/impeccable-detect-url-mobile.json`
- 审计对照：`docs/audit-fixes.md`
- 验收对照：`docs/acceptance.md`
- 视觉审查：`docs/visual-review.md`
- 性能报告：`docs/performance.md`
- 部署说明：`docs/DEPLOY.md`
- 升级回归脚本：`scripts/verify-upgrade-chunks.mjs`（`npm run verify:upgrade`）
- 交付包：`deliverables/WordDrill-Web-v2.0.0-rc5.zip`
