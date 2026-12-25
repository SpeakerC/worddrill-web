package com.worddrill.app.data.prefs

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Immutable
import com.worddrill.app.BuildConfig
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.model.ColorSchemePreset
import com.worddrill.app.domain.model.KnownBehavior
import com.worddrill.app.domain.model.ThemeMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

@Immutable
data class SettingsSnapshot(
    val dailyGoal: Int = SettingsStore.DEFAULT_GOAL,
    val ttsEnabled: Boolean = true,
    val offlineTtsEnabled: Boolean = false,
    val smartParseUrl: String = BuildConfig.SMART_PARSE_URL,
    val reminderEnabled: Boolean = false,
    val reminderHour: Int = SettingsStore.DEFAULT_REMINDER_HOUR,
    val exampleAiEnabled: Boolean = false,
    val selectedBookId: Long = -1L,
    val accent: Accent = Accent.US,
    val speechRate: Float = 1.0f,
    val selfRatingEnabled: Boolean = false,
    val newQuota: Int = SettingsStore.DEFAULT_NEW_QUOTA,
    val reviewQuota: Int = SettingsStore.DEFAULT_REVIEW_QUOTA,
    val mistakeQuota: Int = SettingsStore.DEFAULT_MISTAKE_QUOTA,
    val examName: String = "",
    val examDate: Long = 0L,
    val varyDistractors: Boolean = true,
    val revealOptionMeanings: Boolean = false,
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val colorPalette: ColorSchemePreset = ColorSchemePreset.INDIGO_MIST,
    val autoBackupEnabled: Boolean = true,
    val backupIntervalHours: Int = SettingsStore.DEFAULT_BACKUP_INTERVAL,
    val backupKeepCount: Int = SettingsStore.DEFAULT_BACKUP_KEEP,
    val knownBehavior: KnownBehavior = KnownBehavior.ENTER_REVIEW,
)

