# WordDrill（单词练习）v2.0.0-rc3 Web 端协作者交接文档

> **基准版本**：`v2.0.0-rc3`（`versionCode = 207`，commit `df3332d`）  
> **打包日期**：2026-12-25  
> **目标受众**：负责 WordDrill Web 端开发、复刻或双端数据互通的协作者  
> **配套资源**：本压缩包内含 `source/`（Android 2.0 完整源码，已剔除 `.git`、构建产物、`keystore/` 与无关缓存）、`design-system/`（独立设计系统规范、主题 token、组件源码与 63 个图标）以及本交接文档。

---

## 1. 产品定位与信息架构

WordDrill 是一款面向高中生与四级备考者的**离线优先**英语背单词工具，核心理念是轻量、克制、高频可刷、多题型互补、数据完全由用户本地掌控。

### 1.1 一级导航（4 个 Tab）

Android 端使用悬浮毛玻璃胶囊底栏（`FloatingGlassDock`），Web 端窄屏可沿用底部栏、宽屏可切换为左侧 `NavigationRail`：

| Tab | 路由标识 | 核心职责 |
| :--- | :--- | :--- |
| **练习** | `practice` | 今日学习包卡片、考试倒计时条、词库切换、练习模式分组网格、快速开练控制条（词数/范围/允许重复） |
| **复习** | `review` | 到期复习入口、掌握度分布（新词/学习中/熟悉/已掌握）、近 7 天复习预测、快速筛选组卷入口 |
| **词库** | `library` | 内置词库与自建词库管理、搜索、星标/错题/屏蔽/已学/易忘筛选、个人助记笔记编辑、导入 Markdown 词表、快速筛选组卷 |
| **我的** | `mine` | 学习报告、成就徽章、词汇量估算测试、主题与 5 套配色方案、TTS 与口音/语速、每日配额、“会 / 记得”处理方式、备份与恢复、关于 |

### 1.2 主要二级页面

- `session`：练习主会话页（支持全部 12 种练习模式）
- `mistakes`：错题本（支持按最近错的 / 错得最多 / 最该复习 / 按字母排序，见 `MistakeSort`）
- `learned`：已学词汇（全部 / 还没掌握 / 已掌握 / 易忘）
- `starred` / `blocked`：星标词 / 已屏蔽词列表
- `report`：学习统计报告（每日打卡柱状图、各题型正确率、连续打卡天数）
- `achievements`：成就墙（8 个内置成就，见 §7）
- `vocab_test`：词汇量测试
- `import`：词表导入（支持 Markdown 表格及 AI 智能解析接口）

---

## 2. 练习模式全览（12 种）

定义位置：`source/app/src/main/java/com/worddrill/app/domain/model/Models.kt`（`PracticeMode`）。

| 枚举名 | 中文名 | 分组 | 核心规则 |
| :--- | :--- | :--- | :--- |
| `FLASHCARD` | 闪卡快刷 | `FEATURED` | 点卡翻面看释义/例句/短语/笔记；左滑「忘了」/ 右滑「记得」；**本轮不重练**（`v2.0.0-rc3`）；**会话内不限步数连续撤销**（`v2.0.0-rc3`）；支持「太简单，不再练」 |
| `MIXED` | 混合题型 | `FEATURED` | 多题型混出，同一单词在同一会话内保持题型稳定 |
| `CONFUSABLE` | 易混词辨析 | `CHOICE` | 专练形近易混词；答错相似干扰项时弹出双词对比卡片 |
| `PHRASE_DISTINCTION` | 词组辨析 | `CHOICE` | 基于 `phrase_groups.json`（60 组 / 240 条），同族 4 选 1 语境填空；答后展开全组 4 条中文对比卡片并支持点读；**出题时不自动朗读答案避免剧透** |
| `RARE_MEANING` | 熟词僻义 | `CHOICE` | 基于 `rare_meanings.json`（207 条），例句语境 4 选 1（排除 `common` 常见义干扰）；答后展示「常见义 vs 本句僻义」对比解析 |
| `EN_ZH` | 英译汉 | `CHOICE` | 看英文，选中文释义（4 选 1） |
| `ZH_EN` | 汉译英 | `CHOICE` | 看中文，选英文单词（4 选 1） |
| `LISTEN_ZH` | 听音选义 | `CHOICE` | 听发音，选中文释义（依赖 TTS） |
| `ZH_EN_SPELL` | 单词默写 | `SPELL` | 看中文，拼写英文；支持错拼诊断与易混词提示 |
| `LISTEN_SPELL` | 听音拼写 | `SPELL` | 听发音，拼写英文（依赖 TTS） |
| `EX_SPELL` | 例句填词 | `SPELL` | 看中文句意，补全挖空例句中的目标词 |
| `FORM` | 词形变化 | `SPELL` | 填过去式或常见名词复数 |

