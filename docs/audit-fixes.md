# WordDrill Web v2.0.0-rc5 · GA 审计修复与 Android rc4/rc5 同步对照

> 对照输入：`worddrill_v2_ga_audit_report.md`（P0=0、P1 11 项、P2 10 项、P3 3 项）与 `worddrill_dictionary_anomalies.md`；
> Android 基线：`mteacase/worddrill-v2` `main`（`7381fca` = v2.0.0-rc5，含 `f365f63` 审计修复、`d07d757` rc4、`618814b` rc5）。
> Web 版本：`2.0.0-rc5`；构建时自动注入 Service Worker 版本 `worddrill-web-2.0.0-rc5-<hash>`。

## 一、审计问题修复状态

### P1（11 / 11 已修复）

| 编号 | 问题 | 状态 | 修复要点与落点 |
| --- | --- | --- | --- |
| F-01 | 汉译英 / 易混词辨析 / 例句填词 / 词组辨析答前泄漏英文读音或音标 | ✅ | 新增 `revealsAnswerBeforeAnswer()`（`src/practice/session.ts`）：四类透题模式答前不自动朗读、隐藏「朗读发音」按钮与音标；答后恢复。`QuizBody.tsx` 用 `showIpa = !revealsAnswerBeforeAnswer(mode) || answered`、`canSpeak = canShowSpeakButton && !needsTts`（同时去重听音题重复按钮）。单测 + E2E 覆盖。 |
| F-02 | WordForms 变形表缺失（严格不规则、尾重读双写、`-ic`、备选形） | ✅ | 完整移植 Android rc5 `WordForms.kt`：`IRREGULAR_PAST` 补全 35 个严格不规则动词；`STRESS_FINAL_DOUBLING` 18 词；`IRREGULAR_PAST_ALT` 12 组备选；`-ic → -icked`；questionFor 用 pos token 判断 v/vt/vi/n；`FormQuestion.accept` 参与判分（`quizEngine.ts`）。`wordForms.test.ts` 覆盖。 |
| F-03 | 词组辨析 / 熟词僻义复用母词 ID，答错污染母词星标、错题、复习与统计 | ✅ | `specialPractice.ts` 始终生成稳定合成负 ID：词组 `-(1000 + groupIdx*10 + itemIdx)`、熟词 `-(10000 + entryIdx)`；`ord` 同步。题面词条即短语/僻义本身，不再查找母词。错题/复习/练习记录不会落到母词；结算页也不把负 ID 当作可重练错题。`specialPractice.test.ts` / `practiceSession.test.ts` / E2E 覆盖。 |
| F-04 | 复习页掌握度图例漏计 Lv.0 错词（用 `untouched` 与 `total` 不等） | ✅ | 图例/进度条/aria 改用 `masteryStats().fresh`（未学新词），四段之和恒等于 `total`；图例标「新词」（对齐 Android rc5）。`selectors` 与 E2E 校验图例合计 = 3846。 |
| F-05 | 「清空练习记录」文案承诺与实现不符 | ✅ | 保留 Android 语义（仅删除 `practiceLog` 与练习事件，星标/错题/复习排期/打卡/成就保留），将 Web 确认弹层与副标题改为准确描述：练习次数与时长清零、学习包重新抽取，其余保留。与 Android rc5 文案「清空后所有单词计为未练习，星标与错题保留」语义一致（Web 额外含打卡/成就说明）。 |
| F-06 | 备份丢失 ease / streak / practiceEvents / achievements / settings | ✅ | 备份格式升级 v3（`BACKUP_FORMAT` 不变，`version=3`，兼容导入 v1/v2）：导出 `mistakes.streak`、`review.ease`、`practiceEvents`、`achievements`、`settings`；导入恢复 streak（max）、ease（随 review 写入）、事件（追加并按五元组去重、新 ID）、成就（INSERT OR IGNORE）、设置（sanitize 后应用）。`backup.test.ts` / `store.test.ts` / E2E 覆盖。 |
| F-07 | Service Worker 导航回写/预缓存未校验响应，CORE 数据依赖手动升版 | ✅ | `public/sw.js`：导航回写要求 `response.ok && response.type === 'basic'`；index 与懒加载 chunk 校验 `type === 'basic'`；数据资源（`/data/*.json|md|txt`）走 stale-while-revalidate（缓存优先 + 后台 `no-cache` 刷新）；`VERSION` 由 `vite.config.ts` 在构建时按 `package.json version + 构建产物 hash` 自动注入，无需手动改版本。 |
| F-08 | 报告页吸底分享 CTA 遮挡热力图 | ✅ | `.list-cta` 改为普通文档流（`position: static`，去掉 sticky 与负 margin），排在热力图之后；E2E 在桌面与移动端检查 computed `position` 与包围盒不相交。 |
| F-09 | 闪卡背面缺少内边距/滚动容器，内容贴边裁切 | ✅ | `FlashcardDeck.tsx` 恢复 `.flashcard-back__scroll` 包裹层（16px 内边距 + `overflow-y:auto`）；E2E 检查 padding、`overflowY` 与标题不被裁切。 |
| F-10 | 10 个严重错词条（错义/错词头/错词性/例句反转） | ✅ | 采用 Android rc5 词库：accuse / statue / acute（替换 acut）/ abortion / diverse / fighter / twentieth / gesture / honourable / cigaret→cigarette；`word_renames.json` 同步（40 条，新增 `acut→acute`、`cigaret→cigarette`）。`builtinData.test.ts` 与 E2E 校验。 |
| F-11 | 隐私政策/开源许可裸 Markdown、Android 旧文案；AI 例句无确认 | ✅ | 重写 Web/PWA 版 `public/data/privacy.md`、`license.md`（词数、存储、Web Speech、AI 服务、许可清单）；新增安全 Markdown 解析器 `safeMarkdown.ts` + `MarkdownView.tsx`（AST 渲染，无 raw HTML，链接仅 http/https/mailto，危险协议降级文本）；`WordDetailSheet` 增加 AI 例句二次确认面板（说明发送内容/服务地址/不保存），确认后才调用，失败保留原文。`safeMarkdown.test.ts` + E2E 覆盖。 |

