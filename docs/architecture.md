# WordDrill Web 重构架构契约（v2.0.0-rc5）

> 本文件是团队并行开发的接口契约。所有 agent 以本文件 + `src/domain/models.ts` 为准；不要修改不属于自己 write scope 的文件。
> 输入材料：`handoff/WordDrill-v2.0.0-rc3-WebHandoff/`（Android 源码、交接文档、设计系统）与 `design/WordDrill-v2-DesignSystem/`；v2.0.0-rc5 同步输入：`worddrill_v2_ga_audit_report.md`、`worddrill_dictionary_anomalies.md`、Android `mteacase/worddrill-v2` rc4/rc5（`d07d757` / `618814b` / `7381fca`）。逐项状态见 `docs/audit-fixes.md`。
> 用户明确要求：**不得参考工作区根目录已有的 `worddrill_web` / `worddrill_src`**，只允许使用上述交接包与设计系统。
>
> 交付后追加需求（2026-12-26）：新站需保留旧版入口以防老用户丢数据。因此 `public/legacy/` 原样托管了本仓库历史 `main` 的 web-3.0 静态文件（来自远端仓库而非工作区旧目录），新旧同源共存；旧版与其 SW 仅做缓存清理范围兼容，详见 `docs/DEPLOY.md §9`。新版实现本身未参考旧版代码。

## 1. 技术栈与目录

- React 19 + TypeScript + Vite 8 + React Router 7（`HashRouter`，`/#/...`）+ 手写 CSS（设计 tokens / glass 组件），IndexedDB（自研轻量封装），Web Speech API，PWA（手写 Service Worker + manifest）。Vite `base: './'`、资源/数据/SW/manifest 全部相对路径，以支持 GitHub Pages 子路径部署（见 `docs/DEPLOY.md`）。
- 启动性能（见 `docs/performance.md`）：首屏只同步 PracticePage，其余路由 `React.lazy` 拆 chunk（构建产物 `sw-assets.json` 供 SW 预缓存）；首访只等待 `words3500.json`（HTML 预取），`words_cet4.json` 就绪后后台 seed；二次启动跳过词表 JSON；SW 导航 stale-while-revalidate，词表由页面拉取后经 `WD_CACHE_URLS` 写入缓存；`index.html` 内联静态启动页并异步加载 CSS。
- 目录：
  - `src/domain/` 纯业务算法（domain-engine）
  - `src/data/` IndexedDB、设置、selectors、store、备份、TTS、AI 客户端（data-core）
  - `src/components/` 图标、通用 UI 原语、Shell、弹层（root）
  - `src/pages/` 页面（core-pages / pages-secondary / practice-engine）
  - `src/practice/` 练习启动协议 + 会话控制器（root 提供 launch，practice-engine 提供 session）
  - `src/styles/` 全局 tokens + 通用样式（root）；页面专属 CSS 放各自页目录（如 `src/pages/practice.css`）
  - `tests/` 单测与 Playwright E2E
  - `docs/` 契约、验收、交付文档
  - `public/legacy/` 旧版 web-3.0 静态文件（同源 `/legacy/`，保留旧数据；不参与新版构建逻辑）

## 2. 全局约定

- 所有业务数据对象使用 camelCase（`wordId`、`starred`、`createdAt`）；IndexedDB store 名称保持 Android 表名：`books`、`words`、`mistakes`、`practice_log`、`daily`、`review`、`practice_event`、`achievements`，另有 `meta` 存 seed 版本、自增序号、自动备份快照。
- 日期 key 一律本地时区 `YYYY-MM-DD`（`src/domain/dates.ts` 的 `todayKey()` 等）。
- 时间统一用 `number`（epoch ms）。
- 单词原始 ord 保留不变；被屏蔽的词不参与练习与统计，练习范围使用「可见序号」（按 book 内原始 ord 排序、排除 blocked 后重新 1-based 编号）。`Book.wordCount` 只计未屏蔽词。
- 无特殊说明时，所有 Android v2.0.0-rc5 行为与文案 1:1 对齐；Web 无需实现 APK 更新、Android 离线语音包、桌面小组件；改为 PWA 安装、Web Speech API、浏览器通知提醒。隐私政策/开源许可为 Web/PWA 版重写；备份 v3 在 Android v2 字段上扩展 `practiceEvents` / `achievements` / `settings` 并兼容读取 v1/v2。
- 输入/按钮/弹层必须可键盘操作，图标按钮带 `aria-label`，弹层 `role="dialog" aria-modal="true"`，Esc 关闭，关闭后焦点归还触发元素。

