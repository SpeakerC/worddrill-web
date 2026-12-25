package com.worddrill.app.ui

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.worddrill.app.R
import com.worddrill.app.WordDrillApp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.ThemeMode
import com.worddrill.app.domain.model.WordFilter
import com.worddrill.app.ui.practice.PracticeLaunch
import com.worddrill.app.ui.practice.PracticeSessionScreen
import com.worddrill.app.ui.practice.PracticeSessionViewModel
import com.worddrill.app.ui.components.AppConfirmSheet
import com.worddrill.app.ui.components.CustomQuizSheet
import com.worddrill.app.ui.components.WordDrillBackdrop
import com.worddrill.app.ui.components.pressScale
import com.worddrill.app.ui.screens.AchievementsScreen
import com.worddrill.app.ui.screens.ImportScreen
import com.worddrill.app.ui.screens.LearnedScreen
import com.worddrill.app.ui.screens.LibraryScreen
import com.worddrill.app.ui.screens.MineScreen
import com.worddrill.app.ui.screens.MistakesScreen
import com.worddrill.app.ui.screens.PracticeScreen
import com.worddrill.app.ui.screens.ReportScreen
import com.worddrill.app.ui.screens.ReviewScreen
import com.worddrill.app.ui.screens.UpdateFoundDialog
import com.worddrill.app.ui.screens.VocabTestScreen
import com.worddrill.app.ui.screens.WordFilterListScreen
import com.worddrill.app.ui.theme.WordDrillTheme
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.ApkInstaller
import com.worddrill.app.util.TextFiles
import com.worddrill.app.util.Updater

enum class MainTab(
    val route: String,
    val label: String,
    val iconRes: Int,
) {
    PRACTICE("practice", "练习", R.drawable.ic_nav_practice),
    REVIEW("review", "复习", R.drawable.ic_nav_review),
    LIBRARY("library", "词库", R.drawable.ic_nav_library),
    MINE("mine", "我的", R.drawable.ic_nav_mine),
}

private object SubRoute {
    const val SESSION = "session"
    const val MISTAKES = "mistakes"
    const val LEARNED = "learned"
    const val STARRED = "starred"
    const val BLOCKED = "blocked"
    const val REPORT = "report"
    const val ACHIEVEMENTS = "achievements"
    const val VOCAB_TEST = "vocab_test"
    const val IMPORT = "import"
}

class MainActivity : ComponentActivity() {

    private var resumeMessage by mutableStateOf<String?>(null)
    private var widgetActionSeq = 0
    private var pendingWidgetAction by mutableStateOf<Pair<Int, String>?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as WordDrillApp
        val (startRoute, sharedText) = resolveLaunch(intent)
        enqueueWidgetAction(intent)