### 2.1 `v2.0.0-rc3` 关键行为规则（务必对齐）

1. **闪卡快刷「忘了」不塞回本轮**：
   - 在 `FLASHCARD` 模式下，点/滑「忘了」只记录错题与复习排期，直接进入下一张，总题数 `totalPlanned` 保持固定。
   - **其他练习模式**（`EN_ZH`、`ZH_EN`、`ZH_EN_SPELL` 等）答错后仍会将该词追加到本轮队尾**重练一次**（每词每会话最多一次）。
2. **闪卡快刷连续撤销（本轮不限步数）**：
   - 覆盖右滑「记得」、左滑「忘了」以及「太简单，不再练」。
   - 撤销时回退队列位置与学习记录（包括 `words.known`、`review`、`mistakes`、`practice_log`、`daily`、`practice_event` 快照），Web 端可用内存栈实现同等语义。
   - 进入结算页即结束本轮，不保留结算页撤销入口。
3. **「会 / 记得」处理方式（`KnownBehavior`）**：
   - `ENTER_REVIEW`（默认）：进入间隔重复复习系统
   - `FLASHCARD_DIRECT_MASTER`：仅闪卡右滑「记得」直接标 `known = true`，其余模式正常复习
   - `ALL_DIRECT_MASTER`：所有模式答对均直接标 `known = true`
4. **特殊题型词库解耦**：
   - `PHRASE_DISTINCTION` 与 `RARE_MEANING` 不依赖当前选中词库即可开练。
   - 若题目单词匹配到当前词库中的同名单词（归一化小写比较），复用其 `wordId` 并联动星标/笔记/进度；未匹配时使用**负数合成 ID**，仅累加 `daily` 打卡，不写入 `words` / `review` / `mistakes` / `practice_log`，也不显示星标和笔记按钮。

---

## 3. 内置静态数据资产（可直接复用）

全部位于 `source/app/src/main/assets/`：

| 文件名 | 条目数 | 体积 | 用途与结构 |
| :--- | ---: | ---: | :--- |
| `words3500.json` | 3,846 | ~794 KB | 高中 3500 词（默认内置词库 1） |
| `words_cet4.json` | 4,543 | ~945 KB | 大学英语四级（默认内置词库 2） |
| `phrase_groups.json` | 60 组（240 条） | ~39 KB | 词组辨析题库（每组 4 条同根短语） |
| `rare_meanings.json` | 207 条 | ~41 KB | 熟词僻义题库（含常见义、僻义与例句） |
| `word_renames.json` | 映射表 | ~1 KB | 词库修订时的旧词 → 新词迁移映射 |
| `about.txt` | — | ~0.6 KB | 应用名、版本、开发者与说明文本 |
| `license.md` / `privacy.md` | — | — | 开源协议与隐私政策 |

### 3.1 `words3500.json` / `words_cet4.json` 字段

```json
{
  "w": "abandon",
  "pos": "v.",
  "m": "抛弃，舍弃，放弃",
  "us": "əˈbændən",
  "uk": "əˈbænd(ə)n",
  "ex": "He approached life with reckless abandon...||他以不计后果的放纵态度对待生活...",
  "ph": "with abandon=恣意地，放纵地"
}
```

