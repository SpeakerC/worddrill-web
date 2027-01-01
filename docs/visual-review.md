# WordDrill Web · 视觉审查记录（v2.0.0-rc5）

> 审查对象：生产构建（`dist/`）在 Edge（Chromium）桌面 1440×1000 与移动 390×844（DPR 2）下的实际截图。
> 截图目录：`docs/screenshots/`（共 66 张；由 `npm run screenshots`、`npm run screenshots:rc5`、`npm run verify:gh-pages`、`npm run verify:migration` 与线上冒烟生成/覆盖）。
> 基准：`design/WordDrill-v2-DesignSystem/` 的设计语言（Glass 表面、Hero 渐变卡、靛蓝/薄荷/暖橙语义色、柔和大圆角、胶囊按钮、12 模式卡片）与 Android v2.0.0-rc3 的页面结构；详见 `DESIGN.md`。
> 性能优化轮（首屏静态启动页 / 非阻塞 CSS / 路由懒加载 / 四级词表后台加载）不改变页面视觉与交互，以下截图继续有效；静态启动页样式与 `BootSplash` 一致（图标 + 标题 + 副标题 + 进度），仅改为 HTML 内联以提前 FCP（5.17s → 0.60s）。
> rc5 轮（词库勘误、A–Z 字母序、编辑精选、安全 Markdown 隐私/许可、备份 v3、审计修复 UI）已重新生成全部基础截图并新增 6 张 rc5 专项截图（见 1.1 末与 1.4 末）；旧版 web-3.0 与部署截图保持不变。

## 1. 截图索引

### 1.1 桌面 · 浅色（1440×1000）

| 文件 | 页面/状态 |
| --- | --- |
| `desktop-01-practice-light.png` | 练习首页（今日学习包、词库、模式矩阵、小贴士、侧 Rail） |
| `desktop-02-review.png` | 复习（到期队列/筛选组卷入口） |
| `desktop-03-library.png` | 词库（搜索、筛选、排序、词卡） |
| `desktop-04-library-detail.png` | 词详情弹层（星标、笔记、搭配、例句、屏蔽/练这个词） |
| `desktop-05-session-quiz.png` | 英译汉答题（题干卡、4 选项、快捷键提示） |
| `desktop-06-session-feedback.png` | 作答反馈（正确/错误、正确答案、易混词、笔记） |
| `desktop-07-result.png` | 结算页（正确率 Hero、解锁成就、错题回顾、重练/完成） |
| `desktop-08-flashcard-front.png` / `desktop-09-flashcard-back.png` | 闪卡正面 / 翻面 |
| `desktop-10-mine.png` | 我的（Hero 进度、学习设置含「错题永远存在错题本」开关、语音与提醒、数据与备份含「云同步」入口、更多） |
| `desktop-11-report.png` | 学习报告（Hero、7 天柱状、预测、180 天热力图、题型、错题） |
| `desktop-12-achievements.png` | 成就墙（0/8 与 8 枚徽章） |
| `desktop-13-vocab-test.png` | 词汇量自测（首屏） |
| `desktop-14-import.png` | 导入词汇表 |
| `desktop-19-import-preview.png` | 导入解析预览（3 条 + 保存按钮） |
| `desktop-15-mistakes.png` | 错题本 |
| `desktop-16-learned.png` | 已学过 |
| `desktop-17-starred.png` | 星标词汇 |
| `desktop-18-blocked.png` | 已屏蔽单词 |
| `desktop-27-report-share.png` | 分享打卡图预览弹层（1080×1080） |
| `desktop-28-legacy-web-3.0.png` | 旧版 web-3.0 首页（同源 `/legacy/`，保留旧数据） |
| `desktop-29-mine-legacy-row.png` | 我的 → 数据与备份 → 「访问旧版（保留旧数据）」入口（滚动定位） |
| `desktop-33-range-order-az.png` | rc5：范围面板的出题顺序（字母 A→Z）与 A–Z 字母条（可用/总数） |
| `desktop-34-featured-editor.png` | rc5：「编辑精选」弹层（上移/下移/移除/添加/恢复默认/保存） |
| `desktop-35-privacy-markdown.png` | 审计 F-11：隐私政策（Web/PWA 版，含 3.7 云同步披露）安全 Markdown 渲染（标题/表格/列表/链接） |
| `desktop-36-license-markdown.png` | 审计 F-11：开放源代码许可安全 Markdown 渲染（依赖清单/代码块/链接） |