## 3. Domain API（domain-engine 提供）

见 `src/domain/models.ts` 与 `task-1`。主要导出：
- `models.ts`: 元数据、`Word`/`createWord`、`QuizItem`/`makeQuizItem`、`BookRow`、`MistakeRow`、`PracticeLogRow`、`DailyRow`、`ReviewRow`、`PracticeEventRow`、`AchievementRow`、`SettingsSnapshot`/`SETTINGS_DEFAULTS` 等。
- `dates.ts`, `streak.ts`: `todayKey`, `dateKey`, `addDays`, `dateKeysForLastDays`, `StreakCalc.current`.
- `scheduler.ts`: `ReviewScheduler`.
- `text.ts`: `Pos`, `TextDistance`.
- `confusable.ts`: `Confuse`（含 `Confuse.Pool`、`pickConfusablePartners`、`findConfusables`、`pickDistractors`、`areConfusable`）。
- `quizEngine.ts`: `QuizEngine`、`RandomFn`、`createSeededRandom` 等。
- `wordForms.ts`: `WordForms`（rc5：`FormQuestion { label, answer, accept }`、严格不规则/尾重读双写/`-ic→ked`/备选形）。
- `queue.ts`: `PracticeQueue`、`PracticeNext`。
- `specialPractice.ts`: `SpecialPracticeLoader`、`PhraseEntry`、`PhraseGroup`、`RareMeaningEntry`（始终合成负 ID：`-(1000+g*10+i)` / `-(10000+idx)`，不查找/复用母词）。
- `markdown.ts`: `VocabEntry`、`VocabMarkdownParser`（rc5 表头扩展 + 词头须含英文字母）。
- `safeMarkdown.ts`: 安全 Markdown AST 解析（隐私政策/许可渲染；无 raw HTML；链接仅 http/https/mailto）。
- `achievements.ts`: `AchievementDef`、`AchievementSnapshot`、`AchievementMetric`、`Achievements`.
- `index.ts`: barrel.

## 4. Data Core API（data-core 提供）

### 4.1 `src/data/types.ts`
```ts
export interface DataTables {
  books: BookRow[];
  words: Word[];
  mistakes: MistakeRow[];
  practiceLog: PracticeLogRow[];
  daily: DailyRow[];
  review: ReviewRow[];
  practiceEvents: PracticeEventRow[];
  achievements: AchievementRow[];
}
export interface Notice { id: number; message: string }
export interface AppState extends DataTables {
  ready: boolean;
  booting: boolean;
  bootPhase: string;
  error: string | null;
  settings: SettingsSnapshot;
  selectedMode: PracticeMode;
  libraryQuery: string;
  notice: Notice | null;
  snapshotCount: number;
  snapshotLastAt: number;
  renames: Record<string, string>;
}
export interface WordProgressSnapshot {
  wordId: number;
  wasKnown: boolean;
  review: ReviewRow | null;
  mistake: MistakeRow | null;
  practiceLog: PracticeLogRow | null;
  daily: DailyRow | null;
  dailyDate: string;
  eventId: number | null;
}
```