- `ex` 使用 `||` 分隔英文例句与中文翻译（常量 `Word.EXAMPLE_SEP = "||"`）。
- `ph` 使用 `=` 分隔英文短语与中文释义（常量 `Word.PHRASE_SEP = "="`）。
- `us`、`uk`、`ex`、`ph` 均为可选字段，前端解析需做空串兜底。

### 3.2 `phrase_groups.json` 字段

```json
{
  "head": "turn",
  "items": [
    {
      "en": "turn down",
      "zh": "拒绝；调小",
      "exEn": "She ____ the invitation politely.",
      "exZh": "她礼貌地拒绝了邀请。"
    }
  ]
}
```

- 每组固定 4 条 `items`，`exEn` 中统一用 `____` 表示挖空位置。

### 3.3 `rare_meanings.json` 字段

```json
{
  "w": "address",
  "common": "n. 地址",
  "rarePos": "v.",
  "rareZh": "演讲；处理，解决",
  "exEn": "The mayor will address the issue at the forum.",
  "exZh": "市长将在论坛上解决这一问题。"
}
```

- 生成干扰项时应排除与 `common` 中语义 token 重合的释义，参考 `SpecialPracticeLoader.kt`。

---

## 4. 数据模型与存储（双端对齐参考）

Android 端使用 SQLite（库名 `worddrill.db`，`VERSION = 11`），Web 端建议使用 **IndexedDB**（如 Dexie.js 或 `idb`）建同构对象表。定义位置：`source/app/src/main/java/com/worddrill/app/data/db/WordDb.kt`。

### 4.1 8 张核心表

1. **`books`**：`_id`, `name`, `builtin` (`0/1`), `created_at`
2. **`words`**：`_id`, `book_id`, `ord`, `word`, `pos`, `meaning`, `starred`, `blocked`, `known`, `example`, `phonetic_us`, `phonetic_uk`, `phrases`, `note` (`v11` 新增个人助记笔记), `created_at`
3. **`mistakes`**：`word_id` (PK), `mode`, `wrong`, `last_at`, `streak`
4. **`practice_log`**：`word_id` (PK), `times`, `last_at`
5. **`daily`**：`date` (`YYYY-MM-DD`, PK), `answered`, `correct`
6. **`review`**：`word_id` (PK), `level` (`0..7`), `due_at` (ms), `last_at` (ms), `lapses`, `ease` (默认 `2.5`)
7. **`practice_event`**：`_id`, `word_id`, `mode`, `correct`, `elapsed_ms`, `at`
8. **`achievements`**：`key` (PK), `unlocked_at`

### 4.2 掌握度分桶口径（`StatsRepository.masteryStats`）

统计时默认排除 `blocked = 1` 的词：

- **新词（`fresh`）**：`known = 0` 且 `COALESCE(review.level, 0) = 0`
- **学习中（`learning`）**：`known = 0` 且 `review.level` ∈ `{1, 2}`
- **熟悉（`familiar`）**：`known = 0` 且 `review.level` ∈ `{3, 4}`
- **已掌握（`mastered`）**：`known = 1` 或 `review.level >= 5`
- **从未练过（`untouched`）**：`practice_log` 无记录 且 `known = 0`

### 4.3 备份 JSON 互通格式（`BackupRepository.kt`）

Web 端若支持导入/导出 Android 备份文件，请严格沿用以下结构（`format` 固定为 `"worddrill-backup"`）：

```json
{
  "format": "worddrill-backup",
  "version": 2,
  "exportedAt": 1798000000000,
  "books": [
    {
      "name": "我的词表",
      "words": [
        {
          "w": "example",
          "pos": "n.",
          "m": "例子",
          "star": false,
          "block": false,
          "ex": "This is an example.||这是一个例子。",
          "us": "ɪɡˈzæmpəl",
          "uk": "ɪɡˈzɑːmpəl",
          "ph": "for example=例如",
          "known": false,
          "note": "个人助记"
        }
      ]
    }
  ],
  "mistakes": [{ "w": "abandon", "wrong": 2, "mode": "EN_ZH", "lastAt": 1798000000000 }],
  "starred": ["abandon"],
  "known": ["a"],
  "blocked": [],
  "daily": [{ "d": "2026-12-25", "a": 30, "c": 26 }],
  "review": [{ "w": "abandon", "level": 2, "dueAt": 1798200000000, "lastAt": 1798000000000, "lapses": 0 }],
  "practice": [{ "w": "abandon", "times": 3, "lastAt": 1798000000000 }],
  "notes": [{ "w": "abandon", "note": "a-不 + bandon-控制 → 放弃" }]
}
```