        setContent {
            val vm: MainViewModel = viewModel(factory = MainViewModel.Factory(app.container))
            val settings by vm.settings.collectAsStateWithLifecycle()
            val state by vm.uiState.collectAsStateWithLifecycle()

            LaunchedEffect(resumeMessage) {
                val msg = resumeMessage ?: return@LaunchedEffect
                vm.showNotice(msg)
                resumeMessage = null
            }

            val isDark = when (settings.themeMode) {
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
            }
            LaunchedEffect(isDark) {
                enableEdgeToEdge(
                    statusBarStyle = if (isDark) {
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                    },
                )
            }

            WordDrillTheme(
                themeMode = settings.themeMode,
                colorPalette = settings.colorPalette,
            ) {
                WordDrillShell(
                    activity = this,
                    container = app.container,
                    startRoute = startRoute,
                    initialSharedText = sharedText,
                    pendingWidgetAction = pendingWidgetAction,
                    onConsumeWidgetAction = { pendingWidgetAction = null },
                    vm = vm,
                    state = state,
                    settings = settings,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        enqueueWidgetAction(intent)
    }

    private fun enqueueWidgetAction(intent: Intent?) {
        val action = intent?.getStringExtra(EXTRA_WIDGET_ACTION)?.takeIf { it.isNotBlank() } ?: return
        intent.removeExtra(EXTRA_WIDGET_ACTION)
        widgetActionSeq += 1
        pendingWidgetAction = widgetActionSeq to action
    }

    override fun onResume() {
        super.onResume()
        val result = ApkInstaller.onActivityResume(this)
        if (result is ApkInstaller.InstallResult.Failed) {
            resumeMessage = result.message
        }
    }

    private fun resolveLaunch(intent: Intent?): Pair<String, String?> {
        if (intent == null) return MainTab.PRACTICE.route to null
        if (intent.action == Intent.ACTION_SEND) {
            val shared = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!shared.isNullOrBlank()) return SubRoute.IMPORT to shared
        }
        if (intent.action == Intent.ACTION_VIEW && intent.data != null) {
            val uri: Uri? = intent.data
            if (uri != null) {
                val text = runCatching { TextFiles.read(this, uri) }.getOrNull()
                if (!text.isNullOrBlank()) return SubRoute.IMPORT to text
            }
        }
        if (intent.getBooleanExtra(EXTRA_OPEN_REVIEW, false)) return MainTab.REVIEW.route to null
        val explicit = intent.getStringExtra(EXTRA_OPEN_ROUTE)
        if (explicit != null && MainTab.entries.any { it.route == explicit }) return explicit to null

        val target = intent.component?.className.orEmpty()
        val route = when {
            target.endsWith("DictionaryActivity") -> MainTab.LIBRARY.route
            target.endsWith("ReportActivity") -> SubRoute.REPORT
            target.endsWith("ImportActivity") -> SubRoute.IMPORT
            else -> MainTab.PRACTICE.route
        }
        return route to null
    }

    companion object {
        const val EXTRA_OPEN_REVIEW = "open_review"
        const val EXTRA_OPEN_ROUTE = "open_route"
        const val EXTRA_WIDGET_ACTION = "widget_action"
        const val WIDGET_ACTION_DAILY_PACK = "daily_pack"
        const val WIDGET_ACTION_HOME = "home"
        const val WIDGET_ACTION_FLASHCARD = "flashcard"
    }
}

@Composable
private fun WordDrillShell(
    activity: ComponentActivity,
    container: AppContainer,
    startRoute: String,
    initialSharedText: String?,
    pendingWidgetAction: Pair<Int, String>?,
    onConsumeWidgetAction: () -> Unit,
    vm: MainViewModel,
    state: MainUiState,
    settings: com.worddrill.app.data.prefs.SettingsSnapshot,
) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val mainTabRoutes = remember { MainTab.entries.map { it.route }.toSet() }
    val currentRoute = backStack?.destination?.route ?: startRoute
    var previousRoute by remember { mutableStateOf(currentRoute) }
    val snackbarHostState = remember { SnackbarHostState() }
    val p = WordDrillThemeTokens.palette

    LaunchedEffect(currentRoute) {
        if (previousRoute != currentRoute && previousRoute !in mainTabRoutes && currentRoute in mainTabRoutes) {
            vm.refreshAll()
        }
        previousRoute = currentRoute
    }

