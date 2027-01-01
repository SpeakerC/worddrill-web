# WordDrill Web 验收对照（Android v2.0.0-rc5 → Web）

> 状态图例：✅ 已实现并验证 · 🟡 已实现待复核 · ➖ 按设计不做（Web 适配说明）。
> 最终结果与证据见 `docs/qa-report.md`、`docs/screenshots/`、`docs/playwright-report/`。
> 审计与 rc4/rc5 同步逐项对照见 [`docs/audit-fixes.md`](audit-fixes.md)。

## A. 信息架构与页面

| 要求（交接文档） | 实现 | 状态 |
| --- | --- | --- |
| 一级导航 4 Tab：练习 / 复习 / 词库 / 我的 | `AppShell` + `App.tsx`；窄屏底部悬浮 Dock、宽屏左侧 NavigationRail | ✅ |
| `session` 练习主会话（12 模式） | `SessionPage` + `PracticeSession` + `QuizEngine` | ✅ |
| `mistakes` 错题本（4 排序） | `MistakesPage`；RECENT/WRONG/DUE/ALPHABET | ✅ |
| `learned` 已学（全部/还没掌握/已掌握/易忘） | `LearnedPage` | ✅ |
| `starred` / `blocked` 列表 | `WordListPage` | ✅ |
| `report` 学习统计（打卡柱图、题型正确率、连续打卡） | `ReportPage`（7 天柱图、7 天预测、180 天热力、30 天题型、高频错词、分享图） | ✅ |
| `achievements` 8 个内置成就 | `AchievementsPage` | ✅ |
| `vocab_test` 词汇量自测 | `VocabTestPage`（30 词抽样） | ✅ |
| `import` 词表导入（Markdown 表格 + AI） | `ImportPage` + `SmartParser` | ✅ |
| 404 / 深链 | Hash 路由（`/#/...`）+ 未知路径 404 卡片；GitHub Pages 子路径刷新不 404 | ✅ |
| GitHub Pages 部署 | `base: './'` + HashRouter + 相对 SW/manifest；Actions 工作流；`verify:gh-pages` 子路径 + 断网校验 | ✅ |
| 旧版入口（防旧数据丢失） | 旧版 web-3.0 原样托管于同源 `/legacy/`；首页提示条（可关闭）+ 我的 → 数据与备份 → 访问旧版 + 关于 + 帮助；旧版记录保留在本机旧键；新旧 SW 缓存互不删除 | ✅ |
| 启动性能（弱网） | 首屏静态启动页 + 非阻塞 CSS；预取高中 3500 + 四级词表后台加载；路由懒加载；SW 导航缓存优先 + 后台更新；二次启动跳过词表 JSON；见 `docs/performance.md` | ✅ |

## B. 12 种练习模式

| 模式 | 关键规则 | 实现 | 状态 |
| --- | --- | --- | --- |
| FLASHCARD | 翻面/例句/短语/笔记；左滑忘/右滑过；**不重练**；**不限步数撤销**；太简单 | `FlashcardDeck` + `PracticeSession`；3D 翻面 + 拖拽 + 按钮 + 键盘；快照回滚 5 表 | ✅ |
| MIXED | 多题型混出；同词同会话题型稳定 | `QuizEngine.pickMixed` 基于 word.id 稳定哈希；TTS/rich 过滤 | ✅ |
| CONFUSABLE | 形近词 4 选 1；答错双词对比 | `Confuse` + `ConfusableComparisonCard`（LCS 标亮） | ✅ |
| PHRASE_DISTINCTION | 60 组/240 条；同族 4 选 1；答后全组对比+点读；不自动读答案；始终合成负 ID | `SpecialPracticeLoader` + `PhraseFamilyCard`；自动 TTS 排除该模式；F-03 修复 | ✅ |
| RARE_MEANING | 207 条；4 选 1；排除 common 干扰；答后常见义 vs 僻义；始终合成负 ID | `SpecialPracticeLoader` + `RareMeaningComparisonCard`；F-03 修复 | ✅ |
| EN_ZH | 4 选 1 | `QuizEngine` + 选项卡 | ✅ |
| ZH_EN | 4 选 1；同义干扰项排除；答前不显示音标/不朗读 | `QuizEngine` + `QuizBody`（F-01/F-14） | ✅ |
| LISTEN_ZH | 听音选义（TTS） | 自动/点击朗读；无 TTS 时模式禁用 | ✅ |
| ZH_EN_SPELL | 中文拼英文；诊断/提示 | 首字母提示 + 错拼诊断（编辑距离/连字/双写等） | ✅ |
| LISTEN_SPELL | 听音拼写（TTS） | 同上 | ✅ |
| EX_SPELL | 例句填词；自建词库缺少数据禁用；答前不显示音标/不朗读 | `blankExample`；`allowRichModes`；F-01 | ✅ |
| FORM | 过去式/名词复数；备选形 accept；自建词库禁用 | `WordForms`（rc5 补全 + F-02） | ✅ |

