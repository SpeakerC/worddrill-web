package com.worddrill.app.util

import android.content.Context
import android.os.Build
import com.worddrill.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

object Updater {

    private const val PREFS = "updater"
    private const val KEY_LAST_CHECK = "last_check"
    private const val KEY_SKIP_VERSION = "skip_version"
    private const val SIX_HOURS = 6L * 60 * 60 * 1000

    data class UpdateInfo(
        val versionCode: Int,
        val versionName: String,
        val content: String,
        val url: String,
        val size: Long = 0L,
        val md5: String = "",
    )

    fun shouldAutoCheck(context: Context): Boolean {
        if (Build.FINGERPRINT.contains("robolectric", ignoreCase = true)) return false
        val prefs = prefs(context)
        val last = prefs.getLong(KEY_LAST_CHECK, 0L)
        if (System.currentTimeMillis() - last < SIX_HOURS) return false
        prefs.edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply()
        return true
    }

    fun isSkipped(context: Context, versionCode: Int): Boolean =
        prefs(context).getInt(KEY_SKIP_VERSION, 0) >= versionCode

    fun skipVersion(context: Context, versionCode: Int) {
        prefs(context).edit().putInt(KEY_SKIP_VERSION, versionCode).apply()
    }

    suspend fun check(context: Context): Result<UpdateInfo?> = withContext(Dispatchers.IO) {
        val urls = updateUrls()
        if (urls.isEmpty()) return@withContext Result.failure(IllegalStateException("未配置更新地址"))
        val current = appVersionCode(context)
        runCatching { fetch(urls, current) }
    }

    fun apkDir(context: Context): File? {
        val base = context.getExternalFilesDir("apk") ?: File(context.filesDir, "apk")
        if (base.exists()) return base
        return if (base.mkdirs()) base else null
    }

    internal fun updateUrls(): List<String> = BuildConfig.UPDATE_URL
        .split(',', ';', '\n')
        .map { it.trim() }
        .filter { it.startsWith("http") }

    internal fun fetch(
        urls: List<String>,
        currentVersion: Int,
        fetcher: (String) -> UpdateInfo? = { fetchOne(it) },
    ): UpdateInfo? {
        var best: UpdateInfo? = null
        var lastError: Throwable? = null
        for (url in urls) {
            val info = try {
                fetcher(url)
            } catch (error: Throwable) {
                lastError = error
                null
            } ?: continue
            if (info.versionCode > currentVersion) return info
            val known = best
            if (known == null || info.versionCode > known.versionCode) best = info
        }
        lastError?.let { throw it }
        return best
    }

    private fun fetchOne(url: String): UpdateInfo? {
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
            parseManifest(text)
        } finally {
            connection.disconnect()
        }
    }

    internal fun parseManifest(text: String): UpdateInfo? = runCatching {
        val json = JSONObject(text)
        val code = json.optInt("versionCode", 0)
        val downloadUrl = json.optString("url", "")
        if (code <= 0 || downloadUrl.isBlank()) return null
        UpdateInfo(
            versionCode = code,
            versionName = json.optString("versionName", code.toString()),
            content = content(json),
            url = downloadUrl,
            size = json.optLong("size", 0L),
            md5 = json.optString("md5", ""),
        )
    }.getOrNull()

    private fun content(json: JSONObject): String {
        val array = json.optJSONArray("content")
        if (array == null) return json.optString("content", "").replace("\\n", "\n")
        return (0 until array.length()).joinToString("\n") { array.optString(it, "") }
    }

    fun appVersionCode(context: Context): Int = runCatching {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode.toInt()
        } else {
            @Suppress("DEPRECATION")
            info.versionCode
        }
    }.getOrDefault(BuildConfig.VERSION_CODE)

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
