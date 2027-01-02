# WordDrill Web · 单词练习 v2.2.6

> 对齐 Android `v2.2.6`（commit `5e75ac3`，含 rc6 错题本升级、rc7 固定搭配与词组快刷、v2.1.0–v2.2.6 Next 英英沉浸模式）：标准模式 14 种练习题型 + 搭配/词组筛选 + 词组快刷专项卡面；Next 模式双词库 5,694 独立词条、0–7 级义项掌握度（L7 不再排期）、跨词库点词查询、7 种专项题型、渐进拼写提示、GitHub 风格热力图、已学筛选子页、CEFR 难度筛选弹层、词库分页、全英文界面（含云同步弹层）、ModeSwitcher 竖版示意图、离线优先与 PWA。
>
> **溯源声明**：Web 端初始实现来自用户提供的两份交接压缩包（`WordDrill-v2.0.0-rc3-WebHandoff.zip` 与 `WordDrill-v2-DesignSystem.zip`）；v2.0.0-rc5 起按 `worddrill_v2_ga_audit_report.md`、`worddrill_dictionary_anomalies.md` 与 Android 仓库 `mteacase/worddrill-v2` 的 rc4/rc5 提交同步（词库、WordForms、备份、新功能与文案）。**未参考工作区本地已有的任何 WordDrill Web / 源码目录**。
> 唯一例外是 `public/legacy/` 下原样托管的旧版 web-3.0 静态文件（来自本仓库历史 `main`，见 `docs/DEPLOY.md`），用于让老用户继续访问旧数据；其 Service Worker 仅做了一处缓存清理范围的最小兼容修改。

**在线使用**：<https://wordrill.zzlltt.xyz/>（GitHub Pages 自定义域名；<https://speakerc.github.io/worddrill-web/> 会 302 到该域名）
**旧版入口**：<https://wordrill.zzlltt.xyz/legacy/>（web-3.0；新站首页提示条与「我的 → 数据与备份 → 访问旧版」均可进入）

---

## 1. 快速开始

环境：Node.js ≥ 20（开发验证 Node 24）、npm ≥ 10；Playwright E2E 使用系统 Microsoft Edge（无需下载浏览器）。

```bash
cd worddrill-web-rebuild
npm install
npm run dev          # http://127.0.0.1:5178
```

生产构建与本地预览：

```bash
npm run build        # 输出 dist/
npm run preview      # http://127.0.0.1:4178
```

测试：

```bash
npm test             # Vitest：领域算法 / 数据层 / 会话（纯 Node）
npm run test:e2e     # 构建 + Playwright（Edge）桌面 & 移动端 E2E
npm run test:all     # 以上全部
npm run verify:gh-pages  # 校验 dist/ 在 /worddrill/ 子路径 + SW 作用域 + 断网刷新
npm run verify:migration # 模拟旧版用户升级：旧缓存不劫持新版、旧 localStorage 在 /legacy/ 仍可读、双版本离线共存
npm run screenshots      # 重新生成 docs/screenshots 验收截图（需先 preview）
npm run bench            # 启动性能基准（gzip 静态服务 + 200ms RTT / 50KB/s 弱网模拟）
npm run bench:live       # 线上真实网络启动性能实测（冷/热/离线）
```

> 首次打开先装载当前词库（高中 3500，3,846 词）即可开始使用，四级词库（4,542 词）随后在后台加载写入；启动页会显示进度。刷新/重启后二次启动秒开且不再读取词表 JSON。已有 rc3 数据的浏览器会在启动后后台自动迁移词库（保留进度，失败下次重试）。
> 备注：如 `4178` 或 `5178` 被占用，可改 `vite.config.ts` / `playwright.config.ts` 中端口。

### 部署到 GitHub Pages（已验证）

项目已按 GitHub Pages 子路径部署设计（`base: './'` + `HashRouter` + 相对 PWA/SW 作用域），推送到 `SpeakerC/worddrill-web` 的 `main` 后由 GitHub Actions 自动构建部署，工作流见 `.github/workflows/deploy-pages.yml`；旧版 web-3.0 随站点发布在同一来源的 `/legacy/`。完整步骤、手动 `gh-pages` 方式、其他静态托管与排查见 **[docs/DEPLOY.md](docs/DEPLOY.md)**。