> 说明：内置词库的 `starred` / `known` / `blocked` / `mistakes` / `review` / `practice` / `notes` 均以单词文本 `w` 做关联，便于跨端、跨数据库自增 ID 无损导入。

---

## 5. 间隔重复与出题核心算法

参考源码均在 `source/app/src/main/java/com/worddrill/app/domain/` 下，为纯 Kotlin 逻辑，无 Android 依赖，可直接 1:1 翻译为 TypeScript：

| 模块 | 文件 | 核心规则 |
| :--- | :--- | :--- |
| **间隔重复调度** | `scheduler/ReviewScheduler.kt` | SM-2 变体：`MAX_LEVEL = 7`，基础间隔 `[1, 2, 4, 7, 15, 30, 60]` 天；`ease` 默认 `2.5`（区间 `1.3..3.0`）。答对 `level+1`；答错 `level=0` 且间隔 1 天。三档自评：`KNOW`（`ease+0.10`, `level+1`）/ `FUZZY`（`ease-0.14`, `level=max(level,1)`, 间隔 1 天）/ `FORGOT`（`ease-0.20`, `level=0`, 间隔 1 天并记错题） |
| **出题与判分** | `quiz/QuizEngine.kt` | 支持干扰项多样化（`varyDistractors`）、拼写诊断、同义/变体可接受判定 |
| **形近易混词** | `quiz/Confuse.kt` + `text/TextDistance.kt` | 词形归一化、编辑距离/相似度计算，用于易混词辨析与答错双词对比 |
| **词形变化** | `quiz/WordForms.kt` | 动词过去式与名词复数规则生成 |
| **练习队列** | `quiz/PracticeQueue.kt` | 队列追加、插回、按词移除、重排（注意闪卡已关闭 `requeue`） |
| **特殊题型** | `quiz/SpecialPracticeLoader.kt` | `phrase_groups.json` & `rare_meanings.json` 解析与出题 |
| **Markdown 导入** | `parser/VocabMarkdownParser.kt` | 解析 `| 英文 | 词性 | 汉语 |` 表格为词条 |
| **连续打卡** | `stats/StreakCalc.kt` | 基于 `daily` 表日期序列计算连续打卡天数 |

---

## 6. 外部接口与配置项

### 6.1 AI 智能解析 & 例句生成接口

配置在 `source/app/build.gradle.kts` 的 `BuildConfig.SMART_PARSE_URL`，支持多域名自动故障切换：

- **主地址**：`https://api.zzlltt.xyz/api/smart-parse`
- **备用地址**：`https://worddrill-ai.netlify.app/api/smart-parse`

1. **智能词表解析（`POST /api/smart-parse`）**（见 `SmartParser.kt`）：
   - 请求体：`{ "text": "<原始文本，建议按 300 字符分片>" }`
   - 响应体：`{ "ok": true, "markdown": "| 英文 | 词性 | 汉语 |\n| --- | --- | --- |\n..." }`（失败返回 `{ "ok": false, "error": "..." }`）
   - 若单分片失败，客户端按行二分递归重试（最多 3 层）。
2. **AI 例句生成（`POST /api/example`）**（见 `ExampleClient.kt`）：
   - 将 `/smart-parse` 替换为 `/example` 拼接得到 URL。
   - 请求体：`{ "word": "abandon", "meaning": "v. 抛弃，放弃" }`
   - 响应体：`{ "ok": true, "en": "...", "zh": "..." }`

> **Web 端提示**：请先与服务端确认 CORS 配置是否允许 Web 端域名；若未放行，可通过 Cloudflare Pages Functions / Nginx 反向代理转发。

### 6.2 更新清单与发布渠道（仅了解，Web 端无需接入 APK 更新）