### P2（10 / 10 已处理，其中 1 项记录为后续优化）

| 编号 | 问题 | 状态 | 处理 |
| --- | --- | --- | --- |
| F-12 | 特殊题型错题重练忽略 wordIds；结算页误把负 ID 当可重练错题 | ✅ | `ResultView`：wrongRecords 按 `wordId + answer` 去重、`retryableWrongIds` 仅保留正 ID；特殊模式（词组/僻义）结算不显示「重练错题」，提示使用独立题库。`SessionPage.handleRetryWrong` 仅重练正 ID，特殊模式回退 `EN_ZH` 进入对应模式。 |
| F-13 | 闪卡左滑徽章文案「忘了 · 稍后再刷」与行为（加入复习）不符 | ✅ | 改为「忘了 · 加入复习」，与右滑「记得 · 下一张」对应；E2E 拖拽验证。 |
| F-14 | ZH_EN 同义干扰项导致误判；WordForms 备选形 | ✅ | 保留/确认 `addDistractor` 的释义重叠检查（`quizEngine.test.ts` 覆盖 large/big 同义排除）；WordForms 备选形纳入 accept（见 F-02）。 |
| F-15 | cet4 词性空缺、重复分号、音标逗号、词数 3793→3846 等 | ✅ 数据侧 | Android rc5 数据全量采用：cet4 4542 条、空词性 366→20；重复分号/尾标点/括号清理；音标次重音 `ˌ` 替换（剩余 `, ` 为合法异读）；`builtinData.test.ts` 记录基线。 |
| F-16 | 词数展示、about 架构描述残留 Android | ✅ | 词数 3846 / 4542 全站统一；`about.txt` / `ABOUT_FALLBACK` / `WEB_ABOUT_ROWS` 重写为 Web/PWA 架构、存储与旧版说明。 |
| F-17 | 导入/替换失败未回滚计数器与设置；书名未 trim；`parseBackupPayload` 未校验 version | ✅ | `backup.ts`：校验 `version ∈ [1,3]`，书名 trim 作为合并键；`store.ts`：导入/替换前保存计数器与设置，事务失败整体回滚，成功才更新 `nextBookId/nextWordId/nextEventId`、meta 与应用设置；`replace` 汇总文案改「恢复完成 / 已恢复」。 |
| F-18 | AI 导入无总字数上限/取消；分片部分失败静默覆盖原文 | ✅ | `smartParser.ts`：总字数上限 10,000；外部 `AbortSignal` + 30s 超时；任一分片失败整次抛错（含失败段数/原因），保留原文；`ImportPage` 增加取消按钮与「已取消 AI 解析，原文未改动」提示、字符计数与超限拦截。 |
| F-19 | 错题 CSV 公式注入 | ✅ | `csvCell` 对 `= + - @ \t \r` 开头前置 `'`；`selectors.test.ts` 覆盖。 |
| F-20 | Toast 遮挡操作按钮、组卷题型横滑、易混词副文案不符 | ✅ | `.session-toast` 抬升至 `160px + safe-area`；组卷弹窗题量行改 `chip-scroll`；`CONFUSABLE.subtitle` 改为「看中文释义，从 4 个形近易混词中选出正确英文；答错弹出双词对比」；`CustomQuizSheet` 排除词组/僻义并支持出题顺序（同 rc5）。 |
| F-21 | `package-lock.json` 硬编码腾讯云镜像（102 处），与承诺的官方源/可复现构建不符 | ✅ | 102 处 `resolved` 全部替换为 `https://registry.npmjs.org/`（integrity 不变）；工作流 `npm ci` 直接使用官方源；`package.json` 无私有 registry 配置。 |