```bash
# 本地模拟 GitHub Pages 子路径（/worddrill/）：数据加载 + Hash 路由 + SW + 断网刷新
npm run build && npm run verify:gh-pages
```

## 2. 技术栈

| 层 | 选型 |
| --- | --- |
| UI | React 19 + TypeScript 7 + 手写 CSS 设计系统（5 套配色 × 明暗 CSS Variables、玻璃拟态组件） + Manrope 自托管字体 |
| 路由 | React Router 7（`HashRouter`，`/#/practice` 形式；`base: './'` 相对资源，原生兼容 GitHub Pages 子路径与任意静态托管） |
| 持久化 | IndexedDB（8 张同构对象表 + `meta`），localStorage 存设置；无外部 DB 依赖 |
| 算法 | 纯 TypeScript 移植 `domain/`（与 Kotlin 1:1）：SM-2 变体、出题/判分、易混词、词形、词组/僻义题库、Markdown 解析、成就、连续打卡 |
| 语音 | Web Speech API（`speechSynthesis`），口音 `en-US` / `en-GB`、语速 0.75/1.0/1.25；失败时使用语音诊断提示 |
| PWA | 手写 `public/sw.js`（App Shell + 运行时缓存）+ `manifest.webmanifest` + 图标 PNG/SVG；支持安装到桌面 |
| 外部接口 | 智能词表解析 `/api/smart-parse`、AI 例句 `/api/example`（可多域名故障切换；失败时有明确提示，不阻断本地流程） |
| 测试 | Vitest + fake-indexeddb；Playwright（Edge）桌面 1440×1000 / 移动 390×844 |

## 3. 功能对照（Android v2.0.0-rc5 → Web）

### 3.1 一级导航

- **练习** `/#/practice`
- **复习** `/#/review`
- **词库** `/#/library`
- **我的** `/#/mine`
- 移动端 `< 1024px`：底部悬浮毛玻璃 Dock；桌面 `≥ 1024px`：左侧玻璃 NavigationRail（附快捷深浅切换）。
- 二级页面：`/#/session`、`/#/mistakes`、`/#/learned`、`/#/starred`、`/#/blocked`、`/#/report`、`/#/achievements`、`/#/vocab-test`、`/#/import`；未知路径 404。
- 使用 Hash 路由的原因：GitHub Pages 等纯静态托管不支持 SPA history fallback，Hash 路由保证任意路径刷新不 404、部署到子路径无需服务端配置。

### 3.2 12 种练习模式

| 模式 | 规则要点 |
| --- | --- |
| 闪卡快刷 `FLASHCARD` | 3D 翻面；左滑「忘了」/ 右滑「记得」；**本轮不重练**；会话内**不限步数撤销**（含「太简单，不再练」），完整回滚 words/review/mistakes/practice_log/daily/practice_event；卡片可拖拽、按钮、键盘（Space / ← / → / Ctrl+Z）三通道 |
| 混合题型 `MIXED` | 同一单词在同一会话内题型稳定；依据可用的 TTS/丰富题型与例句动态选择 |
| 易混词辨析 `CONFUSABLE` | 形近词 4 选 1；答错弹出双词 LCS 差异标亮对比；可点读 |
| 词组辨析 `PHRASE_DISTINCTION` | `phrase_groups.json` 60 组 × 4 条；同族 4 选 1 语境填空；答后展开全组 4 条对比并点读；出题不自动朗读答案；独立于词库，未匹配词回退负数合成 ID |
| 熟词僻义 `RARE_MEANING` | `rare_meanings.json` 207 条；语境 4 选 1，干扰项排除常见义 token；答后「常见义 vs 本句僻义」双栏；同样支持独立题库与负数合成 ID |
| 英译汉 `EN_ZH` / 汉译英 `ZH_EN` | 4 选 1；答对/答错反馈 + 秒答（≤3s）标记；可选显示其余选项释义 |
| 听音选义 `LISTEN_ZH` / 听音拼写 `LISTEN_SPELL` | 依赖朗读；关闭朗读后模式卡禁用并提示 |
| 单词默写 `ZH_EN_SPELL` | 看中文拼英文；首字母提示；错拼诊断（编辑距离、fe/ie、-tion/-sion、双写等） |
| 例句填词 `EX_SPELL` / 词形变化 `FORM` | 自建词库若缺少数据则禁用（提示「自建词库暂不支持」）；FORM 支持不规则动词过去式与不规则名词复数 |
| 其他模式答错 | 每词每会话**追加到队尾重练一次**（与闪卡不同） |

