package com.worddrill.app.data.db

import android.content.ContentValues
import android.content.Context
import android.database.DatabaseErrorHandler
import android.database.DefaultDatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * SQLite 存储：与 1.x 系列完全同构（库名 worddrill.db、VERSION = 10），
 * 保证 1.x 用户覆盖安装 2.0 时全部词库、错题、星标、复习排期与打卡记录无缝继承。
 */
class WordDb(context: Context) : SQLiteOpenHelper(
    context,
    NAME,
    null,
    VERSION,
    DatabaseErrorHandler { db ->
        runCatching {
            val path = db.path ?: return@runCatching
            val file = File(path)
            if (file.exists()) {
                val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
                file.copyTo(File(file.parentFile, "${file.name}.corrupt-$stamp"), overwrite = true)
            }
        }
        DefaultDatabaseErrorHandler().onCorruption(db)
    },
) {

    private val appContext = context.applicationContext

    override fun onConfigure(db: SQLiteDatabase) {
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE books(
                _id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                builtin INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE words(
                _id INTEGER PRIMARY KEY AUTOINCREMENT,
                book_id INTEGER NOT NULL REFERENCES books(_id) ON DELETE CASCADE,
                ord INTEGER NOT NULL,
                word TEXT NOT NULL,
                pos TEXT NOT NULL DEFAULT '',
                meaning TEXT NOT NULL,
                starred INTEGER NOT NULL DEFAULT 0,
                blocked INTEGER NOT NULL DEFAULT 0,
                known INTEGER NOT NULL DEFAULT 0,
                example TEXT NOT NULL DEFAULT '',
                phonetic_us TEXT NOT NULL DEFAULT '',
                phonetic_uk TEXT NOT NULL DEFAULT '',
                phrases TEXT NOT NULL DEFAULT '',
                note TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_words_book ON words(book_id, ord)")
        db.execSQL("CREATE INDEX idx_words_star ON words(starred)")
        db.execSQL("CREATE INDEX idx_words_book_known ON words(book_id, known)")
        db.execSQL(
            """
            CREATE TABLE mistakes(
                word_id INTEGER PRIMARY KEY REFERENCES words(_id) ON DELETE CASCADE,
                mode TEXT NOT NULL,
                wrong INTEGER NOT NULL DEFAULT 1,
                last_at INTEGER NOT NULL,
                streak INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE practice_log(
                word_id INTEGER PRIMARY KEY REFERENCES words(_id) ON DELETE CASCADE,
                times INTEGER NOT NULL DEFAULT 1,
                last_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE daily(
                date TEXT PRIMARY KEY,
                answered INTEGER NOT NULL DEFAULT 0,
                correct INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE review(
                word_id INTEGER PRIMARY KEY REFERENCES words(_id) ON DELETE CASCADE,
                level INTEGER NOT NULL DEFAULT 0,
                due_at INTEGER NOT NULL,
                last_at INTEGER NOT NULL,
                lapses INTEGER NOT NULL DEFAULT 0,
                ease REAL NOT NULL DEFAULT 2.5
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_review_due ON review(due_at)")
        db.execSQL(
            """
            CREATE TABLE practice_event(
                _id INTEGER PRIMARY KEY AUTOINCREMENT,
                word_id INTEGER NOT NULL,
                mode TEXT NOT NULL,
                correct INTEGER NOT NULL DEFAULT 0,
                elapsed_ms INTEGER NOT NULL DEFAULT 0,
                at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_event_at ON practice_event(at)")
        db.execSQL(
            """
            CREATE TABLE achievements(
                key TEXT PRIMARY KEY,
                unlocked_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        seedBuiltin(db)
        WordlistMigration.markCurrent(appContext)
    }

    override fun onOpen(db: SQLiteDatabase) {
        super.onOpen(db)
        WordlistMigration.maybeMigrate(appContext, db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion in 1 until 8) {
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN phonetic_us TEXT NOT NULL DEFAULT ''") }
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN phonetic_uk TEXT NOT NULL DEFAULT ''") }
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN phrases TEXT NOT NULL DEFAULT ''") }
        }
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE words ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0")
        }
        if (oldVersion < 3) {
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN example TEXT NOT NULL DEFAULT ''") }
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS daily(
                    date TEXT PRIMARY KEY,
                    answered INTEGER NOT NULL DEFAULT 0,
                    correct INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent(),
            )
        }
        if (oldVersion < 4) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS review(
                    word_id INTEGER PRIMARY KEY REFERENCES words(_id) ON DELETE CASCADE,
                    level INTEGER NOT NULL DEFAULT 0,
                    due_at INTEGER NOT NULL,
                    last_at INTEGER NOT NULL,
                    lapses INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent(),
            )
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_review_due ON review(due_at)")
            db.execSQL(
                """
                INSERT OR IGNORE INTO review(word_id, level, due_at, last_at, lapses)
                SELECT p.word_id, 0, p.last_at, p.last_at, 0 FROM practice_log p
                """.trimIndent(),
            )
        }
        if (oldVersion < 6) {
            runCatching { db.execSQL("ALTER TABLE mistakes ADD COLUMN streak INTEGER NOT NULL DEFAULT 0") }
        }
        if (oldVersion < 7) {
            runCatching { seedBookIfAbsent(db, CET4_NAME, ASSET_CET4) }
        }
        if (oldVersion < 8) {
            runCatching { backfillFromAssets(db) }
        }
        if (oldVersion < 9) {
            runCatching { db.execSQL("ALTER TABLE review ADD COLUMN ease REAL NOT NULL DEFAULT 2.5") }
            runCatching {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS practice_event(
                        _id INTEGER PRIMARY KEY AUTOINCREMENT,
                        word_id INTEGER NOT NULL,
                        mode TEXT NOT NULL,
                        correct INTEGER NOT NULL DEFAULT 0,
                        elapsed_ms INTEGER NOT NULL DEFAULT 0,
                        at INTEGER NOT NULL
                    )
                    """.trimIndent(),
                )
            }
            runCatching { db.execSQL("CREATE INDEX IF NOT EXISTS idx_event_at ON practice_event(at)") }
            runCatching {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS achievements(
                        key TEXT PRIMARY KEY,
                        unlocked_at INTEGER NOT NULL
                    )
                    """.trimIndent(),
                )
            }
        }
        if (oldVersion < 10) {
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN known INTEGER NOT NULL DEFAULT 0") }
            runCatching { db.execSQL("CREATE INDEX IF NOT EXISTS idx_words_book_known ON words(book_id, known)") }
        }
        if (oldVersion < 11) {
            runCatching { db.execSQL("ALTER TABLE words ADD COLUMN note TEXT NOT NULL DEFAULT ''") }
        }
    }

    private fun seedBuiltin(db: SQLiteDatabase) {
        seedBook(db, BUILTIN_NAME, ASSET_3500)
        seedBook(db, CET4_NAME, ASSET_CET4)
    }

    private fun seedBook(db: SQLiteDatabase, name: String, asset: String) {
        val now = System.currentTimeMillis()
        val bookId = db.insertOrThrow(
            "books",
            null,
            ContentValues().apply {
                put("name", name)
                put("builtin", 1)
                put("created_at", now)
            },
        )
        val json = appContext.assets.open(asset).bufferedReader(Charsets.UTF_8).use { it.readText() }
        val arr = JSONArray(json)
        db.beginTransaction()
        try {
            val stmt = db.compileStatement(
                """
                INSERT INTO words(book_id, ord, word, pos, meaning, starred, example,
                                  phonetic_us, phonetic_uk, phrases, created_at)
                VALUES(?,?,?,?,?,0,?,?,?,?,?)
                """.trimIndent(),
            )
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                stmt.clearBindings()
                stmt.bindLong(1, bookId)
                stmt.bindLong(2, (i + 1).toLong())
                stmt.bindString(3, o.getString("w"))
                stmt.bindString(4, o.optString("pos", ""))
                stmt.bindString(5, o.getString("m"))
                stmt.bindString(6, o.optString("ex", ""))
                stmt.bindString(7, o.optString("us", ""))
                stmt.bindString(8, o.optString("uk", ""))
                stmt.bindString(9, o.optString("ph", ""))
                stmt.bindLong(10, now)
                stmt.executeInsert()
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun backfillFromAssets(db: SQLiteDatabase) {
        val data = HashMap<String, JSONObject>()
        for (asset in listOf(ASSET_3500, ASSET_CET4)) {
            val json = appContext.assets.open(asset).bufferedReader(Charsets.UTF_8).use { it.readText() }
            val arr = JSONArray(json)
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                data[o.getString("w").lowercase()] = o
            }
        }
        if (data.isEmpty()) return

        val rows = ArrayList<Pair<Long, String>>()
        db.rawQuery("SELECT _id, word FROM words", null).use { c ->
            while (c.moveToNext()) rows.add(c.getLong(0) to (c.getString(1) ?: "").lowercase())
        }

        val stmt = db.compileStatement(
            """
            UPDATE words SET phonetic_us = ?, phonetic_uk = ?, phrases = ?,
                             example = CASE WHEN example = '' THEN ? ELSE example END
            WHERE _id = ?
            """.trimIndent(),
        )
        db.beginTransaction()
        try {
            for ((id, word) in rows) {
                val o = data[word] ?: continue
                stmt.clearBindings()
                stmt.bindString(1, o.optString("us", ""))
                stmt.bindString(2, o.optString("uk", ""))
                stmt.bindString(3, o.optString("ph", ""))
                stmt.bindString(4, o.optString("ex", ""))
                stmt.bindLong(5, id)
                stmt.executeUpdateDelete()
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun seedBookIfAbsent(db: SQLiteDatabase, name: String, asset: String) {
        val exists = db.rawQuery(
            "SELECT COUNT(*) FROM books WHERE name = ? AND builtin = 1",
            arrayOf(name),
        ).use { if (it.moveToFirst()) it.getInt(0) > 0 else false }
        if (!exists) seedBook(db, name, asset)
    }

    companion object {
        const val NAME = "worddrill.db"
        const val VERSION = 11
        const val BUILTIN_NAME = "高中 3500 词"
        const val CET4_NAME = "大学英语四级"
        private const val ASSET_3500 = "words3500.json"
        private const val ASSET_CET4 = "words_cet4.json"
    }
}
