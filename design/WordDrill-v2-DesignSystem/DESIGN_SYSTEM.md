# WordDrill v2.0 UI Design System（v2.0.0-rc1 提取版）

本目录从 **WordDrill 2.0 (`v2.0.0-rc1` / Jetpack Compose + Material 3)** 完整抽离，包含可独立参考和复用的主题 Token、5 套明暗双适配配色方案、液态磨砂玻璃基础组件、统一底部滑出卡片弹窗体系、悬浮玻璃胶囊导航 Dock、3D 手势闪卡、以及 2×2 桌面微件 UI 规范与全部矢量图标资源。

---

## 1. 目录结构

```text
WordDrill-v2-DesignSystem/
├── DESIGN_SYSTEM.md                  # 本设计规范与组件复用说明
├── theme/                            # 主题 Token 与多配色引擎
│   ├── Color.kt                      # WordDrillPalette + 5 套明暗配色定义 (共 10 组)
│   ├── Theme.kt                      # WordDrillDimens / Shapes / Typography / 动态切换动画
│   └── ThemeEnums.kt                 # ThemeMode & ColorSchemePreset 枚举定义
├── components/                       # 核心可复用 UI 组件库
│   ├── GlassComponents.kt            # WordDrillBackdrop / GlassCard / HeroGradientCard /
│   │                                 # PillBadge / PillChoiceChip / FrostedCircleButton /
│   │                                 # SubScreenTopBar / SectionHeader / IconTile / SettingRowItem / pressScale
│   ├── AppBottomSheet.kt             # AppBottomSheet / SheetOptionCard / SheetActionRow /
│   │                                 # AppConfirmSheet / AppTextSheet / sheetTextFieldColors
│   ├── CustomQuizSheet.kt            # 多维组合筛选底部卡片范例
│   └── WordExtraCards.kt             # 双词差异标亮对比卡 ConfusableComparisonCard & 助记卡片
├── navigation-and-screens/           # 典型页面与导航壳层参考实现
│   ├── MainActivity.kt               # FloatingGlassDock 悬浮胶囊 Dock & NavHost 转场动画
│   ├── PracticeScreen.kt             # Hero 渐变学习包 + 快速开练条 QuickStartBar + 2 列模式网格
│   ├── ReviewScreen.kt               # 四段掌握度动画条 + 分组设置列表
│   ├── LibraryScreen.kt              # 顶部筛选胶囊 + 详情底部卡片
│   ├── MineScreen.kt                 # 配色方案实时预览选择器 & 统一底部卡片弹窗范例
│   ├── FlashcardDeck.kt              # 3D 翻面 (`rotationY`) + 左右滑动手势飞出卡片
│   └── PracticeSessionScreen.kt      # 切题滑入过渡 + 选项反馈渐显 + 解析折叠展开
├── widget/                           # Android 2×2 透明磨砂桌面微件 UI 参考
│   ├── WordDrillWidgetProvider.kt    # Canvas 高清环形进度渲染 + RemoteViews 双点击热区
│   ├── layout/widget_worddrill_2x2.xml
│   ├── xml/worddrill_widget_info.xml
│   └── drawable/widget_*.xml
└── icons/                            # 全套 64 个 Vector Drawable 图标 (`ic_*.xml`)
```

---

## 2. 核心设计理念

1. **轻盈克制的磨砂玻璃层次**：不用厚重阴影叠加，改用纯白/深邃卡片面 + `1.dp` 细腻描边（`glassStroke`）+ 背景环境微光晕（`bloomCool` / `bloomWarm`）营造空间通透感。
2. **高对比 Hero + 统一柔和表面**：首屏视觉锚点放在深邃线性渐变 `HeroGradientCard`（搭配右上角柔白径向高光 `sheenBrush`），其余卡片全部收敛到统一的浅灰/暗炭表面，避免视觉噪点。
3. **无原生弹窗割裂**：淘汰零散灰色系统 `AlertDialog`，所有选择、输入、确认、详情全部收口至 `AppBottomSheet` 统一底部滑出玻璃卡片。
4. **单手拇指友好与 60fps 零卡顿**：
   - 将主 CTA「开始练习」放入顶部学习包下方的 `QuickStartBar`，配合底部悬浮 `32.dp` 大圆角胶囊 `FloatingGlassDock`，兼顾单手可及与视觉呼应。
   - **渲染性能红线**：渐变与光晕 `Brush` 一律使用 `Modifier.drawWithCache` 缓存；长短固定页使用 `Column + verticalScroll` 消除懒加载冷启动掉帧；按压微弹使用 `graphicsLayer { scaleX; scaleY }` 仅改 RenderNode 变换、不触发重排。