### 3.3 核心行为不变量

- **KnownBehavior**：`ENTER_REVIEW`（默认）/ `FLASHCARD_DIRECT_MASTER`（仅闪卡「记得」直接掌握）/ `ALL_DIRECT_MASTER`（所有模式答对直接掌握）。直接掌握会 `known=1` 并清除 review/mistakes，仍计 practice_log / daily / event。
- **SM-2 变体**：等级 0–7；间隔 `[1,2,4,7,15,30,60]` 天；答对 `level+1`、答错 `level=0` 且 1 天后重来；`ease` 默认 2.5，区间 1.3–3.0；自评：认识 +0.10 / 模糊 -0.14（level≥1，间隔 1 天）/ 忘了 -0.20（level=0，1 天，并记错题）。`nextDueAt` 使用**当前 ease** 计算间隔（与 Kotlin 一致）。
- **错题**：答错 `wrong+1`、`streak=0`；默认同一词连对 2 次自动移出；自评「认识」也累计连对并可能移出；「忘了」记错题。可在「我的 → 学习设置 → 错题永远存在错题本」开启保留（字段 `keepMistakesPermanently`，对齐 Android rc6+）：开启后连对、自评「认识」、直接掌握均保留错题（标记已掌握 / 闪卡「太简单」属于明确操作仍移出；仅移出 / 清空可删除），每日学习包只抽待巩固错题（`streak < 2`），错题本仍显示全部；关闭后恢复自动移出规则，已有错题不立即清理，下一次答对达到 2 次时移出。
- **掌握度五桶**（排除 blocked）：新词（known=0 & level=0）/ 学习中（level 1–2）/ 熟悉（level 3–4）/ 已掌握（known=1 或 level≥5）/ 从未练过（无 practice_log & known=0）。
- **每日学习包**：到期复习 → 错题 → 新词，按配额去重抽取（默认复习 30 / 错题 10 / 新词 20）。
- **成就（8 项）**：首个单词 1、100 词、500 词、连续 3/7/30 天、掌握 50 词、3 秒内答对 20 题；解锁后不重复计入。
- **负数合成 ID**：仅 `daily.answered/correct` 与练习事件之外不写 words/review/mistakes/practice_log；不显示星标/笔记按钮。

### 3.4 其他功能

