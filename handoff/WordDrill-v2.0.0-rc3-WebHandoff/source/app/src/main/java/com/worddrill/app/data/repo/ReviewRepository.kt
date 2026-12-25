package com.worddrill.app.data.repo

import com.worddrill.app.data.db.WordCursorMappers.WORD_COLUMNS
import com.worddrill.app.data.db.WordCursorMappers.toMistake
import com.worddrill.app.data.db.WordCursorMappers.toWords
import com.worddrill.app.data.db.WordCursorMappers.visibleIndex
import com.worddrill.app.data.db.WordDb
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.DailyPack
import com.worddrill.app.domain.model.LearnedStats
import com.worddrill.app.domain.model.MistakeItem
import com.worddrill.app.domain.model.MistakeSort
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.model.WordProgress
import com.worddrill.app.domain.scheduler.ReviewRating
import com.worddrill.app.domain.scheduler.ReviewScheduler
import com.worddrill.app.domain.stats.StreakCalc
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ReviewRepository(
    private val dbHelper: WordDb,
    private val dispatchers: AppDispatchers,
) {

    data class ReviewRowSnapshot(
        val level: Int,
        val dueAt: Long,
        val lastAt: Long,
        val lapses: Int,
        val ease: Double,
    )

    data class MistakeRowSnapshot(
        val mode: String,
        val wrong: Int,
        val lastAt: Long,
        val streak: Int,
    )

    data class PracticeLogSnapshot(
        val times: Int,
        val lastAt: Long,
    )

    data class DailyRowSnapshot(
        val date: String,
        val answered: Int,
        val correct: Int,
    )

    /** 答题或标记掌握前的数据库快照，用于闪卡连续撤销时精确回滚 5 张表。 */
    data class WordProgressSnapshot(
        val wordId: Long,
        val wasKnown: Boolean,
        val review: ReviewRowSnapshot?,
        val mistake: MistakeRowSnapshot?,
        val practiceLog: PracticeLogSnapshot?,
        val daily: DailyRowSnapshot?,
        val dailyDate: String,
        val eventId: Long? = null,
    )

    suspend fun mistakes(bookId: Long? = null, sort: MistakeSort = MistakeSort.RECENT): List<MistakeItem> =
        withContext(dispatchers.io) {
            mistakesSync(bookId, sort)
        }

    internal fun mistakesSync(bookId: Long? = null, sort: MistakeSort = MistakeSort.RECENT): List<MistakeItem> {
        val db = dbHelper.readableDatabase
        val sql = StringBuilder(
            """
            SELECT $WORD_COLUMNS, m.wrong, m.mode, m.last_at, m.streak,
                   COALESCE(r.level, 0) AS level, COALESCE(r.due_at, 0) AS due_at,
                   COALESCE(r.lapses, 0) AS lapses
            FROM mistakes m
            JOIN words w ON w._id = m.word_id
            LEFT JOIN review r ON r.word_id = w._id
            WHERE w.blocked = 0
            """.trimIndent(),
        )
        val args = mutableListOf<String>()
        if (bookId != null) {
            sql.append(" AND w.book_id = ?")
            args.add(bookId.toString())
        }
        sql.append(
            when (sort) {
                MistakeSort.RECENT -> " ORDER BY m.last_at DESC"
                MistakeSort.WRONG -> " ORDER BY m.wrong DESC, m.last_at DESC"
                MistakeSort.DUE -> " ORDER BY COALESCE(r.due_at, 0) ASC"
                MistakeSort.ALPHABET -> " ORDER BY w.word COLLATE NOCASE ASC"
            },
        )
        val items = db.rawQuery(sql.toString(), args.toTypedArray()).use { c ->
            buildList { while (c.moveToNext()) add(c.toMistake()) }
        }
        if (bookId == null) return items
        val index = visibleIndex(db, bookId)
        return items.map { item ->
            val ord = index[item.word.id] ?: item.word.ord
            if (ord == item.word.ord) item else item.copy(word = item.word.copy(ord = ord))
        }
    }

    suspend fun mistakeCount(bookId: Long? = null): Int = withContext(dispatchers.io) {
        val bookClause = if (bookId == null) "" else " AND w.book_id = ?"
        val args = if (bookId == null) null else arrayOf(bookId.toString())
        dbHelper.readableDatabase.rawQuery(
            "SELECT COUNT(*) FROM mistakes m JOIN words w ON w._id = m.word_id WHERE w.blocked = 0$bookClause",
            args,
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun starredCount(bookId: Long? = null): Int = withContext(dispatchers.io) {
        val bookClause = if (bookId == null) "" else " AND book_id = ?"
        val args = if (bookId == null) null else arrayOf(bookId.toString())
        dbHelper.readableDatabase.rawQuery(
            "SELECT COUNT(*) FROM words WHERE starred = 1 AND blocked = 0$bookClause",
            args,
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun learnedStats(bookId: Long): LearnedStats = withContext(dispatchers.io) {
        val db = dbHelper.readableDatabase
        val total = db.rawQuery(
            "SELECT COUNT(*) FROM words WHERE book_id = ? AND blocked = 0",
            arrayOf(bookId.toString()),
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
        val sql = """
            SELECT COUNT(*),
                   SUM(CASE WHEN w.known = 0 AND COALESCE(r.level, 0) BETWEEN 1 AND 4 THEN 1 ELSE 0 END),
                   SUM(CASE WHEN w.known = 1 OR COALESCE(r.level, 0) >= 5 THEN 1 ELSE 0 END),
                   SUM(CASE WHEN w.known = 0 AND (COALESCE(m.wrong, 0) > 0 OR COALESCE(r.lapses, 0) >= 2)
                            THEN 1 ELSE 0 END)
            FROM words w
            LEFT JOIN practice_log p ON p.word_id = w._id
            LEFT JOIN review r ON r.word_id = w._id
            LEFT JOIN mistakes m ON m.word_id = w._id
            WHERE w.book_id = ? AND w.blocked = 0 AND (p.word_id IS NOT NULL OR w.known = 1)
        """.trimIndent()
        db.rawQuery(sql, arrayOf(bookId.toString())).use { c ->
            if (!c.moveToFirst()) {
                LearnedStats(0, total, 0, 0, 0)
            } else {
                LearnedStats(c.getInt(0), total, c.getInt(1), c.getInt(2), c.getInt(3))
            }
        }
    }

    suspend fun progressFor(wordIds: LongArray): Map<Long, WordProgress> = withContext(dispatchers.io) {
        if (wordIds.isEmpty()) return@withContext emptyMap()
        val placeholders = wordIds.joinToString(",") { "?" }
        val sql = """
            SELECT p.word_id, p.times, p.last_at,
                   COALESCE(r.level, 0), COALESCE(r.due_at, 0), COALESCE(r.lapses, 0),
                   COALESCE(m.wrong, 0), COALESCE(m.mode, ''), COALESCE(m.streak, 0)
            FROM practice_log p
            LEFT JOIN review r ON r.word_id = p.word_id
            LEFT JOIN mistakes m ON m.word_id = p.word_id
            WHERE p.word_id IN ($placeholders)
        """.trimIndent()
        val args = wordIds.map { it.toString() }.toTypedArray()
        dbHelper.readableDatabase.rawQuery(sql, args).use { c ->
            val map = HashMap<Long, WordProgress>(wordIds.size)
            while (c.moveToNext()) {
                map[c.getLong(0)] = WordProgress(
                    times = c.getInt(1),
                    lastAt = c.getLong(2),
                    level = c.getInt(3),
                    dueAt = c.getLong(4),
                    lapses = c.getInt(5),
                    wrong = c.getInt(6),
                    lastMode = c.getString(7) ?: "",
                    streak = c.getInt(8),
                )
            }
            map
        }
    }

    suspend fun dueReviewWords(
        limit: Int = 100,
        now: Long = System.currentTimeMillis(),
        bookId: Long? = null,
    ): List<Word> = withContext(dispatchers.io) {
        val bookClause = if (bookId == null) "" else " AND w.book_id = ?"
        val args = if (bookId == null) arrayOf(now.toString()) else arrayOf(now.toString(), bookId.toString())
        val sql = """
            SELECT $WORD_COLUMNS
            FROM review r JOIN words w ON w._id = r.word_id
            WHERE r.due_at <= ? AND w.blocked = 0$bookClause
            ORDER BY r.level ASC, r.due_at ASC
            LIMIT $limit
        """.trimIndent()
        dbHelper.readableDatabase.rawQuery(sql, args).use { it.toWords() }
    }

    suspend fun allReviewWords(limit: Int = 200, bookId: Long? = null): List<Word> = withContext(dispatchers.io) {
        val bookClause = if (bookId == null) "" else " AND w.book_id = ?"
        val args = if (bookId == null) emptyArray() else arrayOf(bookId.toString())
        val sql = """
            SELECT $WORD_COLUMNS FROM review r JOIN words w ON w._id = r.word_id
            WHERE w.blocked = 0 AND w.known = 0$bookClause
            ORDER BY r.due_at ASC, r.level ASC
            LIMIT $limit
        """.trimIndent()
        dbHelper.readableDatabase.rawQuery(sql, args).use { it.toWords() }
    }

    suspend fun dailyPack(
        bookId: Long,
        newLimit: Int,
        reviewLimit: Int,
        mistakeLimit: Int,
        now: Long = System.currentTimeMillis(),
    ): DailyPack = withContext(dispatchers.io) {
        val db = dbHelper.readableDatabase
        val due = if (reviewLimit <= 0) {
            emptyList()
        } else {
            db.rawQuery(
                """
                SELECT w._id FROM words w JOIN review r ON r.word_id = w._id
                WHERE w.book_id = ? AND w.blocked = 0 AND w.known = 0 AND r.due_at <= ?
                ORDER BY r.due_at ASC LIMIT ?
                """.trimIndent(),
                arrayOf(bookId.toString(), now.toString(), reviewLimit.toString()),
            ).use { c -> buildList { while (c.moveToNext()) add(c.getLong(0)) } }
        }

        val picked = due.toMutableSet()
        val mistakes = if (mistakeLimit <= 0) {
            emptyList()
        } else {
            val rows = db.rawQuery(
                """
                SELECT w._id FROM mistakes m JOIN words w ON w._id = m.word_id
                WHERE w.book_id = ? AND w.blocked = 0 AND w.known = 0
                ORDER BY m.wrong DESC, m.last_at DESC
                """.trimIndent(),
                arrayOf(bookId.toString()),
            ).use { c -> buildList { while (c.moveToNext()) add(c.getLong(0)) } }
            rows.filter { it !in picked }.take(mistakeLimit)
        }
        picked += mistakes

        val fresh = if (newLimit <= 0) {
            emptyList()
        } else {
            val rows = db.rawQuery(
                """
                SELECT w._id FROM words w
                WHERE w.book_id = ? AND w.blocked = 0 AND w.known = 0
                  AND NOT EXISTS(SELECT 1 FROM practice_log p WHERE p.word_id = w._id)
                ORDER BY w.ord ASC
                """.trimIndent(),
                arrayOf(bookId.toString()),
            ).use { c -> buildList { while (c.moveToNext()) add(c.getLong(0)) } }
            rows.filter { it !in picked }.take(newLimit)
        }

        DailyPack(due = due, mistakes = mistakes, fresh = fresh)
    }

    suspend fun recordAnswer(
        wordId: Long,
        mode: PracticeMode,
        correct: Boolean,
        elapsedMs: Long = 0L,
        markDirectMastered: Boolean = false,
    ): WordProgressSnapshot? = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        val now = System.currentTimeMillis()
        val day = SimpleDateFormat(StreakCalc.DATE_FORMAT, Locale.US).format(Date(now))

        // 词组辨析 / 熟词僻义未命中当前词库单词时（合成负 ID），仅记录今日答题量
        if (wordId <= 0L) {
            db.beginTransaction()
            try {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO daily(date, answered, correct)
                    VALUES(?, COALESCE((SELECT answered FROM daily WHERE date = ?), 0) + 1,
                              COALESCE((SELECT correct FROM daily WHERE date = ?), 0) + ?)
                    """.trimIndent(),
                    arrayOf<Any>(day, day, day, if (correct) 1 else 0),
                )
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
            return@withContext null
        }

        val known = db.rawQuery("SELECT known FROM words WHERE _id = ?", arrayOf(wordId.toString()))
            .use { if (it.moveToFirst()) it.getInt(0) == 1 else false }

        db.beginTransaction()
        try {
            val baseSnapshot = captureSnapshotSync(db, wordId, day, known)
            val directMaster = correct && markDirectMastered

            if (directMaster) {
                db.execSQL("UPDATE words SET known = 1 WHERE _id = ?", arrayOf<Any>(wordId))
                db.delete("review", "word_id = ?", arrayOf(wordId.toString()))
                db.delete("mistakes", "word_id = ?", arrayOf(wordId.toString()))
            } else if (!known) {
                if (correct) {
                    db.execSQL(
                        "UPDATE mistakes SET streak = streak + 1 WHERE word_id = ?",
                        arrayOf<Any>(wordId),
                    )
                    db.execSQL(
                        "DELETE FROM mistakes WHERE word_id = ? AND streak >= $MISTAKE_STREAK_TO_CLEAR",
                        arrayOf<Any>(wordId),
                    )
                } else {
                    db.execSQL(
                        """
                        INSERT OR REPLACE INTO mistakes(word_id, mode, wrong, last_at, streak)
                        VALUES(?, ?, COALESCE((SELECT wrong FROM mistakes WHERE word_id = ?), 0) + 1, ?, 0)
                        """.trimIndent(),
                        arrayOf<Any>(wordId, mode.name, wordId, now),
                    )
                }
            }
            db.execSQL(
                """
                INSERT OR REPLACE INTO practice_log(word_id, times, last_at)
                VALUES(?, COALESCE((SELECT times FROM practice_log WHERE word_id = ?), 0) + 1, ?)
                """.trimIndent(),
                arrayOf<Any>(wordId, wordId, now),
            )
            db.execSQL(
                """
                INSERT OR REPLACE INTO daily(date, answered, correct)
                VALUES(?, COALESCE((SELECT answered FROM daily WHERE date = ?), 0) + 1,
                          COALESCE((SELECT correct FROM daily WHERE date = ?), 0) + ?)
                """.trimIndent(),
                arrayOf<Any>(day, day, day, if (correct) 1 else 0),
            )
            if (!known && !directMaster) {
                val (currentLevel, currentLapses, currentEase) = db.rawQuery(
                    "SELECT level, lapses, ease FROM review WHERE word_id = ?",
                    arrayOf(wordId.toString()),
                ).use { c ->
                    if (c.moveToFirst()) {
                        Triple(c.getInt(0), c.getInt(1), c.getDouble(2))
                    } else {
                        Triple(0, 0, ReviewScheduler.DEFAULT_EASE)
                    }
                }
                val rating = if (correct) ReviewRating.KNOW else ReviewRating.FORGOT
                val nextLevel = ReviewScheduler.nextLevel(currentLevel, rating)
                val ease = ReviewScheduler.nextEase(currentEase, rating)
                val dueAt = ReviewScheduler.nextDueAt(currentLevel, rating, now, currentEase)
                val lapses = if (correct) currentLapses else currentLapses + 1
                db.execSQL(
                    "INSERT OR REPLACE INTO review(word_id, level, due_at, last_at, lapses, ease) VALUES(?,?,?,?,?,?)",
                    arrayOf<Any>(wordId, nextLevel, dueAt, now, lapses, ease),
                )
            }
            db.execSQL(
                "INSERT INTO practice_event(word_id, mode, correct, elapsed_ms, at) VALUES(?,?,?,?,?)",
                arrayOf<Any>(wordId, mode.name, if (correct) 1 else 0, elapsedMs, now),
            )
            val eventId = db.rawQuery("SELECT last_insert_rowid()", null)
                .use { if (it.moveToFirst()) it.getLong(0) else null }
            db.execSQL(
                "DELETE FROM practice_event WHERE at < ?",
                arrayOf<Any>(now - EVENT_KEEP_MS),
            )
            db.setTransactionSuccessful()
            baseSnapshot.copy(eventId = eventId)
        } finally {
            db.endTransaction()
        }
    }

    /** 标记已掌握并保存操作前快照，供闪卡「撤销」无损还原。 */
    suspend fun setKnownWithSnapshot(wordId: Long, known: Boolean): WordProgressSnapshot? =
        withContext(dispatchers.dbWrite) {
            if (wordId <= 0L) return@withContext null
            val db = dbHelper.writableDatabase
            val now = System.currentTimeMillis()
            val day = SimpleDateFormat(StreakCalc.DATE_FORMAT, Locale.US).format(Date(now))
            val wasKnown = db.rawQuery("SELECT known FROM words WHERE _id = ?", arrayOf(wordId.toString()))
                .use { if (it.moveToFirst()) it.getInt(0) == 1 else false }
            db.beginTransaction()
            try {
                val snapshot = captureSnapshotSync(db, wordId, day, wasKnown)
                db.execSQL("UPDATE words SET known = ? WHERE _id = ?", arrayOf<Any>(if (known) 1 else 0, wordId))
                if (known) {
                    db.delete("review", "word_id = ?", arrayOf(wordId.toString()))
                    db.delete("mistakes", "word_id = ?", arrayOf(wordId.toString()))
                }
                db.setTransactionSuccessful()
                snapshot
            } finally {
                db.endTransaction()
            }
        }

    /** 在单个事务内将单词进度、错题、复习排期、练习记录与当日统计精确回滚至快照状态。 */
    suspend fun restoreSnapshot(snapshot: WordProgressSnapshot) = withContext(dispatchers.dbWrite) {
        if (snapshot.wordId <= 0L) return@withContext
        val db = dbHelper.writableDatabase
        val idArg = arrayOf(snapshot.wordId.toString())
        db.beginTransaction()
        try {
            db.execSQL(
                "UPDATE words SET known = ? WHERE _id = ?",
                arrayOf<Any>(if (snapshot.wasKnown) 1 else 0, snapshot.wordId),
            )
            if (snapshot.review != null) {
                val r = snapshot.review
                db.execSQL(
                    "INSERT OR REPLACE INTO review(word_id, level, due_at, last_at, lapses, ease) VALUES(?,?,?,?,?,?)",
                    arrayOf<Any>(snapshot.wordId, r.level, r.dueAt, r.lastAt, r.lapses, r.ease),
                )
            } else {
                db.delete("review", "word_id = ?", idArg)
            }
            if (snapshot.mistake != null) {
                val m = snapshot.mistake
                db.execSQL(
                    "INSERT OR REPLACE INTO mistakes(word_id, mode, wrong, last_at, streak) VALUES(?,?,?,?,?)",
                    arrayOf<Any>(snapshot.wordId, m.mode, m.wrong, m.lastAt, m.streak),
                )
            } else {
                db.delete("mistakes", "word_id = ?", idArg)
            }
            if (snapshot.practiceLog != null) {
                val pl = snapshot.practiceLog
                db.execSQL(
                    "INSERT OR REPLACE INTO practice_log(word_id, times, last_at) VALUES(?,?,?)",
                    arrayOf<Any>(snapshot.wordId, pl.times, pl.lastAt),
                )
            } else {
                db.delete("practice_log", "word_id = ?", idArg)
            }
            if (snapshot.daily != null) {
                val d = snapshot.daily
                db.execSQL(
                    "INSERT OR REPLACE INTO daily(date, answered, correct) VALUES(?,?,?)",
                    arrayOf<Any>(d.date, d.answered, d.correct),
                )
            } else {
                db.delete("daily", "date = ?", arrayOf(snapshot.dailyDate))
            }
            snapshot.eventId?.let { eid ->
                db.delete("practice_event", "_id = ?", arrayOf(eid.toString()))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun captureSnapshotSync(
        db: android.database.sqlite.SQLiteDatabase,
        wordId: Long,
        day: String,
        wasKnown: Boolean,
    ): WordProgressSnapshot {
        val idArg = arrayOf(wordId.toString())
        val review = db.rawQuery(
            "SELECT level, due_at, last_at, lapses, ease FROM review WHERE word_id = ?",
            idArg,
        ).use { c ->
            if (c.moveToFirst()) {
                ReviewRowSnapshot(c.getInt(0), c.getLong(1), c.getLong(2), c.getInt(3), c.getDouble(4))
            } else null
        }
        val mistake = db.rawQuery(
            "SELECT mode, wrong, last_at, streak FROM mistakes WHERE word_id = ?",
            idArg,
        ).use { c ->
            if (c.moveToFirst()) {
                MistakeRowSnapshot(c.getString(0), c.getInt(1), c.getLong(2), c.getInt(3))
            } else null
        }
        val practiceLog = db.rawQuery(
            "SELECT times, last_at FROM practice_log WHERE word_id = ?",
            idArg,
        ).use { c ->
            if (c.moveToFirst()) {
                PracticeLogSnapshot(c.getInt(0), c.getLong(1))
            } else null
        }
        val daily = db.rawQuery(
            "SELECT date, answered, correct FROM daily WHERE date = ?",
            arrayOf(day),
        ).use { c ->
            if (c.moveToFirst()) {
                DailyRowSnapshot(c.getString(0), c.getInt(1), c.getInt(2))
            } else null
        }
        return WordProgressSnapshot(
            wordId = wordId,
            wasKnown = wasKnown,
            review = review,
            mistake = mistake,
            practiceLog = practiceLog,
            daily = daily,
            dailyDate = day,
        )
    }

    suspend fun rateWord(wordId: Long, rating: ReviewRating) = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        val known = db.rawQuery("SELECT known FROM words WHERE _id = ?", arrayOf(wordId.toString()))
            .use { if (it.moveToFirst()) it.getInt(0) == 1 else false }
        if (known) return@withContext
        val now = System.currentTimeMillis()
        db.beginTransaction()
        try {
            val (currentLevel, currentLapses, currentEase) = db.rawQuery(
                "SELECT level, lapses, ease FROM review WHERE word_id = ?",
                arrayOf(wordId.toString()),
            ).use { c ->
                if (c.moveToFirst()) {
                    Triple(c.getInt(0), c.getInt(1), c.getDouble(2))
                } else {
                    Triple(0, 0, ReviewScheduler.DEFAULT_EASE)
                }
            }
            val nextLevel = ReviewScheduler.nextLevel(currentLevel, rating)
            val ease = ReviewScheduler.nextEase(currentEase, rating)
            val dueAt = ReviewScheduler.nextDueAt(currentLevel, rating, now, currentEase)
            val lapses = if (rating == ReviewRating.FORGOT) currentLapses + 1 else currentLapses
            db.execSQL(
                "INSERT OR REPLACE INTO review(word_id, level, due_at, last_at, lapses, ease) VALUES(?,?,?,?,?,?)",
                arrayOf<Any>(wordId, nextLevel, dueAt, now, lapses, ease),
            )
            if (ReviewScheduler.addsToMistakes(rating)) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO mistakes(word_id, mode, wrong, last_at, streak)
                    VALUES(?, ?, COALESCE((SELECT wrong FROM mistakes WHERE word_id = ?), 0) + 1, ?, 0)
                    """.trimIndent(),
                    arrayOf<Any>(wordId, RATING_MODE, wordId, now),
                )
            } else if (rating == ReviewRating.KNOW) {
                db.execSQL(
                    "UPDATE mistakes SET streak = streak + 1 WHERE word_id = ?",
                    arrayOf<Any>(wordId),
                )
                db.execSQL(
                    "DELETE FROM mistakes WHERE word_id = ? AND streak >= $MISTAKE_STREAK_TO_CLEAR",
                    arrayOf<Any>(wordId),
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    suspend fun removeMistake(wordId: Long) = withContext(dispatchers.dbWrite) {
        dbHelper.writableDatabase.delete("mistakes", "word_id = ?", arrayOf(wordId.toString()))
    }

    suspend fun clearMistakes(bookId: Long? = null) = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        if (bookId == null) {
            db.delete("mistakes", null, null)
        } else {
            db.execSQL(
                "DELETE FROM mistakes WHERE word_id IN (SELECT _id FROM words WHERE book_id = ?)",
                arrayOf<Any>(bookId),
            )
        }
    }

    suspend fun clearPracticeLog() = withContext(dispatchers.dbWrite) {
        dbHelper.writableDatabase.delete("practice_log", null, null)
    }

    companion object {
        const val MISTAKE_STREAK_TO_CLEAR = 2
        private const val RATING_MODE = "SELF_RATING"
        private const val EVENT_KEEP_MS = 90L * ReviewScheduler.DAY_MS
    }
}
