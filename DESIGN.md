# WordDrill Web · 设计系统（DESIGN.md）

> 来源：交接包 `design-system/DESIGN_SYSTEM.md`、`theme/Color.kt`、`theme/Theme.kt` 与 7 个页面/组件源码。
> 本文档记录 Web 端的落地映射、断点与可访问性校正。实现 tokens 位于 `src/styles/tokens.css`，通用组件位于 `src/components/`。

## 1. 视觉世界

**姿态**：安静、通透、克制的学习工具；像一本摊开在柔和晨光里的词卡册。不是营销页，没有夸张大标题与强装饰；质感来自层次、材质、呼吸感与精准的微交互。

- **底布**：三段竖向微渐变（`windowStart → windowCenter → windowEnd`）+ 右上冷色大半径 bloom + 左下暖色 bloom；固定背景，滚动时保持空间稳定。
- **卡片**：真实玻璃感——`rgba` 卡片面 + `backdrop-filter: blur(18px) saturate(1.2)` + 1px `glassStroke` 描边 + 顶部内高光，**不用厚重投影**。
- **Hero**：每页唯一深色锚点，`linear-gradient(135deg, heroBg, heroBgDeep)` + 右上柔白 sheen + 细点阵纹理（masked）；白色 CTA 胶囊。
- **强调色**：仅用于主 CTA、选中态、进度、图标磁贴；大面积保持中性表面，避免"彩色卡片地狱"。
- **圆角阶梯**：Hero/卡片 24，弹层 28，选项 18，输入 14–16，图标磁贴 13，胶囊 999。
- **动效**：`260–320ms` 页面/弹层入场（decel），按压 `scale(0.96–0.988)`，开关与选中 180–200ms；弹簧用于图标微弹与闪卡翻面。所有动效围绕因果，不阻塞输入；`prefers-reduced-motion` 下关闭位移/循环动画。

## 2. 色彩：5 套预设 × 浅/深

| Preset | 中文 | 浅色 brand | 深色 brand | Hero 浅色 | 气质 |
| --- | --- | --- | --- | --- | --- |
| `INDIGO_MIST` | 墨蓝澄雾（默认） | `#2846A8` | `#8AA4FF` | `#18223C → #273A6B` | 经典克制 · 深夜靛蓝 |
| `AZURE_SKY` | 晴空钴蓝 | `#1668E3` | `#6BA6FF` | `#0F3D99 → #1E7BE8` | 明朗清透 · 活力晴空 |
| `FOREST_JADE` | 松烟翠青 | `#0D8266` | `#4CD4B0` | `#0C4036 → #15735E` | 自然森系 · 专注护眼 |
| `CORAL_SUNSET` | 珊瑚暮橘 | `#C74421`（原 `#D9522B`，见下） | `#FF8F6E` | `#7D2418 → #D4522D` | 温暖明快 · 热烈元气 |
| `VIOLET_AURORA` | 极光靛紫 | `#6644DC` | `#A992FF` | `#2D1B6E → #6340D4` | 摩登灵动 · 魅影星夜 |

完整 token 集合（映射 `WordDrillPalette` 39 个字段）：
`brand / brand-dark / brand-container / brand-soft / on-brand / accent / star / bg / surface / surface-variant / surface-container / text-primary / text-secondary / text-hint / divider / violet / violet-container / cyan / cyan-container / mint / mint-container / warm-bg / glass-card / glass-dialog / glass-stroke / window-start / window-center / window-end / bloom-cool / bloom-warm / correct / correct-bg / wrong / wrong-bg / warn / hero-bg / hero-bg-deep / hero-text / hero-sub / outline`，另加 Web 派生的 `on-danger / glass-highlight / switch-track / switch-thumb / scrim / shadow-dock / shadow-sheet / focus-ring`。

**明暗策略**：暗色不是简单反相——品牌色变为高明度，Hero 变深，卡片改为深炭玻璃，文字降至 `#EDF0F7 / #A2A9BC`。`data-palette` + `data-theme` 写在 `<html>` 上，由首屏内联脚本在绘制前恢复（无闪白），切换后 260ms 过渡。

### 可访问性校正（对 Android token 的最小偏离）