### P3（2 项完成，1 项列入后续）

| 编号 | 问题 | 状态 | 说明 |
| --- | --- | --- | --- |
| F-22 | 导入页每次按键全量解析大文件；JSON 导入/备份无大小上限 | ✅ | `ImportPage` 180ms 防抖 + 卸载取消 + 200,000 字符上限（读取文件与文本输入双拦截）；`MinePage` 备份文件 10MB 上限、导入前按 merge/replace 分流。 |
| F-23 | 自动备份全部快照元数据塞进单条 meta 记录（最多 50 份），随份数膨胀 | ⏳ 后续 | 当前默认保留 3 份（上限可调到 50，仅极端配置下 meta 约数十 KB，不影响 IDB 读写）；拆分为独立记录会改动 `meta` 表结构并涉及旧数据迁移，风险高于收益，列入 v2.0.x 优化清单（见 `docs/architecture.md` 后续项）。 |
| F-24 | 听音题重复朗读按钮；移动端缺快捷深浅切换；Esc 退出无确认；Mine 缺覆盖恢复入口 | ✅ | 听音题 `canSpeak` 与自动朗读去重；移动端 Dock 上方新增 `.dock-theme-btn`；练习中 Esc/返回/顶栏统一走二次确认弹层；Mine 新增「覆盖恢复 JSON 备份」与确认弹层；自动快照恢复弹层确认保留。 |

## 二、Android rc4 / rc5 同步清单

### rc4（`d07d757`，动效）
- 闪卡撤销回弹动画（`.flashcard-stage.is-undo-return`）、堆叠/进度动效沿用；Result 正确率数字滚动（650ms，减少动效直接终值）与彩纸；Report 柱状图/热力图入场动画；Review 掌握度条与未来 7 天预测条 reveal；Achievements 解锁卡片柔光扫过；`prefers-reduced-motion` 全量降级。
- 底部 Dock 移动端快捷深浅切换。

