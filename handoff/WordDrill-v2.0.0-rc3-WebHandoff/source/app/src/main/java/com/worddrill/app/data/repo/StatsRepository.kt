package com.worddrill.app.data.repo

import com.worddrill.app.data.db.WordCursorMappers.WORD_COLUMNS
import com.worddrill.app.data.db.WordCursorMappers.toMistake
import com.worddrill.app.data.db.WordDb
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.DailyStat
import com.worddrill.app.domain.model.MasteryStats
import com.worddrill.app.domain.model.MistakeItem
import com.worddrill.app.domain.model.ModeStat
import com.worddrill.app.domain.model.StudySummary
import com.worddrill.app.domain.scheduler.ReviewScheduler
import com.worddrill.app.domain.stats.AchievementDef
import com.worddrill.app.domain.stats.AchievementSnapshot
import com.worddrill.app.domain.stats.Achievements
import com.worddrill.app.domain.stats.StreakCalc
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

class StatsRepository(
    private val dbHelper: WordDb,
    private val dispatchers: AppDispatchers,
) {

    suspend fun dailyStats(days: Int): List<DailyStat> = withContext(dispatchers.io) {
        dailyStatsSync(days)
    }

    private fun dailyStatsSync(days: Int): List<DailyStat> {
        if (days <= 0) return emptyList()
        val fmt = SimpleDateFormat(StreakCalc.DATE_FORMAT, Locale.US)
        val keys = ArrayList<String>(days)
        for (offset in days - 1 downTo 0) {
            val cal = Calendar.getInstance()
            cal.add(Calendar.DAY_OF_YEAR, -offset)
            keys.add(fmt.format(cal.time))
        }
        val map = HashMap<String, Pair<Int, Int>>()
        dbHelper.readableDatabase.rawQuery(
            "SELECT date, answered, correct FROM daily WHERE date >= ?",
            arrayOf(keys.first()),
        ).use { c ->
            while (c.moveToNext()) {
                map[c.getString(0)] = c.getInt(1) to c.getInt(2)
            }
        }
        return keys.map { key ->
            val value = map[key]
            DailyStat(key, value?.first ?: 0, value?.second ?: 0)
        }
    }

    suspend fun studySummary(days: Int, dailyGoal: Int, bookId: Long? = null): StudySummary =
        withContext(dispatchers.io) {
            val stats = dailyStatsSync(days)
            val db = dbHelper.readableDatabase
            val studied = db.rawQuery("SELECT date FROM daily WHERE answered > 0", null).use { c ->
                buildSet { while (c.moveToNext()) c.getString(0)?.let(::add) }
            }
            val todayAnswered = stats.lastOrNull()?.answered ?: 0
            val totals = db.rawQuery(
                "SELECT COALESCE(SUM(answered), 0), COALESCE(SUM(correct), 0) FROM daily",
                null,
            ).use { c ->
                if (c.moveToFirst()) c.getInt(0) to c.getInt(1) else 0 to 0
            }
            StudySummary(
                todayAnswered = todayAnswered,
                dailyGoal = dailyGoal,
                streak = StreakCalc.current(todayDate(), studied),
                totalAnswered = totals.first,
                totalCorrect = totals.second,
                dueReview = dueReviewCountSync(bookId = bookId),
                days = stats,
            )
        }

    suspend fun dueReviewCount(
        now: Long = System.currentTimeMillis(),
        bookId: Long? = null,
    ): Int = withContext(dispatchers.io) {
        dueReviewCountSync(now, bookId)
    }

    private fun dueReviewCountSync(
        now: Long = System.currentTimeMillis(),
        bookId: Long? = null,
    ): Int {
        val bookClause = if (bookId == null) "" else " AND w.book_id = ?"
        val args = if (bookId == null) arrayOf(now.toString()) else arrayOf(now.toString(), bookId.toString())
        return dbHelper.readableDatabase.rawQuery(
            """
            SELECT COUNT(*) FROM review r
            JOIN words w ON w._id = r.word_id
            WHERE r.due_at <= ? AND w.blocked = 0$bookClause
            """.trimIndent(),
            args,
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun masteryStats(bookId: Long? = null): MasteryStats = withContext(dispatchers.io) {
        val where = if (bookId == null) "w.blocked = 0" else "w.book_id = ? AND w.blocked = 0"
        val args = if (bookId == null) emptyArray() else arrayOf(bookId.toString())
        val sql = """
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN w.known = 0 AND COALESCE(r.level, 0) = 0 THEN 1 ELSE 0 END) AS fresh,
                   SUM(CASE WHEN w.known = 0 AND r.level BETWEEN 1 AND 2 THEN 1 ELSE 0 END) AS learning,
                   SUM(CASE WHEN w.known = 0 AND r.level BETWEEN 3 AND 4 THEN 1 ELSE 0 END) AS familiar,
                   SUM(CASE WHEN w.known = 1 OR r.level >= 5 THEN 1 ELSE 0 END) AS mastered,
                   SUM(CASE WHEN p.word_id IS NULL AND w.known = 0 THEN 1 ELSE 0 END) AS untouched
            FROM words w
            LEFT JOIN review r ON r.word_id = w._id
            LEFT JOIN practice_log p ON p.word_id = w._id
            WHERE $where
        """.trimIndent()
        dbHelper.readableDatabase.rawQuery(sql, args).use { c ->
            if (!c.moveToFirst()) {
                MasteryStats(0, 0, 0)
            } else {
                MasteryStats(
                    total = c.getInt(0),
                    fresh = c.getInt(1),
                    learning = c.getInt(2),
                    familiar = c.getInt(3),
                    mastered = c.getInt(4),
                    untouched = c.getInt(5),
                )
            }
        }
    }

    suspend fun reviewForecast(
        days: Int = 7,
        now: Long = System.currentTimeMillis(),
        bookId: Long? = null,
    ): List<Int> = withContext(dispatchers.io) {
        if (days <= 0) return@withContext emptyList()
        val counts = IntArray(days)
        val end = now + days * ReviewScheduler.DAY_MS
        val bookClause = if (bookId == null) "" else " AND w.book_id = ?"
        val args = if (bookId == null) arrayOf(end.toString()) else arrayOf(end.toString(), bookId.toString())
        dbHelper.readableDatabase.rawQuery(
            """
            SELECT r.due_at FROM review r JOIN words w ON w._id = r.word_id
            WHERE r.due_at <= ? AND w.blocked = 0$bookClause
            """.trimIndent(),
            args,
        ).use { c ->
            while (c.moveToNext()) {
                val delta = c.getLong(0) - now
                val index = if (delta <= 0L) {
                    0
                } else {
                    ((delta + ReviewScheduler.DAY_MS - 1) / ReviewScheduler.DAY_MS).toInt()
                }
                if (index in 0 until days) counts[index]++
            }
        }
        counts.toList()
    }

    suspend fun modeStats(days: Int = 30): List<ModeStat> = withContext(dispatchers.io) {
        val since = System.currentTimeMillis() - days * ReviewScheduler.DAY_MS
        dbHelper.readableDatabase.rawQuery(
            "SELECT mode, COUNT(*), SUM(correct) FROM practice_event WHERE at >= ? GROUP BY mode",
            arrayOf(since.toString()),
        ).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(ModeStat(mode = c.getString(0) ?: "", total = c.getInt(1), correct = c.getInt(2)))
                }
            }
        }
    }

    suspend fun averageElapsedMs(days: Int = 30): Int = withContext(dispatchers.io) {
        val since = System.currentTimeMillis() - days * ReviewScheduler.DAY_MS
        dbHelper.readableDatabase.rawQuery(
            "SELECT AVG(elapsed_ms) FROM practice_event WHERE at >= ? AND elapsed_ms > 0",
            arrayOf(since.toString()),
        ).use { c -> if (c.moveToFirst()) c.getDouble(0).toInt() else 0 }
    }

    suspend fun topWrongWords(bookId: Long? = null, limit: Int = 8): List<MistakeItem> =
        withContext(dispatchers.io) {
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
            sql.append(" ORDER BY m.wrong DESC, m.last_at DESC LIMIT $limit")
            dbHelper.readableDatabase.rawQuery(sql.toString(), args.toTypedArray()).use { c ->
                buildList { while (c.moveToNext()) add(c.toMistake()) }
            }
        }

    suspend fun heatmap(days: Int = 365): List<DailyStat> = dailyStats(days)

    suspend fun achievementSnapshot(): AchievementSnapshot = withContext(dispatchers.io) {
        achievementSnapshotSync()
    }

    private fun achievementSnapshotSync(): AchievementSnapshot {
        val db = dbHelper.readableDatabase
        val practiced = db.rawQuery("SELECT COUNT(*) FROM practice_log", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }
        val mastered = db.rawQuery("SELECT COUNT(*) FROM review WHERE level >= 5", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }
        val fast = db.rawQuery(
            "SELECT COUNT(*) FROM practice_event WHERE correct = 1 AND elapsed_ms BETWEEN 1 AND $FAST_MS",
            null,
        ).use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }
        val studied = db.rawQuery("SELECT date FROM daily WHERE answered > 0", null).use { c ->
            buildSet { while (c.moveToNext()) c.getString(0)?.let(::add) }
        }
        return AchievementSnapshot(
            practicedWords = practiced,
            streak = StreakCalc.current(todayDate(), studied),
            masteredWords = mastered,
            fastCorrect = fast,
        )
    }

    suspend fun checkAchievements(): List<AchievementDef> = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        val snapshot = achievementSnapshotSync()
        val reached = Achievements.reached(snapshot)
        val known = db.rawQuery("SELECT key FROM achievements", null).use { c ->
            buildSet { while (c.moveToNext()) c.getString(0)?.let(::add) }
        }
        val fresh = reached.filter { it.key !in known }
        if (fresh.isEmpty()) return@withContext emptyList()
        val now = System.currentTimeMillis()
        db.beginTransaction()
        try {
            fresh.forEach {
                db.execSQL(
                    "INSERT OR IGNORE INTO achievements(key, unlocked_at) VALUES(?, ?)",
                    arrayOf<Any>(it.key, now),
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        fresh
    }

    suspend fun achievementState(): List<Pair<AchievementDef, Long>> = withContext(dispatchers.io) {
        val unlocked = dbHelper.readableDatabase.rawQuery(
            "SELECT key, unlocked_at FROM achievements",
            null,
        ).use { c ->
            buildMap { while (c.moveToNext()) put(c.getString(0), c.getLong(1)) }
        }
        Achievements.ALL.map { it to (unlocked[it.key] ?: 0L) }
    }

    private fun todayDate(): String =
        SimpleDateFormat(StreakCalc.DATE_FORMAT, Locale.US).format(Date())

    companion object {
        private const val FAST_MS = 3000L
    }
}