| Token | 原值 | Web 值 | 原因 |
| --- | --- | --- | --- |
| light `text-secondary` | `#565e70` | `#4f5769` | 白底 7.24；检测器最坏渐变估算底 `#d0d7eb` 下 5.04（AA） |
| light `text-hint` | `#7B8396` | `#565e70` | 白底对比 3.8 → 6.50；最坏渐变估算底 4.52、实际页面底 5.96（小字 AA） |
| dark `text-hint` | `#747C90` | `#8A92A6` | 暗面 4.25 → 5.69 |
| light `accent` | 各预设 3.2–4.9 | 统一约 `#965A10`–`#A85F05` 档 | 暖底/白底小字 AA |
| light coral `brand` | `#D9522B` | `#C74421` | 白字按钮 4.04 → 4.91；色相不变 |
| `on-brand`（新增） | 恒白 | 深色模式下 `#0A143A` | 亮品牌色上的白字对比仅 2.2；暗色用深墨字 7.0+ |
| `on-danger`（新增） | 恒白 | 深色 `#2A0F10` | 暗色错误色上的白字不足 |

Hero 文本、正文、按钮、输入标签、状态徽章均在浅/深与 5 套预设下复核（见 `docs/qa-report.md`）。

## 3. 排版

- 拉丁与数字：**Manrope Variable**（自托管 `@fontsource-variable/manrope`，200–800），字形现代、略几何、数字清晰；中文回退：`PingFang SC → Hiragino Sans GB → Microsoft YaHei → Noto Sans SC`。
- 角色：
  - 页面标题：26–28px / 800 / -0.025em
  - 区块标题：17px / 700 / -0.015em
  - 卡片标题：15–16px / 600–700
  - 正文：14–15px / 1.55–1.65
  - 辅助：12–12.5px / 1.45–1.6
  - 英文单词展示：36px（闪卡正）、30px（题干预设）、24px（闪卡背/词详情）/ 800
  - 统计数字：`font-variant-numeric: tabular-nums`
  - 最小正文 12px（辅助信息）；可点击文本 ≥13px；移动端输入 16px 防止 iOS 缩放。
- 中文标题避免负字距过度压缩；混合中英使用空格分隔（如「v2.0.0-rc3 · WEB」）。

## 4. 布局与响应式

| 断点 | 导航 | 内容 | 页面形态 |
| --- | --- | --- | --- |
| < 768px | 底部悬浮 Dock（max 520，高 64，圆角 32，左右 18 留白，安全区） | 20px 边距，单列，底部留 104px | 原生 App 手感 |
| 768–1023px | 底部 Dock | 28px 边距，内容居中 max 1040 | 平板/小桌面 |
| ≥ 1024px | 左侧玻璃 NavigationRail（88px，固定） | 左偏移 Rail；max 1040（宽页 1180） | 桌面双栏/宽网格 |

- **底部 Dock**：选中态 `brandContainer` 胶囊 + 图标弹簧微弹；背景 `glassDialog` 0.95 + blur 24 + 1px stroke + 轻环境阴影。
- **侧 Rail**：品牌 Logo、4 个纵向 Tab、底部配色快捷切换与竖排版本号；毛玻璃背景 + 右侧描边。
- **练习页桌面**：12px 栅格两栏——左栏（Hero、词库、QuickStart、题量/范围），右栏（模式分组、2 列卡片网格）；≤1023px 退回单列。
- **复习页桌面**：左栏（待复习 + 掌握度 + 入口列表），右栏（统计与挑战 + 学业概览）或 840 居中；保持单焦点。
- **词库页桌面**：词表区域可两列卡片或单列 + 右侧详情（≥1280 可打开右侧固定详情面板；否则统一 BottomSheet）；列表增量加载，避免 8k 行 DOM。
- **会话页**：无 Dock/Rail；内容居中 max 760px；闪卡至少 `min(56dvh, 520px)`；桌面双栏可选（卡片 + 辅助信息），但翻卡与手势仍以单卡为中心。
- **弹层**：移动端底部滑出、桌面端底部居中（max 640）——统一 `BottomSheet` 组件；28px 顶圆角、38×4 拖动把手、遮罩 `scrim` + 3px blur、Esc/遮罩/关闭按钮关闭、焦点 trap、关闭后焦点归还、锁定 body 滚动。
- **安全区**：Dock、Sheet、Toast 均加 `env(safe-area-inset-bottom)`；页面不用 `100vh` 而用 `100dvh`。