### rc5（`618814b` + `7381fca`）
- **词库勘误与迁移 v2**：`words3500.json` / `words_cet4.json` / `phrase_groups.json` / `rare_meanings.json` / `word_renames.json` 全量替换为 Android rc5 数据；`store.ts` 新增 `BUILTIN_DATA_VERSION = 2`，已有 rc3 数据启动时后台重建内置词库（按词形复用 ID、`word_renames` 改名、`isBrokenExample` 替换旧例句、删除 stale 词及其进度），成功标记版本，失败下次重试；测试注入资产时不触发自动迁移。单测 `migration.test.ts` 覆盖 acut→acute 进度保留、cigaret 删除及进度清理、gesture 例句修正。
- **WordForms**：见 F-02。
- **出题顺序**：`SettingsSnapshot.practiceOrder`（SHUFFLE / BOOK / ALPHABET）与 `featuredModes`；`pickWords` / `filterQuizWordIds` 支持顺序；首页范围面板增加「出题顺序」三选与 A–Z 字母条（`letterCounts` 显示可用/总数，已刷完变淡，可取消）；A–Z 传 `startLetter`。
- **精选自定义**：`FEATURED_MODES` 默认 6 项；新增 `FeaturedModesSheet`（上移/下移/移除/添加/恢复默认/保存，至少 1 个）；首页网格按设置渲染，编辑后持久化；`Settings` sanitize 去重并保底。
- **快速筛选组卷**：可用题型排除 `PHRASE_DISTINCTION` / `RARE_MEANING`；新增出题顺序（随机/词库序/字母序）；`preserveOrder = order !== 'SHUFFLE'`；题量行横向滚动；结果列表按顺序或随机。
- **结算与重练**：见 F-12。
- **复习页**：图例「新词」、标题「复习与词库」；复习与词库分段；复习条入场。
- **文案**：首词成就「练过 1 个单词」；`RARE_MEANING` shortHint「语境选义 · 熟词僻义」；`MIXED.subtitle`；`QUIZ_SOURCE` 标签空格；清空练习记录、备份恢复、关于/帮助/隐私/许可全面更新。
- **其他**：`Confuse` tail 索引阈值 4→3、`a→ad` 词性别名；`VocabMarkdownParser` 表头识别扩展（单词/词汇/word + 释义/翻译/meaning）且词头必须含英文字母；导入/备份/快照恢复确认；AI 例句确认；`achievements` 推进（已掌握含 known 或 Lv.5+）等。

### 与 Android 的已知差异（Web 适配）
- 不提供 APK 检查更新、离线语音包、桌面小组件；以 PWA 安装、Web Speech API、浏览器通知替代。
- 隐私政策/开源许可为 Web/PWA 版（IndexedDB、GitHub Pages/EdgeOne/Netlify、AI 例句说明、前端依赖许可），不照搬 Android 权限清单。
- 备份 v3 在 Android v2 字段基础上扩展 `practiceEvents` / `achievements` / `settings`；Android 端可忽略未知字段，Web 端兼容读取 Android 导出的 v1/v2。
- 非法单词表表头与纯中文词头在 Web 端按 rc5 规则更严格过滤；字面词头 `word` + 释义「释义」的极端表头歧义沿用 Android 行为。

## 三、验证摘要

- 单元测试：`npm test` → **285 / 285**（22 文件；含 PWA chunk 错误识别 2 例）。
- 类型检查：`npx tsc --noEmit` 通过。
- 构建：`npm run build` 通过；SW 自动版本 `worddrill-web-2.0.0-rc5-<hash>`。
- E2E：**39 passed / 21 skipped / 0 failed**（60 条；桌面 30、移动 9；新增 11 条 F-01~F-24 / rc5 / 发版恢复回归），详见 `docs/qa-report.md`。
- 数据校验：`builtinData.test.ts`、`migration.test.ts`、`verify-gh-pages.mjs`、`verify-migration.mjs`。
- 线上：Actions run `51975446435`（rc5 功能）与 `52036249907`（旧 chunk 恢复修复）均 success；线上真实 Edge 冒烟通过（词库 3846/4542、版本 `v2.0.0-rc5 · WEB`、0 error）；最终线上 SW 版本 `worddrill-web-2.0.0-rc5-ee54433a`。

## 四、上线后跟进：发版后旧页面懒加载 chunk 404（F-07 延伸）

### 现象

rc5 首次上线后，浏览器控制台出现：

```text
GET https://wordrill.zzlltt.xyz/assets/ReviewPage-DQunNHWL.js net::ERR_ABORTED 404
GET https://wordrill.zzlltt.xyz/assets/CustomQuizSheet-BM-cd5u_.js net::ERR_ABORTED 404
GET https://wordrill.zzlltt.xyz/assets/BottomSheet-D7cWaepv.js net::ERR_ABORTED 404
GET https://wordrill.zzlltt.xyz/assets/ReviewPage-ezC7PgoG.css net::ERR_ABORTED 404
Uncaught Error: Unable to preload CSS for .../ReviewPage-ezC7PgoG.css
```

其中 `index-BdFI9u6U.js` 与上述 chunk 均为**上一版本**（rc3-7）的 hash 文件名，而 rc5 部署已不再包含它们；页面仍由旧 index 驱动，说明是「旧 index + 新 SW」场景。