## C. v2.0.0-rc5 关键行为

| 规则 | 验证点 | 状态 |
| --- | --- | --- |
| 闪卡「忘了」不 requeue，totalPlanned 固定 | 单元测试 + E2E 完成一轮 | ✅ |
| 其他模式答错 requeue 一次/词/会话 | 单元测试 + E2E | ✅ |
| 闪卡连续撤销不限步数、含太简单、完整回滚 | 单元测试（snapshot 恢复 5 表 + event）、E2E 连续撤销 | ✅ |
| 撤销不跨结算页 | 结算后无撤销按钮；控制器清空栈 | ✅ |
| KnownBehavior 三档 | 单元测试 + 设置持久化 + E2E 切换 | ✅ |
| 词组/僻义独立题库；**始终**负数合成 ID，仅记 daily 与练习事件，不写 words/review/mistakes/practice_log；不显示星标/笔记；不参与错题重练 | 单元测试 + 控制器 + E2E（F-03/F-12） | ✅ |
| 透题防护：ZH_EN / CONFUSABLE / EX_SPELL / PHRASE_DISTINCTION 答前不自动朗读、不显示音标与朗读按钮，答后恢复 | 单测 + E2E（F-01） | ✅ |
| 词组辨析 / 熟词僻义不再复用母词 ID（即使母词存在也不复用） | 单测（合成负 ID 表达式） | ✅ |
| 出题顺序：随机 / 词库序 / 字母 A→Z；A–Z 首字母筛选 + 可用词数 | 单测（pickWords/letterCounts/filterQuizWordIds）+ E2E | ✅ |
| 首页「编辑精选」自定义模式与顺序（≥1，可恢复默认） | 单测（settings sanitize）+ E2E | ✅ |
| 内置词库迁移 v2：acut→acute 保留 ID/进度、cigaret 删除并清进度、错误例句替换 | `migration.test.ts` + `redeployBuiltinBooks` | ✅ |
| 备份 v3：ease / streak / practiceEvents / achievements / settings 往返；兼容 v1/v2 | `backup.test.ts` + `store.test.ts` + E2E | ✅ |
| 新功能：错题永远存在错题本（对齐 Android rc6+；开启后连对/自评/直接掌握保留，标记掌握/太简单仍移出；每日包只抽待巩固；关闭不立即清理、下次答对达到 2 次移出） | `settings.test.ts` + `store.test.ts` + `selectors.test.ts` + E2E + 帮助/README | ✅ |
| 新功能：云同步（可选默认关闭；同步码创建/绑定、智能合并/覆盖、4s 防抖自动推送、前台节流、409 合并重试、立即同步、覆盖、回滚、解绑；Android 扩展字段透传；隐私政策 3.7） | `syncCode.test.ts` + `cloudSnapshot.test.ts` + `cloudSyncManager.test.ts` + `store.test.ts` + E2E 第 13 条 + 真实服务联调 | ✅ |
| 每日学习包去重（due→mistakes→fresh） | selectors 单测 | ✅ |
| 错题连对 2 次自动移出 | 状态测试 | ✅ |
| 3 秒内答对计秒答 | `QuizEngine.isFast` + 成就 | ✅ |

## D. 数据模型与备份