## 5. 组件规范

### 5.1 基础
- **GlassCard**：24 圆角（内嵌 16/18/20 由页面覆盖）；可交互时 hover 边框染 brand 34%、active 0.988 缩放；不嵌套可点击按钮（词卡星标需 `stopPropagation` 或用独立按钮）。
- **HeroGradientCard**：18px padding（紧凑 15）；白色标题、`heroSub` 辅助；标签为 `hero-overlay` 胶囊；CTA 为白底 `heroBg` 字。
- **PillBadge**：24 高 / 11.5px / 650；tone：brand、brand-solid、neutral、warm、correct、wrong、mint、violet、cyan、hero、glass。
- **PillChoiceChip**：38 高（小号 32）、圆角 999、选中 `brand` 底 + `on-brand` 字；未选中玻璃底 + 描边；不可换行、横向可滚动区加淡出/隐藏滚动条。
- **FrostedCircleButton**：40px（粗指针 44px）、玻璃圆、20px 线性/实心图标；`aria-label` + `title`。
- **Button**：primary（brand/on-brand + 柔光）、outline、soft、ghost、danger；44 高（小 36 / 大 52）；圆角 999；active 0.965。
- **Switch**：48×30，thumb 24；选中 track=brand、thumb=on-brand；`role="switch"`。
- **Field**：label 可见，14px/46 高，focus ring；错误 `role=alert` 紧邻字段；搜索框为 pill + leading icon。
- **ProgressBar / ProgressRing**：6px（粗 10）圆角；环 5px 圆头；`role=progressbar` / `aria-label`。
- **SettingRow**：40px 磁贴 + 标题/副标题 + trailing 文本/徽章/开关/箭头；整行可点（无嵌套交互时用 button）；分割线左缩进 70 与文字对齐。
- **TopBar**：40px 返回圆钮 + 20px 标题 + 12px 副标题 + trailing；页面顶部 6px 留白，避免"宽额头"。
- **Toast**：反色胶囊（`textPrimary` 底 + `bg` 字）+ 成功图标；`aria-live=polite`；3.6 秒自动消失；位于 Dock 之上 / 桌面 28px。

### 5.2 特色组件
- **闪卡**：正面：词性 + 口音徽章、36px 单词、IPA、朗读、太简单、"轻点翻面 · 左滑忘 / 右滑过"提示；背面：词头 + IPA + 发音、中文释义、搭配、例句引用条、助记条、形近词折叠对比。3D `rotateY` 翻转（spring 0.85），拖动阈值 105px、飞出 460px，拖动时倾角 ±12°、边框/两侧徽章随方向染色（绿/红）。
- **选项卡**：A/B/C/D 圆形徽章 + 文案 + 可选释义；未答玻璃底；正确 `correctBg/correct`；误选 `wrongBg/wrong`；1.5px 状态描边；答题后锁定。
- **反馈卡**：结果行（正确/错误 + 用时/秒答）、拼写诊断徽章、单词 + 释义、搭配、例句引用、助记；下方按题型追加词组族对比 / 熟词僻义双栏 / 易混双词对比；自评三档胶囊。
- **词组族对比**：同根 4 条列表，正确绿底、误选红底、其它中性；逐条点读。
- **熟词僻义**：双栏（常见义 / 本句僻义）+ 例句引用。
- **易混词对比**：LCS 差异标亮（正确词绿、干扰词红），双栏含 IPA、词义、笔记、点读。
- **助记条**：有笔记暖底 + accent 左竖条；空态中性底 + 占位文案；点击打开编辑底部卡片（模板 chips + 300 字计数）。
- **打卡分享图**：1080×1080，品牌底 + 圆角卡片 + 标题/副标题 + 强调行 + WordDrill 字标；Web 用 Canvas 绘制，预览后下载或 Web Share。

## 6. 图标