class SettingsStore(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private val _state = MutableStateFlow(readSnapshot())
    val state: StateFlow<SettingsSnapshot> = _state.asStateFlow()

    fun snapshot(): SettingsSnapshot = _state.value

    fun setDailyGoal(goal: Int) {
        update { putInt(KEY_GOAL, goal.coerceIn(MIN_GOAL, MAX_GOAL)) }
    }

    fun setTtsEnabled(enabled: Boolean) {
        update { putBoolean(KEY_TTS, enabled) }
    }

    fun setOfflineTtsEnabled(enabled: Boolean) {
        update { putBoolean(KEY_OFFLINE_TTS, enabled) }
    }

    fun smartParseUrls(): List<String> = snapshot().smartParseUrl
        .split(',', ';', '\n')
        .map { it.trim() }
        .filter { it.startsWith("http") }

    fun setSmartParseUrl(url: String) {
        update { putString(KEY_SMART_URL, url.trim()) }
    }

    fun setReminderEnabled(enabled: Boolean) {
        update { putBoolean(KEY_REMINDER, enabled) }
    }

    fun setReminderHour(hour: Int) {
        update { putInt(KEY_REMINDER_HOUR, hour.coerceIn(0, 23)) }
    }

    fun setExampleAiEnabled(enabled: Boolean) {
        update { putBoolean(KEY_EXAMPLE_AI, enabled) }
    }

    fun setSelectedBookId(bookId: Long) {
        update { putLong(KEY_BOOK, bookId) }
    }

    fun setAccent(accent: Accent) {
        update { putString(KEY_ACCENT, accent.name) }
    }

    fun setSpeechRate(rate: Float) {
        val safe = SPEECH_RATES.firstOrNull { kotlin.math.abs(it - rate) < 0.01f } ?: 1.0f
        update { putFloat(KEY_SPEECH_RATE, safe) }
    }

    fun setSelfRatingEnabled(enabled: Boolean) {
        update { putBoolean(KEY_SELF_RATE, enabled) }
    }

    fun setQuotas(newQuota: Int, reviewQuota: Int, mistakeQuota: Int) {
        update {
            putInt(KEY_NEW_QUOTA, newQuota.coerceIn(MIN_QUOTA, MAX_QUOTA))
            putInt(KEY_REVIEW_QUOTA, reviewQuota.coerceIn(MIN_QUOTA, MAX_QUOTA))
            putInt(KEY_MISTAKE_QUOTA, mistakeQuota.coerceIn(MIN_QUOTA, MAX_QUOTA))
        }
    }

    fun setExam(name: String, dateMillis: Long) {
        update {
            putString(KEY_EXAM_NAME, name.trim())
            putLong(KEY_EXAM_DATE, dateMillis)
        }
    }

    fun setVaryDistractors(enabled: Boolean) {
        update { putBoolean(KEY_VARY, enabled) }
    }

    fun setRevealOptionMeanings(enabled: Boolean) {
        update { putBoolean(KEY_REVEAL, enabled) }
    }

    fun setThemeMode(mode: ThemeMode) {
        update { putString(KEY_THEME, mode.name) }
    }

    fun setColorPalette(preset: ColorSchemePreset) {
        update { putString(KEY_COLOR_PALETTE, preset.name) }
    }

    fun setAutoBackupEnabled(enabled: Boolean) {
        update { putBoolean(KEY_AUTO_BACKUP, enabled) }
    }

    fun setBackupIntervalHours(hours: Int) {
        update { putInt(KEY_BACKUP_INTERVAL, hours.coerceIn(0, MAX_BACKUP_INTERVAL)) }
    }

    fun setBackupKeepCount(count: Int) {
        update { putInt(KEY_BACKUP_KEEP, count.coerceIn(MIN_BACKUP_KEEP, MAX_BACKUP_KEEP)) }
    }

    fun setKnownBehavior(behavior: KnownBehavior) {
        update { putString(KEY_KNOWN_BEHAVIOR, behavior.name) }
    }

    private fun update(block: SharedPreferences.Editor.() -> Unit) {
        prefs.edit().apply(block).apply()
        _state.value = readSnapshot()
    }

    private fun readSnapshot(): SettingsSnapshot {
        val rateRaw = prefs.getFloat(KEY_SPEECH_RATE, 1.0f)
        val safeRate = SPEECH_RATES.firstOrNull { kotlin.math.abs(it - rateRaw) < 0.01f } ?: 1.0f
        val accent = when (prefs.getString(KEY_ACCENT, null)) {
            Accent.UK.name -> Accent.UK
            else -> Accent.US
        }
        val theme = prefs.getString(KEY_THEME, null)
            ?.let { raw -> runCatching { ThemeMode.valueOf(raw) }.getOrNull() }
            ?: ThemeMode.SYSTEM
        val palette = prefs.getString(KEY_COLOR_PALETTE, null)
            ?.let { raw -> runCatching { ColorSchemePreset.valueOf(raw) }.getOrNull() }
            ?: ColorSchemePreset.INDIGO_MIST
        val knownBehavior = prefs.getString(KEY_KNOWN_BEHAVIOR, null)
            ?.let { raw -> runCatching { KnownBehavior.valueOf(raw) }.getOrNull() }
            ?: KnownBehavior.ENTER_REVIEW
        val parseUrl = prefs.getString(KEY_SMART_URL, null)?.takeIf { it.isNotBlank() }
            ?: BuildConfig.SMART_PARSE_URL

        return SettingsSnapshot(
            dailyGoal = prefs.getInt(KEY_GOAL, DEFAULT_GOAL).coerceIn(MIN_GOAL, MAX_GOAL),
            ttsEnabled = prefs.getBoolean(KEY_TTS, true),
            offlineTtsEnabled = prefs.getBoolean(KEY_OFFLINE_TTS, false),
            smartParseUrl = parseUrl,
            reminderEnabled = prefs.getBoolean(KEY_REMINDER, false),
            reminderHour = prefs.getInt(KEY_REMINDER_HOUR, DEFAULT_REMINDER_HOUR).coerceIn(0, 23),
            exampleAiEnabled = prefs.getBoolean(KEY_EXAMPLE_AI, false),
            selectedBookId = prefs.getLong(KEY_BOOK, -1L),
            accent = accent,
            speechRate = safeRate,
            selfRatingEnabled = prefs.getBoolean(KEY_SELF_RATE, false),
            newQuota = prefs.getInt(KEY_NEW_QUOTA, DEFAULT_NEW_QUOTA).coerceIn(MIN_QUOTA, MAX_QUOTA),
            reviewQuota = prefs.getInt(KEY_REVIEW_QUOTA, DEFAULT_REVIEW_QUOTA).coerceIn(MIN_QUOTA, MAX_QUOTA),
            mistakeQuota = prefs.getInt(KEY_MISTAKE_QUOTA, DEFAULT_MISTAKE_QUOTA).coerceIn(MIN_QUOTA, MAX_QUOTA),
            examName = prefs.getString(KEY_EXAM_NAME, "").orEmpty().trim(),
            examDate = prefs.getLong(KEY_EXAM_DATE, 0L),
            varyDistractors = prefs.getBoolean(KEY_VARY, true),
            revealOptionMeanings = prefs.getBoolean(KEY_REVEAL, false),
            themeMode = theme,
            colorPalette = palette,
            autoBackupEnabled = prefs.getBoolean(KEY_AUTO_BACKUP, true),
            backupIntervalHours = prefs.getInt(KEY_BACKUP_INTERVAL, DEFAULT_BACKUP_INTERVAL)
                .coerceIn(0, MAX_BACKUP_INTERVAL),
            backupKeepCount = prefs.getInt(KEY_BACKUP_KEEP, DEFAULT_BACKUP_KEEP)
                .coerceIn(MIN_BACKUP_KEEP, MAX_BACKUP_KEEP),
            knownBehavior = knownBehavior,
        )
    }

    companion object {
        const val PREFS = "worddrill_settings"
        private const val KEY_GOAL = "daily_goal"
        private const val KEY_TTS = "tts_enabled"
        private const val KEY_OFFLINE_TTS = "tts_offline"
        private const val KEY_SMART_URL = "smart_parse_url"
        private const val KEY_REMINDER = "review_reminder"
        private const val KEY_REMINDER_HOUR = "review_reminder_hour"
        private const val KEY_EXAMPLE_AI = "example_ai_enabled"
        private const val KEY_BOOK = "selected_book"
        private const val KEY_ACCENT = "accent"
        private const val KEY_SPEECH_RATE = "speech_rate"
        private const val KEY_SELF_RATE = "self_rating"
        private const val KEY_NEW_QUOTA = "quota_new"
        private const val KEY_REVIEW_QUOTA = "quota_review"
        private const val KEY_MISTAKE_QUOTA = "quota_mistake"
        private const val KEY_EXAM_NAME = "exam_name"
        private const val KEY_EXAM_DATE = "exam_date"
        private const val KEY_VARY = "vary_distractors"
        private const val KEY_REVEAL = "reveal_option_meanings"
        private const val KEY_THEME = "theme_mode"
        private const val KEY_COLOR_PALETTE = "color_palette"
        private const val KEY_AUTO_BACKUP = "auto_backup"
        private const val KEY_BACKUP_INTERVAL = "backup_interval_hours"
        private const val KEY_BACKUP_KEEP = "backup_keep"
        private const val KEY_KNOWN_BEHAVIOR = "known_behavior"

        const val DEFAULT_GOAL = 30
        const val MIN_GOAL = 5
        const val MAX_GOAL = 200
        const val DEFAULT_REMINDER_HOUR = 20
        val SPEECH_RATES = floatArrayOf(0.75f, 1.0f, 1.25f)
        const val DEFAULT_NEW_QUOTA = 20
        const val DEFAULT_REVIEW_QUOTA = 30
        const val DEFAULT_MISTAKE_QUOTA = 10
        const val MIN_QUOTA = 0
        const val MAX_QUOTA = 100
        const val DEFAULT_BACKUP_INTERVAL = 6
        const val MAX_BACKUP_INTERVAL = 168
        const val DEFAULT_BACKUP_KEEP = 3
        const val MIN_BACKUP_KEEP = 1
        const val MAX_BACKUP_KEEP = 50
    }
}