---

## 3. 色彩与 Token 体系（`theme/Color.kt`）

所有配色通过 `WordDrillThemeTokens.palette`（基于 `CompositionLocalProvider(LocalWordDrillPalette)`）下发，并在切换主题或配色预设时对 `brand`、`bg`、`surface`、`glassCard`、`heroBg`、`window*` 执行 `260ms FastOutSlowInEasing` 颜色平滑动效。

### 3.1 内置 5 套配色预设（均适配浅色 & 深色）

| 枚举名 (`ColorSchemePreset`) | 中文名 | 风格定位 | 浅色 `brand` | 深色 `brand` | 浅色 `heroBg → heroBgDeep` |
| --- | --- | --- | --- | --- | --- |
| `INDIGO_MIST` | 墨蓝澄雾 | 经典克制 · 深夜靛蓝 | `#2846A8` | `#8AA4FF` | `#18223C → #273A6B` |
| `AZURE_SKY` | 晴空钴蓝 | 明朗清透 · 活力晴空 | `#1668E3` | `#6BA6FF` | `#0F3D99 → #1E7BE8` |
| `FOREST_JADE` | 松烟翠青 | 自然森系 · 专注护眼 | `#0D8266` | `#4CD4B0` | `#0C4036 → #15735E` |
| `CORAL_SUNSET` | 珊瑚暮橘 | 温暖明快 · 热烈元气 | `#D9522B` | `#FF8F6E` | `#7D2418 → #D4522D` |
| `VIOLET_AURORA` | 极光靛紫 | 摩登灵动 · 魅影星夜 | `#6644DC` | `#A992FF` | `#2D1B6E → #6340D4` |

### 3.2 关键语义 Token 说明

- **主色梯度**：`brand`（主强调/按钮）→ `brandDark`（高对比文字）→ `brandContainer`（胶囊/图标底）→ `brandSoft`（选中卡片浅底）。
- **玻璃容器与背景**：
  - `windowStart` / `windowCenter` / `windowEnd`：页面整体三段竖向微渐变底。
  - `bloomCool` / `bloomWarm`：右上角冷色与左下角暖色大半径氛围光晕。
  - `glassCard` / `glassDialog` / `glassStroke`：常规卡片表面、弹窗/Dock 高透表面、1dp 描边色。
- **语义反馈色**：`correct` / `correctBg`（绿色正反馈）、`wrong` / `wrongBg`（红色纠错反馈）、`warn` / `warmBg`（暖橙提示）。

---

## 4. 尺寸、圆角与排版规范（`theme/Theme.kt`）

### `WordDrillDimens`
- 页面水平安全边距：`ScreenPadding = 20.dp`
- 卡片间距：`CardGap = 12.dp` | 分组间距：`SectionGap = 20.dp`
- 圆角阶梯：
  - 常规玻璃卡片 / Hero 卡片：`24.dp` (`RadiusCard` / `RadiusHero`)
  - 小型表单 / 内部卡片：`16.dp` (`RadiusSmall`)
  - 选项卡片 (`SheetOptionCard` / `ModeGridCard`)：`18.dp`
  - 底部弹窗顶角 (`AppBottomSheet`)：`28.dp` (`RadiusSheet`)
  - 悬浮胶囊导航 Dock (`FloatingGlassDock`)：`32.dp`
  - 列表图标磁贴 (`IconTile`)：`40.dp` 容器 + `13.dp` 圆角 (`RadiusIcon`)

### 排版比例 (`ExpressiveTypography`)
- 主数字/大展示：`displaySmall` (`32.sp`, `Bold`, `-0.5.sp` 字距)
- 一级页标题：`headlineMedium` (`24.sp`, `Bold`, `-0.3.sp`)
- 区块标题 (`SectionHeader`)：`17.sp SemiBold`
- 常规正文：`bodyMedium` (`14.sp`, `20.sp` 行高) | 辅助说明：`12.sp ~ 12.5.sp`

---

