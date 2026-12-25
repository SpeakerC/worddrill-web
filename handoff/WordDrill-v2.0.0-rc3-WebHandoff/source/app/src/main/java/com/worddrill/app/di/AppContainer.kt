package com.worddrill.app.di

import android.content.Context
import com.worddrill.app.data.db.WordDb
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.data.repo.BackupRepository
import com.worddrill.app.data.repo.ReviewRepository
import com.worddrill.app.data.repo.StatsRepository
import com.worddrill.app.data.repo.WordBookRepository
import com.worddrill.app.util.AutoBackup
import com.worddrill.app.util.TtsManager
import com.worddrill.app.widget.WordDrillWidgetProvider
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob

data class AppDispatchers(
    val io: CoroutineDispatcher = Dispatchers.IO,
    @OptIn(ExperimentalCoroutinesApi::class)
    val dbWrite: CoroutineDispatcher = Dispatchers.IO.limitedParallelism(1),
    val default: CoroutineDispatcher = Dispatchers.Default,
    val main: CoroutineDispatcher = Dispatchers.Main,
)

class AppContainer(context: Context) {

    val appContext = context.applicationContext

    val dispatchers = AppDispatchers()
    val appScope = CoroutineScope(SupervisorJob() + dispatchers.default)

    val wordDb: WordDb by lazy { WordDb(appContext) }
    val settingsStore: SettingsStore by lazy { SettingsStore(appContext) }
    val wordBookRepository: WordBookRepository by lazy {
        WordBookRepository(appContext, wordDb, dispatchers)
    }
    val reviewRepository: ReviewRepository by lazy {
        ReviewRepository(wordDb, dispatchers)
    }
    val statsRepository: StatsRepository by lazy {
        StatsRepository(wordDb, dispatchers)
    }
    val backupRepository: BackupRepository by lazy {
        BackupRepository(appContext, wordDb, wordBookRepository, reviewRepository, dispatchers)
    }
    val autoBackup: AutoBackup by lazy {
        AutoBackup(appContext, settingsStore, backupRepository, dispatchers)
    }
    val ttsManager: TtsManager by lazy {
        TtsManager(appContext, settingsStore)
    }

    fun refreshWidgets() {
        WordDrillWidgetProvider.refreshAll(appContext)
    }
}