- **练习页**：每日学习包（环形进度、待复习/错题/新词标签、已掌握数、CTA）、考试倒计时与每日建议词量、题库切换、快速开练条、题量 10/20/30/50 + 自定义 1–200、序号范围（按可见序号，屏蔽词自动重排）、**出题顺序（随机 / 词库序 / 字母 A→Z）与 A–Z 首字母筛选（显示各字母可用词数）**、允许重复、模式分组、**编辑精选（自定义首页展示模式与顺序，至少 1 个，可恢复默认）**、模式卡片禁用提示。
- **复习页**：待复习数 + 立即复习、四段掌握度条与图例（图例「新词」合计等于总词数）、错题本/已学过/星标/已屏蔽入口、学习报告/成就/词汇量自测、快速筛选组卷（支持出题顺序，排除词组/僻义题型）。
- **词库页**：搜索（英文/释义）、词库切换、首字母/词性筛选、星标、详情底部卡片（双音标、例句/AI 例句需二次确认、助记、形近词对比、屏蔽、练这个词）、词库管理（删除自建、重新部署内置并保留进度）、Markdown 导入（防抖 + 上限） + AI 智能解析（可取消、失败保留原文）、增量加载。
- **我的**：每日目标、配额、考试、KnownBehavior、**错题永远存在错题本**、自评、干扰项变化、选项释义、朗读/口音/语速/诊断、复习提醒（浏览器通知）、**云同步**、JSON 备份导入/导出（v3）与覆盖恢复、自动快照、清空练习记录、配色、深浅、PWA 安装、帮助、隐私政策/开源许可（安全 Markdown 渲染）、关于。
- **云同步**（可选，默认关闭；对齐 Android v2.0.0 / `wdsync` v1 协议）：无账号高熵同步码（100-bit 熵，`SHA-256("worddrill-sync-v1:" + 同步码)` 隔离）；创建新空间 / 绑定已有同步码（云端 404→上传本地；本地空→无感恢复；双端均有数据→智能合并或云端覆盖）；4 秒防抖自动推送、前台 2 分钟节流检查、online 补传、pagehide 尽力补传；409 冲突用内联快照合并重试（最多 2 次）；支持立即同步、以云端/本地覆盖、回滚上一版、解除绑定；同步码脱敏显示/复制。快照 v3 仅含跨端设置与 `settingsUpdatedAt`，`practiceEvents` 仅本地保留；Android 新增字段（`phraseProgress`、`nextData`、Next 偏好等）通过 extras 原样透传。
- **错题本**：最近错的/错得最多/最该复习/按字母；移出；清空；CSV 三种格式（带 BOM，公式注入防护）；重练错题；开启「错题永远存在错题本」后显示「已练会 / 已掌握」状态并保留，直到手动移出/清空（或 `setKnown` 等明确操作）。
- **已学过**：全部/还没掌握/已掌握/易忘；恢复练习/屏蔽；统计摘要。
- **学习报告**：连续打卡/今日进度/累计答题/平均反应；7 天练习量柱图；未来 7 天到期预测；180 天热力图；近 30 天题型正确率；高频错词；分享打卡图（Canvas 1080×1080 → 预览/下载/Web Share）。
- **词汇量自测**：随机 30 词；认识/不认识；估算公式 `floor(totalPool × known / sampleSize)`；可重测。
- **导入**：新建/追加；文件（.md/.markdown/.txt）/ 剪贴板 / 文本；180ms 防抖实时解析预览、200,000 字符上限；复制 AI 提示词；AI 智能解析（总上限 10,000 字、分片 300 字、递归二分、多域名故障切换、进度与取消、任一分片失败不覆盖原文）；保存导入与富化（同名词继承音标/搭配/例句）。
- **审计修复**：见 [`docs/audit-fixes.md`](docs/audit-fixes.md)（F-01~F-24 状态与 Android rc4/rc5 同步清单）。
- **交接文档**：见 [`HANDOFF.md`](HANDOFF.md)（当前现状、云同步实现与协议、错题永久保留、Android v2.1.x 未同步清单、发版流程与踩坑）。

## 4. 数据模型与持久化

IndexedDB 数据库：`worddrill_web`（version 1）。对象表与 Android SQLite 表同名同语义：

| store | 主键 | 字段（Web camelCase） | Android 对应 |
| --- | --- | --- | --- |
| `books` | `id` | `id, name, builtin, createdAt` | `_id, name, builtin, created_at` |
| `words` | `id` | `id, bookId, ord, word, pos, meaning, starred, blocked, known, example, phoneticUs, phoneticUk, phrases, note, createdAt` | v11 `words` |
| `mistakes` | `wordId` | `wordId, mode, wrong, lastAt, streak` | `mistakes` |
| `practice_log` | `wordId` | `wordId, times, lastAt` | `practice_log` |
| `daily` | `date` | `date, answered, correct` | `daily` |
| `review` | `wordId` | `wordId, level, dueAt, lastAt, lapses, ease` | `review` |
| `practice_event` | `id`（自增） | `id, wordId, mode, correct, elapsedMs, at` | `practice_event` |
| `achievements` | `key` | `key, unlockedAt` | `achievements` |
| `meta` | `key` | `key, value`（seed 版本、自增序号、自动备份快照） | Android 文件/偏好 |

- 设置存于 localStorage `worddrill-web-settings-v2`（原始 settings JSON）；首屏内联脚本在绘制前恢复 `themeMode`/`colorPalette`，无闪白。
- 内置书 ID 固定 `1`（高中 3500 词）/ `2`（大学英语四级）；内置词 ID：`1..N` 与 `10001..`；自建书从 `20001`、自建词从 `200001` 起（meta 持久化计数器）。
- 被屏蔽词保留在 `words` 中；练习范围按「可见序号」计算（同一本书内按原始 `ord` 排序、排除 blocked 后从 1 重编号），与 Android `visibleIndex` 语义一致。
- 备份格式 `worddrill-backup` v3 在 Android v2 字段基础上扩展 `practiceEvents`、`achievements` 与 `settings`，Web 端兼容读取 v1/v2 并导出 v3；`word_renames.json` 用于导入时旧词 → 新词归一。
- 内置数据版本 `BUILTIN_DATA_VERSION = 2`：检测到旧内置数据时后台按词形映射重建（保留 ID 与进度、替换错误例句、清理已删除词），成功后记录版本；`acut→acute`、`cigaret` 删除均由迁移与 `word_renames.json` 处理。
- 自动快照保存在 `meta.auto_backup`，默认每 6 小时最多一份、保留 3 份；启动时按设置自动补一份，可在「我的 → 自动备份与快照」手动存/恢复/清理。