### 4.2 `src/data/store.ts`
导出：
```ts
export function getAppState(): AppState;
export function subscribe(listener: () => void): () => void;
export function useAppState(): AppState; // useSyncExternalStore(subscribe, getAppState)
export async function initApp(): Promise<void>;
export function setNotice(message: string): void;
export function clearNotice(): void;
export function selectBook(bookId: number): void;
export function selectMode(mode: PracticeMode): void;
export function setLibraryQuery(query: string): void;
export function updateSettings(patch: Partial<SettingsSnapshot>): void; // 注意 clamp/校验；selectedBookId 更新同时持久化
// 便捷设置函数（供 UI 使用）：
export function setThemeMode(mode: ThemeMode): void;
export function setColorPalette(preset: ColorSchemePreset): void;
export function setAccent(accent: Accent): void;
export function setDailyGoal(goal: number): void;
export function setSpeechRate(rate: number): void;
export function setKnownBehavior(b: KnownBehavior): void;
export function setQuotas(newQuota: number, reviewQuota: number, mistakeQuota: number): void;
export function setExam(name: string, examDate: number): void;
export function setReminder(enabled: boolean, hour?: number): void;
export function setSmartParseUrl(url: string): void;
export function setSelfRatingEnabled(v: boolean): void;
export function setVaryDistractors(v: boolean): void;
export function setRevealOptionMeanings(v: boolean): void;
export function setTtsEnabled(v: boolean): void;
export function setAutoBackupEnabled(v: boolean): void;

export async function toggleStar(wordId: number): Promise<void>;
export async function setStar(wordId: number, starred: boolean): Promise<void>;
export async function setBlocked(wordId: number, blocked: boolean): Promise<void>;
export async function unblockAll(bookId: number): Promise<void>;
export async function setKnown(wordId: number, known: boolean): Promise<void>;
export async function setNote(wordId: number, note: string): Promise<void>;
export async function setExample(wordId: number, en: string, zh: string): Promise<void>;
export async function addBook(name: string): Promise<number>;
export async function deleteBook(bookId: number): Promise<void>;
export async function importEntries(bookId: number | null, newBookName: string | null, entries: VocabEntry[]): Promise<ImportResult>;
export async function redeployBuiltinBooks(): Promise<string>;

export async function answerWord(wordId: number, mode: PracticeMode, correct: boolean, elapsedMs: number, markDirectMastered: boolean): Promise<WordProgressSnapshot | null>;
export async function setKnownWithSnapshot(wordId: number, known: boolean): Promise<WordProgressSnapshot | null>;
export async function restoreSnapshot(snapshot: WordProgressSnapshot): Promise<void>;
export async function rateWord(wordId: number, rating: ReviewRating): Promise<void>;
export async function removeMistake(wordId: number): Promise<void>;
export async function clearMistakes(bookId: number | null): Promise<void>;
export async function clearPracticeLog(): Promise<void>;
export async function checkAchievements(): Promise<AchievementDef[]>;

export async function exportBackup(): Promise<string>;
export async function importBackup(text: string): Promise<string>;
export async function replaceFromBackup(text: string): Promise<string>;
export async function takeSnapshotNow(): Promise<boolean>;
export async function restoreLatestSnapshot(): Promise<string | null>;
export async function clearSnapshots(): Promise<void>;
export async function refreshSnapshotMeta(): Promise<void>;
```
实现要点：
- `initApp()`：读取设置 → 打开 IDB → 若内置词库缺失则用 `public/data/words3500.json`（书名「高中 3500 词」，bookId=1）与 `words_cet4.json`（「大学英语四级」，bookId=2）seed；解析 `phrase_groups.json`/`rare_meanings.json`/`word_renames.json`；恢复 state；自动备份检查；`booting/bootPhase` 驱动启动页。
- 内置词库 ID 固定：book 1 = 高中 3500 词，book 2 = 大学英语四级；内置 wordId：book1 用 `1..N`，book2 用 `10001..10000+N`。自建 bookId 从 `20001` 起；自建 wordId 从 `200001` 起；用 meta 自增或 max+1，避免冲突。
- 首次 seed 用批量事务写入，注意 8k+ 行性能；seed 完成前不要 `ready=true`。
- `settings` 持久化在 localStorage（`worddrill-web-settings-v2`），启动时先读避免主题闪烁；`initApp` 同步进 state。
- state 为单一可变真相；每次 action 先同步更新内存 state（通知订阅者），再异步持久化到 IDB；失败时 `setNotice` 并尽可能回滚内存。
- `answerWord` 完全对齐 `ReviewRepository.recordAnswer`（含 `known`、direct master、mistakes streak/clear at 2、practice_log、daily、practice_event、review level/ease/due/lapses；负 ID 只累加 daily 并返回 null）。`markDirectMastered` 仅在 correct 时生效。
- `setKnownWithSnapshot` 对齐 Android；`restoreSnapshot` 恢复 5 张表 + 删除 event；`rateWord` 对齐 Android（不增加 daily/practice；FORGOT 记错题；KNOW 增 streak 并在 2 时清错题）。
- `checkAchievements` 对齐 `StatsRepository.achievementSnapshot`：practiced=words with practiceLog 记录数；mastered=review level>=5 数量；fast=practiceEvents correct && 1..3000 数量；streak 用 daily answered>0 日期集合。只插入未解锁，返回新解锁列表。
- 备份：`exportBackup` / `importBackup` / `replaceFromBackup` 严格对齐 `BackupRepository.kt` 与交接文档 §4.3（字段名、合并语义、`WordRenames.canonical`、`format` 校验、总结文案）。自定义词库写入 `books`；`starred`/`known`/`blocked` 等数组按单词文本跨库合并。
- 自动备份：`meta` 存 `auto_backup`（备份 JSON 字符串数组 + lastAt）；`takeSnapshotNow` 使用当前 export 内容，按 `backupKeepCount` 保留最新；`restoreLatestSnapshot` 用 `replaceFromBackup`；`clearSnapshots` 清空；`initApp` 中若 `autoBackupEnabled` 且距上次快照 ≥ `backupIntervalHours`（0 表示仅手动），自动存一份。UI 展示 `snapshotCount`/`snapshotLastAt`。
- 删除自建词库需同时删除其 words 及关联 mistakes/review/practice_log/practice_event（按该库 wordId），保留内置词库；`redeployBuiltinBooks` 按最新 JSON 重建内置词库，尽量按 `lower(word)` 保留 starred/blocked/known/note 及 mistakes/review/practiceLog/practice_event 的进度，返回类似「已重建内置词库：...」提示文案。
- `importEntries`：按 Android：目标 book 可为空（新建）或已有自建库；按 `lower(word)` 去重；新词尽量从已有词库同名词中富化 `example/phoneticUs/phoneticUk/phrases`；`pos` 用 `Pos.normalize`；`ord` 顺延；返回 `{bookId, added, skipped}`。
- `updateSettings` 对关键字段 clamp：dailyGoal 5..200；quotas 0..100；accent/speechRate/knownBehavior/theme/palette 枚举校验；examDate ≥0；reminderHour 0..23；backupKeepCount 1..50；backupIntervalHours 0..168。