| 要求 | 实现 | 状态 |
| --- | --- | --- |
| 8 张核心表语义（books/words/mistakes/practice_log/daily/review/practice_event/achievements） | IndexedDB 同名 store + 字段 camelCase 映射；meta 辅助 | ✅ |
| 掌握度五桶口径（排除 blocked） | `selectors.masteryStats` 对齐 SQL | ✅ |
| 备注 `words.note` | 字段、编辑弹窗、练习/词库/详情显示、备份 | ✅ |
| `worddrill-backup` v2 导出/导入 | `backup.ts`：字段、仅自建书、旧词重命名、合并 max、known 清 review/mistakes、总结文案 | ✅ |
| 自动备份/恢复 | `meta.auto_backup`：每 6h 最多一份、保留 3 份、立即/恢复/清理 | ✅ |
| 清空练习记录 | 清 `practice_log`，保留星标错题（与 Android 一致） | ✅ |
| 内置词库重新部署并保留进度 | `redeployBuiltinBooks` 按 lower(word) 迁移进度 | ✅ |
| CSV 导出 3 格式 + BOM | `buildMistakesCsv` + `downloadText` | ✅ |
| 备份跨端互通（Android 字段） | 单测覆盖 Android 样例导入/导出 roundtrip | ✅ |

## E. 算法

| 模块 | 要求 | 状态 |
| --- | --- | --- |
| ReviewScheduler | MAX_LEVEL 7；间隔 1/2/4/7/15/30/60；ease 2.5 [1.3,3.0]；三档自评；`nextDueAt` 用当前 ease | ✅ 单测 |
| QuizEngine | 4 选项、干扰项多样化、MIXED 稳定、spell、hint、diagnose、fast、accept | ✅ 单测 |
| Confuse | 归一化/编辑距离/相似度/歧义/干扰项/形近词 | ✅ 单测 |
| WordForms | 不规则表 + 规则推导 | ✅ 单测 |
| PracticeQueue | plannedTotal/requeue/insert/remove/next | ✅ 单测 |
| SpecialPracticeLoader | 解析/组题/负 ID/词库匹配/干扰项过滤 | ✅ 单测 |
| Markdown 解析 | 表头/分隔/序号列/去重/2–3 列 | ✅ 单测 |
| Achievements | 8 项、指标/阈值/进度 | ✅ 单测 |
| StreakCalc | 今日未打卡从昨日回溯、封顶 3650 | ✅ 单测 |

## F. 视觉与设计系统

| 要求 | 实现 | 状态 |
| --- | --- | --- |
| 5 套浅/深配色（INDIGO_MIST / AZURE_SKY / FOREST_JADE / CORAL_SUNSET / VIOLET_AURORA） | CSS tokens 全量映射 + 设置页实时切换 + 首屏内联恢复 | ✅ |
| 渐变底布 + 双 bloom + 玻璃卡片 + 1px 描边 + 无硬阴影 | `base.css` / `components.css` | ✅ |
| Hero 渐变卡（深色锚点 + 右上柔光） | `HeroGradientCard` | ✅ |
| 统一底部抽屉 AppBottomSheet（28 顶圆角、把手、遮罩、焦点管理） | `BottomSheet` + `AppConfirmSheet` + `AppTextSheet` + `WordNoteDialog` | ✅ |
| 悬浮玻璃胶囊 Dock（64 高、圆角 32、最大 520、居中） | `AppShell` + `.dock` | ✅ |
| 宽屏 NavigationRail | `.side-rail`（≥1024px） | ✅ |
| 3D 翻面闪卡、左右拖拽阈值 105px | `FlashcardDeck` + `session.css` | ✅ |
| 图标：使用交接包 63 个 vector（含成就/Logo） | `scripts/convert-icons.mjs` → `icons.tsx`；60 个自动转换 + logo/checkBadge 手写 | ✅ |
| 排版：display 32 / 页面标题 24–28 / 正文 14 / 辅助 12 | tokens + 组件类 | ✅ |
| 对比度 AA 校正 | `DESIGN.md` §2；QA 脚本复核 | ✅ |
| 响应式 375–1440；无横向滚动 | 逐页 E2E 溢出检查 + 截图 | ✅ |
| 动效尊重 reduced-motion | `base.css` + 闪卡/会话 CSS | ✅ |
| 桌面体验不拉伸移动端 | 练习/复习双栏、词库 master-detail 或宽布局、会话居中 760 | ✅ |

## G. Web 适配（交接文档 §9 M4 与 §10.3）