### 4.1 备份字段（与 Android 互通）

```json
{
  "format": "worddrill-backup",
  "version": 3,
  "exportedAt": 1798000000000,
  "books": [{ "name": "我的词表", "words": [{ "w": "example", "pos": "n.", "m": "例子", "star": false, "block": false, "ex": "...||...", "us": "...", "uk": "...", "ph": "...", "known": false, "note": "..." }] }],
  "mistakes": [{ "w": "abandon", "wrong": 2, "mode": "EN_ZH", "lastAt": 1798000000000, "streak": 1 }],
  "starred": ["abandon"], "known": ["a"], "blocked": [],
  "daily": [{ "d": "2026-12-25", "a": 30, "c": 26 }],
  "review": [{ "w": "abandon", "level": 2, "dueAt": 1798200000000, "lastAt": 1798000000000, "lapses": 0, "ease": 2.5 }],
  "practice": [{ "w": "abandon", "times": 3, "lastAt": 1798000000000 }],
  "notes": [{ "w": "abandon", "note": "a-不 + bandon-控制 → 放弃" }],
  "practiceEvents": [{ "w": "abandon", "mode": "EN_ZH", "correct": true, "elapsedMs": 1200, "at": 1798000000000 }],
  "achievements": [{ "key": "first_word", "unlockedAt": 1798000000000 }],
  "settings": { "dailyGoal": 30, "practiceOrder": "SHUFFLE", "featuredModes": ["FLASHCARD", "CONFUSABLE", "PHRASE_DISTINCTION", "RARE_MEANING", "EN_ZH", "ZH_EN_SPELL"] }
}
```

## 5. 算法与领域层（`src/domain/`）

| 模块 | 内容 |
| --- | --- |
| `models.ts` | 元数据/枚举（string union）、Word/Book/进度行/设置/统计 DTO、`createWord`、`makeQuizItem`、`SETTINGS_DEFAULTS` 等 |
| `scheduler.ts` | `ReviewScheduler`（正确/三档自评重载） |
| `quizEngine.ts` | `QuizEngine`：12 模式出题、干扰项多样化、spell 诊断、hint、秒答、混合稳定题型 |
| `confusable.ts` | `Confuse`：归一化、Damerau-Levenshtein、正交/释义相似度、歧义排除、干扰项与形近词挑选、`Pool` 索引 |
| `wordForms.ts` | `WordForms`：不规则过去式/复数表 + 规则推导 |
| `specialPractice.ts` | `SpecialPracticeLoader`：词组/僻义解析、负 ID、词库匹配、选项过滤 |
| `queue.ts` | `PracticeQueue`：`plannedTotal`、`requeue`、`removeAt/insertAt`、`next()` |
| `markdown.ts` | `VocabMarkdownParser` |
| `achievements.ts` / `streak.ts` / `dates.ts` | 成就定义与进度、连续打卡、本地日期工具 |
| `text.ts` | `Pos`（词性归一化/筛选）、`TextDistance` |

> 纯逻辑模块不依赖 DOM/IDB/网络，可在 Node/Vitest 中直接测试；测试位于 `src/domain/*.test.ts` 与 `tests/unit/`。

## 6. 数据层（`src/data/`）