## 5. 核心组件速览

### 5.1 沉浸背景与玻璃容器（`GlassComponents.kt`）
- **`WordDrillBackdrop`**：根容器氛围层，利用 `drawWithCache` 绘制竖向微渐变 + 对角双径向光晕。
- **`GlassCard`**：标准 `24.dp`（可覆盖 `cornerRadius`）圆角白/暗底卡片 + `1.dp` `glassStroke` 描边 + 无硬投影。
- **`HeroGradientCard`**：双色线性渐变 + 右上角高光径向光斑 + `1.dp` `Color.White.copy(alpha = 0.16f)` 内描边。
- **`FrostedCircleButton`**：`40.dp` 圆形玻璃返回/功能按钮，激活态自动切 `brandContainer` + 品牌色边框。
- **`SettingRowItem` + `SettingRowDivider`**：左侧 `40.dp` 圆角磁贴图标 (`IconTile`) + 中间双行标题/副标题 + 右侧徽章或箭头，分割线左缩进 `70.dp` 与文字对齐。
- **`Modifier.pressScale(interactionSource)`**：`Spring(stiffness = StiffnessMediumLow, dampingRatio = 0.8f)` 的按下轻微缩放回弹。

### 5.2 统一底部滑出卡片（`AppBottomSheet.kt`）
- **`AppBottomSheet`**：基于 `rememberModalBottomSheetState(skipPartiallyExpanded = true)`，带 `38.dp × 4.dp` 胶囊拖拽把手、`28.dp` 顶圆角、内建 `navigationBarsPadding()` + `imePadding()`。
- **`SheetOptionCard`**：选中项以 `1.5.dp` 品牌描边 + `brandSoft` 背景 + 右侧弹入对勾图标 (`scaleIn + fadeIn`) 标识。
- **`SheetActionRow` / `AppConfirmSheet` / `AppTextSheet`**：成对胶囊按钮、破坏性操作确认（`destructive = true` 自动染 `p.wrong`）、长文滚动容器统一封装。

### 5.3 悬浮玻璃胶囊底部 Dock（`MainActivity.kt`）
- 水平留白 `18.dp`、限宽 `520.dp` 居中对齐、总高 `64.dp`、`RoundedCornerShape(32.dp)`、`p.glassDialog.copy(alpha = 0.94f)` + `1.dp` `glassStroke` + `10.dp` 轻环境阴影。
- 选中 Tab 使用 `animateColorAsState` 淡入 `p.brandContainer.copy(alpha = 0.88f)` 胶囊背景 + `Spring(DampingRatioMediumBouncy)` 图标 `1.12f` 微弹缩放。

### 5.4 首页快速开练与手势闪卡（`PracticeScreen.kt` & `FlashcardDeck.kt`）
- **顶部双入口平衡布局**：上层深色 `HeroGradientCard`（内置环形目标进度 + 白色胶囊 CTA「开始学习包」），紧贴词库栏下方是浅色 `GlassCard`「快速开练条」（左侧模式名+题量徽章，右侧品牌色胶囊按钮「开始练习」），无需下滑即可一屏点击。
- **3D 手势闪卡**：点击卡片以 `rotationY` 触发 `0° ↔ 180°` 3D 翻面，左右拖拽超过 `105.dp` 阈值触发旋转倾角滑出，拖动进度同步联动边框绿/红警示透明度。

---

## 6. 移植接入建议

1. 复制 `theme/`、`components/GlassComponents.kt`、`components/AppBottomSheet.kt` 及 `icons/` 到新工程（Compose BOM `2025.09.01` 或相近 Material 3 版本）。
2. 将 `WordDrillWidgetProvider` 与 `MainActivity.kt` 中的图标引用替换为目标项目的包名与 `R` 资源。
3. 在应用根部包裹：
   ```kotlin
   WordDrillTheme(
       themeMode = currentThemeMode,
       colorPalette = currentPreset,
   ) {
       WordDrillBackdrop {
           // Scaffold + FloatingGlassDock + 页面内容
       }
   }
   ```
4. 如需自定义第六套配色，只需在 `Color.kt` 基于 `LightWordDrillPalette.copy(...)` 与 `DarkWordDrillPalette.copy(...)` 各派生一组配色，并在 `ColorSchemePreset` 与 `paletteFor()` 注册即可。