### 根因

1. 旧页面（刷新/PWA 恢复/后台标签页）由旧 SW 的导航 stale-while-revalidate 返回旧 `index.html`；浏览器同时安装并激活 rc5 新 SW；
2. rc5 新 SW 在 `activate` 中**立即删除所有旧 `worddrill-web-*` 缓存**，旧页面随后点击懒加载路由（复习/我的等）时，旧 hash chunk 既不在新 SW 缓存、也已被服务器移除 → 404；CSS 预加载失败进一步抛出未捕获错误；
3. 旧页面本身不含恢复逻辑（代码早于本次修复），无法自动刷新。

### 修复（三层）

| 层 | 措施 | 落点 |
| --- | --- | --- |
| SW 缓存保留 | `install` 写入 `__wd_cache_meta__` 安装时间；`activate` 保留当前版本 + 最近 2 个旧 `worddrill-web-*` 缓存，仅清理更早的；旧版 `worddrill-3.0.0` 永不触碰 | `public/sw.js`（`readInstalledAt` / `pruneOldCaches`） |
| SW 旧 chunk 回退 | `/assets/*`（带内容 hash）在当前缓存未命中时，回退查询保留的旧版本缓存；旧页面可继续加载旧 JS/CSS/字体 | `public/sw.js`（`matchHashedAsset`） |
| 页面自动恢复 | 新页面监听 Vite `vite:preloadError` 与 chunk 类 `unhandledrejection`：在线时自动刷新一次（`sessionStorage` 15 秒节流，离线不刷新）；新 SW 接管后不打断 `#/session`，在离开会话后的下一次路由切换时刷新到新版本 | `src/pwa.ts`（`initChunkErrorRecovery` / `initSwUpdateOnNavigate`）、`src/main.tsx` |

### 验证

- **单测**：`tests/unit/pwa.test.ts` 覆盖 chunk 错误识别（Vite CSS 预加载、Chrome/Firefox/Safari 动态 import 文案、chunk 加载失败；忽略普通运行时错误）。
- **E2E**（`serviceWorkers: 'block'`）：拦截 `ReviewPage-*.js` 首次返回 404，点击「复习」→ 页面自动刷新一次 → 第二次请求成功 → 复习页正常渲染、`共 3846 词`、无未捕获 pageerror。
- **跨版本升级回归**（`scripts/verify-upgrade-chunks.mjs`，`npm run verify:upgrade`）：旧 dist（`worddrill-web-2.0.0-rc5-0bfc579e`）→ 新 dist（`...-ee54433a`）：
  - 旧页面等待旧缓存 46 项就绪；切换新 dist 后 `reload`，通过 `WD_GET_VERSION` 确认新 SW 已接管（controller 回复新版本），旧缓存仍保留（63 项）、新缓存 22 项；
  - 旧页面点击「复习」「我的」：旧 `ReviewPage-*.js`/CSS、`MinePage-*.js` 均 **200**（由新 SW 从旧缓存回退提供），无 pageerror；
  - 再次刷新：加载新 `index-C8ISTz9P.js`，复习页正常，最终缓存为旧 63 + 新 45；PASS。
- **专项回归**：`verify:gh-pages` PASS（新缓存 47 项、旧版 `/legacy/`、断网刷新）、`verify:migration` PASS（新 SW 版本 `worddrill-web-2.0.0-rc5-ee54433a`、新旧离线共存）；完整 E2E 见 `docs/qa-report.md §3`。
- **上线**：修复提交 `af623a4`；Actions run `52036249907` build + deploy success；随后二次修复 `e62ec20`（自动/路由切换更新 + `mobile-web-app-capable`）run `52039522528` success，最终线上 `/sw.js` = `worddrill-web-2.0.0-rc5-e0a67e4f`，首页引用 `assets/index-Dxz9B9xz.js`（200），旧 `ReviewPage-DvWvg2WQ.js` 返回 404（预期，已随旧部署移除）。

### 给仍停留在旧页面的用户

刷新一次页面（或重开 PWA）即可拿到新 `index` 与全部新 chunk；新版本 SW 已修复后续发版场景。若浏览器仍命中旧页面，可关闭该标签/PWA 后重新打开，或在「设置 → 网站数据」清除本站缓存后重开（本地学习数据在 IndexedDB，不会被清缓存动作清除；清站点数据才会丢失）。