    var pendingLaunch by remember { mutableStateOf<PracticeLaunch?>(null) }
    var pendingLaunchSeq by remember { mutableStateOf(0) }
    var updateInfo by remember { mutableStateOf<Updater.UpdateInfo?>(null) }
    var showInstallPermDialog by remember { mutableStateOf(false) }
    var showCustomQuizSheet by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (!Build.FINGERPRINT.contains("robolectric", ignoreCase = true)) {
            container.autoBackup.maybeRunAsync(container.appScope)
        }
        if (Updater.shouldAutoCheck(activity)) {
            Updater.check(activity).onSuccess { info ->
                val current = Updater.appVersionCode(activity)
                if (info != null && info.versionCode > current && !Updater.isSkipped(activity, info.versionCode)) {
                    updateInfo = info
                }
            }
        }
    }

    LaunchedEffect(state.noticeMessage) {
        val msg = state.noticeMessage ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        vm.consumeNotice()
    }

    fun navigateTab(tab: MainTab) {
        navController.navigate(tab.route) {
            popUpTo(navController.graph.findStartDestination().id) {
                saveState = true
            }
            launchSingleTop = true
            restoreState = true
        }
    }

    fun launchPractice(launch: PracticeLaunch, resetToHomeFirst: Boolean = false) {
        pendingLaunch = launch
        pendingLaunchSeq += 1
        navController.navigate(SubRoute.SESSION) {
            if (resetToHomeFirst) {
                popUpTo(MainTab.PRACTICE.route) { inclusive = false }
            }
            launchSingleTop = true
        }
    }

    LaunchedEffect(pendingWidgetAction, state.loading) {
        val (_, action) = pendingWidgetAction ?: return@LaunchedEffect
        if (state.loading) return@LaunchedEffect
        onConsumeWidgetAction()
        val targetBookId = state.selectedBook?.id ?: 1L
        when (action) {
            MainActivity.WIDGET_ACTION_DAILY_PACK -> {
                if (!state.dailyPack.isEmpty) {
                    launchPractice(
                        PracticeLaunch.DailyPackLaunch(targetBookId, state.selectedMode),
                        resetToHomeFirst = true,
                    )
                } else {
                    navigateTab(MainTab.PRACTICE)
                    vm.showNotice("今日学习包已完成")
                }
            }

            MainActivity.WIDGET_ACTION_FLASHCARD -> {
                val maxOrd = (state.selectedBook?.wordCount ?: 20).coerceAtLeast(1)
                vm.selectMode(PracticeMode.FLASHCARD)
                launchPractice(
                    PracticeLaunch.Standard(
                        bookId = targetBookId,
                        mode = PracticeMode.FLASHCARD,
                        count = 20,
                        startOrd = 1,
                        endOrd = maxOrd,
                        allowRepeat = false,
                    ),
                    resetToHomeFirst = true,
                )
            }

            MainActivity.WIDGET_ACTION_HOME -> {
                navigateTab(MainTab.PRACTICE)
            }
        }
    }

    val isMainTab = MainTab.entries.any { it.route == currentRoute }
    val bookId = state.selectedBook?.id ?: 1L

    WordDrillBackdrop {
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            val useRail = maxWidth >= 600.dp

            Scaffold(
                containerColor = Color.Transparent,
                snackbarHost = { SnackbarHost(snackbarHostState) },
                bottomBar = {
                    if (isMainTab && !useRail) {
                        FloatingGlassDock(
                            currentRoute = currentRoute,
                            onSelectTab = ::navigateTab,
                        )
                    }
                },
            ) { innerPadding ->
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                        .consumeWindowInsets(innerPadding),
                ) {
                    if (isMainTab && useRail) {
                        NavigationRail(
                            containerColor = p.glassDialog.copy(alpha = 0.90f),
                            modifier = Modifier.fillMaxHeight(),
                        ) {
                            MainTab.entries.forEach { tab ->
                                val selected = currentRoute == tab.route
                                NavigationRailItem(
                                    selected = selected,
                                    onClick = { navigateTab(tab) },
                                    icon = {
                                        Icon(
                                            painter = painterResource(tab.iconRes),
                                            contentDescription = tab.label,
                                            modifier = Modifier.size(22.dp),
                                        )
                                    },
                                    label = {
                                        Text(
                                            text = tab.label,
                                            fontSize = 11.sp,
                                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                        )
                                    },
                                    colors = NavigationRailItemDefaults.colors(
                                        selectedIconColor = p.brand,
                                        selectedTextColor = p.brand,
                                        indicatorColor = p.brandContainer.copy(alpha = 0.75f),
                                        unselectedIconColor = p.textSecondary,
                                        unselectedTextColor = p.textSecondary,
                                    ),
                                )
                            }
                        }
                    }

                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.TopCenter,
                    ) {
                        NavHost(
                            navController = navController,
                            startDestination = startRoute,
                            modifier = Modifier
                                .fillMaxSize()
                                .widthIn(max = 840.dp),
                            enterTransition = {
                                if (targetState.destination.route in mainTabRoutes && initialState.destination.route in mainTabRoutes) {
                                    fadeIn(tween(150))
                                } else {
                                    slideInHorizontally(tween(220)) { it / 8 } + fadeIn(tween(180))
                                }
                            },
                            exitTransition = {
                                if (targetState.destination.route in mainTabRoutes && initialState.destination.route in mainTabRoutes) {
                                    fadeOut(tween(110))
                                } else {
                                    fadeOut(tween(160))
                                }
                            },
                            popEnterTransition = {
                                if (targetState.destination.route in mainTabRoutes && initialState.destination.route in mainTabRoutes) {
                                    fadeIn(tween(150))
                                } else {
                                    fadeIn(tween(180))
                                }
                            },
                            popExitTransition = {
                                if (targetState.destination.route in mainTabRoutes && initialState.destination.route in mainTabRoutes) {
                                    fadeOut(tween(110))
                                } else {
                                    slideOutHorizontally(tween(200)) { it / 8 } + fadeOut(tween(160))
                                }
                            },
                        ) {
                            composable(MainTab.PRACTICE.route) {
                                PracticeScreen(
                                    state = state,
                                    settings = settings,
                                    onSelectBook = vm::selectBook,
                                    onSelectMode = vm::selectMode,
                                    onStartDailyPack = {
                                        launchPractice(PracticeLaunch.DailyPackLaunch(bookId, state.selectedMode))
                                    },
                                    onStartPractice = { count, startOrd, endOrd, allowRepeat ->
                                        launchPractice(
                                            PracticeLaunch.Standard(
                                                bookId = bookId,
                                                mode = state.selectedMode,
                                                count = count,
                                                startOrd = startOrd,
                                                endOrd = endOrd,
                                                allowRepeat = allowRepeat,
                                            ),
                                        )
                                    },
                                )
                            }

                            composable(MainTab.REVIEW.route) {
                                ReviewScreen(
                                    state = state,
                                    onStartDueReview = {
                                        launchPractice(
                                            PracticeLaunch.DueReview(
                                                bookId = bookId,
                                                mode = state.selectedMode,
                                            ),
                                        )
                                    },
                                    onOpenCustomQuiz = { showCustomQuizSheet = true },
                                    onOpenMistakes = { navController.navigate(SubRoute.MISTAKES) },
                                    onOpenLearned = { navController.navigate(SubRoute.LEARNED) },
                                    onOpenStarred = { navController.navigate(SubRoute.STARRED) },
                                    onOpenBlocked = { navController.navigate(SubRoute.BLOCKED) },
                                    onOpenReport = { navController.navigate(SubRoute.REPORT) },
                                    onOpenAchievements = { navController.navigate(SubRoute.ACHIEVEMENTS) },
                                    onOpenVocabTest = { navController.navigate(SubRoute.VOCAB_TEST) },
                                )
                            }

                            composable(MainTab.LIBRARY.route) {
                                LibraryScreen(
                                    container = container,
                                    state = state,
                                    settings = settings,
                                    onSelectBook = vm::selectBook,
                                    onSearchChange = vm::updateSearchQuery,
                                    onToggleStar = vm::toggleStar,
                                    onOpenImport = { navController.navigate(SubRoute.IMPORT) },
                                    onOpenCustomQuiz = { showCustomQuizSheet = true },
                                    onPracticeWord = { wordId ->
                                        launchPractice(PracticeLaunch.SpecificWords(longArrayOf(wordId), state.selectedMode))
                                    },
                                    onRefreshAll = vm::refreshAll,
                                    onNotice = vm::showNotice,
                                )
                            }

                            composable(MainTab.MINE.route) {
                                MineScreen(
                                    container = container,
                                    state = state,
                                    settings = settings,
                                    onSetAccent = vm::setAccent,
                                    onSetTheme = vm::setThemeMode,
                                    onSetColorPalette = vm::setColorPalette,
                                    onSetDailyGoal = vm::setDailyGoal,
                                    onRefreshAll = vm::refreshAll,
                                    onNotice = vm::showNotice,
                                    onShowUpdate = { info -> updateInfo = info },
                                )
                            }

                            composable(SubRoute.SESSION) {
                                val sessionVm: PracticeSessionViewModel =
                                    viewModel(factory = PracticeSessionViewModel.Factory(container))
                                LaunchedEffect(pendingLaunchSeq) {
                                    pendingLaunch?.let { sessionVm.start(it) }
                                }
                                PracticeSessionScreen(
                                    vm = sessionVm,
                                    onBack = {
                                        vm.refreshAll()
                                        navController.popBackStack()
                                    },
                                    onRetryWrong = { wrongIds ->
                                        val retry = PracticeLaunch.SpecificWords(wrongIds, state.selectedMode)
                                        pendingLaunch = retry
                                        pendingLaunchSeq += 1
                                        sessionVm.start(retry)
                                    },
                                )
                            }

                            composable(SubRoute.MISTAKES) {
                                MistakesScreen(
                                    container = container,
                                    bookId = bookId,
                                    onBack = {
                                        vm.refreshAll()
                                        navController.popBackStack()
                                    },
                                    onPracticeWords = { ids ->
                                        launchPractice(PracticeLaunch.SpecificWords(ids, PracticeMode.EN_ZH))
                                    },
                                    onNotice = vm::showNotice,
                                )
                            }

                            composable(SubRoute.LEARNED) {
                                LearnedScreen(
                                    container = container,
                                    bookId = bookId,
                                    onBack = {
                                        vm.refreshAll()
                                        navController.popBackStack()
                                    },
                                    onNotice = vm::showNotice,
                                )
                            }

                            composable(SubRoute.STARRED) {
                                WordFilterListScreen(
                                    title = "星标词汇",
                                    filter = WordFilter.STARRED,
                                    container = container,
                                    bookId = bookId,
                                    onBack = {
                                        vm.refreshAll()
                                        navController.popBackStack()
                                    },
                                    onPracticeWords = { ids ->
                                        launchPractice(PracticeLaunch.SpecificWords(ids, state.selectedMode))
                                    },
                                )
                            }

                            composable(SubRoute.BLOCKED) {
                                WordFilterListScreen(
                                    title = "已屏蔽单词",
                                    filter = WordFilter.BLOCKED,
                                    container = container,
                                    bookId = bookId,
                                    onBack = {
                                        vm.refreshAll()
                                        navController.popBackStack()
                                    },
                                )
                            }

                            composable(SubRoute.REPORT) {
                                ReportScreen(
                                    container = container,
                                    bookId = bookId,
                                    onBack = { navController.popBackStack() },
                                )
                            }

                            composable(SubRoute.ACHIEVEMENTS) {
                                AchievementsScreen(
                                    container = container,
                                    onBack = { navController.popBackStack() },
                                )
                            }

                            composable(SubRoute.VOCAB_TEST) {
                                VocabTestScreen(
                                    container = container,
                                    bookId = bookId,
                                    onBack = { navController.popBackStack() },
                                )
                            }

                            composable(SubRoute.IMPORT) {
                                ImportScreen(
                                    container = container,
                                    books = state.books,
                                    initialSharedText = initialSharedText,
                                    onBack = { navController.popBackStack() },
                                    onImported = { importedBookId, msg ->
                                        container.settingsStore.setSelectedBookId(importedBookId)
                                        vm.refreshAll()
                                        vm.showNotice(msg)
                                        navController.popBackStack()
                                    },
                                    onNotice = vm::showNotice,
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCustomQuizSheet) {
        CustomQuizSheet(
            container = container,
            selectedBook = state.selectedBook,
            defaultMode = state.selectedMode,
            ttsEnabled = settings.ttsEnabled,
            onDismiss = { showCustomQuizSheet = false },
            onLaunch = { wordIds, mode ->
                launchPractice(PracticeLaunch.SpecificWords(wordIds, mode))
            },
        )
    }

    updateInfo?.let { info ->
        UpdateFoundDialog(
            info = info,
            onDismiss = { updateInfo = null },
            onNeedInstallPermission = { showInstallPermDialog = true },
            onNotice = vm::showNotice,
        )
    }

    if (showInstallPermDialog) {
        AppConfirmSheet(
            title = "需要「安装未知应用」权限",
            message = "Android 8.0 及以上需允许本应用安装应用，才能完成自动更新。授权后返回会自动继续安装。",
            confirmLabel = "去设置",
            onDismiss = {
                ApkInstaller.cancelPending()
                showInstallPermDialog = false
            },
            onConfirm = {
                showInstallPermDialog = false
                if (!ApkInstaller.openUnknownSourcesSettings(activity)) {
                    vm.showNotice("无法打开系统设置，请手动开启「安装未知应用」")
                }
            },
        )
    }
}

/** 悬浮磨砂玻璃胶囊底部 Dock：居中圆角玻璃底座 + 柔光选中胶囊 + 弹性图标反馈。 */
@Composable
private fun FloatingGlassDock(
    currentRoute: String,
    onSelectTab: (MainTab) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 18.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 520.dp)
                .height(64.dp),
            shape = RoundedCornerShape(32.dp),
            color = p.glassDialog.copy(alpha = 0.94f),
            border = BorderStroke(1.dp, p.glassStroke),
            shadowElevation = 10.dp,
        ) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 6.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MainTab.entries.forEach { tab ->
                    val selected = currentRoute == tab.route
                    val interactionSource = remember { MutableInteractionSource() }
                    val capsuleBg by animateColorAsState(
                        targetValue = if (selected) p.brandContainer.copy(alpha = 0.88f) else Color.Transparent,
                        animationSpec = tween(200),
                        label = "dockCapsuleBg",
                    )
                    val contentTint by animateColorAsState(
                        targetValue = if (selected) p.brand else p.textSecondary,
                        animationSpec = tween(180),
                        label = "dockTint",
                    )
                    val iconScale by animateFloatAsState(
                        targetValue = if (selected) 1.12f else 1f,
                        animationSpec = spring(
                            dampingRatio = Spring.DampingRatioMediumBouncy,
                            stiffness = Spring.StiffnessMedium,
                        ),
                        label = "dockIconScale",
                    )

                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .pressScale(interactionSource, 0.93f)
                            .clip(RoundedCornerShape(26.dp))
                            .background(capsuleBg)
                            .clickable(
                                interactionSource = interactionSource,
                                indication = null,
                                onClick = { onSelectTab(tab) },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Icon(
                                painter = painterResource(tab.iconRes),
                                contentDescription = tab.label,
                                tint = contentTint,
                                modifier = Modifier
                                    .size(21.dp)
                                    .graphicsLayer {
                                        scaleX = iconScale
                                        scaleY = iconScale
                                    },
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = tab.label,
                                fontSize = 11.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                color = contentTint,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }
}
