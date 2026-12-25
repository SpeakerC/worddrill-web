package com.worddrill.app.util

import android.content.Context
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.data.repo.BackupRepository
import com.worddrill.app.di.AppDispatchers
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class AutoBackup(
    context: Context,
    private val settingsStore: SettingsStore,
    private val backupRepository: BackupRepository,
    private val dispatchers: AppDispatchers,
) {
    private val app = context.applicationContext

    fun maybeRunAsync(scope: CoroutineScope) {
        scope.launch {
            runCatching { maybeRun() }
        }
    }

    suspend fun maybeRun() {
        val snap = settingsStore.snapshot()
        if (!snap.autoBackupEnabled || snap.backupIntervalHours <= 0) return
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val last = prefs.getLong(KEY_LAST, 0L)
        if (System.currentTimeMillis() - last < snap.backupIntervalHours * 60L * 60 * 1000) return
        snapshot(previousLast = last)
    }

    suspend fun snapshotNow(): Boolean {
        val last = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST, 0L)
        return snapshot(previousLast = last)
    }

    private suspend fun snapshot(previousLast: Long): Boolean {
        val ok = runCatching {
            val json = backupRepository.exportBackupJson()
            withContext(dispatchers.io) {
                val dir = File(app.filesDir, DIR).apply { mkdirs() }
                val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
                val target = File(dir, "$PREFIX$stamp.json")
                val tmp = File(dir, "$PREFIX$stamp.json.tmp")
                tmp.writeText(json)
                if (!tmp.renameTo(target)) {
                    runCatching { tmp.copyTo(target, overwrite = true) }
                    tmp.delete()
                }
                trim(dir, settingsStore.snapshot().backupKeepCount)
            }
        }.isSuccess
        if (ok) {
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val stamp = maxOf(previousLast, System.currentTimeMillis())
            prefs.edit().putLong(KEY_LAST, stamp).apply()
        }
        return ok
    }

    fun latest(): String? {
        for (file in snapshotFiles()) {
            val text = runCatching { file.readText() }.getOrNull() ?: continue
            if (isValidBackup(text)) return text
        }
        return null
    }

    fun latestTime(): Long = snapshotFiles().maxOfOrNull { it.lastModified() } ?: 0L

    fun count(): Int = snapshotFiles().size

    fun clearAll() {
        runCatching { File(app.filesDir, DIR).listFiles()?.forEach { it.delete() } }
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_LAST).apply()
    }

    private fun snapshotFiles(): List<File> {
        val dir = File(app.filesDir, DIR)
        return dir.listFiles { file -> file.name.startsWith(PREFIX) && file.name.endsWith(".json") }
            ?.sortedByDescending { it.lastModified() }
            ?: emptyList()
    }

    private fun isValidBackup(text: String): Boolean = runCatching {
        val root = JSONObject(text)
        root.optString("format") == FORMAT && root.optInt("version", 0) >= 1
    }.getOrDefault(false)

    private fun trim(dir: File, keep: Int) {
        val files = dir.listFiles { file -> file.name.startsWith(PREFIX) && file.name.endsWith(".json") }
            ?.sortedByDescending { it.lastModified() }
            ?: return
        files.drop(keep.coerceAtLeast(1)).forEach { it.delete() }
    }

    companion object {
        private const val DIR = "autobackup"
        private const val PREFIX = "backup-"
        private const val FORMAT = "worddrill-backup"
        private const val PREFS = "autobackup"
        private const val KEY_LAST = "last_at"
    }
}