| 模块 | 职责 |
| --- | --- |
| `idb.ts` | IndexedDB 封装（可降级内存存储；`openDb/getAll/get/put/bulkPut/delete/clear`） |
| `assets.ts` | 加载 `/data/*`（词库、题库、重命名、about、隐私、许可），解析并缓存 |
| `settings.ts` | 设置读写、clamp/校验、早期主题读取 |
| `selectors.ts` | 纯选择器：可见词/范围抽词/搜索/组卷筛选/错题/已学/每日包/到期/统计/预测/热力/CSV |
| `backup.ts` | 导出/合并导入/覆盖恢复/下载；`worddrill-backup` 严格字段与总结文案 |
| `store.ts` | 单一外部 store（`useSyncExternalStore`）：启动 seed、所有写操作、乐观 state + 持久化、快照回滚、成就、自动快照、重新部署、导入 |
| `smartParser.ts` | 智能解析 300 字分片、多域名轮询、递归二分（最多 3 层）、错误中文化；`ExampleClient` 例句请求 |
| `tts.ts` | Web Speech 封装、发音诊断、错误回调 |
| `shareCard.ts` | Canvas 1080×1080 打卡图、下载、Web Share |
| `reminder.ts` | 浏览器通知权限与到点提醒（页面/PWA 打开时） |

## 7. 快捷键与手势

| 场景 | 操作 |
| --- | --- |
| 闪卡 | `Space` / 点击卡片：翻面；`←` 或点「忘了」：左滑忘了；`→` 或点「记得」：右滑记得；`Ctrl/Cmd+Z` 或顶栏撤销：撤销上一张（不限步数）；拖拽卡片：超过 105px 触发对应方向，松手未达阈值回弹 |
| 选择题 | `1–4` 或 `A–D` 选择；答后 `Enter` 下一题 |
| 拼写题 | 输入后 `Enter` 提交；答后 `Enter` 下一题 |
| 标签页/弹层 | `Tab` 循环、`Esc` 关闭弹层、关闭后焦点归还；输入框内不劫持快捷键 |
| 按钮/链接 | 所有可交互控件支持 Tab + Enter/Space；可见 `:focus-visible` |

## 8. PWA / 离线

- `public/manifest.webmanifest`：`display: standalone`、相对 `start_url: ./` / `scope: ./`、主题色、图标（192/512/maskable）。
- `public/sw.js`（构建时自动注入 `worddrill-web-2.0.0-rc5-<hash>`；无需手动升版）：
  - **安装**：只预缓存 App Shell（`index.html`、首屏 JS/CSS/字体、图标、manifest、约 40KB 的题库/文档小数据），不再重复下载 1.7MB 词表；懒加载 chunk 清单（构建产物 `sw-assets.json`）由页面就绪后发 `WD_PREFETCH_CHUNKS` 在后台补齐；
  - **导航**：stale-while-revalidate —— 已缓存 `index.html` 时立即返回（二次启动/弱网秒开），后台拉取新版本、先缓存新资源再替换 index；
  - **静态资源**：cache-first（限定 `cacheName: VERSION`，`ignoreVary: true`）；首次访问由页面拉取词表后通过 `WD_CACHE_URLS` 交给 SW 缓存（通常命中 HTTP 缓存，不产生双倍下载）；
  - **数据文件**（`/data/*.json|md|txt`）：stale-while-revalidate，缓存优先并后台 `no-cache` 刷新，词库/文档更新后下一次打开即生效；
  - 导航回写与缓存仅在 `response.ok && response.type === 'basic'` 时发生，避免缓存错误页或 opaque 响应。
  - 版本变更时保留当前版本 + 最近 2 个旧版本 `worddrill-web-*` 缓存（旧版 `worddrill-3.0.0` 永不清理）；`/assets/*` 旧 hash chunk 未命中当前缓存时回退旧缓存，避免发版后仍打开的旧页面懒加载 404；
  - 新页面监听 Vite `vite:preloadError`/动态 import 失败，在线时自动刷新一次恢复（15 秒节流；离线不刷新）；新 SW 接管后若用户尚未操作且不在练习会话，约 0.7 秒自动刷新到新版本，否则在离开会话的下一次路由切换时刷新（包装 `pushState`/`replaceState`，兼容 React Router）；详见 `docs/DEPLOY.md §6` 与 `docs/audit-fixes.md §4`。