| 要求 | 实现 | 状态 |
| --- | --- | --- |
| PWA 离线缓存 | manifest + SW 预缓存/运行时缓存/导航回退 | ✅ |
| 安装到桌面 | 捕获 `beforeinstallprompt`，Mine 入口 + 引导 | ✅ |
| 键盘快捷键 | 闪卡 Space/←/→/Ctrl+Z；选项 1–4/A–D；Enter | ✅ |
| 移动端安全区 | Dock/Sheet/Toast `env(safe-area-inset-bottom)` | ✅ |
| TTS Web Speech + 口音/语速/诊断 | `tts.ts` + Mine 设置 + 会话朗读 | ✅ |
| 双端备份 JSON | 见 D | ✅ |
| Markdown 导入 + AI 解析/例句 | `ImportPage`、`SmartParser`、`ExampleClient`；CORS 失败提示 | ✅ |
| 桌面端双栏布局 | 练习/复习/词库宽屏布局 | ✅ |
| 旧版数据保留 | 旧版 web-3.0 同源 `/legacy/`；新旧数据键隔离（新版 IndexedDB `worddrill_web`，旧版 `worddrill.*`）；新旧 SW 缓存命名空间隔离；不自动迁移（可继续用旧版） | ✅ |
| 离线完整性（懒加载后） | 构建产出 `sw-assets.json`；页面就绪后 SW 后台预取懒加载 chunk；词组/僻义/文档小数据随安装预缓存；两本词表由页面拉取后消息缓存 | ✅ |

## H. 明确不做 / 已替代

| Android 能力 | Web 处理 | 状态 |
| --- | --- | --- |
| APK 下载/安装/更新清单 | 不实现；PWA 更新由 SW 版本控制 | ➖ |
| 签名/R8/ABI 裁剪 | 不适用 | ➖ |
| 离线语音包 APK | Web Speech API + 语音诊断 | ➖ |
| 2×2 桌面小组件 | 改为 PWA 安装入口 | ➖ |
| Android 12+ 模糊降级/WindowInsets | 不适用；CSS backdrop-filter + safe-area | ➖ |
| SQLite v1→v11 迁移 | 不适用；直接建 v11 同构 schema + backup 互通 | ➖ |
| 系统级定时复习通知 | 浏览器 Notification（页面/PWA 打开时检查），文档明示限制 | ➖ |
| 旧版 web-3.0 数据自动迁移到新版 | 不自动迁移（格式不同）；旧版入口与旧数据原样保留，用户可继续在旧版使用 | ➖ |

## I. 验收证据清单