### 二次跟进（`ee54433a` → `e0a67e4f`）：旧页面跨版本仍可能 404

`ee54433a` 上线后，用户刷新进入 rc5 首次构建的页面（`index-7h9047tP.js`，SW `0bfc579e`），随后 `ee54433a` 部署，页面点击复习/开始练习仍出现旧 chunk 404：

```text
GET .../assets/ReviewPage-DvWvg2WQ.js 404
GET .../assets/SessionPage-Bccni2fq.js 404
Uncaught TypeError: Failed to fetch dynamically imported module
```

原因与修复：

1. **旧页面（`0bfc579e`）本身不含任何恢复逻辑**：它既没有 `vite:preloadError` 自动刷新，也没有新 SW 接管后的更新逻辑；能否继续用旧 chunk 完全取决于旧缓存是否已预取完整。若用户刷新后很快点击、或预取被慢网/关闭页面打断，旧缓存缺 chunk，新 SW 的回退也无能为力。
2. **`ee54433a` 的「路由切换刷新」只监听 `hashchange`，而 React Router 的 `navigate()`/`<Link>` 走 `history.pushState`，不会触发 `hashchange`**，因此该路径实际不会刷新。
3. 最终修复（`e0a67e4f`）：
   - 新 SW 接管后（`controllerchange` 且页面原本受旧 SW 控制），若用户尚未操作、不在 `#/session`、无弹层/输入框聚焦，约 **0.7 秒后自动刷新**到新版本；
   - 若用户已操作（8 秒内有交互）或在会话中，则等待下一次路由切换：包装 `history.pushState`/`replaceState` 派发 `wd:routechange`，并监听 `popstate`/`hashchange`，离开会话即刷新；
   - 继续保留旧缓存 2 版 + 旧 chunk 回退 + `vite:preloadError` 自动刷新，覆盖旧构建页面与极端情况；
   - 同时补上 `<meta name="mobile-web-app-capable" content="yes">`，消除 Chrome 对 `apple-mobile-web-app-capable` 的弃用提示（保留 apple 标签兼容 iOS）。
4. 验证：
   - 旧构建（无更新逻辑，`9a10ab85`）→ 最终构建（`e0a67e4f`）：旧页面复习/我的 chunk 均 200、刷新后新 index `index-Dxz9B9xz.js`；`verify:upgrade` PASS；
   - 新构建旧页面（`e0a67e4f` → 仅改 SW VERSION 的 `autotest`）：无交互时新 SW 接管后自动刷新（`docsDelta=1`、marker 清除）；有交互时抑制自动刷新，点击「复习」后路由切换触发刷新并进入复习页；`errors=[]`，新旧缓存同时保留；均 PASS；
   - `verify:gh-pages` / `verify:migration` PASS；全量 E2E 见 `docs/qa-report.md`。

> 说明：仍停留在 `0bfc579e` / `ee54433a` 旧页面的用户，刷新或重开一次即可；从 `e0a67e4f` 起，后续发版不再依赖旧缓存完整性——旧页面会在新 SW 接管后自动/随路由切换更新。

## 五、控制台提示说明：beforeinstallprompt

```text
Banner not shown: beforeinstallpromptevent.preventDefault() called. The page must call beforeinstallpromptevent.prompt() to show the banner.
```

这是 Chrome/Edge 的**提示信息**（非错误）：Web 端为了在「我的 → 安装到桌面（PWA）」中使用自定义安装入口，按标准 PWA 模式在 `beforeinstallprompt` 中调用 `preventDefault()` 暂存事件，用户点击安装按钮时再调用 `prompt()`。在用户点击前，浏览器会记录这条说明；不影响安装、离线或练习。若希望使用浏览器默认安装横幅，可改为不调用 `preventDefault()`（会失去自定义入口的按需触发能力）。

## 六、其他控制台提示

- `apple-mobile-web-app-capable is deprecated. Please include mobile-web-app-capable`：已在 `index.html` 同时加入 `<meta name="mobile-web-app-capable" content="yes">`（保留 apple 标签兼容 iOS），新版本不再出现该提示。