- 安装入口：「我的 → 安装到桌面（PWA）」；若浏览器未提供 `beforeinstallprompt`，会提示通过浏览器菜单「安装应用 / 添加到主屏幕」。
- 离线使用：首次访问（等待 SW 激活且缓存完成，含首屏 + 懒加载 chunk + 两本词表）后可断网打开任意页面；内置词库、JS/CSS、题库/文档均在本地；AI 解析/例句需要网络。
- 新旧版共存：新版 SW（scope 根路径）完全放行 `/legacy/` 前缀，且所有缓存查找限定 `cacheName: VERSION`（避免命中旧缓存 `worddrill-3.0.0` 里同名的 `/index.html`、`/style.css` 等）；旧版 SW（scope `/legacy/`）使用独立缓存 `worddrill-3.0.0`；两侧激活时都只清理自己命名空间的缓存，互不删除，因此两版可同时离线使用。同一标签页内断网从旧版跳回新版需联网（浏览器 SW 作用域语义），新开标签/PWA 窗口可离线打开新版。
- 部署：任何静态托管均可（`dist/`）；GitHub Pages 见 [docs/DEPLOY.md](docs/DEPLOY.md)；`npm run verify:gh-pages` 已在 `/worddrill/` 子路径下验证加载、SW 作用域与断网刷新。

### 8.1 启动性能（代码层优化）

首访/弱网优化（详见 [docs/performance.md](docs/performance.md)，含诊断、基准与线上实测）：

- **静态首屏 + 非阻塞 CSS**：`index.html` 内联启动页与关键样式，外部 CSS 以 `preload as=style` 加载；FCP 5.17s → **0.60s**（弱网基准）。
- **词表预加载 + 首屏只等高中 3500**：HTML 解析阶段预取 `words3500.json`（与 JS 并行）；四级词表（923KB）在应用就绪后后台加载写入；二次启动完全不读词表 JSON。
- **路由懒加载**：首屏只同步练习页，会话/复习/词库/我的/报告/导入等拆 chunk；主 JS 550KB→**398KB**（gzip 172→129KB），首屏 CSS 134KB→**64KB**（gzip 25→15KB）；就绪后预取会话页与懒加载 chunk。
- **SW 缓存策略**：导航缓存优先 + 后台更新；首访词表不重复下载；升级时修复旧 SW 抢占导致的请求中断（重试 + `controllerchange` 重新交接数据）。
- 基准（200ms RTT / 50KB/s）：冷启动 21.0s → **11.1s**、传输 981KB → **502KB**、FCP 5.17s → **0.60s**；二次启动 ~0.96s、FCP 0.46s、传输 0KB。

> 若目标网络对 GitHub Pages 仍很慢（TTFB 4–5s、单文件 10KB/s 级），代码优化之外建议加 Cloudflare 代理或迁移到 Cloudflare Pages / Vercel / Netlify，详见 `docs/performance.md §5`。

### 8.2 旧版入口（保留旧数据）

- 旧版 web-3.0 的静态文件原样托管在 `public/legacy/` → 构建到 `dist/legacy/` → 线上 `<站点>/legacy/`，与新版**同源**；旧版数据保存在同一浏览器的 `localStorage`（`worddrill.*`）与旧版 IndexedDB 中，**新版不会读取或覆盖**，旧版记录因此得以保留。
- 入口：① 首页顶部提示条「旧版记录还在，可随时切回 → 访问旧版」（可关闭，关闭后不再自动出现）；② 我的 → 数据与备份 → 「访问旧版（保留旧数据）」；③ 我的 → 关于 → 「访问旧版（v3.0）」；④ 使用帮助「六、数据与备份」有说明。
- 旧版 PWA 仍可单独安装（manifest scope 为 `/legacy/`）；旧版 SW 仅负责 `/legacy/` 下的离线缓存。
- 说明：旧版记录仅在同一浏览器、同一站点来源下可见；换浏览器、清站点数据或换域名后不会跟随。旧版数据格式（web-3.0）与新版（Android v2 同构）不同，暂不自动迁移；如需要可先从旧版导出备份/继续使用旧版。

## 9. Web 端适配与已知边界