### 4.3 `src/data/selectors.ts`
纯函数，输入 `DataTables`（或 `AppState`），不读写 IDB：
```ts
export function bookWordCount(tables, bookId): number;
export function visibleWordsOfBook(tables, bookId, opts?: { filter?: WordFilter; query?: string; sort?: MistakeSort }): Word[];
export function visibleOrdMap(tables, bookId): Map<number, number>; // wordId -> visible 1-based ord
export function pickWords(tables, bookId, startOrd, endOrd, count, allowRepeat, filter, random?): Word[];
export function searchWords(tables, query, bookId, limit?): Word[];
export function filterQuizWordIds(tables, filter: CustomQuizFilter, now?): number[];
export function mistakes(tables, bookId, sort): MistakeItem[];
export function mistakeCount(tables, bookId?): number;
export function starredCount(tables, bookId?): number;
export function learnedStats(tables, bookId): LearnedStats;
export function learnedWords(tables, bookId, scope): { words: Word[]; progress: Map<number, WordProgress>; stats: LearnedStats };
export function progressFor(tables, wordIds): Map<number, WordProgress>;
export function dailyPack(tables, bookId, newLimit, reviewLimit, mistakeLimit, now?): DailyPack;
export function dueReviewWords(tables, limit?, now?, bookId?): Word[];
export function allReviewWords(tables, limit?, bookId?): Word[];
export function studySummary(tables, days, dailyGoal, bookId?, now?): StudySummary;
export function masteryStats(tables, bookId?, now?): MasteryStats;
export function reviewForecast(tables, days, now?, bookId?): number[];
export function modeStats(tables, days, now?): ModeStat[];
export function averageElapsedMs(tables, days, now?): number;
export function topWrongWords(tables, bookId?, limit?, now?): MistakeItem[];
export function dailyStats(tables, days, now?): DailyStat[];
export function achievementSnapshot(tables, now?): AchievementSnapshot;
export function achievementState(tables): { def: AchievementDef; unlockedAt: number }[];
export function buildMistakesCsv(tables, bookId, format): string;
```
统计口径严格按交接文档 §4.2 与 `StatsRepository.kt` / `ReviewRepository.kt`。日历天数区间用 `dates.ts` 本地日期。`modeStats` 使用 `practiceEvents`（近 30 天）。`daily` 表累计。

