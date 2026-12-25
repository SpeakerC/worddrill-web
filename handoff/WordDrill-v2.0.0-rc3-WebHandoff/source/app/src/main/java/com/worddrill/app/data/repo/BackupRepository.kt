package com.worddrill.app.data.repo

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.worddrill.app.data.db.WordDb
import com.worddrill.app.data.db.WordRenames
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.CsvFormat
import com.worddrill.app.domain.model.MistakeSort
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.text.Pos
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class BackupRepository(
    context: Context,
    private val dbHelper: WordDb,
    private val bookRepo: WordBookRepository,
    private val reviewRepo: ReviewRepository,
    private val dispatchers: AppDispatchers,
) {
    private val appContext = context.applicationContext

    suspend fun exportBackupJson(): String = withContext(dispatchers.io) {
        val db = dbHelper.readableDatabase
        val root = JSONObject()
        root.put("format", BACKUP_FORMAT)
        root.put("version", 2)
        root.put("exportedAt", System.currentTimeMillis())

        val bookArray = JSONArray()
        for (book in bookRepo.booksSync().filter { !it.builtin }) {
            val entry = JSONObject()
            entry.put("name", book.name)
            val wordArray = JSONArray()
            db.rawQuery(
                "SELECT word, pos, meaning, starred, blocked, example, phonetic_us, phonetic_uk, phrases, known, note FROM words WHERE book_id = ? ORDER BY ord",
                arrayOf(book.id.toString()),
            ).use { c ->
                while (c.moveToNext()) {
                    wordArray.put(
                        JSONObject().apply {
                            put("w", c.getString(0))
                            put("pos", c.getString(1) ?: "")
                            put("m", c.getString(2) ?: "")
                            put("star", c.getInt(3) == 1)
                            put("block", c.getInt(4) == 1)
                            put("ex", c.getString(5) ?: "")
                            put("us", c.getString(6) ?: "")
                            put("uk", c.getString(7) ?: "")
                            put("ph", c.getString(8) ?: "")
                            put("known", c.getInt(9) == 1)
                            val note = c.getString(10) ?: ""
                            if (note.isNotEmpty()) put("note", note)
                        },
                    )
                }
            }
            entry.put("words", wordArray)
            bookArray.put(entry)
        }
        root.put("books", bookArray)

        val mistakes = JSONArray()
        db.rawQuery(
            "SELECT w.word, m.wrong, m.mode, m.last_at FROM mistakes m JOIN words w ON w._id = m.word_id",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                mistakes.put(
                    JSONObject().apply {
                        put("w", c.getString(0))
                        put("wrong", c.getInt(1))
                        put("mode", c.getString(2))
                        put("lastAt", c.getLong(3))
                    },
                )
            }
        }
        root.put("mistakes", mistakes)

        val starred = JSONArray()
        db.rawQuery("SELECT word FROM words WHERE starred = 1", null).use { c ->
            while (c.moveToNext()) starred.put(c.getString(0))
        }
        root.put("starred", starred)

        val known = JSONArray()
        db.rawQuery("SELECT word FROM words WHERE known = 1", null).use { c ->
            while (c.moveToNext()) known.put(c.getString(0))
        }
        root.put("known", known)

        val blocked = JSONArray()
        db.rawQuery("SELECT word FROM words WHERE blocked = 1", null).use { c ->
            while (c.moveToNext()) blocked.put(c.getString(0))
        }
        root.put("blocked", blocked)

        val daily = JSONArray()
        db.rawQuery("SELECT date, answered, correct FROM daily ORDER BY date", null).use { c ->
            while (c.moveToNext()) {
                daily.put(
                    JSONObject().apply {
                        put("d", c.getString(0))
                        put("a", c.getInt(1))
                        put("c", c.getInt(2))
                    },
                )
            }
        }
        root.put("daily", daily)

        val review = JSONArray()
        db.rawQuery(
            "SELECT w.word, r.level, r.due_at, r.last_at, r.lapses FROM review r JOIN words w ON w._id = r.word_id",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                review.put(
                    JSONObject().apply {
                        put("w", c.getString(0))
                        put("level", c.getInt(1))
                        put("dueAt", c.getLong(2))
                        put("lastAt", c.getLong(3))
                        put("lapses", c.getInt(4))
                    },
                )
            }
        }
        root.put("review", review)

        val practice = JSONArray()
        db.rawQuery(
            "SELECT w.word, p.times, p.last_at FROM practice_log p JOIN words w ON w._id = p.word_id",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                practice.put(
                    JSONObject().apply {
                        put("w", c.getString(0))
                        put("times", c.getInt(1))
                        put("lastAt", c.getLong(2))
                    },
                )
            }
        }
        root.put("practice", practice)

        val notes = JSONArray()
        db.rawQuery("SELECT word, note FROM words WHERE note <> ''", null).use { c ->
            while (c.moveToNext()) {
                notes.put(
                    JSONObject().apply {
                        put("w", c.getString(0))
                        put("note", c.getString(1) ?: "")
                    },
                )
            }
        }
        root.put("notes", notes)
        root.toString()
    }

    suspend fun importBackupJson(text: String): String = withContext(dispatchers.dbWrite) {
        importBackupJsonSync(dbHelper.writableDatabase, text)
    }

    suspend fun replaceFromBackupJson(text: String): String = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        db.beginTransaction()
        try {
            db.execSQL("DELETE FROM practice_event")
            db.execSQL("DELETE FROM practice_log")
            db.execSQL("DELETE FROM mistakes")
            db.execSQL("DELETE FROM review")
            db.execSQL("DELETE FROM daily")
            db.execSQL("UPDATE words SET starred = 0, blocked = 0, known = 0, note = ''")
            db.execSQL("DELETE FROM books WHERE builtin = 0")
            val summary = importBackupJsonSync(db, text)
            db.setTransactionSuccessful()
            summary
        } finally {
            db.endTransaction()
        }
    }

    private fun importBackupJsonSync(db: SQLiteDatabase, text: String): String {
        val root = JSONObject(text)
        require(root.optString("format") == BACKUP_FORMAT) { "不是 WordDrill 的备份文件" }

        var addedBooks = 0
        var addedWords = 0
        var mergedStars = 0
        var mergedMistakes = 0
        var mergedDays = 0
        var mergedReview = 0
        var mergedPractice = 0
        var mergedKnown = 0
        var mergedBlocked = 0

        db.beginTransaction()
        try {
            val existingBooks = bookRepo.booksSync().associateBy { it.name }
            val bookArray = root.optJSONArray("books") ?: JSONArray()
            for (i in 0 until bookArray.length()) {
                val bookJson = bookArray.getJSONObject(i)
                val name = bookJson.optString("name").ifBlank { "导入词库" }
                var bookId = existingBooks[name]?.id ?: -1L
                if (bookId < 0) {
                    bookId = db.insertOrThrow(
                        "books",
                        null,
                        ContentValues().apply {
                            put("name", name.trim())
                            put("builtin", 0)
                            put("created_at", System.currentTimeMillis())
                        },
                    )
                    addedBooks++
                }
                val words = bookJson.optJSONArray("words") ?: JSONArray()
                for (j in 0 until words.length()) {
                    val w = words.getJSONObject(j)
                    val wordText = w.optString("w").trim()
                    if (wordText.isEmpty()) continue
                    val existingId = db.rawQuery(
                        "SELECT _id FROM words WHERE book_id = ? AND lower(word) = lower(?) LIMIT 1",
                        arrayOf(bookId.toString(), wordText),
                    ).use { if (it.moveToFirst()) it.getLong(0) else -1L }
                    val wordId = if (existingId > 0) {
                        existingId
                    } else {
                        val nextOrd = db.rawQuery(
                            "SELECT COALESCE(MAX(ord), 0) + 1 FROM words WHERE book_id = ?",
                            arrayOf(bookId.toString()),
                        ).use { if (it.moveToFirst()) it.getInt(0) else 1 }
                        val cv = ContentValues().apply {
                            put("book_id", bookId)
                            put("ord", nextOrd)
                            put("word", wordText)
                            put("pos", Pos.normalize(w.optString("pos", "")))
                            put("meaning", w.optString("m", ""))
                            put("example", w.optString("ex", ""))
                            put("phonetic_us", w.optString("us", ""))
                            put("phonetic_uk", w.optString("uk", ""))
                            put("phrases", w.optString("ph", ""))
                            put("note", w.optString("note", ""))
                            put("starred", 0)
                            put("blocked", 0)
                            put("created_at", System.currentTimeMillis())
                        }
                        addedWords++
                        db.insertOrThrow("words", null, cv)
                    }
                    if (wordId > 0) {
                        if (w.optBoolean("star", false)) {
                            db.execSQL("UPDATE words SET starred = 1 WHERE _id = ? AND starred = 0", arrayOf<Any>(wordId))
                            mergedStars++
                        }
                        if (w.optBoolean("block", false)) {
                            db.execSQL("UPDATE words SET blocked = 1 WHERE _id = ?", arrayOf<Any>(wordId))
                        }
                        if (w.optBoolean("known", false)) {
                            db.execSQL("UPDATE words SET known = 1 WHERE _id = ?", arrayOf<Any>(wordId))
                            db.execSQL("DELETE FROM review WHERE word_id = ?", arrayOf<Any>(wordId))
                            db.execSQL("DELETE FROM mistakes WHERE word_id = ?", arrayOf<Any>(wordId))
                            mergedKnown++
                        }
                        val note = w.optString("note", "").trim()
                        if (note.isNotEmpty()) {
                            db.execSQL("UPDATE words SET note = ? WHERE _id = ? AND note = ''", arrayOf<Any>(note, wordId))
                        }
                    }
                }
            }

            val starred = root.optJSONArray("starred") ?: JSONArray()
            for (i in 0 until starred.length()) {
                val key = WordRenames.canonical(appContext, starred.optString(i))
                if (key.isEmpty()) continue
                db.execSQL(
                    "UPDATE words SET starred = 1 WHERE lower(word) = lower(?) AND starred = 0",
                    arrayOf<Any>(key),
                )
                mergedStars++
            }

            val mistakes = root.optJSONArray("mistakes") ?: JSONArray()
            for (i in 0 until mistakes.length()) {
                val m = mistakes.getJSONObject(i)
                val key = WordRenames.canonical(appContext, m.optString("w"))
                if (key.isEmpty()) continue
                val wrong = m.optInt("wrong", 1)
                val mode = m.optString("mode", PracticeMode.EN_ZH.name)
                val lastAt = m.optLong("lastAt", System.currentTimeMillis())
                val ids = findWordIds(db, key)
                for (id in ids) {
                    val current = db.rawQuery(
                        "SELECT wrong, last_at FROM mistakes WHERE word_id = ?",
                        arrayOf(id.toString()),
                    ).use { if (it.moveToFirst()) it.getInt(0) to it.getLong(1) else 0 to 0L }
                    db.execSQL(
                        "INSERT OR REPLACE INTO mistakes(word_id, mode, wrong, last_at) VALUES(?,?,?,?)",
                        arrayOf<Any>(id, mode, maxOf(current.first, wrong), maxOf(current.second, lastAt)),
                    )
                    mergedMistakes++
                }
            }

            val daily = root.optJSONArray("daily") ?: JSONArray()
            for (i in 0 until daily.length()) {
                val d = daily.getJSONObject(i)
                val date = d.optString("d")
                if (date.isBlank()) continue
                val answered = d.optInt("a", 0)
                val correct = d.optInt("c", 0)
                val current = db.rawQuery(
                    "SELECT answered, correct FROM daily WHERE date = ?",
                    arrayOf(date),
                ).use { if (it.moveToFirst()) it.getInt(0) to it.getInt(1) else 0 to 0 }
                db.execSQL(
                    "INSERT OR REPLACE INTO daily(date, answered, correct) VALUES(?,?,?)",
                    arrayOf<Any>(date, maxOf(current.first, answered), maxOf(current.second, correct)),
                )
                mergedDays++
            }

            val review = root.optJSONArray("review") ?: JSONArray()
            for (i in 0 until review.length()) {
                val r = review.getJSONObject(i)
                val key = WordRenames.canonical(appContext, r.optString("w"))
                if (key.isEmpty()) continue
                for (id in findWordIds(db, key)) {
                    val has = db.rawQuery("SELECT 1 FROM review WHERE word_id = ?", arrayOf(id.toString()))
                        .use { it.moveToFirst() }
                    if (has) continue
                    db.execSQL(
                        "INSERT INTO review(word_id, level, due_at, last_at, lapses) VALUES(?,?,?,?,?)",
                        arrayOf<Any>(
                            id,
                            r.optInt("level", 0),
                            r.optLong("dueAt", System.currentTimeMillis()),
                            r.optLong("lastAt", System.currentTimeMillis()),
                            r.optInt("lapses", 0),
                        ),
                    )
                    mergedReview++
                }
            }

            val practice = root.optJSONArray("practice") ?: JSONArray()
            for (i in 0 until practice.length()) {
                val p = practice.getJSONObject(i)
                val key = WordRenames.canonical(appContext, p.optString("w"))
                if (key.isEmpty()) continue
                val times = p.optInt("times", 0)
                val lastAt = p.optLong("lastAt", System.currentTimeMillis())
                for (id in findWordIds(db, key)) {
                    val current = db.rawQuery(
                        "SELECT times, last_at FROM practice_log WHERE word_id = ?",
                        arrayOf(id.toString()),
                    ).use { if (it.moveToFirst()) it.getInt(0) to it.getLong(1) else 0 to 0L }
                    db.execSQL(
                        "INSERT OR REPLACE INTO practice_log(word_id, times, last_at) VALUES(?,?,?)",
                        arrayOf<Any>(id, maxOf(current.first, times), maxOf(current.second, lastAt)),
                    )
                    mergedPractice++
                }
            }

            val knownWords = root.optJSONArray("known") ?: JSONArray()
            for (i in 0 until knownWords.length()) {
                val key = WordRenames.canonical(appContext, knownWords.optString(i))
                if (key.isEmpty()) continue
                db.execSQL("UPDATE words SET known = 1 WHERE lower(word) = lower(?)", arrayOf<Any>(key))
                db.execSQL(
                    "DELETE FROM review WHERE word_id IN (SELECT _id FROM words WHERE lower(word) = lower(?))",
                    arrayOf<Any>(key),
                )
                db.execSQL(
                    "DELETE FROM mistakes WHERE word_id IN (SELECT _id FROM words WHERE lower(word) = lower(?))",
                    arrayOf<Any>(key),
                )
                mergedKnown++
            }

            val blockedWords = root.optJSONArray("blocked") ?: JSONArray()
            for (i in 0 until blockedWords.length()) {
                val key = WordRenames.canonical(appContext, blockedWords.optString(i))
                if (key.isEmpty()) continue
                db.execSQL("UPDATE words SET blocked = 1 WHERE lower(word) = lower(?)", arrayOf<Any>(key))
                mergedBlocked++
            }

            val notesArray = root.optJSONArray("notes") ?: JSONArray()
            for (i in 0 until notesArray.length()) {
                val n = notesArray.optJSONObject(i) ?: continue
                val key = WordRenames.canonical(appContext, n.optString("w"))
                val noteText = n.optString("note", "").trim()
                if (key.isEmpty() || noteText.isEmpty()) continue
                db.execSQL(
                    "UPDATE words SET note = ? WHERE lower(word) = lower(?) AND note = ''",
                    arrayOf<Any>(noteText, key),
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }

        return "导入完成：新增词库 $addedBooks 个、单词 $addedWords 个；合并星标 $mergedStars 个、" +
            "错题 $mergedMistakes 条、打卡 $mergedDays 天、复习 $mergedReview 条、" +
            "练习记录 $mergedPractice 条、已掌握 $mergedKnown 个、已屏蔽 $mergedBlocked 个"
    }

    private fun findWordIds(db: SQLiteDatabase, word: String): List<Long> =
        db.rawQuery("SELECT _id FROM words WHERE lower(word) = lower(?)", arrayOf(word)).use { c ->
            buildList { while (c.moveToNext()) add(c.getLong(0)) }
        }

    suspend fun mistakesCsv(bookId: Long, format: CsvFormat): String = withContext(dispatchers.io) {
        val items = reviewRepo.mistakesSync(bookId, MistakeSort.RECENT)
        val out = StringBuilder()
        out.append('\uFEFF')
        fun cell(value: String): String {
            val text = value.replace("\r\n", " ").replace('\n', ' ').replace('\r', ' ')
            return if (text.contains(',') || text.contains('"')) {
                "\"" + text.replace("\"", "\"\"") + "\""
            } else {
                text
            }
        }

        fun line(vararg cells: String) {
            out.append(cells.joinToString(",") { cell(it) }).append("\r\n")
        }

        when (format) {
            CsvFormat.REVIEW -> {
                line("英文", "词性", "中文释义", "复习提示")
                for (item in items) {
                    val note = buildList {
                        if (item.wrongCount > 0) add("错 ${item.wrongCount} 次")
                        if (item.streak > 0) add("已连对 ${item.streak} 次")
                    }.joinToString("，")
                    line(item.word.text, item.word.pos, item.word.meaning, note)
                }
            }

            CsvFormat.PRACTICE_EN -> {
                line("英文")
                for (item in items) line(item.word.text)
            }

            CsvFormat.PRACTICE_ZH -> {
                line("中文释义")
                for (item in items) line(item.word.meaning)
            }
        }
        out.toString()
    }

    suspend fun storageBytes(): Long = withContext(dispatchers.io) {
        var total = runCatching { File(dbHelper.readableDatabase.path ?: "").length() }.getOrDefault(0L)
        total += runCatching {
            appContext.filesDir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
        }.getOrDefault(0L)
        total
    }

    companion object {
        const val BACKUP_FORMAT = "worddrill-backup"
    }
}
