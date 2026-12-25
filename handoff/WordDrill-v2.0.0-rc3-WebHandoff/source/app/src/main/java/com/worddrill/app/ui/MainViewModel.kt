package com.worddrill.app.ui

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.worddrill.app.data.prefs.SettingsSnapshot
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.data.repo.ReviewRepository
import com.worddrill.app.data.repo.StatsRepository
import com.worddrill.app.data.repo.WordBookRepository
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.model.Book
import com.worddrill.app.domain.model.ColorSchemePreset
import com.worddrill.app.domain.model.DailyPack
import com.worddrill.app.domain.model.MasteryStats
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.StudySummary
import com.worddrill.app.domain.model.ThemeMode
import com.worddrill.app.domain.model.Word
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

@Immutable
data class MainUiState(
    val loading: Boolean = true,
    val books: List<Book> = emptyList(),
    val selectedBook: Book? = null,
    val selectedMode: PracticeMode = PracticeMode.EN_ZH,
    val summary: StudySummary = StudySummary(0, 30, 0, 0, 0, 0, emptyList()),
    val dailyPack: DailyPack = DailyPack(),
    val mastery: MasteryStats = MasteryStats(0, 0, 0, 0, 0, 0),
    val mistakeCount: Int = 0,
    val starredCount: Int = 0,
    val libraryQuery: String = "",
    val libraryWords: List<Word> = emptyList(),
    val noticeMessage: String? = null,
)

class MainViewModel(
    private val settingsStore: SettingsStore,
    private val bookRepo: WordBookRepository,
    private val reviewRepo: ReviewRepository,
    private val statsRepo: StatsRepository,
    private val onRefreshWidgets: () -> Unit = {},
) : ViewModel() {

    val settings: StateFlow<SettingsSnapshot> = settingsStore.state.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = settingsStore.snapshot(),
    )

    private val _uiState = MutableStateFlow(MainUiState())
    val uiState: StateFlow<MainUiState> = _uiState.asStateFlow()

    private var searchJob: Job? = null

    init {
        refreshAll()
    }

    fun refreshAll() {
        viewModelScope.launch {
            val snap = settingsStore.snapshot()
            val books = bookRepo.books()
            val selected = books.firstOrNull { it.id == snap.selectedBookId } ?: books.firstOrNull()
            if (selected != null && selected.id != snap.selectedBookId) {
                settingsStore.setSelectedBookId(selected.id)
            }
            val bookId = selected?.id ?: -1L
            val summary = statsRepo.studySummary(7, snap.dailyGoal, bookId.takeIf { it > 0 })
            val pack = if (bookId > 0) {
                reviewRepo.dailyPack(
                    bookId = bookId,
                    newLimit = snap.newQuota,
                    reviewLimit = snap.reviewQuota,
                    mistakeLimit = snap.mistakeQuota,
                )
            } else {
                DailyPack()
            }
            val mastery = statsRepo.masteryStats(bookId.takeIf { it > 0 })
            val mistakes = reviewRepo.mistakeCount(bookId.takeIf { it > 0 })
            val starred = reviewRepo.starredCount(bookId.takeIf { it > 0 })
            val words = if (bookId > 0) {
                bookRepo.searchWords(_uiState.value.libraryQuery, bookId)
            } else {
                emptyList()
            }

            _uiState.update {
                it.copy(
                    loading = false,
                    books = books,
                    selectedBook = selected,
                    summary = summary,
                    dailyPack = pack,
                    mastery = mastery,
                    mistakeCount = mistakes,
                    starredCount = starred,
                    libraryWords = words,
                )
            }
            onRefreshWidgets()
        }
    }

    fun selectBook(book: Book) {
        settingsStore.setSelectedBookId(book.id)
        refreshAll()
    }

    fun selectMode(mode: PracticeMode) {
        _uiState.update { it.copy(selectedMode = mode) }
    }

    fun updateSearchQuery(query: String) {
        _uiState.update { it.copy(libraryQuery = query) }
        val bookId = _uiState.value.selectedBook?.id ?: return
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            val words = bookRepo.searchWords(query, bookId)
            _uiState.update { it.copy(libraryWords = words) }
        }
    }

    fun toggleStar(word: Word) {
        viewModelScope.launch {
            bookRepo.setStar(word.id, !word.starred)
            refreshAll()
        }
    }

    fun setThemeMode(mode: ThemeMode) {
        settingsStore.setThemeMode(mode)
        onRefreshWidgets()
    }

    fun setColorPalette(preset: ColorSchemePreset) {
        settingsStore.setColorPalette(preset)
        onRefreshWidgets()
    }

    fun setAccent(accent: Accent) {
        settingsStore.setAccent(accent)
    }

    fun setDailyGoal(goal: Int) {
        settingsStore.setDailyGoal(goal)
        refreshAll()
    }

    fun showNotice(message: String) {
        _uiState.update { it.copy(noticeMessage = message) }
    }

    fun consumeNotice() {
        _uiState.update { it.copy(noticeMessage = null) }
    }

    class Factory(private val container: AppContainer) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return MainViewModel(
                settingsStore = container.settingsStore,
                bookRepo = container.wordBookRepository,
                reviewRepo = container.reviewRepository,
                statsRepo = container.statsRepository,
                onRefreshWidgets = container::refreshWidgets,
            ) as T
        }
    }
}