### 1.2 桌面 · 深色（墨蓝澄雾，切换后）

`desktop-20-practice-dark.png`、`desktop-21-library-dark.png`、`desktop-22-mine-dark.png`、`desktop-23-review-dark.png`、`desktop-24-flashcard-dark.png`、`desktop-25-session-dark.png`、`desktop-26-session-feedback-dark.png`。

### 1.3 5 套配色（浅色）

`palette-AZURE_SKY-{practice,mine}.png`、`palette-FOREST_JADE-{practice,mine}.png`、`palette-CORAL_SUNSET-{practice,mine}.png`、`palette-VIOLET_AURORA-{practice,mine}.png`（默认 `INDIGO_MIST` 见 `desktop-01/10`）。

### 1.4 移动（390×844，DPR 2）

| 文件 | 页面/状态 |
| --- | --- |
| `mobile-01-practice.png` | 练习首页（Dock、卡片堆叠、模式网格） |
| `mobile-02-review.png` | 复习 |
| `mobile-03-library.png` | 词库（图标化操作区、搜索、词卡） |
| `mobile-04-mine.png` | 我的（含「错题永远存在错题本」设置与「云同步」入口） |
| `mobile-05-report.png` | 报告 |
| `mobile-06-achievements.png` | 成就 |
| `mobile-07-import.png` | 导入 |
| `mobile-08-mistakes.png` | 错题本 |
| `mobile-09-library-detail.png` | 词详情底部卡片 |
| `mobile-10-session-quiz.png` / `mobile-11-session-feedback.png` | 移动端答题 / 反馈 |
| `mobile-12-flashcard-front.png` / `mobile-13-flashcard-back.png` | 移动端闪卡 |
| `mobile-14-practice-dark.png` / `mobile-15-mine-dark.png` | 移动端深色 |
| `mobile-16-legacy-web-3.0.png` | 移动端旧版 web-3.0 首页 |
| `mobile-17-range-order-az.png` | rc5：移动端范围面板（出题顺序 + 字母条） |
| `mobile-18-privacy-markdown.png` | 审计 F-11：移动端隐私政策 Markdown 渲染（含 3.7 云同步披露） |

### 1.5 部署验证

`gh-pages-subpath.png`：`/worddrill/` 子路径 + 断网刷新后的新版练习页（含旧版提示条）。
`legacy-web-3.0.png`：`/worddrill/legacy/` 下旧版 web-3.0 首页（子路径校验脚本生成）。
`migration-legacy-marker.png`：模拟旧版升级后进入 `/legacy/` 的旧版页面（旧 `localStorage` 标记仍可读）。
`live-custom-domain-legacy.png`：线上 `https://wordrill.zzlltt.xyz/legacy/` 实测截图（真实 Edge）。
`live-custom-domain-new.png`：线上 `https://wordrill.zzlltt.xyz/` 新版首页实测截图（真实 Edge，含旧版提示条）。
`live-rc5-range-az.png`：线上 rc5 范围面板（出题顺序「字母 A→Z」+ 字母 A：可用 309 / 共 309 词）。
`live-rc5-privacy.png`：线上隐私政策安全 Markdown 渲染（标题/表格/链接/代码块；无裸语法）。

## 2. 审查结论