### 4.4 其他 data 模块
- `assets.ts`: `loadAssets(): Promise<{ words3500: RawWord[]; wordsCet4: RawWord[]; phraseGroups: PhraseGroup[]; rareMeanings: RareMeaningEntry[]; renames: Record<string,string>; aboutText: string; privacyMd: string; licenseMd: string }>`（fetch `/data/*`，解析数据）。
- `backup.ts`: 导出/导入实现（供 store 调用）；`downloadText(filename, content, mime)`；`mistakesCsv` 可复用 selectors。
- `smartParser.ts`: `SmartParser.request(urls, text, onProgress)`、`parseResponse`、`splitChunks`、`splitInHalf`、`sanitize`；`ExampleClient.fetch(urls, word, meaning)`、`ExampleClient.url(base)`。
- `tts.ts`: `ttsSupported()`, `speak(text, opts: { accent: Accent; rate: number; force?: boolean; onError?: (msg:string)=>void })`, `ttsDiagnose(settings)`, `stopSpeaking()`。Web Speech API：优先 `en-US`/`en-GB`，fallback `en`；`force=false` 时不检查设置（由调用方控制），`force=true` 用于显式点读。无 API/无语音/报错时返回明确中文提示（如「当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置」）。
- `shareCard.ts`: `renderShareCard({ title, subtitle, lines }): Promise<Blob>`（1080×1080，按 Android ShareCard 视觉 + 设计 tokens：品牌底、圆角卡片、标题、副标题、带 # 的品牌行、底部 WordDrill 字标）；`downloadBlob(blob, filename)`；`shareBlob(blob, filename, text): Promise<'shared'|'downloaded'|'cancelled'>`。
- `reminder.ts`: 浏览器通知提醒（页面打开期间）：`ensureReminderPermission()`、`maybeNotifyReminder(state)`、`scheduleReminderCheck()`；失败/不支持时返回 false 并由 UI 提示。Android 定时通知无法在 Web 后台可靠复刻，文档中说明此适配。

## 5. 通用 UI 与 CSS（root 提供）

- `src/styles/tokens.css`: 5 套配色 × light/dark 的 CSS 变量；`:root[data-theme="dark"]`；`[data-palette="..."]`。字体：`@fontsource-variable/manrope` (Latin) + `PingFang SC / Microsoft YaHei / Noto Sans SC`；数字 `font-variant-numeric: tabular-nums`。
- `src/styles/base.css`: reset、背景（`--window-start/center/end` + 双径向 bloom）、滚动条、focus-visible、`prefers-reduced-motion`、工具类。
- `src/styles/components.css`: `.glass-card`、`.hero-card`、`.pill-badge`、`.chip`、`.icon-btn`、`.btn-primary`/`.btn-outline`/`.btn-danger`、`.sheet-*`、`.setting-row`、`.section-header`、`.field`、`.switch`、`.toast`、`.skeleton` 等。
- `src/components/ui.tsx`: `GlassCard`, `HeroGradientCard`, `PillBadge`, `PillChoiceChip`, `FrostedCircleButton`, `SectionHeader`, `SubScreenTopBar`, `SettingRow`, `SettingDivider`, `ProgressRing`, `Switch`, `TextField`, `EmptyState`, `PageContainer`, `Spinner`, `BootSplash`.
- `src/components/BottomSheet.tsx`: `BottomSheet`（title/subtitle/trailing/children/footer；支持 ESC/遮罩/焦点 trap/滚动锁/移动端底部滑出与桌面端居中底部卡片），`SheetOptionCard`，`SheetActionRow`，`AppConfirmSheet`，`AppTextSheet`，`WordNoteDialog`。
- `src/components/AppShell.tsx`: 桌面 ≥1024px 左侧玻璃 NavigationRail + 内容区；<1024px 底部悬浮毛玻璃 Dock；仅一级 Tab 显示；路由切换动画；通知 Toast（来自 store `notice`）；滚动恢复。
- `src/components/ExtraCards.tsx`: `ConfusableComparisonCard`（LCS 拼写差异标亮）、`PhraseFamilyCard`、`RareMeaningComparisonCard`、`WordNoteBanner`。
- `src/components/CustomQuizSheet.tsx`: 由 core-pages agent 实现（见任务），root 的 AppShell 不直接引用。
- `src/components/WordDetailSheet.tsx`: 可由 core-pages agent 实现（Library 使用），或放 `src/pages/library/`。
- `src/App.tsx` 路由：
  - `/` → 重定向 `/practice`
  - `/practice`, `/review`, `/library`, `/mine`
  - `/session`
  - `/mistakes`, `/learned`, `/starred`（`WordListPage kind="starred"`）, `/blocked`（`kind="blocked"`）
  - `/report`, `/achievements`, `/vocab-test`, `/import`
  - 未知 → 404 卡片（可回首页）
