package com.worddrill.app.util

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.worddrill.app.BuildConfig
import com.worddrill.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

object TtsPack {

    const val ENGINE_PACKAGE = "com.worddrill.tts"
    const val ACTION_UNINSTALL_STATUS = "com.worddrill.app.action.TTS_PACK_UNINSTALL_STATUS"

    private const val PREFS = "tts_pack"
    private const val KEY_LAST_CHECK = "last_check"
    private const val CHECK_INTERVAL_MS = 2L * 60 * 60 * 1000

    data class Info(
        val versionCode: Int,
        val versionName: String,
        val url: String,
        val size: Long = 0L,
        val md5: String = "",
        val content: String = "",
    )

    enum class SheetMode {
        UNSUPPORTED,
        NO_MANIFEST,
        NOT_INSTALLED,
        INSTALLED,
        UPDATE,
    }

    fun isSupported(): Boolean = Build.SUPPORTED_ABIS.any { it == "arm64-v8a" }

    fun installedVersion(context: Context): Int = runCatching {
        val info = context.packageManager.getPackageInfo(ENGINE_PACKAGE, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode.toInt()
        } else {
            @Suppress("DEPRECATION")
            info.versionCode
        }
    }.getOrDefault(0)

    fun isInstalled(context: Context): Boolean = installedVersion(context) > 0

    internal fun modeFor(supported: Boolean, installed: Int, newest: Info?): SheetMode = when {
        !supported -> SheetMode.UNSUPPORTED
        installed > 0 && newest != null && newest.versionCode > installed -> SheetMode.UPDATE
        installed > 0 -> SheetMode.INSTALLED
        newest == null -> SheetMode.NO_MANIFEST
        else -> SheetMode.NOT_INSTALLED
    }

    fun mode(context: Context, newest: Info?): SheetMode =
        modeFor(isSupported(), installedVersion(context), newest)

    fun installedName(context: Context): String = runCatching {
        context.packageManager.getPackageInfo(ENGINE_PACKAGE, 0).versionName.orEmpty()
    }.getOrDefault("")

    fun label(context: Context, newest: Info?): String {
        if (!isSupported()) return context.getString(R.string.tts_pack_unsupported)
        val installed = installedVersion(context)
        return when {
            newest != null && newest.versionCode > installed -> context.getString(
                R.string.tts_pack_outdated,
                newest.versionName,
            )
            installed > 0 -> context.getString(R.string.tts_pack_installed, installedName(context))
            else -> context.getString(R.string.tts_pack_not_installed)
        }
    }

    suspend fun newest(context: Context, force: Boolean = false): Info? = withContext(Dispatchers.IO) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val last = prefs.getLong(KEY_LAST_CHECK, 0L)
        if (!force && System.currentTimeMillis() - last < CHECK_INTERVAL_MS) return@withContext null

        val urls = BuildConfig.TTS_ENGINE_MANIFEST
            .split(',', ';', '\n')
            .map { it.trim() }
            .filter { it.startsWith("http") }
        var best: Info? = null
        for (url in urls) {
            val info = runCatching { fetchOne(url) }.getOrNull() ?: continue
            if (best == null || info.versionCode > best.versionCode) best = info
        }
        if (best != null) prefs.edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply()
        best
    }

    private fun fetchOne(url: String): Info? {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8000
            readTimeout = 8000
            requestMethod = "GET"
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "WordDrill/${BuildConfig.VERSION_NAME}")
            setRequestProperty("Accept", "application/json")
        }
        return try {
            if (connection.responseCode != 200) return null
            val text = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            parse(text)
        } finally {
            connection.disconnect()
        }
    }

    internal fun parse(text: String): Info? = runCatching {
        val json = JSONObject(text)
        val code = json.optInt("versionCode", 0)
        val downloadUrl = json.optString("url", "")
        if (code <= 0 || downloadUrl.isBlank()) return null
        Info(
            versionCode = code,
            versionName = json.optString("versionName", code.toString()),
            url = downloadUrl,
            size = json.optLong("size", 0L),
            md5 = json.optString("md5", ""),
            content = json.optString("content", ""),
        )
    }.getOrNull()

    fun uninstall(activity: Activity): UninstallResult {
        val launched = runCatching {
            val status = PendingIntent.getBroadcast(
                activity,
                0,
                Intent(activity, TtsPackUninstallReceiver::class.java)
                    .setAction(ACTION_UNINSTALL_STATUS),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            activity.packageManager.packageInstaller.uninstall(ENGINE_PACKAGE, status.intentSender)
            true
        }.getOrDefault(false)
        if (launched) return UninstallResult.LAUNCHED

        for ((index, intent) in uninstallIntents().withIndex()) {
            if (runCatching { activity.startActivity(intent) }.isSuccess) {
                return if (index > 0) UninstallResult.OPENED_SETTINGS else UninstallResult.LAUNCHED
            }
        }
        return UninstallResult.FAILED
    }

    enum class UninstallResult { LAUNCHED, OPENED_SETTINGS, FAILED }

    internal fun uninstallIntents(): List<Intent> {
        val uri = Uri.parse("package:$ENGINE_PACKAGE")
        return listOf(
            Intent(Intent.ACTION_DELETE, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }

    fun apkDir(context: Context): File? {
        val base = context.getExternalFilesDir("apk") ?: File(context.filesDir, "apk")
        if (base.exists()) return base
        return if (base.mkdirs()) base else null
    }
}
