package com.worddrill.app.util

import com.worddrill.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

object SmartParser {

    private const val CONNECT_TIMEOUT = 15000
    private const val READ_TIMEOUT = 30000
    internal const val MAX_CHUNK_CHARS = 300
    private const val MAX_SPLIT_DEPTH = 3

    private val separatorRegex = Regex("^\\|[\\s:|-]+\\|$")

    data class Result(
        val markdown: String,
        val count: Int,
    )

    suspend fun request(
        urls: List<String>,
        text: String,
        onProgress: (done: Int, total: Int) -> Unit = { _, _ -> },
    ): Result = withContext(Dispatchers.IO) {
        if (urls.isEmpty()) throw IllegalStateException("没有配置智能解析服务地址")
        if (text.isBlank()) throw IllegalStateException("内容为空")

        val picker = HostPicker(urls)
        val chunks = splitChunks(text)
        val rows = mutableListOf<String>()
        var header = "| 英文 | 词性 | 汉语 |"
        var lastError: Exception? = null
        chunks.forEachIndexed { index, chunk ->
            onProgress(index + 1, chunks.size)
            val parts = runCatching { parseWithFallback(picker, chunk, 0) }
                .onFailure { lastError = it as? Exception }
                .getOrNull() ?: return@forEachIndexed
            parts.forEach {
                header = it.header
                rows += it.rows
            }
        }
        if (rows.isEmpty()) {
            throw IllegalStateException(lastError?.message ?: "服务未返回可用词条")
        }
        Result(joinTable(header, rows), rows.size)
    }

    private class HostPicker(private val urls: List<String>) {
        private var index = 0

        fun <T> withHost(block: (String) -> T): T {
            var lastError: Exception? = null
            for (offset in urls.indices) {
                val at = (index + offset) % urls.size
                try {
                    val value = block(urls[at])
                    index = at
                    return value
                } catch (error: Exception) {
                    lastError = error
                }
            }
            throw lastError ?: IllegalStateException("没有可用的服务地址")
        }
    }

    private fun parseWithFallback(picker: HostPicker, chunk: String, depth: Int): List<Part> {
        return try {
            listOf(picker.withHost { url -> requestOnce(url, chunk) })
        } catch (error: Exception) {
            val halves = splitInHalf(chunk)
            if (depth >= MAX_SPLIT_DEPTH || halves.size < 2) throw error
            halves.flatMap { parseWithFallback(picker, it, depth + 1) }
        }
    }

    internal fun splitInHalf(chunk: String): List<String> {
        val lines = chunk.lines().filter { it.isNotBlank() }
        if (lines.size < 2) return emptyList()
        val mid = lines.size / 2
        return listOf(
            lines.subList(0, mid).joinToString("\n"),
            lines.subList(mid, lines.size).joinToString("\n"),
        ).filter { it.isNotBlank() }
    }

    private data class Part(
        val header: String,
        val rows: List<String>,
    )

    private fun requestOnce(url: String, text: String): Part {
        val payload = JSONObject().put("text", text).toString()
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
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
            return parsePart(body)
        } finally {
            runCatching { conn.disconnect() }
        }
    }

    internal fun parseResponse(body: String): Result {
        val part = parsePart(body)
        if (part.rows.isEmpty()) throw IllegalStateException("服务未返回可用词条")
        return Result(joinTable(part.header, part.rows), part.rows.size)
    }

    private fun parsePart(body: String): Part {
        val json = runCatching { JSONObject(body) }
            .getOrElse { throw IllegalStateException("服务返回的不是合法 JSON") }
        val ok = json.optBoolean("ok", json.has("markdown"))
        if (!ok) {
            throw IllegalStateException(json.optString("error").ifBlank { "解析失败" })
        }
        return toPart(json.optString("markdown", ""))
    }

    internal fun sanitize(raw: String): String = with(toPart(raw)) { joinTable(header, rows) }

    private fun toPart(raw: String): Part {
        val lines = raw.replace("\r", "")
            .split("\n")
            .map { it.trim() }
            .filter { it.startsWith("|") && it.indexOf('|', 1) > 0 }

        val header = lines.firstOrNull(::isHeader) ?: "| 英文 | 词性 | 汉语 |"
        val rows = lines.filter { !separatorRegex.matches(it) && !isHeader(it) }
        return Part(header, rows)
    }

    private fun isHeader(line: String): Boolean =
        line.contains("英文") && (line.contains("汉语") || line.contains("中文"))

    private fun joinTable(header: String, rows: List<String>): String =
        buildList {
            add(header)
            add("| --- | --- | --- |")
            addAll(rows)
        }.joinToString("\n")

    internal fun splitChunks(text: String, limit: Int = MAX_CHUNK_CHARS): List<String> {
        val chunks = mutableListOf<String>()
        val current = StringBuilder()

        fun flush() {
            val piece = current.toString().trim()
            if (piece.isNotEmpty()) chunks.add(piece)
            current.setLength(0)
        }

        for (raw in text.split("\n")) {
            val line = raw.trimEnd()
            if (line.length > limit) {
                flush()
                line.chunked(limit).forEach { piece ->
                    val trimmed = piece.trim()
                    if (trimmed.isNotEmpty()) chunks.add(trimmed)
                }
                continue
            }
            if (current.isNotEmpty() && current.length + line.length + 1 > limit) flush()
            current.append(line).append('\n')
        }
        flush()
        return chunks.ifEmpty { listOf(text.trim()) }
    }
}
