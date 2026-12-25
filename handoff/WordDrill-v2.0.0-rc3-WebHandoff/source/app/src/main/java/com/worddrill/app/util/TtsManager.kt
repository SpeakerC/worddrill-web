package com.worddrill.app.util

import android.content.Context
import android.speech.tts.TextToSpeech
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.domain.model.Accent
import java.util.Locale

class TtsManager(
    context: Context,
    private val settingsStore: SettingsStore,
) {
    private val app = context.applicationContext

    private var engine: TextToSpeech? = null
    private var enginePackage: String? = null
    private var ready = false
    private var failed: String? = null
    private var pendingText: String? = null
    private var pendingError: ((String) -> Unit)? = null

    private var appliedAccent: Accent? = null
    private var appliedRate: Float = -1f
    private var missingAccent = false
    private var lastFallback: String? = null

    fun speak(text: String, onError: ((String) -> Unit)? = null) {
        val snap = settingsStore.snapshot()
        if (!snap.ttsEnabled) return
        val clean = text.trim()
        if (clean.isEmpty()) return

        if (engine != null && enginePackage != desiredPackage()) resetEngine()

        failed?.let {
            onError?.invoke(it)
            return
        }

        val current = engine
        if (current == null) {
            pendingText = clean
            pendingError = onError
            createEngine()
            return
        }

        if (!ready) configure(current)
        if (ready) {
            speakNow(current, clean, onError)
        } else {
            pendingText = clean
            pendingError = onError
        }
    }

    fun speakIgnoringToggle(text: String, onError: ((String) -> Unit)? = null) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        if (engine != null && enginePackage != desiredPackage()) resetEngine()
        failed?.let {
            onError?.invoke(it)
            return
        }
        val current = engine
        if (current == null) {
            pendingText = clean
            pendingError = onError
            createEngine()
            return
        }
        if (!ready) configure(current)
        if (ready) speakNow(current, clean, onError)
        else {
            pendingText = clean
            pendingError = onError
        }
    }

    fun refreshEngine() {
        resetEngine()
        failed = null
        ready = false
    }

    fun refreshVoice() {
        appliedAccent = null
        appliedRate = -1f
        val current = engine
        if (current != null && ready) runCatching { applyVoice(current) }
    }

    fun accentFallbackWarning(): String? =
        if (missingAccent) "未安装对应英语语音包，暂用通用发音" else null

    fun diagnose(): String {
        val snap = settingsStore.snapshot()
        val locale = if (snap.accent == Accent.UK) Locale.UK else Locale.US
        val langCode = runCatching { engine?.isLanguageAvailable(locale) }.getOrNull() ?: Int.MIN_VALUE
        val langText = when (langCode) {
            TextToSpeech.LANG_AVAILABLE -> "可用"
            TextToSpeech.LANG_COUNTRY_AVAILABLE -> "可用（国家变体）"
            TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE -> "可用（国家/变体）"
            TextToSpeech.LANG_MISSING_DATA -> "缺少语音数据"
            TextToSpeech.LANG_NOT_SUPPORTED -> "不支持"
            Int.MIN_VALUE -> "引擎未初始化"
            else -> "未知($langCode)"
        }
        val packVersion = TtsPack.installedVersion(app)
        return buildString {
            append("当前引擎：").append(if (ready) engineLabel() else "未就绪")
            append("\n离线语音包：")
            append(if (packVersion > 0) "已安装（versionCode $packVersion）" else "未安装")
            append("\n当前口音：").append(snap.accent.label)
            append("\n${snap.accent.label}英语：").append(langText)
            append("\n语速：").append(snap.speechRate).append("×")
            append("\n初始化状态：")
            append(
                when {
                    failed != null -> failed
                    ready -> "就绪"
                    engine == null -> "未创建"
                    else -> "初始化中"
                },
            )
            lastFallback?.let { append("\n最近一次回退：").append(it) }
            append("\n如显示「缺少语音数据」，可在设置里下载离线语音包，或在系统「文字转语音」中安装语音数据")
        }
    }

    private fun engineLabel(): String = when (enginePackage) {
        null -> "系统语音"
        TtsPack.ENGINE_PACKAGE -> "离线语音包"
        else -> enginePackage.orEmpty()
    }

    private fun desiredPackage(): String? {
        if (!settingsStore.snapshot().offlineTtsEnabled) return null
        if (!TtsPack.isSupported()) return null
        return if (TtsPack.isInstalled(app)) TtsPack.ENGINE_PACKAGE else null
    }

    private fun createEngine() {
        val wanted = desiredPackage()
        enginePackage = wanted
        val listener = TextToSpeech.OnInitListener { status -> onInit(status) }
        engine = if (wanted == null) {
            TextToSpeech(app, listener)
        } else {
            TextToSpeech(app, listener, wanted)
        }
    }

    private fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            engine?.let { configure(it) }
            return
        }

        if (enginePackage != null) {
            settingsStore.setOfflineTtsEnabled(false)
            lastFallback = "离线语音初始化失败（$status），已切回系统语音"
            resetEngine()
            val callback = pendingError
            pendingError = null
            callback?.invoke(lastFallback.orEmpty())
            createEngine()
            return
        }

        fail("系统未提供语音引擎（初始化返回 $status），请在系统设置中安装或启用「文字转语音」")
    }

    private fun configure(current: TextToSpeech) {
        applyVoice(current)
        ready = true
        val text = pendingText
        val onError = pendingError
        pendingText = null
        pendingError = null
        if (text != null) speakNow(current, text, onError)
    }

    private fun applyVoice(current: TextToSpeech) {
        val snap = settingsStore.snapshot()
        if (snap.accent != appliedAccent) {
            val preferred = if (snap.accent == Accent.UK) Locale.UK else Locale.US
            var result = runCatching { current.setLanguage(preferred) }
                .getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                result = runCatching { current.setLanguage(Locale.ENGLISH) }.getOrDefault(result)
            }
            missingAccent = result == TextToSpeech.LANG_MISSING_DATA ||
                result == TextToSpeech.LANG_NOT_SUPPORTED
            appliedAccent = snap.accent
        }
        if (kotlin.math.abs(snap.speechRate - appliedRate) > 0.001f) {
            runCatching { current.setSpeechRate(snap.speechRate) }
            appliedRate = snap.speechRate
        }
    }

    private fun speakNow(current: TextToSpeech, text: String, onError: ((String) -> Unit)?) {
        val code = runCatching {
            current.stop()
            current.speak(text, TextToSpeech.QUEUE_FLUSH, null, UTTERANCE_ID)
        }.getOrElse { TextToSpeech.ERROR }
        if (code == TextToSpeech.ERROR) {
            onError?.invoke("播放失败：语音引擎没有发出声音，可在设置里换用离线语音包")
        }
    }

    private fun fail(reason: String) {
        failed = reason
        val callback = pendingError
        pendingText = null
        pendingError = null
        callback?.invoke(reason)
    }

    private fun resetEngine() {
        runCatching { engine?.stop() }
        runCatching { engine?.shutdown() }
        engine = null
        enginePackage = null
        ready = false
        appliedAccent = null
        appliedRate = -1f
    }

    companion object {
        private const val UTTERANCE_ID = "worddrill"
    }
}