- 实际 URL 带 `#` 前缀（HashRouter，如 `/#/practice`）；路由跳转代码仍使用 `/practice` 等 path，便于静态托管与 GitHub Pages 子路径部署。
- 路由懒加载：`/practice` 同步；`/session`、`/review`、`/library`、`/mine`、`/mistakes`、`/learned`、`/starred`、`/blocked`、`/report`、`/achievements`、`/vocab-test`、`/import`、404 为 `React.lazy` chunk；就绪后预取 `SessionPage` ≤1s，其余由 SW 后台按 `sw-assets.json` 预缓存，离线可用。
- 页面统一使用 `PageContainer`（mobile: 20px padding + 底部 dock 留白；desktop: 最大宽度与栅格由页面自行控制，主内容不应超过 ~1000px）。

## 6. 练习启动与会话（root + practice-engine）

### 6.1 `src/practice/launch.ts`（root 提供）
```ts
export type PracticeLaunch = ... // 见上
export function launchPractice(navigate: NavigateFunction, launch: PracticeLaunch): void;
export function startPendingLaunch(launch: PracticeLaunch): void; // 供 SessionPage 内重练错题直接使用
export function consumePendingLaunch(): PracticeLaunch | null;
export function peekPendingLaunch(): PracticeLaunch | null;
export function storePendingLaunch(launch: PracticeLaunch): void; // 写入 sessionStorage（刷新恢复）
```
SessionPage 在挂载时消费；若没有 pending launch，刷新后从 sessionStorage 恢复；若无则展示空态并可返回。

