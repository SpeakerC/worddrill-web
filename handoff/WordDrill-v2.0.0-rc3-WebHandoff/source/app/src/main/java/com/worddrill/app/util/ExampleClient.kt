package com.worddrill.app.util

import com.worddrill.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

object ExampleClient {

    private const val CONNECT_TIMEOUT = 15000
    private const val READ_TIMEOUT = 30000

    data class Example(val en: String, val zh: String)

    fun url(base: String): String {
        val trimmed = base.trim().trimEnd('/')
        return when {
            trimmed.endsWith("/smart-parse") -> trimmed.removeSuffix("/smart-parse") + "/example"
            trimmed.endsWith("/api") -> "$trimmed/example"
            else -> "$trimmed/example"
        }
    }

    suspend fun fetch(bases: List<String>, word: String, meaning: String): Example =
        withContext(Dispatchers.IO) {
            if (bases.isEmpty()) throw IllegalStateException("没有配置智能解析服务地址")
            var lastError: Exception? = null
            for (base in bases) {
                try {
                    return@withContext fetchOnce(url(base), word, meaning)
                } catch (error: Exception) {
                    lastError = error
                }
            }
            throw lastError ?: IllegalStateException("没有可用的服务地址")
        }

    private fun fetchOnce(target: String, word: String, meaning: String): Example {
        if (target.isBlank()) throw IllegalStateException("没有配置智能解析服务地址")
        val payload = JSONObject().put("word", word).put("meaning", meaning).toString()
        val conn = (URL(target).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT
            readTimeout = READ_TIMEOUT
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "WordDrill/${BuildConfig.VERSION_NAME}")
        }
        try {
            conn.outputStream.use { out ->
                out.write(payload.toByteArray(Charsets.UTF_8))
                out.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                val detail = runCatching { JSONObject(body).optString("error") }.getOrNull()
                throw IOException(if (!detail.isNullOrBlank()) detail else "服务返回 HTTP $code")
            }
            val json = runCatching { JSONObject(body) }
                .getOrElse { throw IllegalStateException("服务返回的不是合法 JSON") }
            if (!json.optBoolean("ok", true)) {
                throw IllegalStateException(json.optString("error").ifBlank { "生成失败" })
            }
            val en = json.optString("en").trim()
            val zh = json.optString("zh").trim()
            if (en.isEmpty()) throw IllegalStateException("未生成可用例句")
            return Example(en, zh)
        } finally {
            runCatching { conn.disconnect() }
        }
    }
}
