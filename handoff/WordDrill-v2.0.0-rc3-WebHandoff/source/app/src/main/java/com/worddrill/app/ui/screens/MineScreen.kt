package com.worddrill.app.ui.screens

import android.Manifest
import android.content.Intent
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.BuildConfig
import com.worddrill.app.R
import com.worddrill.app.data.prefs.SettingsSnapshot
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.model.ColorSchemePreset
import com.worddrill.app.domain.model.KnownBehavior
import com.worddrill.app.domain.model.ThemeMode
import com.worddrill.app.ui.MainUiState
import com.worddrill.app.ui.components.AppBottomSheet
import com.worddrill.app.ui.components.AppConfirmSheet
import com.worddrill.app.ui.components.AppTextSheet
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.HeroGradientCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.SectionHeader
import com.worddrill.app.ui.components.SettingRowDivider
import com.worddrill.app.ui.components.SettingRowItem
import com.worddrill.app.ui.components.SheetActionRow
import com.worddrill.app.ui.components.SheetOptionCard
import com.worddrill.app.ui.components.sheetTextFieldColors
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.ui.theme.paletteFor
import com.worddrill.app.util.AboutConfig
import com.worddrill.app.util.ReviewReminder
import com.worddrill.app.util.TextFiles
import com.worddrill.app.util.TtsPack
import com.worddrill.app.util.Updater
import com.worddrill.app.widget.WordDrillWidgetProvider
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@Composable
fun MineScreen(
    container: AppContainer,
    state: MainUiState,
    settings: SettingsSnapshot,
    onSetAccent: (Accent) -> Unit,
    onSetTheme: (ThemeMode) -> Unit,
    onSetColorPalette: (ColorSchemePreset) -> Unit,
    onSetDailyGoal: (Int) -> Unit,
    onRefreshAll: () -> Unit,
    onNotice: (String) -> Unit,
    onShowUpdate: (Updater.UpdateInfo) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var showThemeDialog by remember { mutableStateOf(false) }
    var showPaletteSheet by remember { mutableStateOf(false) }
    var showGoalDialog by remember { mutableStateOf(false) }
    var showKnownBehaviorSheet by remember { mutableStateOf(false) }
    var showQuotaDialog by remember { mutableStateOf(false) }
    var showExamDialog by remember { mutableStateOf(false) }
    var showRateDialog by remember { mutableStateOf(false) }
    var showReminderHourDialog by remember { mutableStateOf(false) }
    var showTtsDiagnose by remember { mutableStateOf(false) }
    var showTtsPackSheet by remember { mutableStateOf(false) }
    var ttsNewest by remember { mutableStateOf<TtsPack.Info?>(null) }
    var ttsPackLabel by remember { mutableStateOf(TtsPack.label(context, null)) }
    var showBackupManage by remember { mutableStateOf(false) }
    var showClearLogConfirm by remember { mutableStateOf(false) }
    var showAboutDialog by remember { mutableStateOf(false) }
    var showHelpDialog by remember { mutableStateOf(false) }
    var docTitle by remember { mutableStateOf<String?>(null) }
    var docBody by remember { mutableStateOf("") }
    var pendingExportJson by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        if (TtsPack.isSupported()) {
            val newest = TtsPack.newest(context, force = false)
            ttsNewest = newest
            ttsPackLabel = TtsPack.label(context, newest)
        }
    }

    val notificationPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            container.settingsStore.setReminderEnabled(true)
            ReviewReminder.schedule(context, true, settings.reminderHour)
            onNotice("已开启每日复习提醒")
        } else {
            container.settingsStore.setReminderEnabled(false)
            onNotice("未授予通知权限，无法发送提醒")
        }
    }

    val exportBackupLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        if (uri == null || pendingExportJson.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(pendingExportJson.toByteArray(Charsets.UTF_8))
                }
            }.onSuccess {
                onNotice("备份已导出")
            }.onFailure {
                onNotice("导出失败：${it.message}")
            }
        }
    }

    val importBackupLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                val text = TextFiles.read(context, uri)
                container.backupRepository.importBackupJson(text)
            }.onSuccess { summary ->
                onRefreshAll()
                onNotice(summary)
            }.onFailure {
                onNotice("导入失败：${it.message}")
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(
            start = WordDrillDimens.ScreenPadding,
            end = WordDrillDimens.ScreenPadding,
            top = 16.dp,
            bottom = 24.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(WordDrillDimens.CardGap),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "我的",
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    color = p.textPrimary,
                    letterSpacing = (-0.4).sp,
                )
                PillBadge(
                    text = "v${BuildConfig.VERSION_NAME}",
                    containerColor = p.glassCard,
                    contentColor = p.textSecondary,
                )
            }
        }

        item {
            HeroGradientCard {
                Text("今日已练", fontSize = 13.sp, color = p.heroSub)
                Spacer(Modifier.height(4.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    Text(
                        text = "${state.summary.todayAnswered} 词",
                        fontSize = 28.sp,
                        fontWeight = FontWeight.Bold,
                        color = p.heroText,
                    )
                    Text(
                        text = "连续 ${state.summary.streak} 天打卡 · 待复习 ${state.summary.dueReview} 词",
                        fontSize = 12.sp,
                        color = p.heroSub,
                    )
                }
            }
        }

        item {
            Column {
                SectionHeader(title = "学习设置")
                GlassCard {
                    SettingRowItem(
                        iconRes = R.drawable.ic_tune,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "每日目标",
                        trailingText = "${settings.dailyGoal} 词",
                        showChevron = true,
                        onClick = { showGoalDialog = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_book,
                        iconTint = p.violet,
                        iconBg = p.violetContainer,
                        title = "每日学习包题量",
                        trailingText = "${settings.reviewQuota}/${settings.mistakeQuota}/${settings.newQuota}",
                        showChevron = true,
                        onClick = { showQuotaDialog = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_event,
                        iconTint = p.accent,
                        iconBg = p.warmBg,
                        title = "考试倒计时",
                        trailingText = if (settings.examDate > 0L) settings.examName.ifBlank { "已设置" } else "未设置",
                        showChevron = true,
                        onClick = { showExamDialog = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_check_circle,
                        iconTint = p.mint,
                        iconBg = p.mintContainer,
                        title = "“会 / 记得”处理方式",
                        subtitle = settings.knownBehavior.subtitle,
                        trailingText = when (settings.knownBehavior) {
                            KnownBehavior.ENTER_REVIEW -> "进复习"
                            KnownBehavior.FLASHCARD_DIRECT_MASTER -> "闪卡已掌握"
                            KnownBehavior.ALL_DIRECT_MASTER -> "全部已掌握"
                        },
                        showChevron = true,
                        onClick = { showKnownBehaviorSheet = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_check_badge,
                        iconTint = p.cyan,
                        iconBg = p.cyanContainer,
                        title = "答完题后自评",
                        subtitle = "认识 / 模糊 / 忘了调整复习排期",
                        trailingContent = {
                            Switch(
                                checked = settings.selfRatingEnabled,
                                onCheckedChange = container.settingsStore::setSelfRatingEnabled,
                            )
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_shuffle,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "干扰项变化",
                        subtitle = "每次从最像的几个词里重抽选项",
                        trailingContent = {
                            Switch(
                                checked = settings.varyDistractors,
                                onCheckedChange = container.settingsStore::setVaryDistractors,
                            )
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_translate,
                        iconTint = p.mint,
                        iconBg = p.mintContainer,
                        title = "答对后显示选项释义",
                        subtitle = "汉译英答对后标出其余选项中文",
                        trailingContent = {
                            Switch(
                                checked = settings.revealOptionMeanings,
                                onCheckedChange = container.settingsStore::setRevealOptionMeanings,
                            )
                        },
                    )
                }
            }
        }

        item {
            Column {
                SectionHeader(title = "语音与提醒")
                GlassCard {
                    SettingRowItem(
                        iconRes = R.drawable.ic_volume_up,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "单词朗读",
                        subtitle = "关闭后不出听力题",
                        trailingContent = {
                            Switch(
                                checked = settings.ttsEnabled,
                                onCheckedChange = container.settingsStore::setTtsEnabled,
                            )
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_record_voice_over,
                        iconTint = p.cyan,
                        iconBg = p.cyanContainer,
                        title = "口音偏好",
                        trailingText = settings.accent.label,
                        showChevron = true,
                        onClick = {
                            val next = if (settings.accent == Accent.US) Accent.UK else Accent.US
                            onSetAccent(next)
                            container.ttsManager.refreshVoice()
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_speed,
                        iconTint = p.violet,
                        iconBg = p.violetContainer,
                        title = "语速",
                        trailingText = "${settings.speechRate}×",
                        showChevron = true,
                        onClick = { showRateDialog = true },
                    )
                    if (TtsPack.isSupported()) {
                        SettingRowDivider()
                        SettingRowItem(
                            iconRes = R.drawable.ic_graphic_eq,
                            iconTint = p.brand,
                            iconBg = p.brandContainer,
                            title = "使用离线语音",
                            subtitle = "独立语音包 com.worddrill.tts",
                            trailingContent = {
                                Switch(
                                    checked = settings.offlineTtsEnabled,
                                    onCheckedChange = { enabled ->
                                        if (enabled && !TtsPack.isInstalled(context)) {
                                            showTtsPackSheet = true
                                        } else {
                                            container.settingsStore.setOfflineTtsEnabled(enabled)
                                            container.ttsManager.refreshEngine()
                                        }
                                    },
                                )
                            },
                        )
                        SettingRowDivider()
                        SettingRowItem(
                            iconRes = R.drawable.ic_cloud_download,
                            iconTint = p.cyan,
                            iconBg = p.cyanContainer,
                            title = "离线语音包",
                            trailingText = ttsPackLabel,
                            showChevron = true,
                            onClick = { showTtsPackSheet = true },
                        )
                    }
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_help_outline,
                        iconTint = p.textSecondary,
                        iconBg = p.surfaceVariant,
                        title = "测试与诊断发音",
                        onClick = {
                            container.ttsManager.speakIgnoringToggle("abandon") { onNotice(it) }
                            showTtsDiagnose = true
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_notifications,
                        iconTint = p.accent,
                        iconBg = p.warmBg,
                        title = "每日复习提醒",
                        subtitle = if (settings.reminderEnabled) "每天 ${settings.reminderHour}:00 检查提醒" else "固定时间提醒到期复习",
                        onClick = { if (settings.reminderEnabled) showReminderHourDialog = true },
                        trailingContent = {
                            Switch(
                                checked = settings.reminderEnabled,
                                onCheckedChange = { enabled ->
                                    if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !ReviewReminder.canNotify(context)) {
                                        notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                    } else {
                                        container.settingsStore.setReminderEnabled(enabled)
                                        ReviewReminder.schedule(context, enabled, settings.reminderHour)
                                    }
                                },
                            )
                        },
                    )
                }
            }
        }

        item {
            Column {
                SectionHeader(title = "数据与备份")
                GlassCard {
                    SettingRowItem(
                        iconRes = R.drawable.ic_save,
                        iconTint = p.mint,
                        iconBg = p.mintContainer,
                        title = "导出 JSON 备份",
                        subtitle = "自建词库、错题、星标、打卡与复习排期",
                        showChevron = true,
                        onClick = {
                            scope.launch {
                                pendingExportJson = container.backupRepository.exportBackupJson()
                                val stamp = SimpleDateFormat("yyyyMMdd", Locale.US).format(Date())
                                exportBackupLauncher.launch("worddrill-backup-$stamp.json")
                            }
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_restore,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "导入 JSON 备份",
                        subtitle = "与现有数据合并，不覆盖已有词条",
                        showChevron = true,
                        onClick = { importBackupLauncher.launch(arrayOf("application/json", "*/*")) },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_backup,
                        iconTint = p.mint,
                        iconBg = p.mintContainer,
                        title = "自动备份与快照",
                        subtitle = "当前本地保留 ${container.autoBackup.count()} 份快照",
                        showChevron = true,
                        onClick = { showBackupManage = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_delete_sweep,
                        iconTint = p.wrong,
                        iconBg = p.wrongBg,
                        title = "清空练习记录",
                        subtitle = "所有词重置为未练习，保留星标与错题",
                        onClick = { showClearLogConfirm = true },
                    )
                }
            }
        }

        item {
            Column {
                SectionHeader(title = "更多")
                GlassCard {
                    SettingRowItem(
                        iconRes = R.drawable.ic_palette,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "配色方案",
                        subtitle = settings.colorPalette.subtitle,
                        trailingText = settings.colorPalette.label,
                        trailingBadgeBg = p.brandSoft,
                        trailingBadgeColor = p.brand,
                        showChevron = true,
                        onClick = { showPaletteSheet = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_palette,
                        iconTint = p.violet,
                        iconBg = p.violetContainer,
                        title = "深浅外观",
                        trailingText = settings.themeMode.label,
                        showChevron = true,
                        onClick = { showThemeDialog = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_sparkle,
                        iconTint = p.accent,
                        iconBg = p.warmBg,
                        title = "添加桌面小组件",
                        subtitle = "2×2 透明磨砂 · 今日进度与闪卡",
                        showChevron = true,
                        onClick = {
                            if (WordDrillWidgetProvider.requestPin(context)) {
                                onNotice("已请求添加到桌面，请在系统弹窗确认")
                            } else {
                                onNotice("请长按桌面空白处 → 小组件 → 添加「今日进度与闪卡」")
                            }
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_system_update_alt,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "检查更新",
                        trailingText = "v${BuildConfig.VERSION_NAME}",
                        showChevron = true,
                        onClick = {
                            onNotice("正在检查更新…")
                            scope.launch {
                                val res = Updater.check(context)
                                val current = Updater.appVersionCode(context)
                                res.onSuccess { info ->
                                    if (info != null && info.versionCode > current) {
                                        onShowUpdate(info)
                                    } else {
                                        onNotice("已是最新版本（${BuildConfig.VERSION_NAME}）")
                                    }
                                }.onFailure { err ->
                                    onNotice("检查更新失败：${err.message}")
                                }
                            }
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_help_outline,
                        iconTint = p.cyan,
                        iconBg = p.cyanContainer,
                        title = "使用帮助",
                        showChevron = true,
                        onClick = { showHelpDialog = true },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_lock,
                        iconTint = p.textSecondary,
                        iconBg = p.surfaceVariant,
                        title = "隐私政策",
                        onClick = {
                            docTitle = "隐私政策"
                            docBody = runCatching {
                                context.assets.open("privacy.md").bufferedReader().use { it.readText() }
                            }.getOrDefault("数据保存在本机，不收集个人信息。")
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_description,
                        iconTint = p.textSecondary,
                        iconBg = p.surfaceVariant,
                        title = "开放源代码许可",
                        onClick = {
                            docTitle = "开放源代码许可"
                            docBody = runCatching {
                                context.assets.open("license.md").bufferedReader().use { it.readText() }
                            }.getOrDefault("GNU GPL v3")
                        },
                    )
                    SettingRowDivider()
                    SettingRowItem(
                        iconRes = R.drawable.ic_info_outline,
                        iconTint = p.brand,
                        iconBg = p.brandContainer,
                        title = "关于",
                        trailingText = "v${BuildConfig.VERSION_NAME}",
                        showChevron = true,
                        onClick = { showAboutDialog = true },
                    )
                }
            }
        }
    }

    if (showTtsPackSheet) {
        TtsPackModalSheet(
            container = container,
            initialNewest = ttsNewest,
            onDismiss = { showTtsPackSheet = false },
            onStateChanged = { ttsPackLabel = TtsPack.label(context, ttsNewest) },
            onNotice = onNotice,
        )
    }

    if (showPaletteSheet) {
        val isDark = when (settings.themeMode) {
            ThemeMode.SYSTEM -> isSystemInDarkTheme()
            ThemeMode.LIGHT -> false
            ThemeMode.DARK -> true
        }
        AppBottomSheet(
            onDismissRequest = { showPaletteSheet = false },
            title = "配色方案",
            subtitle = "切换实时预览，明暗模式均已适配",
        ) {
            ColorSchemePreset.entries.forEach { preset ->
                val selected = preset == settings.colorPalette
                val preview = paletteFor(preset, isDark)
                SheetOptionCard(
                    title = preset.label,
                    subtitle = preset.subtitle,
                    selected = selected,
                    accentColor = preview.brand,
                    selectedContainerColor = preview.brandSoft,
                    onClick = { onSetColorPalette(preset) },
                    leading = {
                        Box(
                            modifier = Modifier
                                .size(width = 48.dp, height = 34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(
                                    Brush.linearGradient(
                                        colors = listOf(preview.heroBg, preview.heroBgDeep),
                                    ),
                                ),
                            contentAlignment = Alignment.BottomEnd,
                        ) {
                            Box(
                                modifier = Modifier
                                    .padding(4.dp)
                                    .size(10.dp)
                                    .clip(CircleShape)
                                    .background(preview.brand),
                            )
                        }
                    },
                )
            }
        }
    }

    if (showThemeDialog) {
        AppBottomSheet(
            onDismissRequest = { showThemeDialog = false },
            title = "主题外观",
            subtitle = "切换浅色、深色或跟随系统外观",
        ) {
            ThemeMode.entries.forEach { mode ->
                SheetOptionCard(
                    title = mode.label,
                    subtitle = when (mode) {
                        ThemeMode.SYSTEM -> "随系统自动切换日间与夜间"
                        ThemeMode.LIGHT -> "通透柔和浅色玻璃质感"
                        ThemeMode.DARK -> "护眼深邃暗夜质感"
                    },
                    selected = mode == settings.themeMode,
                    onClick = {
                        onSetTheme(mode)
                        showThemeDialog = false
                    },
                )
            }
        }
    }

    if (showGoalDialog) {
        AppBottomSheet(
            onDismissRequest = { showGoalDialog = false },
            title = "设置每日目标",
            subtitle = "决定首页环形进度条与每日打卡完成标准",
        ) {
            listOf(15, 30, 50, 80, 120).forEach { goal ->
                SheetOptionCard(
                    title = "$goal 词 / 天",
                    subtitle = when (goal) {
                        15 -> "轻松保持手感，零压力"
                        30 -> "推荐日常标准节奏"
                        50 -> "稳步提升词汇覆盖"
                        80 -> "备考冲刺高强度练习"
                        else -> "极限全速刷词冲刺"
                    },
                    selected = goal == settings.dailyGoal,
                    onClick = {
                        onSetDailyGoal(goal)
                        showGoalDialog = false
                    },
                )
            }
        }
    }

    if (showKnownBehaviorSheet) {
        AppBottomSheet(
            onDismissRequest = { showKnownBehaviorSheet = false },
            title = "“会 / 记得”处理方式",
            subtitle = "选择答对或闪卡右滑「记得」后，单词如何进入复习系统",
        ) {
            KnownBehavior.entries.forEach { behavior ->
                SheetOptionCard(
                    title = behavior.label,
                    subtitle = behavior.subtitle,
                    selected = settings.knownBehavior == behavior,
                    onClick = {
                        container.settingsStore.setKnownBehavior(behavior)
                        showKnownBehaviorSheet = false
                    },
                )
            }
        }
    }

    if (showQuotaDialog) {
        var rText by remember { mutableStateOf(settings.reviewQuota.toString()) }
        var mText by remember { mutableStateOf(settings.mistakeQuota.toString()) }
        var nText by remember { mutableStateOf(settings.newQuota.toString()) }
        AppBottomSheet(
            onDismissRequest = { showQuotaDialog = false },
            title = "每日学习包题量",
            subtitle = "自定义到期复习、错题巩固与新词的单日抽取配额",
        ) {
            OutlinedTextField(
                value = rText,
                onValueChange = { rText = it.filter(Char::isDigit).take(3) },
                label = { Text("到期复习配额") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                colors = sheetTextFieldColors(),
            )
            OutlinedTextField(
                value = mText,
                onValueChange = { mText = it.filter(Char::isDigit).take(3) },
                label = { Text("错题配额") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                colors = sheetTextFieldColors(),
            )
            OutlinedTextField(
                value = nText,
                onValueChange = { nText = it.filter(Char::isDigit).take(3) },
                label = { Text("新词配额") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                colors = sheetTextFieldColors(),
            )
            SheetActionRow(
                dismissLabel = "取消",
                onDismiss = { showQuotaDialog = false },
                confirmLabel = "保存配额",
                onConfirm = {
                    container.settingsStore.setQuotas(
                        newQuota = nText.toIntOrNull() ?: SettingsStore.DEFAULT_NEW_QUOTA,
                        reviewQuota = rText.toIntOrNull() ?: SettingsStore.DEFAULT_REVIEW_QUOTA,
                        mistakeQuota = mText.toIntOrNull() ?: SettingsStore.DEFAULT_MISTAKE_QUOTA,
                    )
                    onRefreshAll()
                    showQuotaDialog = false
                },
            )
        }
    }

    if (showExamDialog) {
        var nameText by remember { mutableStateOf(settings.examName) }
        var daysText by remember {
            mutableStateOf(
                if (settings.examDate > System.currentTimeMillis()) {
                    ((settings.examDate - System.currentTimeMillis()) / 86_400_000L + 1).toString()
                } else {
                    "30"
                },
            )
        }
        AppBottomSheet(
            onDismissRequest = { showExamDialog = false },
            title = "考试倒计时",
            subtitle = "设置考试节点，首页将自动计算剩余天数与每日建议词量",
        ) {
            OutlinedTextField(
                value = nameText,
                onValueChange = { nameText = it },
                label = { Text("考试名称（如 高考 / 四级）") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = sheetTextFieldColors(),
            )
            OutlinedTextField(
                value = daysText,
                onValueChange = { daysText = it.filter(Char::isDigit).take(4) },
                label = { Text("距离考试天数（填 0 表示清除）") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                colors = sheetTextFieldColors(),
            )
            SheetActionRow(
                dismissLabel = "取消",
                onDismiss = { showExamDialog = false },
                confirmLabel = "保存设置",
                onConfirm = {
                    val days = daysText.toIntOrNull() ?: 0
                    if (days <= 0) {
                        container.settingsStore.setExam("", 0L)
                    } else {
                        val cal = Calendar.getInstance().apply {
                            add(Calendar.DAY_OF_YEAR, days)
                            set(Calendar.HOUR_OF_DAY, 0)
                            set(Calendar.MINUTE, 0)
                        }
                        container.settingsStore.setExam(nameText, cal.timeInMillis)
                    }
                    showExamDialog = false
                },
            )
        }
    }

    if (showRateDialog) {
        AppBottomSheet(
            onDismissRequest = { showRateDialog = false },
            title = "朗读语速",
            subtitle = "调节发音播报速率，支持系统与离线语音",
        ) {
            SettingsStore.SPEECH_RATES.forEach { rate ->
                SheetOptionCard(
                    title = "${rate}× 语速",
                    subtitle = when {
                        rate < 0.9f -> "偏慢清晰，适合跟读与听写磨细节"
                        rate <= 1.05f -> "标准自然语速"
                        else -> "紧凑提速，适合快刷过词"
                    },
                    selected = kotlin.math.abs(rate - settings.speechRate) < 0.01f,
                    onClick = {
                        container.settingsStore.setSpeechRate(rate)
                        container.ttsManager.refreshVoice()
                        showRateDialog = false
                    },
                )
            }
        }
    }

    if (showReminderHourDialog) {
        AppBottomSheet(
            onDismissRequest = { showReminderHourDialog = false },
            title = "每日复习提醒时间",
            subtitle = "将在选定整点推送一次温柔复习通知",
        ) {
            listOf(8, 12, 18, 20, 21, 22).forEach { h ->
                SheetOptionCard(
                    title = "每天 $h:00",
                    selected = h == settings.reminderHour,
                    onClick = {
                        container.settingsStore.setReminderHour(h)
                        ReviewReminder.schedule(context, true, h)
                        showReminderHourDialog = false
                    },
                )
            }
        }
    }

    if (showTtsDiagnose) {
        AppTextSheet(
            title = "发音诊断",
            subtitle = "本地引擎与音频路由状态检测",
            body = container.ttsManager.diagnose(),
            onDismiss = { showTtsDiagnose = false },
        )
    }

    if (showBackupManage) {
        val lastMs = container.autoBackup.latestTime()
        val lastStr = if (lastMs > 0) {
            SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date(lastMs))
        } else {
            "暂无"
        }
        AppBottomSheet(
            onDismissRequest = { showBackupManage = false },
            title = "自动备份管理",
            subtitle = "最近快照：$lastStr（共 ${container.autoBackup.count()} 份）",
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                color = p.surfaceContainer,
                border = BorderStroke(1.dp, p.divider),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("启用自动备份", fontSize = 15.sp, fontWeight = FontWeight.Medium, color = p.textPrimary)
                        Text("每日自动保留本地轻量进度快照", fontSize = 12.sp, color = p.textSecondary)
                    }
                    Switch(
                        checked = settings.autoBackupEnabled,
                        onCheckedChange = container.settingsStore::setAutoBackupEnabled,
                    )
                }
            }
            SheetOptionCard(
                title = "立即存一份快照",
                subtitle = "保存当前词库进度、星标与助记笔记到本地",
                selected = false,
                onClick = {
                    scope.launch {
                        val ok = container.autoBackup.snapshotNow()
                        onNotice(if (ok) "已保存本地快照" else "快照失败")
                        showBackupManage = false
                    }
                },
            )
            SheetOptionCard(
                title = "从最近自动备份恢复",
                subtitle = "将用最新快照覆盖当前学习状态",
                selected = false,
                onClick = {
                    val latest = container.autoBackup.latest()
                    if (latest == null) {
                        onNotice("暂无可用自动备份")
                    } else {
                        scope.launch {
                            val msg = container.backupRepository.replaceFromBackupJson(latest)
                            onRefreshAll()
                            onNotice("已覆盖恢复：$msg")
                            showBackupManage = false
                        }
                    }
                },
            )
            SheetOptionCard(
                title = "清除备份缓存",
                subtitle = "仅删除历史自动备份文件，不影响当前数据",
                selected = false,
                destructive = true,
                onClick = {
                    container.autoBackup.clearAll()
                    onNotice("已清除全部备份快照")
                    showBackupManage = false
                },
            )
            SheetActionRow(
                dismissLabel = null,
                onDismiss = null,
                confirmLabel = "关闭",
                onConfirm = { showBackupManage = false },
            )
        }
    }

    if (showClearLogConfirm) {
        AppConfirmSheet(
            title = "清空练习记录？",
            message = "清空后所有单词计为未练习，星标与错题保留。",
            confirmLabel = "确认清空",
            destructive = true,
            onDismiss = { showClearLogConfirm = false },
            onConfirm = {
                showClearLogConfirm = false
                scope.launch {
                    container.reviewRepository.clearPracticeLog()
                    onRefreshAll()
                    onNotice("已清空练习记录")
                }
            },
        )
    }

    if (showHelpDialog) {
        AppTextSheet(
            title = "使用帮助",
            subtitle = "WordDrill 功能与快捷键指南",
            body = context.getString(R.string.help_body),
            onDismiss = { showHelpDialog = false },
        )
    }

    if (docTitle != null) {
        AppTextSheet(
            title = docTitle.orEmpty(),
            body = docBody,
            onDismiss = { docTitle = null },
        )
    }

    if (showAboutDialog) {
        val info = remember { AboutConfig.load(context, BuildConfig.VERSION_NAME) }
        AppBottomSheet(
            onDismissRequest = { showAboutDialog = false },
            title = "${info.name} ${info.version}",
            subtitle = info.summary.takeIf { it.isNotBlank() },
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = p.surfaceContainer,
                border = BorderStroke(1.dp, p.divider),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    info.rows.forEach { row ->
                        Text(
                            text = if (row.label.isBlank()) row.value else "${row.label}：${row.value}",
                            fontSize = 13.sp,
                            color = p.textSecondary,
                        )
                    }
                    if (info.note.isNotBlank()) {
                        Text(info.note, fontSize = 12.sp, color = p.textHint, lineHeight = 17.sp)
                    }
                }
            }
            SheetActionRow(
                dismissLabel = null,
                onDismiss = null,
                confirmLabel = "关闭",
                onConfirm = { showAboutDialog = false },
            )
        }
    }
}