- 视觉语言与设计系统一致：Hero 渐变卡 + 细颗粒纹理、玻璃拟态卡片、胶囊按钮/筛选 chip、语义色（靛蓝主色、薄荷成功、暖橙成就、珊瑚错误）、大圆角与柔和阴影在桌面与移动端均稳定；5 套配色切换后渐变、辉光、选中态、焦点环、图表配色同步变化。
- 信息层级清晰：一级页"标题 → Hero/工具区 → 内容分组"；二级页统一 `SubScreenTopBar`（返回 + 标题 + 说明 + 操作）；练习会话采用"顶栏 → 进度 → 题干 → 选项 → 底部主操作"的单列聚焦结构，移动端拇指可达。
- 深色主题对比与层次良好：表面 `#151A24 / #1B2230` 分层、Hero 保留渐变、文字三级对比充足、图表色与语义色在深色下保持可读；未出现过曝白块或死黑。
- 移动端：Dock 悬浮玻璃 + 安全区留白、底部 Sheet 圆角/拖拽把手、触控目标 ≥44px；12 条路由与 15 张截图均无横向滚动（E2E 自动断言）。
- 动效克制：页面进入淡入上移、Tab 图标微弹、开关/按压回弹、闪卡 3D 翻面与拖拽、Swipe 飞卡；均遵循 `prefers-reduced-motion`。

## 3. 审查中发现并修复的问题

| # | 位置 | 问题 | 处理 | 复验 |
| ---: | --- | --- | --- | --- |
| 1 | 结算页（`desktop-07-result.png`） | Hero 正确率卡被 flex 压缩到约 50px，正确率数字/环形图/标签被裁切 | `.result-view__scroll > * { flex: 0 0 auto; }` | Hero 恢复 183px 高，正确率 25%、圆环、三标签、进度条完整 |
| 2 | 移动词库页（`mobile-03-library.png`） | 窄屏下「组卷」被挤成竖排两行，副标题「词」掉行 | 标题块 `flex:1; min-width:0`；副标题单行省略；≤520px 组卷收为图标按钮（保留 `aria-label="筛选组卷"` + title） | 头部单行整齐，搜索/筛选/词卡对齐 |
| 3 | 词库卡片 | 词性徽章 + 释义正文重复词性（如 `v.` 徽章 + `v. 放弃`），`a` 词条出现 `art. art. 一（个…）` | 卡片与详情正文在 `pos` 非空时使用原始 `meaning`，词性由徽章承载 | 词卡显示 `abandon [音标] v.` + `放弃，舍弃，放弃`，无重复 |
| 4 | 词详情弹层（`desktop-04` / `mobile-09`） | 标题副标题与正文重复同一释义 | 移除副标题释义 | 弹层只保留一处释义 |
| 5 | 辅助文字对比度 / 字号 | `--text-hint` 偏淡（检测器估算 3.4:1），`rail-version` 叠 0.9 透明度后 4.48:1，10–11.5px 功能标签偏小；检测器报 warning | light `--text-secondary #565e70 → #4f5769`、`--text-hint → #565e70`（最坏估算底 5.04 / 4.52，白底 7.24 / 6.50）；去 `rail-version` 透明度；所有 10/10.5px 功能文字 → 11px；脚注 12px；见 `qa-report.md §7` | URL 扫描（桌面 + 移动）**0 warning**，仍保持三级文字层次 |
| 6 | 移动端词库排序栏 | 「共 3846 个单词 · 已显示 60」与「按词库顺序」同行偏挤 | 文字 12px + 允许省略，保留排序按钮点击区 | 截图中单行显示完整 |
| 7 | 首页新增旧版提示条 / 我的入口 | 需在首屏显著而不干扰「开始学习包」；移动端 390px 需一行/两行可读 | 首页顶部奶油暖色玻璃提示条（≤420px 隐藏图标、收紧间距、保留 32px 关闭钮与胶囊链接）；我的数据区顶部链接行（暖色 history 图标 + 「旧版」尾标 + chevron）；关于与帮助内亦有入口 | `desktop-01`、`mobile-01`、`desktop-29` 复验；390px 无溢出、不遮挡主 CTA |

> 备注：审查时也确认为"符合预期"的项目——闪卡「太简单，不再练」会让本轮总题数从 20 → 19（与 Android 移出队列语义一致），且顶栏撤销可恢复；结算页总题数可能大于计划值（错题重排一次），文案已用「共 N 题」如实呈现。

