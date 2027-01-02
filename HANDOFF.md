# WordDrill Web 交接文档

> 最后更新：2027-01-02  
> 交接范围：`SpeakerC/worddrill-web`（Web / PWA 端）当前 `main`  
> 上手先读：本文 → [`README.md`](README.md) → [`docs/qa-report.md`](docs/qa-report.md) → [`docs/acceptance.md`](docs/acceptance.md)

---

## 1. 一句话现状

WordDrill Web 是 Android v2 的 Web/PWA 对等实现（React 19 + TypeScript + Vite + IndexedDB + 手写 Service Worker）。  
截至本次更新，**标准模式 rc6/rc7（错题永久保留、撤销与详情、固定搭配/词组快刷与筛选）+ Next 模式 v2.2.6（双词库 `wd-next-v2`、0–7 级义项、跨词库点词、渐进拼写提示、7 行热力图、已学筛选、CEFR 弹层、词库分页、EN 界面与 EN 云同步弹层、ModeSwitcher 示意图）+ 桌面/高缩放重叠修复** 已对齐上线。

| 项目 | 值 |
| --- | --- |
| 线上地址 | <https://wordrill.zzlltt.xyz/>（旧版入口：`/legacy/`） |
| Web 仓库 | <https://github.com/SpeakerC/worddrill-web>（`main` 推送即自动部署） |
| 当前版本号 | `2.2.6`（`APP_VERSION` / `package.json` / `about.txt`） |
| 当前构建 | `dist/sw.js` → `worddrill-web-2.0.0-rc5-e2606138`；首屏 `assets/index-D_fDMDQ3.js`（456.8 KB / gzip 148.9 KB） |
| 交接前最新提交 | `8e0e14a` 云同步 + 永久错题对齐；`bcdfad5` 文档记录；本次交接文档在 `bcdfad5` 之上新增提交（见 `git log`） |
| 最近 Actions | [`53158549452`](https://github.com/SpeakerC/worddrill-web/actions/runs/53158549452)（`8e0e14a`，success）；[`53158990605`](https://github.com/SpeakerC/worddrill-web/actions/runs/53158990605)（`bcdfad5`，success） |
| 测试基线 | 单元 **319 / 319**（26 文件）；E2E **41 passed / 23 skipped / 0 failed**（64 条，桌面 32 通过；移动 9 通过 + 23 skip） |
| 验证脚本 | `verify:gh-pages` PASS、`verify:migration` PASS、`typecheck` PASS、`build` PASS |
| 交付包 | `deliverables/WordDrill-Web-v2.0.0-rc5.zip` 及 `..\deliverables\WordDrill-Web-v2.0.0-rc5.zip`（22.79 MB，725 项，66 张截图，无 test-artifacts） |

---

## 2. 接手第一天：先跑一遍

环境：Windows + PowerShell；项目位于 `D:\USER\DOCUMENTS\deepseek-harness\default-workspace\worddrill-web-rebuild`。

```powershell
cd D:\USER\DOCUMENTS\deepseek-harness\default-workspace\worddrill-web-rebuild
git pull
npm ci                 # 或 npm install
npm run typecheck
npm test               # 319 条 / 26 文件，约 10s
npm run build          # 生成 dist/ 与 dist/sw.js（自动注入版本）
npx playwright test    # 自动起 preview:4178，全量约 4 分钟（真实 Edge，桌面+移动）
npm run verify:gh-pages   # 4180，子路径 /worddrill/ + 旧版 /legacy/ + 离线
npm run verify:migration  # 4182，旧 SW 迁移 + 新旧离线共存
```

常用脚本（`package.json`）：`dev`（5178）、`build`、`preview`（4178）、`test`、`test:e2e`、`screenshots`、`screenshots:rc5`、`verify:gh-pages`、`verify:migration`、`verify:upgrade`（需 `WD_OLD_DIST`）、`bench`。  
无 `gh` CLI：用 GitHub REST API + `User-Agent` 查 Actions；GitHub 网络不稳时详见 §8。

---

## 3. 功能地图（Web 当前已实现）

- **一级页**：练习（首页/每日学习包/快捷开练/模式卡/编辑精选/出题顺序/A–Z 筛选）、复习（掌握度、错题本/已学/星标/已屏蔽、报告、成就、自测、快速组卷）、词库（搜索/筛选/详情/星标/笔记/屏蔽/AI 例句/导入/词库管理）、我的（设置/云同步/备份/外观/PWA/帮助/隐私/许可/关于）。
- **题型（12）**：闪卡、易混词、词组辨析、熟词僻义、英译汉、汉译英、单词默写、听音拼写、听音选义、例句填词、词形变化、混合。
- **数据**：IndexedDB `worddrill_web`（books/words/mistakes/practice_log/daily/review/practice_events/achievements/meta）；localStorage 设置键 `worddrill-web-settings-v2`；云同步元数据键 `worddrill-web-cloud-sync-v1`。
- **备份**：JSON v3 导出/合并导入/覆盖恢复/自动快照；v1/v2 兼容；与 Android 备份格式互通。
- **PWA**：手写 `public/sw.js`（构建注入版本）；旧缓存保留 2 版、旧 `/assets/*` chunk 回退、`WD_GET_VERSION`、数据 SWR、导航 SWR；`src/pwa.ts` 自动刷新（SW 接管/路由切换/chunk 404）。
- **永久错题**：`keepMistakesPermanently`（详见 §5）。
- **云同步**：可选、默认关闭（详见 §4）。
- **已有详细文档**：`README.md`（功能/架构/数据/部署概览）、`PRODUCT.md`、`DESIGN.md`、`docs/architecture.md`、`docs/qa-report.md`（验收与测试明细）、`docs/acceptance.md`、`docs/audit-fixes.md`（P1–P3 + PWA 两次跟进）、`docs/performance.md`、`docs/visual-review.md`、`docs/DEPLOY.md`。

---

## 4. 云同步（本轮重点）

### 4.1 协议与上游

- 协议与接入指南来自 **`MTeaCase/worddrill-sync`** 仓库：<https://github.com/MTeaCase/worddrill-sync>（`SYNC_PROTOCOL.md`、`WEB_INTEGRATION.md`）；用户 2027-01-01 提供的两份附件即这两份文档。**若文档与线上服务冲突，以服务端行为为准，并向 sync 仓库维护者确认。**
- 线上服务：`https://wdsync.mteacase.dpdns.org`（腾讯云 EdgeOne Makers + Blob）；`GET /api/v1/health` 可用于探活。
- Android 对等实现：`MTeaCase/worddrill-v2` `main`（`8fe3406`，v2.1.1）中的 `data/sync/CloudSync*`、`data/repo/BackupRepository.kt`、`data/prefs/SettingsStore.kt`。注意：`MTeaCase/worddrill` 是 v1.6.4 旧代码/更新清单仓库，**不是** v2 源码。
- 本地参考：`..\worddrill-android-rc5`（工作区停在 rc5 `7381fca`，已 `git fetch origin main --depth 1` 拿到 `origin/main`=`8fe3406`）。临时 worktree 已清理；需要看最新文件用 `git -C ..\worddrill-android-rc5 show origin/main:<path>`，或重建 worktree。

### 4.2 实现文件

| 文件 | 职责 |
| --- | --- |
| `src/data/sync/syncCode.ts` | 字符表 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`；`normalizeSyncCode`（去空白/连字符/大写、`WD`+20 位、去重 ≥6）、`generateSyncCode`（Web Crypto、无模偏差）、`maskSyncCode` |
| `src/data/sync/cloudSyncClient.ts` | `SyncTransport` 接口 + `WordDrillSyncClient`；`getMeta/getSnapshot/putSnapshot/rollback`；Bearer 码、`X-WordDrill-Client: web`、`X-WordDrill-Device`、明文 UTF-8 JSON（**不 gzip**）、5 MiB 上限、20s 超时、`cache: no-store`、错误文案 |
| `src/data/sync/cloudSnapshot.ts` | `CloudSnapshot` 类型；`buildCloudSnapshot`（只用 `exportBackupPayload` + 16 项可同步设置 + `settingsUpdatedAt`，排除 `practiceEvents` 与设备本地设置，附加 `extras`）；`mergeCloudSnapshots`（§4.3 合并规则 + 未知字段透传）；`extractExtras`/`snapshotExtras`/`pickSyncableSettings`/`snapshotSettingsForApply` |
| `src/data/sync/cloudSync.ts` | `CloudSyncManager` 状态机（probe/绑定/创建/同步/409 重试/覆盖/回滚/解绑/自动触发）；`initCloudSync()` 自动接线；单例与测试重置钩子；`hasLocalUserData()` |
| `src/pages/secondary/CloudSyncSheet.tsx` + `cloudSync.css` | 云同步弹层（创建/绑定/二选一/同步码显示复制/状态/自动同步/高级操作与确认） |
| `src/pages/MinePage.tsx` | 「数据与备份」顶部「云同步」入口与状态文案；挂载 `CloudSyncSheet` |
| `src/main.tsx` | `initCloudSync()`（应用启动时接管自动同步） |
| `src/data/store.ts` | `applySyncedSettings`（仅应用可同步字段，保留设备本地设置）；`applyCloudSnapshot`（整包替换 + 保留 `practiceEvents` + 应用设置）；`settingsUpdatedAt` 逻辑；`setKeepMistakesPermanently` |
| `src/domain/models.ts` | `SettingsSnapshot.keepMistakesPermanently`、`settingsUpdatedAt`、`SYNCABLE_SETTING_KEYS`（16 项） |
| `src/data/backup.ts` | v3 备份新增顶层 `settingsUpdatedAt`；`BackupApplyOptions.preservePracticeEvents`（仅云同步整包替换用）；云同步复用 `exportBackupPayload`/`replaceFromBackupJson` |
| `public/data/privacy.md` | 3.7 云同步披露（同步码、传输内容、EdgeOne、自动同步、删除/撤回、与 Android 互通） |

### 4.3 同步语义（已实现并测试）

- **同步码**：`WD-XXXX-XXXX-XXXX-XXXX-XXXX`；请求头 `Authorization: Bearer <code>`；服务端 SHA-256 隔离；**同步码即凭证，UI 默认脱敏，展示/复制需用户点击**。
- **绑定探测**：`GET snapshot` → 404 + 本地有数据 → 上传本地；404 + 本地空 → 绑定并上传空快照；200 + 本地空 → 直接拉取覆盖；200 + 本地有数据 → 弹窗二选一（智能合并 / 云端覆盖本地）。本机有数据的判定对齐 Android `hasUserData`（自建词库/进度表/星标/已掌握/屏蔽/笔记/成就，不含设备本地设置）。
- **自动触发**：store 变更指纹（books/words/mistakes/practiceLog/daily/review/achievements + 可同步设置/`settingsUpdatedAt`，**忽略** 设备本地设置、`notice`、UI 字段）→ `markDirty()` → 4s 防抖推送；`visibilitychange` 可见时若距上次检查 ≥120s 查 `meta`；`online` 补传 dirty；`pagehide`/隐藏尽力补传；启动后若遗留 dirty 调 `resume()`。启动装载的首次 emit 只建基线，不标脏。
- **标准同步**：`meta.revision > lastRevision`：`!dirty && lastRevision>0` → 整包替换本地（单端删除生效）；否则合并 → 推送；`meta.revision == lastRevision && (dirty || lastRevision==0)` → 推送；否则 up-to-date。
- **409**：优先用响应内联 `meta/snapshot`（缺则再拉 `GET snapshot`）→ 合并 → 整包替换本地 → 以新 revision 重推；最多重试 2 次，超限报「云端版本已变化，请重试」并保留 dirty。
- **合并规则（与 `WEB_INTEGRATION.md` §6 / Android 一致）**：
  - `books`：按 `name.trim()` 匹配；词按 `lower(w)` 合并；`star/block/known` OR；`note` 本地为空时取云端。
  - `starred/blocked/known`：按 lower 去重并集（保留先出现写法）；`achievements`：按 key 并集，取较早 `unlockedAt`。
  - `known` 中的词从 `review` 与 `mistakes` 中移除。
  - `review`：`lastAt` 较新者胜；`mistakes`：`wrong/lastAt` 取 max，`streak/mode` 取 `lastAt` 较新者。
  - `phraseProgress`：`correctCount/wrongCount/lastAt` 取 max，`starred` OR，`streak` 取 `lastAt` 较新者（tie 取云端）；`nextData` 不在 Web 修改范围，以云端最新为准。
  - `daily`：按日期取 max；`practice`：`times/lastAt` 取 max；`notes`：本地非空优先，云端补缺。
  - `settings`：比较顶层 `settingsUpdatedAt`（新者覆盖；0/0 时云端优先；平局本地）；未提供字段保留另一方；**未知设置（Android Next 偏好）保留**。
- **透传**：Web 不识别的顶层字段（`phraseProgress`、`nextData` 等）与未知设置项存入本地 `extras` 并在下次推送/合并时原样带回；`practiceEvents` 仅本地保留（整包替换时通过 `preservePracticeEvents` 保留）。
- **设置时间戳**：仅 `SYNCABLE_SETTING_KEYS` 改变时 `settingsUpdatedAt = max(now, prev+1)`；设备本地项（`ttsEnabled/speechRate/smartParseUrl/reminder*/selectedBookId/autoBackup*`）不推进；`applySyncedSettings` 只接受可同步字段并写入合并后的时间戳，避免「拉取后立刻回推」。
- **UI 操作**：创建新空间（`baseRevision:0, force:false`）；立即同步；自动云同步开关；以云端覆盖本地；以本地覆盖云端（`force:true`）；回滚上一版（`POST rollback`，`expectedRevision=lastRevision`，成功则整包替换本地）；解除绑定（只清本机同步元数据，不删云端）。
- **并发/限制**：同设备多标签页无跨标签锁（乐观锁 + 409 合并兜底）；无 Wi-Fi-only；无独立删除云端 API；同步数据超过 5 MiB 报错；`nextData` 不做字段级合并。

### 4.4 验证记录

- 单测 26 例：`tests/unit/data/syncCode.test.ts`（5）、`cloudSnapshot.test.ts`（7）、`cloudSyncManager.test.ts`（14，真实定时器覆盖防抖/节流/409/回滚/解绑/持久化）+ `store.test.ts` 云同步 2 例。
- E2E：`tests/e2e/app.spec.ts`「云同步（mock EdgeOne 服务）」：创建 → 同步码脱敏/显示 → 改设置 + 星标触发 4s 自动推送（rev2/rev3）→ 解绑 → 重绑 → 双端均有数据 → 智能合并（rev4）；`page.route` 模拟了 CORS 预检、404/409/回滚所需响应。
- **真实服务联调（2027-01-01，随机同步码）**：health 200；空库 meta 404；OPTIONS 204 + CORS 头；PUT rev1→rev2（`hasPrev=true`）；GET 保留 `phraseProgress/nextData/settings.appMode`；过期 `baseRevision` 409 内联快照；重试 rev3；`rollback` rev4→rev5；非法码 401 `INVALID_SYNC_CODE`。
- 线上部署：`8e0e14a` → Actions `53158549452` success；线上 `/sw.js`=`e2606138`、`/`=`index-D_fDMDQ3.js`、`/data/privacy.md` 含 3.7、`MinePage` chunk 含云同步文案。

### 4.5 云同步后续建议

1. 增加「清空/删除云端快照」显式操作（需 sync 服务端支持或约定空快照方案）。
2. 跨标签页同步（`BroadcastChannel`/`storage` 事件避免多标签重复调度）。
3. `nextData` 字段级合并 / Web 支持 Next 后纳入正式同步模型。
4. 可选 Wi-Fi-only / 仅手动同步模式；同步码二维码/导入导出。
5. 云端真实集成 E2E（用独立测试服务或可清理测试 vault，避免污染/残留测试数据；目前真实联调只做了一次性脚本，未入库）。

---

## 5. 错题永久保留（与 Android rc6+ 对齐）

- 设置项：我的 → 学习设置 →「错题永远存在错题本」；字段 **`keepMistakesPermanently`**（默认 `false`）；描述「开启后，除人为删除外，错题不会离开错题本」。
- 开启：
  - `answerWord` 连对达到 2 次继续保留并递增 `streak`；`rateWord('KNOW')` 同理；
  - 直接掌握（KnownBehavior）保留错题；**`setKnown(true)` / `setKnownWithSnapshot(true)`（标记已掌握 / 闪卡「太简单」）仍删除错题**（Android 行为）；
  - 每日学习包只抽待巩固错题（`streak < 2`，`dailyPack(..., activeMistakesOnly)` = `settings.keepMistakesPermanently`）；错题本列表仍显示全部；已掌握词的错题在错题本显示「已掌握」，但不进每日包（`!known`）；
  - 仅「移出」/「清空」可删除；UI 工具栏「错题永久保留中 · N 条」，行状态：known → 已掌握；streak≥2 → 已练会（连对 N 次）；开启未到 2 次 → 已连对 N 次；默认 → 已连对 N/2 次。
- 关闭：与 Android 一致，**不立即清理**已有错题；恢复默认规则，已有 `streak>=2` 错题在下一次答对时自动移出；toast「已关闭：错题将在练会后自动移出」。
- 测试：`settings.test.ts`、`store.test.ts`（2 场景）、`selectors.test.ts`（2 例）、E2E 第 12 条。
- 备份/同步：随 `SettingsSnapshot` 进入 localStorage 与 v3 备份；云同步作为 16 项可同步设置之一。

---

## 6. 与 Android 的差异 / 未同步清单

### 6.1 本轮已对齐

- 云同步（v2.0.0 / wdsync v1，含 Backoff/409/回滚/未知字段透传）。
- 错题永久保留字段名与语义（rc6+）。
- `settingsUpdatedAt`、可同步设置集合、备份 v3 顶层时间戳、`phraseProgress`/`nextData`/Next 偏好透传。
- 备份/导入仍保留 Web 自己的 `practiceEvents` 与本地设置。

### 6.2 尚未搬到 Web（Android v2.1.x，`worddrill-v2` `8fe3406`）

按优先级建议：

1. **Next 模式（v2.1.0，最大项）**：双英英词典（`assets/next/words3500.min.json.gzbin` 1.33 MB、`words_cet4.min.json.gzbin` 1.62 MB）、0–7 熟练度、独立学习引擎/会话/收藏/进度/尝试记录。上游参考：`domain/next/*`、`data/repo/NextRepository.kt`、`ui/next/*`、`ui/components/ModeSwitcher.kt`、`SettingsStore` 的 `appMode/nextSelectedBook/nextFlashMastery/nextSkipMastered`、`data/db/WordDb.kt`（v13）。云同步：`nextData` 目前由 Web 透传，不修改。
2. **搭配练习 + 短语闪卡 + 词组进度（v2.0.0-rc7）**：`assets/collocations.json`、`Collocation`/`PHRASE_FLASHCARD` 模式、`PhraseProgressRepository`、`SpecialPracticeLoader` 扩展、`phraseProgress` 表/备份/云同步合并（Web 已实现合并/透传，但尚无 UI 与本地表）。
3. **错题本增强（rc6+）**：筛选/排序、撤销删除（`restoreMistake`）、详情、已练会筛选等；Web 仅有 4 种排序、移出/清空/CSV/重练。
4. **模式切换器（v2.1.1）**：Mine 头部下拉（ChatGPT 风格）+ 详细说明、模式自定义；Web 目前是首页模式卡 + 编辑精选。
5. **其他**：闪卡触觉/手势优化、`ResultScreen`/`PracticeSessionViewModel` 新交互、`WordDb` 迁移 v13、Android 资源/图标/启动图等。
6. **版本号**：Web 仍 `2.0.0-rc5`；待上述功能补齐后再评估升到 `2.1.x`，或明确标注「Web 2.0.0 + 云同步」。
7. **AI 图标（未交付）**：2026-12-29 用户要求「做一个 ai 图标」；因随后插入 Android 同步任务尚未交付。品牌图标见工作区 `..\deliverables\WordDrill-icons\`（512/192/SVG/maskable/Android 圆形）与仓库 `public/icons/`，设计风格：蓝色渐变圆角方块 + 白色单词卡 + 蓝色横线 + 橙色对勾 + 高光；建议 AI 版做「同款卡片 + 星芒/闪光」并输出 512/192/SVG/透明 UI 图标；用户未指定用途，可先确认是 App 图标还是功能入口图标。

### 6.3 如何继续拉取 Android 变动（避免整包 clone）

```powershell
cd ..\worddrill-android-rc5          # 已有 clone，停在 rc5 7381fca
git fetch origin main --depth 1      # 拉取最新 main（当前 8fe3406）
git diff --stat 7381fca..origin/main # 只看变动文件
git show origin/main:app/src/main/java/com/worddrill/app/data/sync/CloudSyncManager.kt
# 或重建 worktree 后直接读：
git worktree add --detach ..\worddrill-android-latest origin/main
```

`worddrill-v2` 与 `worddrill` 两个仓库不要混淆：v2 源码在 `worddrill-v2`；`worddrill` 是 v1.6.4 旧代码 + 更新清单。

---

## 7. 关键文件地图（Web）

```text
src/
├── domain/          models.ts（SettingsSnapshot/SYNCABLE_SETTING_KEYS/…）、scheduler、quizEngine、specialPractice…
├── data/
│   ├── store.ts     ★ 状态/IndexedDB/所有 mutation；applyCloudSnapshot、applySyncedSettings、setKeepMistakesPermanently
│   ├── settings.ts  sanitize/load/save（含 settingsUpdatedAt）
│   ├── backup.ts    v3 备份/导入/覆盖；preservePracticeEvents；settingsUpdatedAt
│   ├── selectors.ts dailyPack(activeMistakesOnly)、mistakes、CSV、统计…
│   ├── sync/        ★ syncCode、cloudSyncClient、cloudSnapshot、cloudSync
│   └── …（assets/idb/tts/reminder/autoBackup/import/…）
├── pages/           Practice/Review/Library/Mine + secondary/*（含 CloudSyncSheet）
├── practice/        session.ts（练习会话、每日包、错题/直接掌握调用点）
├── components/      BottomSheet、ui、icons、MarkdownView…
├── pwa.ts           SW 注册/自动更新/chunk 恢复
└── main.tsx         initCloudSync + initPwa
public/
├── sw.js（构建注入版本）、manifest.webmanifest、icons/、data/（词库/题库/隐私/许可）、legacy/（旧版 web-3.0）
tests/
├── unit/data/       backup/builtinData/migration/selectors/settings/store + syncCode/cloudSnapshot/cloudSyncManager
├── unit/session/、unit/ui-secondary/、unit/pwa.test.ts
└── e2e/app.spec.ts  ★ 桌面+移动全套；云同步/永久错题/rc5/审计/PWA
scripts/             verify-*.mjs、screenshots*.mjs、render-icons.mjs、bench…
docs/                qa-report/acceptance/audit-fixes/visual-review/performance/architecture/DEPLOY + screenshots/
```

---

## 8. 发版流程与踩坑

### 8.1 日常流程

1. 改代码 → `npm run typecheck && npm test && npm run build`。
2. `npx playwright test`（约 4 分钟）；必要时 `npm run verify:gh-pages` / `verify:migration`。
3. 需要时重生成截图：先 `npm run preview`（4178），再 `npm run screenshots`（基础 58 张）与 `npm run screenshots:rc5`（6 张）；结束停 preview。
4. 清理 `docs/test-artifacts/`（E2E 失败现场；不进 zip）；提交并 `git push origin main`。
5. 轮询 Actions：`Invoke-RestMethod -Uri 'https://api.github.com/repos/SpeakerC/worddrill-web/actions/runs?per_page=2' -Headers @{'User-Agent'='worddrill-release-check'}`，确认 `build` + `deploy` success。
6. 线上核对：`/sw.js` 的 `const VERSION`、`/` 引用的 `assets/index-*.js`、`/data/privacy.md`、新懒加载 chunk（如 `MinePage-*.js`）HTTP 200 与关键字。
7. 补文档（提交记录/Actions run/线上版本）→ 再推送一次 docs（会再触发一次 Actions，等 success）→ 重打 zip。
8. 重打 zip：暂存目录排除 `node_modules/.git/deliverables/docs/test-artifacts/*.log`，`Compress-Archive`，复制到 `deliverables/` 与 `..\deliverables/`；解压校验条目数、截图数、SW 版本。

### 8.2 网络/工具坑

- **GitHub Pages 直连很慢且不稳定**：大文件下载常 100–160s 超时/只下部分；验证时用 `curl --max-time 120` 分段或直接核对响应头/关键字；Edge 首次导航可能需重试。属链路问题，不是部署失败。
- **git push**：偶发 `send-pack: unexpected disconnect`；已设置 `git config http.postBuffer 524288000`，重试即可（重试前 `git fetch` 对齐）。
- **raw.githubusercontent.com** 常连不上；优先 `git fetch` 到本地 clone 后 `git show origin/main:path`，或 GitHub API `contents`（注意匿名 60 次/小时限流）。
- **`MTeaCase/worddrill`** 不是 v2 源码；v2 在 `MTeaCase/worddrill-v2`；同步服务在 `MTeaCase/worddrill-sync`。
- **EdgeOne Makers**：PUT 必须明文 UTF-8 JSON（不可 gzip），≤5 MiB；请求头自定义会触发 CORS 预检，mock 服务要响应 OPTIONS（E2E 已处理）。
- **SW/缓存**：发版后旧页面旧 chunk 依赖 `public/sw.js` 的旧缓存保留/回退 + `src/pwa.ts` 自动刷新；不要删这两块逻辑。旧页面刷新或重开一次即可看到新版。
- **React `useSyncExternalStore`**：`CloudSyncManager.getState` 必须返回缓存对象（已实现 `cachedState`）；新增状态时注意 emit 时失效缓存，否则会无限渲染。
- **settings 时间戳**：`SYNCABLE_SETTING_KEYS` 包含数组 `featuredModes`，比较必须深比较（已用 `JSON.stringify`），否则任何设置更新都会误推进 `settingsUpdatedAt`。
- **云同步/备份**：`applySyncedSettings` 只接受可同步字段；`applyCloudSnapshot` 不应用 `result.settings`（用合并后的同步字段），避免设备本地设置被云端默认值覆盖。
- **E2E**：桌面专属用例 `test.skip(isMobile, …)`；云同步用例用 `page.route('**/api/v1/sync/**')` 全 mock；不要依赖真实 wdsync 服务（慢/污染）。
- **截图/zip**：`docs/test-artifacts` 需清理；截图生成后同步更新 `docs/visual-review.md`；zip 约 22–23 MB。

---

## 9. 隐私、安全与凭证

- 无账号、无遥测；云同步仅用户主动创建/绑定后联网，数据存于 `wdsync` 服务（EdgeOne），云端保留当前 + 上一版快照；**无独立删除云端 API**（见 `public/data/privacy.md` 3.7）。
- **同步码 = 访问凭证**：不要写入日志/文档/截图/提交记录；测试用随机码用完即弃（真实服务会残留测试 vault，无法通过 API 删除，需联系服务端维护者或忽略）。
- 仓库无密钥：AI 服务密钥在服务端（`edgeone/smart-parse.js` 等）；Web 的 `smartParseUrl` 只是接口地址。
- 若未来加入 Next 词典/搭配数据，注意版权与仓库体积（gzbin 合计约 3 MB；可考虑放到 `/data/` 按需加载，避免首屏/SW 预缓存膨胀）。
- 隐私政策更新日期 2027-01-01；若改联网行为，必须同步更新 `public/data/privacy.md` 与测试（E2E F-11 会断言渲染/关键字）。

---

## 10. 当前已知限制（摘录；详见 `docs/qa-report.md §8`）

1. 上述 Android v2.1.x 功能未搬；版本号仍 `2.0.0-rc5`。
2. 云同步：多标签无锁、无 Wi-Fi-only、无删除云端、`nextData` 以云端为准、5 MiB 上限；真实服务测试未纳入自动化（mock 为主 + 一次性联调）。
3. PWA 场景：iOS Safari 仅人工/理论验证；GitHub Pages 网络慢（本地弱网基准冷启动 11.37s / FCP 0.40s；见 `docs/performance.md`）。
4. `F-23`（自动备份快照存单条 meta）仍为 P3 后续优化；`store.ts` 单文件 ~2000 行，后续可拆（注意 `store` 导出面已稳定，改动需跑全量单测/E2E）。
5. 云同步弹层未单独出验收截图（仅 E2E 过程截图，未入库）；如需要可补 `desktop-38-cloud-sync.png` / `mobile-19-cloud-sync.png` 并更新 `docs/visual-review.md` 与 zip。
6. AI 图标未交付（见 §6.2 第 7 条）。
7. 文档/测试数字若继续改代码需同步更新：`docs/qa-report.md`（当前 319 单测 / 41+23 E2E / SW `e2606138`）、`docs/acceptance.md`、`README.md`、`HANDOFF.md`。

---

## 11. 交接清单（Done / To do）

**已完成并验证**
- [x] rc5 同步（12 题型、A–Z、精选自定义、词库勘误 3846/4542、审计 F-01~F-24、PWA 自动更新/旧 chunk 恢复）。
- [x] 错题永久保留（Android rc6+ 对齐；文案/行为/每日包/测试/文档）。
- [x] 云同步 v1（协议、客户端、合并、409、自动同步、回滚、UI、隐私 3.7、真实服务联调、E2E mock）。
- [x] 319 单测 / 64 E2E / verify 脚本 / 66 截图 / 交付包 / 线上部署与核对。

**建议下一步**
- [ ] 确认版本策略：先补 Android v2.1.x 功能还是先以「2.0.0 + 云同步」发布说明。
- [ ] Next 模式 → 搭配/短语闪卡/词组进度 → 错题本增强 → 模式切换器（按 §6.2 顺序，每步：上游对照 → Web 实现 → 单测/E2E → 文档/截图 → 部署）。
- [ ] 云同步增强（删除云端、多标签、NextData 合并、真实集成测试）。
- [ ] 交付 AI 图标（与用户确认用途/风格）。
- [ ] 补云同步弹层截图 + 可选性能复测（`npm run bench`）。

---

## 12. 参考链接

- Web 线上：<https://wordrill.zzlltt.xyz/> · 仓库：<https://github.com/SpeakerC/worddrill-web> · Actions：<https://github.com/SpeakerC/worddrill-web/actions>
- 同步服务：<https://wdsync.mteacase.dpdns.org> · 协议/接入：<https://github.com/MTeaCase/worddrill-sync>（`SYNC_PROTOCOL.md`、`WEB_INTEGRATION.md`）
- Android v2 源码：<https://github.com/MTeaCase/worddrill-v2>（`main` `8fe3406`，v2.1.1） · 旧版：<https://github.com/MTeaCase/worddrill>（v1.6.4，非 v2 源码）
- 本仓库文档：`README.md`、`PRODUCT.md`、`DESIGN.md`、`docs/qa-report.md`、`docs/acceptance.md`、`docs/audit-fixes.md`、`docs/architecture.md`、`docs/performance.md`、`docs/visual-review.md`、`docs/DEPLOY.md`
- 图标素材：工作区 `..\deliverables\WordDrill-icons\`（品牌图标，不在 Web 仓库内）；原始 `public/icons/` 与 Android `mipmap-xxxhdpi/`

---

> 交接原则：**先跑通基线（§2）→ 读 qa-report §4.2/§6 → 动云同步前先读 §4.3 与 `public/data/privacy.md` 3.7 → 每次发版按 §8 走完整链路并同步文档。**
