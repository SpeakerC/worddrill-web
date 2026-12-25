package com.worddrill.app.data.db

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import com.worddrill.app.domain.model.MistakeItem
import com.worddrill.app.domain.model.Word

internal object WordCursorMappers {

    const val WORD_COLUMNS =
        "w._id, w.book_id, w.ord, w.word, w.pos, w.meaning, w.starred, w.blocked, w.example, " +
            "w.phonetic_us, w.phonetic_uk, w.phrases, w.known, w.note"

    fun Cursor.column(name: String): Int = getColumnIndexOrThrow(name)

    fun Cursor.toWord(): Word = Word(
        id = getLong(column("_id")),
        bookId = getLong(column("book_id")),
        ord = getInt(column("ord")),
        text = getString(column("word")) ?: "",
        pos = getString(column("pos")) ?: "",
        meaning = getString(column("meaning")) ?: "",
        starred = getInt(column("starred")) == 1,
        blocked = getInt(column("blocked")) == 1,
        known = getInt(column("known")) == 1,
        example = getString(column("example")) ?: "",
        phoneticUs = getString(column("phonetic_us")) ?: "",
        phoneticUk = getString(column("phonetic_uk")) ?: "",
        phrases = getString(column("phrases")) ?: "",
        note = getColumnIndex("note").let { idx -> if (idx >= 0) getString(idx) ?: "" else "" },
    )

    fun Cursor.toWords(): List<Word> = buildList {
        while (moveToNext()) add(toWord())
    }

    fun Cursor.toMistake(): MistakeItem = MistakeItem(
        word = toWord(),
        wrongCount = getInt(column("wrong")),
        mode = getString(column("mode")) ?: "",
        lastAt = getLong(column("last_at")),
        streak = getInt(column("streak")),
        level = getInt(column("level")),
        dueAt = getLong(column("due_at")),
        lapses = getInt(column("lapses")),
    )

    fun visibleIndex(db: SQLiteDatabase, bookId: Long): Map<Long, Int> =
        db.rawQuery(
            "SELECT _id FROM words WHERE book_id = ? AND blocked = 0 ORDER BY ord ASC, _id ASC",
            arrayOf(bookId.toString()),
        ).use { c ->
            val map = HashMap<Long, Int>()
            var i = 1
            while (c.moveToNext()) {
                map[c.getLong(0)] = i
                i++
            }
            map
        }
}