- Gitee Raw：`https://gitee.com/MTeaCase/worddrill/raw/master/v2/update.json`
- Cloudflare Pages：`https://worddrill-update.pages.dev/v2/update.json`

### 6.3 用户设置项默认值（`SettingsStore.kt`）

| 键名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `daily_goal` | `30` | 每日目标（5–200） |
| `quota_new` / `quota_review` / `quota_mistake` | `20 / 30 / 10` | 今日学习包配额（0–100） |
| `accent` / `speech_rate` | `US` / `1.0` | 美式/英式；语速 `0.75 / 1.0 / 1.25` |
| `tts_enabled` | `true` | Web 端建议封装 Web Speech API（`speechSynthesis`）+ 音频兜底 |
| `vary_distractors` | `true` | 每次重练是否变化干扰项 |
| `reveal_option_meanings` | `false` | 选完后是否显示其他选项释义 |
| `self_rating` | `false` | 答后是否开启三档自评 |
| `known_behavior` | `ENTER_REVIEW` | “会 / 记得”处理方式 |
| `theme_mode` / `color_palette` | `SYSTEM` / `INDIGO_MIST` | 深浅模式 + 5 套配色预设 |

---

## 7. 内置成就清单（`Achievements.kt`）

| Key | 名称 | 条件 | 指标 | 阈值 |
| :--- | :--- | :--- | :--- | ---: |
| `first_word` | 首个单词 | 练会 1 个单词 | `PRACTICED_WORDS` | 1 |
| `words_100` | 100 词 | 练过 100 个单词 | `PRACTICED_WORDS` | 100 |
| `words_500` | 500 词 | 练过 500 个单词 | `PRACTICED_WORDS` | 500 |
| `streak_3` | 连续 3 天 | 连续打卡 3 天 | `STREAK` | 3 |
| `streak_7` | 连续 7 天 | 连续打卡 7 天 | `STREAK` | 7 |
| `streak_30` | 连续 30 天 | 连续打卡 30 天 | `STREAK` | 30 |
| `mastered_50` | 掌握 50 词 | 掌握 50 个单词 | `MASTERED_WORDS` | 50 |
| `fast_20` | 快速答对 | 3 秒内答对 20 题 | `FAST_CORRECT` | 20 |

---

## 8. 视觉与设计系统对接

请优先阅读压缩包内的 `design-system/DESIGN_SYSTEM.md`，核心要点：

- **5 套浅/深双模配色预设**（`ColorSchemePreset`）：
  - `INDIGO_MIST`（墨蓝澄雾 · 默认）
  - `AZURE_SKY`（晴空钴蓝）
  - `FOREST_JADE`（松烟翠青）
  - `CORAL_SUNSET`（珊瑚暮橘）
  - `VIOLET_AURORA`（极光靛紫）
- **核心 UI 语言**：柔和渐变底布 + 轻透磨砂卡片（`GlassCard` / `backdrop-filter: blur`）+ 统一底部抽屉弹窗（`AppBottomSheet`，替代原生 `alert`/`confirm`）+ 悬浮胶囊底栏（`FloatingGlassDock`）。
- **图标资源**：`design-system/icons/` 下提供 63 个矢量图标（Android XML），Web 端可批量转为 SVG 或映射到 Lucide/Material Symbols。

---

## 9. Web 端推荐技术栈与实施顺序

1. **推荐栈**：React / Vue 3 + TypeScript + Vite + Tailwind CSS（CSS Variables 映射 5 套配色预设）+ Dexie.js（IndexedDB）+ Web Speech API（发音，优先 `en-US` / `en-GB`）。
2. **建议里程碑**：
   - **M1（核心闭环）**：导入 `words3500.json` / `words_cet4.json` → IndexedDB 建模 → `EN_ZH`、`ZH_EN`、`FLASHCARD`（含翻面动画、键盘快捷键 `Space`/`←`/`→`/`Ctrl+Z`、不限步数撤销、关闭本轮重练）
   - **M2（算法与题型）**：迁移 `ReviewScheduler`、`QuizEngine`、`Confuse`、`WordForms`、`SpecialPracticeLoader`（`phrase_groups.json` & `rare_meanings.json`）→ 完整 12 种练习模式
   - **M3（数据与生态）**：学习报告、掌握度分布、成就系统、5 套配色主题、`worddrill-backup` JSON 双端导入/导出、Markdown 导入与 AI 解析接口接入
   - **M4（体验打磨）**：PWA 离线缓存（Service Worker）、桌面端快捷键与双栏布局、移动端手势与安全区适配