- [x] `npm run typecheck` 通过（2026-12-27，0 error）
- [x] `npm test` 全部通过：**319 / 319**（26 文件；含云同步 26 例、PWA chunk 错误识别 2 例、错题永久保留/设置 5 例）
- [x] `npm run build` 通过（首屏 JS 398 KB / gzip 129 KB；首屏 CSS 64 KB / gzip 15 KB；懒加载 chunk 按需；`dist/` ~5.35 MB 含旧版）
- [x] `npm run test:e2e` 通过：**41 passed / 23 skipped / 0 failed**（64 条；桌面 32 通过；移动 9 通过、23 个桌面专用用例 skip）；新增 13 条审计/rc5/发版恢复/新功能回归（F-01/03/04/08/09+13/10/11/12/24、A–Z/精选/Esc、chunk 404 自动刷新、错题永远存在错题本、云同步完整流程）
- [x] **发版后旧 chunk 404 修复**：旧缓存保留 2 版 + 旧 chunk 回退 + `vite:preloadError` 自动刷新；`verify:upgrade` PASS（旧页面复习/我的 chunk 均 200、刷新后加载新 index）；`verify:gh-pages` / `verify:migration` PASS；见 `docs/audit-fixes.md §4`
- [x] 截图：66 张，覆盖练习 / 复习 / 词库 + 详情 / 闪卡 / 选择题 + 反馈 / 结算 / 我的 / 报告 + 分享图 / 成就 / 导入 + 预览 / 错题本 / 已学 / 星标 / 屏蔽 / 移动端 / **旧版 web-3.0 + 我的旧版入口 + 升级迁移 + rc5 范围/精选/隐私/许可 + 线上 rc5 实测**；见 `docs/visual-review.md`
- [x] 浅 / 深色与 5 套配色抽检（`desktop-20..26`、`palette-*`、`mobile-14/15`）
- [x] PWA manifest / SW / 离线加载验证（E2E 断网 reload 后进入练习并出题；SW 预缓存 >12 项）
- [x] 备份 roundtrip / Android 样例导入（data 单测 6 例 + E2E 导出/导入）
- [x] 无横向溢出（E2E：移动 390×844 + 桌面 1440×1000 全 12 路由；制作期另测 375×812）
- [x] 键盘 / 焦点 / 弹层 Esc / reduced-motion 检查（E2E 键盘流程 + 代码审查 + 视觉走查）
- [x] **GitHub Pages 子路径部署**：`npm run verify:gh-pages` PASS（`/worddrill/` 加载 + 数据 + Hash 路由 + SW scope + 旧版 `/legacy/` + 新旧 SW 缓存隔离 + 断网刷新）；已推送 `SpeakerC/worddrill-web` 并由 Actions 部署
- [x] **旧版 web-3.0 保留**：`public/legacy/`（同源 `/legacy/`）+ 远端分支 `legacy/web-3.0`；E2E「旧版入口」桌面/移动均通过；旧版数据仍在同源浏览器中，新版不覆盖
- [x] **旧版用户升级迁移**：`npm run verify:migration` PASS（旧根缓存不劫持新版、旧 `localStorage` 在 `/legacy/` 仍可读、断网双版本均可打开）
- [x] **线上部署（rc5）**：Actions run `51975446435`（`33e0659`，rc5 功能）、`52036249907`（`af623a4`，旧 chunk 恢复）、`52039522528`（`e62ec20`，自动/路由切换更新 + meta）、`52316354635`（`cebf4c5`，错题永远存在错题本）、`53158549452`（`8e0e14a`，云同步 + Android 对齐）均 build + deploy success；`https://wordrill.zzlltt.xyz/` 与 `/legacy/` 均 200；最终 `/sw.js` 版本 `worddrill-web-2.0.0-rc5-e2606138`、首页 `assets/index-D_fDMDQ3.js`；线上真实 Edge 冒烟：词库 3846/4542、版本 `v2.0.0-rc5 · WEB`、A–Z 可用 309/共 309、隐私 Markdown 无裸语法、0 console/page error；新增核对隐私 3.7 云同步披露、MinePage chunk 含云同步入口与创建空间文案
- [x] **启动性能优化**：rc5 复测 `npm run bench` 冷启动 **11.37s**、FCP **0.40s**、首访传输 **510KB**；二次启动 **1.00s** / 传输 0KB；断网 **0.94s**；见 `docs/performance.md §7`
- [x] **线上性能实测（晚间弱网）**：二次启动 **0.43–1.24s**（FCP 0.10–0.42s、传输 0KB，优化前 1.2–1.4s）、断网启动 **0.40–1.01s**；冷启动仍受 TTFB 2.7–7.2s / 10–20KB/s 链路限制（34.5–37.7s，第二轮出现网络层 180s 超时），已在 `docs/performance.md §5` 给出 CDN 建议
- [x] **懒加载 + 离线完整性**：`verify:gh-pages` / `verify:migration` / E2E PWA 均轮询确认首屏 + 懒加载 chunk + 词表进入 SW 缓存后再断网验证；升级迁移（旧 SW 抢占）重试 + `controllerchange` 交接通过
- [x] 12 种模式：出题/判分由 `quizEngine.test.ts` 等单测全部覆盖；E2E 真机覆盖 EN_ZH / FLASHCARD / 词组辨析 / 熟词僻义 / 拼写 / 每日包 / 组卷
- [x] Impeccable 检测：文件扫描 5 advisory（bounce-easing，有意保留）；URL 扫描（桌面 + 移动）0 warning，各 2 条 bounce-easing advisory（见 `qa-report.md §7`）

> 已推送到 <https://github.com/SpeakerC/worddrill-web> 并由 Actions 部署；自定义域名 `wordrill.zzlltt.xyz` 已实测生效（`speakerc.github.io/worddrill-web/` 302 到该域名）。真实 iOS Safari / Android Chrome 设备未人工走查（见 `qa-report.md §8`）。