### 6.2 `src/practice/session.ts`（practice-engine 提供）
`PracticeSession` 类，React 用 `useSyncExternalStore` 订阅：
```ts
export interface SessionState {
  loading: boolean;
  emptyMessage: string | null;
  currentItem: QuizItem | null;
  currentIndex: number;
  totalPlanned: number;
  answered: boolean;
  lastCorrect: boolean;
  selectedOption: number;
  spellInput: string;
  showHint: boolean;
  spellDiagnosis: string | null;
  selfRated: ReviewRating | null;
  lastElapsedMs: number;
  cardFlipped: boolean;
  confusedWord: Word | null;
  revealOptionMeanings: boolean;
  selfRatingEnabled: boolean;
  accent: Accent;
  ttsEnabled: boolean;
  finished: boolean;
  records: AnswerRecord[];
  newlyUnlocked: AchievementDef[];
  snackMessage: string | null;
  undoCount: number;
}
export class PracticeSession {
  constructor(deps: { getState: () => AppState; actions: typeof import('../data/store') }); // 或直接 import store
  getState(): SessionState;
  subscribe(fn: () => void): () => void;
  start(launch: PracticeLaunch): Promise<void>;
  speakCurrent(): void;
  speakText(text: string): void;
  updateSpellInput(text: string): void;
  revealHint(): void;
  submitOption(index: number): void;
  submitSpell(): void;
  flipFlashcard(): void;
  submitFlashcard(remembered: boolean): void;
  undoLastFlashcard(): void;
  markDontKnow(): void;
  markKnownAndSkip(): void;
  toggleStar(): void;
  rateSelf(rating: ReviewRating): void;
  nextQuestion(): void;
  saveWordNote(wordId: number, note: string): void;
  consumeSnack(): void;
  dispose(): void;
}
```
会话逻辑 1:1 对齐 `PracticeSessionViewModel.kt` + `PracticeQueue.kt`：
- 标准 / 每日学习包 / 到期复习 / 指定单词 / 词组辨析 / 熟词僻义；`SpecialPractice` 不依赖词库，词语匹配 `wordsByNorm`（当前词库；DueReview 无 book 用 allWords）。合成负数 ID 不写错题/复习/练习记录，仅 daily。
- 首轮 4 题分批构建可选；实现可一次性构建，但必须显示 loading 阶段；不要阻塞 UI 过久（构建前 `await tick()`；如池很大可分块 `setTimeout`/`requestIdleCallback`）。构建完成置 loading=false。
- `FLASHCARD` 不 requeue；其他模式答错每个词每轮最多 requeue 一次（追加到队尾）。
- 闪卡右滑「记得」：`directMaster = knownBehavior !== 'ENTER_REVIEW'`；其他模式：`directMaster = correct && knownBehavior === 'ALL_DIRECT_MASTER'`。
- 闪卡撤销：覆盖右滑记得、左滑忘了、「太简单，不再练」；不限步数；settle 后还原 snapshot、队列位置与 records；进入结算页后清空撤销栈/入口。
- 选项判分、拼写诊断、confusable partner 选择、`revealOptionMeanings`、`selfRating`、`firstTime` 太简单按钮、`markDontKnow`（记为 wrong 作答，不 requeue? Android `markDontKnow` calls `recordResult(item, "不会", false)` which requeues non-flashcard; flashcard doesn't have 我不会 button. Mirror.）
- 结算：等待写入完成后 `checkAchievements`，`finished=true`，`records`；结算页支持重练错题（SpecificWords + current selectedMode）/完成返回。
- 新的 `start()` 重置队列、撤销栈、records；确保前一会话异步写入完成（await pending）避免串数据。
- `showItemAt` 自动朗读：`ttsEnabled && mode !== PHRASE_DISTINCTION` 时调用 `speak(word.text)`（非 force；失败静默）。
- Session state 的 `snackMessage` 用于提示撤销/笔记/语音错误；`SessionPage` 调用 `consumeSnack()` 显示 toast。

### 6.3 会话页面（practice-engine）
- `src/pages/SessionPage.tsx`: 顶栏（返回、模式名、撤销按钮当 undoCount>0、进度 `x / total`、星标按钮）；进度条；加载/空态；闪卡 `FlashcardDeck`；答题 UI（题干卡、选项/拼写输入、反馈卡、ExtraCards、自评、底部「我不会」/「下一题」）；结算 `ResultView`；键盘快捷键（闪卡 Space/←/→/Ctrl+Z；选项 1-4/A-D；拼写 Enter 提交/下一题；"我不会" 可快捷键? 不必）。笔记编辑弹层。
- `src/pages/ResultView.tsx`: 正确率 Hero、新解锁成就、本轮错题列表、重练错题/完成按钮。
- 闪卡 3D 翻面 + 拖拽（阈值 105px；左右飞出 460px 或等价动画），支持点击翻面、按钮「忘了/翻面/记得」，点读、太简单、笔记、形近对比；键盘可完成同样操作。
- 移动端全屏布局；桌面端居中最大 ~720px，可两栏（左卡右辅助）但不必；确保 375px 与 1440px 均无横向滚动。
- 页面 CSS 放 `src/pages/session.css`，不得改全局样式。

## 7. 页面任务