## 4. 可访问性与交互细节

- 语义化标签：一级标题 `h1`（`单词练习`/`复习`/`词库`/`我的` 等）、`h2` 题头、`main`/`nav`/`header`；图标按钮均带 `aria-label`（如「撤销上一张（还可撤 N 步）」「筛选组卷」「恢复 X」「移出错题本」）。
- 键盘：`1–4` / `A–D` 选项、`Enter` 下一题、`Space` 翻面、`←/→` 闪卡忘了/记得、`Ctrl+Z` 撤销、`Esc` 关闭弹层；答题反馈用 `aria-live` 区域播报；词汇量自测 `←/→`。
- 焦点：`:focus-visible` 焦点环统一 2px 品牌色 + 偏移；BottomSheet 打开时焦点进入、`Esc`/遮罩关闭、滚动锁定；开关/分段控件 `role=switch/group` + `aria-checked/pressed`。
- 触控：按钮最小 40–44px；移动端输入框 16px 防 iOS 缩放；安全区 `env(safe-area-inset-bottom)`。
- 图表：7 天柱状/热力图/题型条均提供 `role=img` + 文字摘要与 sr-only 列表（不只靠颜色传达）；正确/错误/星标/掌握均同时使用图标/文字，不仅靠颜色。
- 减少动效：`prefers-reduced-motion` 下关闭翻面/飞卡/弹跳/过渡。

## 5. 残留观察（非阻断，记录在案）

1. **桌面练习页下半留白**：1440×1000 下右栏模式矩阵 + 左栏 Hero/小贴士结束后，底部约 250px 留白；内容集中、无滚动，符合"单屏任务板"意图；未强行拉高卡片。
2. **深色练习页提示文字**：深色下 hint `#8A92A6` 在 `#151A24` 上约 5.9:1，可读；视觉上比浅色更低调。
3. **「组卷」窄屏图标化**：≤520px 仅显示图标（滑杆符号），首次使用可能需试探；保留 `title`/`aria-label` 与词库页筛选说明，且筛选项与复习页共用 `CustomQuizSheet`。
4. **分享打卡图留白**：1080×1080 卡片中部留白较多，为长连续天数/长文案预留；当前内容短时显得空，可用但不算精致（后续可加入热力图缩略或成就徽章，需 Android 端同步设计）。
5. **成就页 0/8 空态**：文案鼓励为主，未展示灰色插画；与设计系统"克制"一致。
6. **11–11.5px 元信息标签**：沿用 Android 11–12sp 标注层级；10/10.5px 功能标签已统一提到 11px（检测器 11px 下限）；在 390px 宽下密度合适。若目标包含极低视力用户/大字号系统设置，可后续整体上调一档（需同步调整网格高度）。
7. **旧版提示条**：首次进入首页出现一次，关闭后不再出现（`localStorage` 记忆）；若用户之后想找入口，仍在「我的 → 数据与备份 → 访问旧版」与「关于」。提示条为暖色（`--warm-bg` + `--accent`），与主操作靛蓝区分，不抢「开始学习包」。
8. **旧版界面不随新设计系统变化**：`/legacy/` 为 web-3.0 原样界面（靛蓝主题、旧版布局），与新版的 Glass/5 配色视觉不同；这是为了 100% 保留旧版行为与旧数据访问，属预期。

## 6. 复核方式

```bash
# 终端 A
npm run build && npm run preview
# 终端 B：重新生成全部基础截图 + rc5 补充截图（会重置浏览器上下文，数据为全新 seed）
npm run screenshots
npm run screenshots:rc5
# 对比与浏览
start docs/screenshots
```

> 截图脚本在桌面流程中会真实完成一轮 10 题练习（含错题）、保存星标/笔记、切换深色与 4 套配色、生成分享图；移动端流程会走 10 题、闪卡与深色切换。运行日志显示 `desktop errors: []`、`mobile errors: []`。
> 旧版截图（`desktop-28` / `mobile-16`）与子路径校验由 `npm run verify:gh-pages` 与截图脚本共同产出；旧版页面加载 0 console/page error。
