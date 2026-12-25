package com.worddrill.app.data.repo

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDoneException
import android.database.sqlite.SQLiteStatement
import com.worddrill.app.data.db.WordCursorMappers.WORD_COLUMNS
import com.worddrill.app.data.db.WordCursorMappers.toWord
import com.worddrill.app.data.db.WordCursorMappers.toWords
import com.worddrill.app.data.db.WordCursorMappers.visibleIndex
import com.worddrill.app.data.db.WordDb
import com.worddrill.app.data.db.WordlistMigration
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.Book
import com.worddrill.app.domain.model.CustomQuizFilter
import com.worddrill.app.domain.model.ImportResult
import com.worddrill.app.domain.model.MistakeSort
import com.worddrill.app.domain.model.QuizSourceScope
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.model.WordFilter
import com.worddrill.app.domain.parser.VocabEntry
import com.worddrill.app.domain.quiz.Confuse
import com.worddrill.app.domain.scheduler.ReviewScheduler
import com.worddrill.app.domain.text.Pos
import kotlinx.coroutines.withContext

class WordBookRepository(
    context: Context,
    private val dbHelper: WordDb,
    private val dispatchers: AppDispatchers,
) {
    private val appContext = context.applicationContext

    suspend fun redeployBuiltinBooks(): String = withContext(dispatchers.dbWrite) {
        WordlistMigration.redeploy(appContext, dbHelper.writableDatabase)
    }

    fun wordlistVersion(): Int = WordlistMigration.storedVersion(appContext)

    suspend fun books(): List<Book> = withContext(dispatchers.io) {
        booksSync()
    }

    internal fun booksSync(): List<Book> {
        val sql = """
            SELECT b._id, b.name, b.builtin, COUNT(w._id) AS cnt
            FROM books b LEFT JOIN words w ON w.book_id = b._id AND w.blocked = 0
            GROUP BY b._id
            ORDER BY b.builtin DESC, b._id ASC
        """.trimIndent()
        return dbHelper.readableDatabase.rawQuery(sql, null).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(Book(c.getLong(0), c.getString(1) ?: "", c.getInt(2) == 1, c.getInt(3)))
                }
            }
        }
    }

    suspend fun book(bookId: Long): Book? = books().firstOrNull { it.id == bookId }

    suspend fun addBook(name: String): Long = withContext(dispatchers.dbWrite) {
        val cv = ContentValues().apply {
            put("name", name.trim())
            put("builtin", 0)
            put("created_at", System.currentTimeMillis())
        }
        dbHelper.writableDatabase.insertOrThrow("books", null, cv)
    }

    suspend fun deleteBook(bookId: Long) = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        val builtin = db.rawQuery("SELECT builtin FROM books WHERE _id = ?", arrayOf(bookId.toString())).use {
            it.moveToFirst() && it.getInt(0) == 1
        }
        if (!builtin) {
            db.delete("books", "_id = ?", arrayOf(bookId.toString()))
        }
    }

    suspend fun wordCount(bookId: Long): Int = withContext(dispatchers.io) {
        dbHelper.readableDatabase.rawQuery(
            "SELECT COUNT(*) FROM words WHERE book_id = ? AND blocked = 0",
            arrayOf(bookId.toString()),
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun freshCount(bookId: Long): Int = withContext(dispatchers.io) {
        dbHelper.readableDatabase.rawQuery(
            """
            SELECT COUNT(*) FROM words w
            WHERE w.book_id = ? AND w.blocked = 0 AND w.known = 0
              AND NOT EXISTS(SELECT 1 FROM practice_log p WHERE p.word_id = w._id)
            """.trimIndent(),
            arrayOf(bookId.toString()),
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun blockedCount(bookId: Long): Int = withContext(dispatchers.io) {
        dbHelper.readableDatabase.rawQuery(
            "SELECT COUNT(*) FROM words WHERE book_id = ? AND blocked = 1",
            arrayOf(bookId.toString()),
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    }

    suspend fun practicedWordIds(): Set<Long> = withContext(dispatchers.io) {
        practicedIdsSync()
    }

    private fun practicedIdsSync(): Set<Long> =
        dbHelper.readableDatabase.rawQuery("SELECT word_id FROM practice_log", null).use { c ->
            buildSet { while (c.moveToNext()) add(c.getLong(0)) }
        }

    suspend fun words(
        bookId: Long,
        filter: WordFilter = WordFilter.ALL,
        query: String = "",
        limit: Int = 5000,
        mistakeSort: MistakeSort = MistakeSort.RECENT,
    ): List<Word> = withContext(dispatchers.io) {
        val db = dbHelper.readableDatabase
        val args = mutableListOf(bookId.toString())
        val sb = StringBuilder("SELECT $WORD_COLUMNS FROM words w")
        when (filter) {
            WordFilter.MISTAKES -> sb.append(" JOIN mistakes m ON m.word_id = w._id")
            WordFilter.LEARNED -> sb.append(" LEFT JOIN practice_log p ON p.word_id = w._id")
            else -> Unit
        }
        if (filter == WordFilter.MISTAKES || filter == WordFilter.LEARNED) {
            sb.append(" LEFT JOIN review r ON r.word_id = w._id")
        }
        sb.append(" WHERE w.book_id = ?")
        sb.append(if (filter == WordFilter.BLOCKED) " AND w.blocked = 1" else " AND w.blocked = 0")
        if (filter == WordFilter.LEARNED) sb.append(" AND (p.word_id IS NOT NULL OR w.known = 1)")
        if (filter == WordFilter.STARRED) sb.append(" AND w.starred = 1")
        if (query.isNotBlank()) {
            sb.append(" AND (w.word LIKE ? OR w.meaning LIKE ?)")
            val like = "%${query.trim()}%"
            args.add(like)
            args.add(like)
        }
        sb.append(
            when (filter) {
                WordFilter.MISTAKES -> when (mistakeSort) {
                    MistakeSort.RECENT -> " ORDER BY m.last_at DESC"
                    MistakeSort.WRONG -> " ORDER BY m.wrong DESC, m.last_at DESC"
                    MistakeSort.DUE -> " ORDER BY COALESCE(r.due_at, 0) ASC"
                    MistakeSort.ALPHABET -> " ORDER BY w.word COLLATE NOCASE ASC"
                }

                WordFilter.LEARNED -> " ORDER BY COALESCE(p.last_at, 0) DESC"
                else -> " ORDER BY w.ord ASC"
            },
        )
        sb.append(" LIMIT $limit")
        val rows = db.rawQuery(sb.toString(), args.toTypedArray()).use { it.toWords() }
        if (filter == WordFilter.BLOCKED) return@withContext rows
        val index = visibleIndex(db, bookId)
        rows.map { row ->
            val ord = index[row.id] ?: row.ord
            if (ord == row.ord) row else row.copy(ord = ord)
        }
    }

    suspend fun wordsByIds(ids: LongArray): List<Word> = withContext(dispatchers.io) {
        if (ids.isEmpty()) return@withContext emptyList()
        val placeholders = ids.joinToString(",") { "?" }
        val sql = "SELECT $WORD_COLUMNS FROM words w WHERE w.blocked = 0 AND w._id IN ($placeholders)"
        val byId = dbHelper.readableDatabase.rawQuery(sql, ids.map { it.toString() }.toTypedArray()).use { c ->
            c.toWords().associateBy { it.id }
        }
        ids.toList().mapNotNull { byId[it] }
    }

    suspend fun allWords(limit: Int = 12000): List<Word> = withContext(dispatchers.io) {
        val sql = "SELECT $WORD_COLUMNS FROM words w WHERE w.blocked = 0 LIMIT $limit"
        dbHelper.readableDatabase.rawQuery(sql, null).use { it.toWords() }
    }

    suspend fun wordsOfBooks(bookIds: Set<Long>, limit: Int = 12000): List<Word> = withContext(dispatchers.io) {
        if (bookIds.isEmpty()) return@withContext emptyList()
        val placeholders = bookIds.joinToString(",") { "?" }
        val sql = "SELECT $WORD_COLUMNS FROM words w WHERE w.blocked = 0 AND w.book_id IN ($placeholders) LIMIT $limit"
        dbHelper.readableDatabase.rawQuery(sql, bookIds.map { it.toString() }.toTypedArray()).use { it.toWords() }
    }

    suspend fun searchWords(query: String, bookId: Long? = null, limit: Int = 200): List<Word> =
        withContext(dispatchers.io) {
            val q = query.trim()
            val db = dbHelper.readableDatabase
            if (q.isEmpty()) {
                if (bookId == null) return@withContext emptyList()
                val rows = db.rawQuery(
                    "SELECT $WORD_COLUMNS FROM words w WHERE w.book_id = ? AND w.blocked = 0 ORDER BY w.ord ASC LIMIT ?",
                    arrayOf(bookId.toString(), limit.toString()),
                ).use { it.toWords() }
                val index = visibleIndex(db, bookId)
                return@withContext rows.map { r ->
                    val ord = index[r.id] ?: r.ord
                    if (ord == r.ord) r else r.copy(ord = ord)
                }
            }
            val like = "%$q%"
            val prefix = "$q%"
            val bookClause = if (bookId != null) " AND w.book_id = ?" else ""
            val args = buildList {
                if (bookId != null) add(bookId.toString())
                add(like)
                add(like)
                add(q)
                add(prefix)
            }.toTypedArray()
            val sql = """
                SELECT $WORD_COLUMNS
                FROM words w
                WHERE w.blocked = 0$bookClause AND (w.word LIKE ? OR w.meaning LIKE ?)
                ORDER BY CASE
                            WHEN lower(w.word) = lower(?) THEN 0
                            WHEN lower(w.word) LIKE lower(?) THEN 1
                            ELSE 2
                         END,
                         length(w.word) ASC, w.word COLLATE NOCASE ASC
                LIMIT $limit
            """.trimIndent()
            db.rawQuery(sql, args).use { it.toWords() }
        }

    suspend fun confusableWords(wordId: Long, limit: Int = 3): List<Word> = withContext(dispatchers.io) {
        val target = wordsByIds(longArrayOf(wordId)).firstOrNull() ?: return@withContext emptyList()
        if (target.text.trim().length < 3) return@withContext emptyList()
        Confuse.findConfusables(target, words(target.bookId, limit = 5000), limit)
    }

    suspend fun pickWords(
        bookId: Long,
        startOrd: Int,
        endOrd: Int,
        count: Int,
        allowRepeat: Boolean,
        filter: WordFilter = WordFilter.ALL,
        require: (Word) -> Boolean = { true },
    ): List<Word> = withContext(dispatchers.io) {
        if (count <= 0 || filter == WordFilter.BLOCKED) return@withContext emptyList()
        val db = dbHelper.readableDatabase
        val args = arrayOf(bookId.toString())
        val sb = StringBuilder("SELECT $WORD_COLUMNS FROM words w")
        when (filter) {
            WordFilter.MISTAKES -> sb.append(" JOIN mistakes m ON m.word_id = w._id")
            WordFilter.LEARNED -> sb.append(" JOIN practice_log p ON p.word_id = w._id")
            else -> Unit
        }
        sb.append(" WHERE w.book_id = ? AND w.blocked = 0 AND w.known = 0")
        if (filter == WordFilter.STARRED) sb.append(" AND w.starred = 1")
        val index = visibleIndex(db, bookId)
        val candidates = db.rawQuery(sb.toString(), args).use { it.toWords() }
            .map { row ->
                val ord = index[row.id] ?: row.ord
                if (ord == row.ord) row else row.copy(ord = ord)
            }
            .filter { it.ord in startOrd..endOrd }
            .filter(require)

        val pool = if (filter == WordFilter.ALL && !allowRepeat) {
            val practiced = practicedIdsSync()
            candidates.filter { it.id !in practiced }
        } else {
            candidates
        }
        pool.shuffled().take(count)
    }

    /** 根据多维组合条件实时筛选可用于快速组卷的单词 ID 列表（保留词序或随机打乱）。 */
    suspend fun filterQuizWordIds(
        filter: CustomQuizFilter,
        now: Long = System.currentTimeMillis(),
    ): List<Long> = withContext(dispatchers.io) {
        val db = dbHelper.readableDatabase
        val args = mutableListOf(filter.bookId.toString())
        val sb = StringBuilder(
            """
            SELECT w._id, w.pos
            FROM words w
            LEFT JOIN review r ON r.word_id = w._id
            LEFT JOIN mistakes m ON m.word_id = w._id
            LEFT JOIN practice_log p ON p.word_id = w._id
            WHERE w.book_id = ? AND w.blocked = 0
            """.trimIndent(),
        )
        if (filter.excludeKnown) {
            sb.append(" AND w.known = 0")
        }
        when (filter.source) {
            QuizSourceScope.ALL -> Unit
            QuizSourceScope.UNLEARNED -> sb.append(" AND p.word_id IS NULL")
            QuizSourceScope.STARRED -> sb.append(" AND w.starred = 1")
            QuizSourceScope.MISTAKES_ALL -> sb.append(" AND m.word_id IS NOT NULL")
            QuizSourceScope.MISTAKES_7D -> {
                val cutoff = (now - 7L * ReviewScheduler.DAY_MS).toString()
                sb.append(
                    " AND ((m.word_id IS NOT NULL AND m.last_at >= ?) OR " +
                        "EXISTS (SELECT 1 FROM practice_event e WHERE e.word_id = w._id AND e.correct = 0 AND e.at >= ?))",
                )
                args.add(cutoff)
                args.add(cutoff)
            }
            QuizSourceScope.DIFFICULT -> sb.append(
                " AND (COALESCE(m.wrong, 0) >= 2 OR COALESCE(r.lapses, 0) >= 1 OR (r.word_id IS NOT NULL AND r.ease < 2.2))",
            )
            QuizSourceScope.WITH_NOTE -> sb.append(" AND trim(w.note) <> ''")
        }
        sb.append(" ORDER BY w.ord ASC")

        val matched = ArrayList<Long>(64)
        db.rawQuery(sb.toString(), args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                val id = c.getLong(0)
                val pos = c.getString(1) ?: ""
                if (filter.posFilter.isEmpty() || Pos.matchesFilter(pos, filter.posFilter)) {
                    matched.add(id)
                }
            }
        }
        if (filter.shuffleOrder) matched.shuffled() else matched
    }

    suspend fun setStar(wordId: Long, starred: Boolean) = withContext(dispatchers.dbWrite) {
        val cv = ContentValues().apply { put("starred", if (starred) 1 else 0) }
        dbHelper.writableDatabase.update("words", cv, "_id = ?", arrayOf(wordId.toString()))
    }

    suspend fun setExample(wordId: Long, en: String, zh: String) = withContext(dispatchers.dbWrite) {
        val value = if (en.isBlank()) "" else "$en${Word.EXAMPLE_SEP}$zh"
        dbHelper.writableDatabase.update(
            "words",
            ContentValues().apply { put("example", value) },
            "_id = ?",
            arrayOf(wordId.toString()),
        )
    }

    suspend fun setNote(wordId: Long, note: String) = withContext(dispatchers.dbWrite) {
        dbHelper.writableDatabase.update(
            "words",
            ContentValues().apply { put("note", note.trim()) },
            "_id = ?",
            arrayOf(wordId.toString()),
        )
    }

    suspend fun setBlocked(wordId: Long, blocked: Boolean) = withContext(dispatchers.dbWrite) {
        val cv = ContentValues().apply { put("blocked", if (blocked) 1 else 0) }
        dbHelper.writableDatabase.update("words", cv, "_id = ?", arrayOf(wordId.toString()))
    }

    suspend fun unblockAll(bookId: Long) = withContext(dispatchers.dbWrite) {
        dbHelper.writableDatabase.execSQL(
            "UPDATE words SET blocked = 0 WHERE book_id = ? AND blocked = 1",
            arrayOf<Any>(bookId),
        )
    }

    suspend fun setKnown(wordId: Long, known: Boolean) = withContext(dispatchers.dbWrite) {
        val db = dbHelper.writableDatabase
        db.beginTransaction()
        try {
            db.execSQL(
                "UPDATE words SET known = ? WHERE _id = ?",
                arrayOf<Any>(if (known) 1 else 0, wordId),
            )
            if (known) {
                db.delete("review", "word_id = ?", arrayOf(wordId.toString()))
                db.delete("mistakes", "word_id = ?", arrayOf(wordId.toString()))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    suspend fun importEntries(
        bookId: Long?,
        newBookName: String?,
        entries: List<VocabEntry>,
    ): ImportResult = withContext(dispatchers.dbWrite) {
        if (entries.isEmpty()) return@withContext ImportResult(bookId ?: -1L, 0, 0)
        val db = dbHelper.writableDatabase
        db.beginTransaction()
        try {
            val targetId = bookId ?: db.insertOrThrow(
                "books",
                null,
                ContentValues().apply {
                    put("name", (newBookName ?: "自组词汇库").trim().ifBlank { "自组词汇库" })
                    put("builtin", 0)
                    put("created_at", System.currentTimeMillis())
                },
            )
            var ord = db.rawQuery(
                "SELECT COALESCE(MAX(ord), 0) FROM words WHERE book_id = ?",
                arrayOf(targetId.toString()),
            ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
            var added = 0
            var skipped = 0
            val exists = db.compileStatement("SELECT 1 FROM words WHERE book_id = ? AND lower(word) = lower(?) LIMIT 1")
            val insert = db.compileStatement(
                """
                INSERT INTO words(book_id, ord, word, pos, meaning, starred, example,
                                  phonetic_us, phonetic_uk, phrases, created_at)
                VALUES(?,?,?,?,?,0,?,?,?,?,?)
                """.trimIndent(),
            )
            val enrichment = HashMap<String, Array<String>>()
            db.rawQuery(
                """
                SELECT lower(word), phonetic_us, phonetic_uk, phrases, example FROM words
                WHERE phonetic_us <> '' OR phonetic_uk <> '' OR example <> ''
                """.trimIndent(),
                null,
            ).use { c ->
                while (c.moveToNext()) {
                    val key = c.getString(0) ?: continue
                    if (enrichment.containsKey(key)) continue
                    enrichment[key] = arrayOf(
                        c.getString(1) ?: "",
                        c.getString(2) ?: "",
                        c.getString(3) ?: "",
                        c.getString(4) ?: "",
                    )
                }
            }
            val now = System.currentTimeMillis()
            for (entry in entries) {
                exists.clearBindings()
                exists.bindLong(1, targetId)
                exists.bindString(2, entry.word)
                val dup = exists.simpleQueryForLongOrNull() != null
                if (dup) {
                    skipped++
                    continue
                }
                val extra = enrichment[entry.word.trim().lowercase()]
                ord++
                insert.clearBindings()
                insert.bindLong(1, targetId)
                insert.bindLong(2, ord.toLong())
                insert.bindString(3, entry.word)
                insert.bindString(4, Pos.normalize(entry.pos))
                insert.bindString(5, entry.meaning)
                insert.bindString(6, extra?.get(3) ?: "")
                insert.bindString(7, extra?.get(0) ?: "")
                insert.bindString(8, extra?.get(1) ?: "")
                insert.bindString(9, extra?.get(2) ?: "")
                insert.bindLong(10, now)
                insert.executeInsert()
                added++
            }
            db.setTransactionSuccessful()
            ImportResult(targetId, added, skipped)
        } finally {
            db.endTransaction()
        }
    }

    private fun SQLiteStatement.simpleQueryForLongOrNull(): Long? = try {
        simpleQueryForLong()
    } catch (_: SQLiteDoneException) {
        null
    }
}