### 7.1 core-pages（PracticePage / ReviewPage / LibraryPage / CustomQuizSheet + Library 子组件）
- 文件：`src/pages/PracticePage.tsx`, `ReviewPage.tsx`, `LibraryPage.tsx`, `src/pages/practice.css`, `src/pages/review.css`, `src/pages/library.css`, `src/components/CustomQuizSheet.tsx`, `src/pages/library/**`（WordDetailSheet 等）。
- PracticePage 对齐 `PracticeScreen.kt`（含每日学习包、考试倒计时、词库切换、QuickStart 条、题量/范围抽屉、模式分组、模式卡片禁用规则）。
- ReviewPage 对齐 `ReviewScreen.kt`（待复习、掌握度四段条与图例、复习与词本、统计与挑战、筛选组卷）。
- LibraryPage 对齐 `LibraryScreen.kt`（搜索、词库切换、首字母/词性筛选、组卷/筛选/导入/词库管理、词卡、词详情底部卡片、AI 例句、笔记、形近对比、屏蔽、练这个词、词库管理、重新部署确认；长列表需分页/增量渲染避免一次渲染 8k DOM，并提供加载更多）。
- CustomQuizSheet 对齐 `CustomQuizSheet.kt`（源范围、词性、题型、题量、排除已掌握、随机乱序、命中数、开练）；通过 `launchPractice(navigate, {type:'specificWords', wordIds, mode})` 启动。
- 页面使用 `useAppState()`, `getAppState()`（需要时），selectors；CSS 用 tokens 与通用类；不要直接访问 IDB。
- 宽屏：Practice 可做 2 列（左 Hero+QuickStart，右模式网格）或保持居中 840px，但必须在 1440px 下视觉均衡；Library 宽屏可左列表右详情，但底部弹层方案也可接受。Review 保持居中 840px 或两栏。
- 移动端 375px 无横向滚动；所有交互可键盘触达。

### 7.2 pages-secondary（MinePage + 次级页面）
- 文件：`src/pages/MinePage.tsx`, `MistakesPage.tsx`, `LearnedPage.tsx`, `WordListPage.tsx`, `ReportPage.tsx`, `AchievementsPage.tsx`, `VocabTestPage.tsx`, `ImportPage.tsx`, `src/pages/mine.css`, `src/pages/secondary.css`。
- MinePage 对齐 `MineScreen.kt` 并做 Web 适配：学习设置、语音与提醒（Web Speech、口音、语速、诊断、浏览器通知）、数据与备份（导出/导入 JSON、自动备份与快照、清空练习记录）、更多（配色、外观、PWA 安装、帮助、隐私、许可、关于）。不显示 Android 离线语音包、桌面小组件、APK 检查更新。
- `ImportPage` 对齐 `ImportScreen.kt`（新建/追加、文件选择、剪贴板、实时解析、AI 提示词复制、AI 智能解析确认与进度、保存导入）。成功后 `selectBook`、notice、返回词库页。
- 次级页面对齐 Android，列表可滚动；空态、错误提示、确认弹层齐全。
- ReportPage 分享打卡图用 `shareCard` 生成预览弹层，支持下载/系统分享（可用时）。
- 所有页面响应式 375–1440；桌面内容最大宽度 ~1000–1100px，居中。

### 7.3 QA 与视觉验收
- QA 负责 `tests/e2e/**`、`docs/qa-report.md`、可选 `tests/unit/store/**`；不直接改业务源码，发现问题写入报告并通知 root/owner；可运行 `npm run build`、`npm run preview`（4178）、Playwright（Edge channel）做真实浏览器验收。
- E2E 必测：首次启动 seed、12 种模式基本出题、闪卡翻面/左右滑/撤销/不重练、答错 requeue、KnownBehavior 三种、每日学习包、复习、搜索/星标/屏蔽/笔记、词库导入/备份导出与导入、Mine 主题切换与持久化、PWA manifest/SW、移动端 375px 无溢出、键盘快捷键、a11y 基本项。
- 视觉验收：截图桌面 1440×1000 与移动 390×844，light/dark 至少各套；检查层次、间距、溢出、对比、动效。

## 8. 交付物
- 可运行源码 + `npm run build` 产物 `dist/` + `README.md` + `docs/`（交接、设计、验收）+ 离线 zip（`deliverables/`）。
- 明确声明未参考本地旧 worddrill Web；所有实现源自交接包。