---

## 10. 从 1.x（1.7.0）到 v2.0.0 系列的演进与设计

本节帮助 Web 端协作者理解当前设计的**来龙去脉**，区分哪些是必须继承的核心不变量，哪些是 Android 历史演进的折中。

### 10.1 核心架构对比（1.7.0 vs v2.0.0-rc3）

| 维度 | 1.x 系列（以 `1.7.0` 为终点） | v2.0.0 系列（`v2.0.0-rc3`） |
| :--- | :--- | :--- |
| **UI 技术栈** | 原生 XML View + ViewBinding + Material Components 1.12 | **Jetpack Compose + Material 3**（声明式 UI，BOM `2025.09.01`） |
| **代码分层** | `data/` + `quiz/` + `parser/` + `ui/`（`MainActivity` + 4 Fragment + 9 Activity） | `domain/`（纯 Kotlin 业务与算法）+ `data/`（`WordDb` + 多 Repository + `SettingsStore`）+ `ui/`（单 Activity + Navigation Compose + `ViewModel`/`StateFlow`） |
| **数据库与兼容** | SQLite `worddrill.db`（`VERSION = 10`） | 同构 SQLite `worddrill.db`（**`VERSION = 11`**，仅增量新增 `words.note` 列，确保 1.x 覆盖安装无损继承） |
| **调度与判分** | SM-2 变体（`1→2→4→7→15→30→60` 天 + `ease`） | **完全沿用**同一套 SM-2 变体算法，保证复习间隔平滑继承 |
| **练习模式** | **8 种**（英译汉/汉译英/默写/听音拼写/听音选义/例句填词/词形变化/混合） | **12 种**（新增闪卡快刷、易混词辨析、词组辨析、熟词僻义） |
| **题库资产** | `words3500.json` + `words_cet4.json` | 新增独立解耦题库 `phrase_groups.json`（60 组 / 240 条）与 `rare_meanings.json`（207 条） |
| **视觉语言** | 单一冷暖渐变 + 液态玻璃（XML `bg_window` + `glass_card`） | **5 套浅/深双模配色预设** + 统一 `GlassCard` / `AppBottomSheet` / `FloatingGlassDock` + 精致微动效 |
| **安装包与构建** | ~7.5 MB（未启用 R8 混淆与 ABI 裁剪） | Debug ~13.3 MB → **Release 2.7 MB**（`2,815,301 B`，R8 + 资源压缩 + `arm64-v8a` 裁剪，约瘦身 80%） |
| **CI 流水线** | 合并式单工作流 | 拆分为独立 `CI`（单测 + Debug）与 `Release`（tag 触发 R8/ABI/签名 SHA-256 校验） |
| **更新通道** | 主清单 `update.json` | 独立 `v2/update.json`（Gitee raw 优先 + Cloudflare Pages 兜底）；RC 阶段双清单同步指向最新 RC |

### 10.2 v2.0.0 各里程碑设计演进脉络

