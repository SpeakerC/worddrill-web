package com.worddrill.app.util

import com.worddrill.app.BuildConfig
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

class ApkDownloader(
    private val url: String,
    private val target: File,
) {

    @Volatile
    private var cancelled = false

    @Volatile
    private var connection: HttpURLConnection? = null

    fun cancel() {
        cancelled = true
        runCatching { connection?.disconnect() }
    }

    fun download(onProgress: (percent: Int, done: Long, total: Long) -> Unit): Long {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 30000
            instanceFollowRedirects = true
            requestMethod = "GET"
            setRequestProperty("User-Agent", "WordDrill/${BuildConfig.VERSION_NAME}")
            setRequestProperty("Accept", "application/octet-stream, */*")
        }
        connection = conn
        try {
            val code = conn.responseCode
            if (code != HttpURLConnection.HTTP_OK) throw IOException("服务器返回 $code")

            val total = conn.contentLengthLong
            val dir = target.parentFile
            if (dir != null && !dir.exists() && !dir.mkdirs()) throw IOException("无法创建下载目录")
            if (target.exists() && !target.delete()) throw IOException("无法清理旧文件")

            var done = 0L
            var lastPercent = -2
            var lastEmit = 0L
            conn.inputStream.use { input ->
                target.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelled) throw IOException("已取消下载")
                        val read = input.read(buffer)
                        if (read < 0) break
                        out.write(buffer, 0, read)
                        done += read
                        val percent = if (total > 0) ((done * 100) / total).toInt() else -1
                        val now = System.currentTimeMillis()
                        if (percent != lastPercent || now - lastEmit > 200) {
                            lastPercent = percent
                            lastEmit = now
                            onProgress(percent, done, total)
                        }
                    }
                    out.flush()
                }
            }
            if (cancelled) throw IOException("已取消下载")
            if (total > 0 && done != total) throw IOException("下载不完整（$done/$total 字节）")
            if (done <= 0L) throw IOException("下载内容为空")
            return done
        } finally {
            runCatching { conn.disconnect() }
            connection = null
        }
    }

    companion object {

        fun looksLikeApk(file: File): Boolean {
            if (!file.isFile || file.length() < 4) return false
            return runCatching {
                file.inputStream().use { input ->
                    val head = ByteArray(4)
                    if (input.read(head) != 4) return false
                    head[0] == 'P'.code.toByte() && head[1] == 'K'.code.toByte()
                }
            }.getOrDefault(false)
        }

        fun md5(file: File): String = runCatching {
            val digest = MessageDigest.getInstance("MD5")
            file.inputStream().use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    digest.update(buffer, 0, read)
                }
            }
            val bytes = digest.digest()
            val sb = StringBuilder(bytes.size * 2)
            for (b in bytes) sb.append(String.format(Locale.US, "%02x", b))
            sb.toString()
        }.getOrDefault("")

        fun formatSize(bytes: Long): String = when {
            bytes >= 1024L * 1024L * 1024L -> String.format(Locale.US, "%.1f GB", bytes / 1024.0 / 1024.0 / 1024.0)
            bytes >= 1024L * 1024L -> String.format(Locale.US, "%.1f MB", bytes / 1024.0 / 1024.0)
            bytes >= 1024L -> String.format(Locale.US, "%.0f KB", bytes / 1024.0)
            else -> "$bytes B"
        }
    }
}