使用交接包 `design-system/icons` 的 64 个 Android VectorDrawable，经 `scripts/convert-icons.mjs` 转为 React 组件（`src/components/icons.tsx`）：
- 普通图标 fill/stroke 映射 `currentColor`，由父级 `color` 着色；
- `logo`（渐变方块 + 叠卡 + 金章）与 `checkBadge`（品牌圆 + 表面色勾）手动维护；
- 成就图标（achFirst/Words100/...）用于成就墙；导航图标用于 Dock/Rail；其余用于设置、模式、操作。
- 所有图标 `aria-hidden`，图标按钮必须有 `aria-label`；无 emoji 结构图标。

## 7. 文案与语气

- 中文、简洁、动作明确：按钮用动词（开始练习 / 立即复习 / 保存笔记 / 重练错题 / 清空练习记录）；状态用短句（今日已完成 / 暂无到期 / 今天没有新词，也没有到期复习）。
- 保留 Android 特色表达："太简单，不再练"、"我不会"、"忘了 / 记得"、"秒答"、"已掌握"、"助记"、"词组辨析"、"熟词僻义"。
- 错误提示说明原因 + 下一步：如「未检测到浏览器语音合成，请更换 Chrome / Edge 或检查系统语音设置」「AI 解析失败：…；可重试或先手动粘贴」。
- Web 适配处诚实说明：提醒需页面打开、PWA 安装入口、AI 接口需网络与 CORS。

## 8. 可访问性清单

- [x] 文本对比：正文/辅助/标签/按钮 ≥ 4.5:1（5 套配色 × 浅/深）；非文本图标/边框 ≥ 3:1。
- [x] 焦点可见：`:focus-visible` 2px 品牌描边 + 3px offset；输入聚焦 ring。
- [x] 键盘：Tab 顺序自然；闪卡 Space/←/→/Ctrl+Z；选项 1–4/A–D；Enter 提交/下一题；Esc 关弹层；模态焦点 trap，关闭归还。
- [x] 语义：button/label/role=switch/progressbar/dialog/status；图标按钮 aria-label；装饰图标 aria-hidden。
- [x] 触控：主要按钮 ≥44–52px；chip 38（粗指针可放大）；Dock 项 52+；图标按钮 44（粗指针）。
- [x] 动效：`prefers-reduced-motion` 下停用位移/循环/翻面过渡（状态仍即时切换）。
- [x] 响应式：375 / 768 / 1024 / 1440 验证无横向滚动；弹层最大高度 90dvh 可滚动；底部安全区。
- [x] 图表：`role="img"` 摘要 + 可读数值标签，颜色不作为唯一编码（有文字/图例/数值）。
- [x] 空态/错误/加载：均有明确文案与恢复动作（重试/返回/清除筛选）。

## 9. 与 Android 设计系统的差异记录

1. Web 使用 CSS 变量 + 手写组件，而非 Compose；保留所有 token 语义与数值。
2. 宽屏导航改为左侧 Rail（Android 平板已预留 NavigationRail，Web 在 ≥1024px 启用）。
3. 玻璃卡片使用真实 `backdrop-filter`；弱设备/不支持时自动退化为 `glassCard` 纯色（浏览器自动忽略 blur）。
4. 闪卡桌面端保留拖拽与按钮/键盘三通道，不要求触摸手势。
5. 按钮在深色配色下使用深墨字（`--on-brand`）以满足 AA；浅色 coral 品牌略压暗。
6. 移除了 Android APK 更新、小组件、离线语音包；新增 PWA 安装、键盘快捷键提示、分享图预览、浏览器通知说明。
7. 列表在 Web 采用增量渲染（每页 60）而非 LazyColumn；数据仍一次性载入 IndexedDB。
8. 路由使用 `HashRouter`（`/#/practice`），资源与 PWA 路径全部相对（`base: './'`、SW 相对 `registration.scope`），以原生适配 GitHub Pages 项目子路径与任意静态托管；刷新不 404，详见 `docs/DEPLOY.md`。

## 10. 设计验收方式

- 截图：桌面 1440×1000、移动 390×844；至少 INDIGO_MIST 浅/深 + 其余 4 套浅色（全套切换抽检）；覆盖练习、复习、词库详情、闪卡、选择题、结算、我的、报告、成就、导入、错题本。
- 自动化：Playwright 检查横向溢出、对比度抽检、键盘操作、弹层焦点、主题持久化与 PWA 资源。
- 结果归档于 `docs/qa-report.md` 与 `docs/screenshots/`。