```text
1.7.0 (XML/ViewBinding 终点)
  └─ alpha.1 (b947744)  搭建 Compose + M3 + SQLite 同构骨架，锁定 1.x 数据与签名兼容
  └─ alpha.2 (2d90384)  落地 Stitch 液态玻璃界面；移除半透明玻璃卡上的 shadowElevation 阴影光晕
  └─ alpha.3 (f5f8164)  核心新功能第一波：闪卡手势快刷、易混词双词对比辨析、个人助记笔记（DB v11）
                        重构首页练习模式卡片（按精选/词义选择/拼写听力分组），收敛杂色提升高级感
  └─ alpha.4 (c0307d9)  新增 5 套浅/深双模活力配色预设（墨蓝澄雾/晴空钴蓝/松烟翠青/珊瑚暮橘/极光靛紫）
                        修复二级页面顶部宽空白“额头”、压缩首页上部卡片占位、优化滑动性能并加入精致动效
  └─ alpha.5 (d63abef)  修复模式卡片文字裁剪问题；新增 2×2 磨砂桌面小组件
  └─ rc1     (8bb4fc0)  练习页顶部快速开练控制条；悬浮毛玻璃胶囊底栏 FloatingGlassDock
                        全部原生 AlertDialog 替换为统一 AppBottomSheet；修复闪卡掌握度分布即时刷新
                        新增「快速筛选组卷」（Review / Library 顶部入口）
  └─ rc2     (253fe41)  新增「词组辨析」「熟词僻义」独立题库模式；闪卡原子级连续撤销（原上限 10 步）
                        新增「“会 / 记得”处理方式」三档设置；启用 R8 + 资源压缩 + arm64-v8a + 拆分独立 Release CI
  └─ rc3     (df3332d)  闪卡快刷关闭本轮重练（其他模式保持重练一次）；取消撤销 10 次上限（会话内不限步数）
```

### 10.3 给 Web 端协作者的设计取舍建议

- **必须保持一致的核心不变量**：
  - 8 张数据表的语义与掌握度分桶口径（`fresh` / `learning` / `familiar` / `mastered` / `untouched`）
  - `worddrill-backup` JSON 备份格式（确保 Android 与 Web 数据可双向导入/导出）
  - SM-2 变体间隔重复公式与 `KnownBehavior` 三档行为
  - 12 种练习模式的交互规则（尤其是 `v2.0.0-rc3` 的闪卡不重练 + 无限步撤销、词组/熟词僻义独立题库与负数合成 ID 策略）
  - 5 套浅/深双模配色预设与统一抽屉弹窗/磨砂玻璃视觉语言
- **Web 端无需背负的 Android 历史包袱**：
  - `keystore` 签名继承、R8 ProGuard 混淆规则、`arm64-v8a` ABI 裁剪、应用内 APK 下载安装
  - 独立离线 TTS APK 插件（`com.worddrill.tts`）——Web 端直接用浏览器 Web Speech API（后续如需统一音色再接服务端音频/WASM TTS）
  - Android 12+ 跨窗口模糊降级与 `WindowInsets` 额头适配——Web 端只需注意 CSS `backdrop-filter` 回退色与移动端 `env(safe-area-inset-*)`
  - `WordlistMigration` 与旧版 DB `v1→v11` 迁移代码——Web 端直接按最新 `v11` schema 建立 IndexedDB 即可

---

## 11. 压缩包目录结构与安全说明

```text
WordDrill-v2.0.0-rc3-WebHandoff/
├── WordDrill-Web交接文档-v2.0.0-rc3.md   # 本文档
├── design-system/                        # 独立设计系统规范、主题源码与图标
│   ├── DESIGN_SYSTEM.md
│   ├── theme/
│   ├── components/
│   ├── navigation-and-screens/
│   ├── widget/
│   └── icons/
└── source/                               # Android 2.0.0-rc3 (df3332d) 源码
    ├── app/src/main/assets/              # 词库与辨析/僻义 JSON 题库（可直接拷贝使用）
    ├── app/src/main/java/com/worddrill/app/
    │   ├── domain/                       # 纯业务规则、算法与模型（优先参考）
    │   ├── data/                         # SQLite 表结构、仓储与备份格式
    │   ├── ui/                           # 页面、组件与交互细节
    │   └── util/                         # API 客户端、TTS、导入工具
    └── app/src/test/                     # 单元测试（可对照编写 TS 单测）
```

> **安全说明**：本包为面向 Web 协作的源码交接包，已主动剔除 Android 打包签名私钥目录（`keystore/`）、`.git/` 历史、构建缓存及任何部署/发布凭据；不包含任何 API Token。如后续需要 Android 端发版配合或服务端 CORS 调整，请单独联系项目负责人。