1. **TTS**：依赖浏览器/系统语音（推荐 Edge / Chrome）。若系统无英语语音，会提示安装语音数据；不支持离线语音包 APK。自动朗读在浏览器阻止自动播放时可能静默失败，可点击朗读按钮触发。
2. **复习提醒**：浏览器后台定时通知无法保证；页面或已安装 PWA 打开时按下一次检查补发，设置页有明确提示。
3. **AI 接口 CORS**：`api.zzlltt.xyz` / `worddrill-ai.netlify.app` 需允许 Web 来源；若 CORS 受阻，导入仍可手动/粘贴，例句可稍后重试；可在设置中改 `smartParseUrl`（未在「我的」暴露全部字段时可通过备份/设置或后续扩展）。错误提示会保留原因。
4. **会话恢复**：刷新会丢失进行中的队列（启动参数存 sessionStorage 可恢复启动，但会话进度在内存）；结算页不可撤销（与 Android 一致）。
5. **Android 专属**：APK 更新、签名/混淆/ABI、桌面小组件、离线语音包、旧版 SQLite 迁移未搬；仅保证 `worddrill-backup` v2 双向互通。
6. **长列表**：词库增量渲染；错题/已学列表按需全量（通常较小）。
7. **浏览器兼容**：目标现代 Chromium / Firefox / Safari（ES2022、`backdrop-filter`、IndexedDB、Web Speech）。不支持 IE。
8. **隐私**：无遥测、无账号；除显式触发的 AI 解析/例句与主动开启的云同步外不发起网络请求（词库/静态资源由本站加载）。云同步默认关闭，仅在用户创建/绑定同步码后传输跨端快照；隐私政策 3.7 已披露同步码、服务提供方、存储与删除方式。

## 10. 目录结构

```text
worddrill-web-rebuild/
├── README.md / PRODUCT.md / DESIGN.md / HANDOFF.md
├── LICENSE                      # GNU GPL v3.0（与 Android 原项目一致）
├── docs/
│   ├── architecture.md          # 团队接口契约与实现规格
│   ├── DEPLOY.md                # GitHub Pages / 静态托管部署与排查
│   ├── acceptance.md            # Android 交接要求 → 实现/验证对照
│   ├── qa-report.md             # 自动化与人工验收记录
│   ├── performance.md           # 启动性能诊断、优化与基准对比
│   ├── visual-review.md         # 截图视觉审查
│   ├── screenshots/             # 验收截图
│   └── playwright-report/       # E2E HTML 报告
├── handoff/                     # 用户提供的 Android 交接包（原始）
├── design/                      # 用户提供的设计系统包（原始）
├── public/
│   ├── data/                    # 词库/题库/文案资源（来自 handoff assets）
│   ├── legacy/                  # 旧版 web-3.0 静态文件（同源 /legacy/，保留旧数据）
│   ├── icons/                   # PWA 图标（SVG + PNG）
│   ├── manifest.webmanifest
│   ├── sw.js / .nojekyll
├── scripts/                     # 图标转换/渲染、GH Pages/迁移校验、性能基准、验收截图
├── src/
│   ├── domain/                  # 纯算法（含 *.test.ts）
│   ├── data/                    # IDB、selectors、store、backup、TTS、AI、share
│   ├── components/              # 图标、UI 原语、BottomSheet、ExtraCards、Shell
│   ├── pages/                   # 各页面 + 页面级 CSS
│   ├── practice/                # 启动协议 + 会话控制器
│   ├── styles/                  # tokens/base/components
│   ├── App.tsx / main.tsx / pwa.ts
├── tests/e2e/                   # Playwright 用例
└── dist/                        # 生产构建产物（npm run build 生成）
```

## 11. 交付与验证

- 交付包含：源码、`dist/` 构建、`docs/` 报告与截图（含 `docs/audit-fixes.md`）、离线 zip（`deliverables/WordDrill-Web-v2.0.0-rc5.zip`）；旧版 web-3.0 同时保留在 `public/legacy/` 与远端分支 `legacy/web-3.0`。
- 验证命令：`npm run typecheck`、`npm test`、`npm run test:e2e`、`npm run build`、`npm run verify:gh-pages`、`npm run verify:migration`、`npm run bench`。
- GitHub Pages 部署：见 `docs/DEPLOY.md`（Actions 自动发布 / `gh-pages` 手动发布 / 子路径校验）。
- 详细对照见 `docs/acceptance.md`，自动化与人工结果见 `docs/qa-report.md`。

## 12. 许可与致谢

- 应用代码遵循 Android 项目的 GPLv3 许可（根目录 [`LICENSE`](LICENSE)，与交接包 `source/LICENSE` 一致）；内置词库/题库来自原项目开源资产，仅供学习交流，准确性不做保证。
- 设计系统、图标与原始文案版权归 WordDrill 原作者（zlt mtc）所有；本仓库仅作 Web 端重构实现。
