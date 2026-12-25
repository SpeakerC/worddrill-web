package com.worddrill.app.data.db

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.worddrill.app.data.repo.BackupRepository
import com.worddrill.app.data.repo.ReviewRepository
import com.worddrill.app.data.repo.StatsRepository
import com.worddrill.app.data.repo.WordBookRepository
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.CsvFormat
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.parser.VocabEntry
import com.worddrill.app.domain.scheduler.ReviewRating
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WordDbCompatTest {

    @Test
    fun fullRepositoryAndBackupCompatibilityFlow() = runTest {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val db = WordDb(ctx)
        val dispatchers = AppDispatchers()
        val bookRepo = WordBookRepository(ctx, db, dispatchers)
        val reviewRepo = ReviewRepository(db, dispatchers)
        val statsRepo = StatsRepository(db, dispatchers)
        val backupRepo = BackupRepository(ctx, db, bookRepo, reviewRepo, dispatchers)

        val books = bookRepo.books()
        assertEquals(2, books.size)
        assertEquals(WordDb.BUILTIN_NAME, books[0].name)
        assertEquals(WordDb.CET4_NAME, books[1].name)
        assertTrue(books[0].wordCount > 3000)

        val words = bookRepo.words(books[0].id, limit = 5)
        val w1 = words[0]
        val w2 = words[1]

        reviewRepo.recordAnswer(w1.id, PracticeMode.EN_ZH, correct = false, elapsedMs = 2000L)
        assertEquals(1, reviewRepo.mistakeCount(books[0].id))
        reviewRepo.recordAnswer(w1.id, PracticeMode.EN_ZH, correct = true, elapsedMs = 1500L)
        assertEquals(1, reviewRepo.mistakeCount(books[0].id))
        reviewRepo.recordAnswer(w1.id, PracticeMode.EN_ZH, correct = true, elapsedMs = 1200L)
        assertEquals(0, reviewRepo.mistakeCount(books[0].id))

        reviewRepo.recordAnswer(w2.id, PracticeMode.EN_ZH, correct = false, elapsedMs = 3000L)
        reviewRepo.rateWord(w2.id, ReviewRating.FORGOT)
        bookRepo.setKnown(w2.id, true)
        assertEquals(0, reviewRepo.mistakeCount(books[0].id))

        val imp = bookRepo.importEntries(null, "测试自组", listOf(VocabEntry("hello", "int.", "你好")))
        assertEquals(1, imp.added)

        reviewRepo.recordAnswer(w1.id, PracticeMode.ZH_EN, correct = false, elapsedMs = 2000L)
        val csv = backupRepo.mistakesCsv(books[0].id, CsvFormat.REVIEW)
        assertTrue(csv.contains(w1.text))

        bookRepo.setNote(w1.id, "词根助记：test")
        val withNote = bookRepo.wordsByIds(longArrayOf(w1.id)).first()
        assertEquals("词根助记：test", withNote.note)

        val json = backupRepo.exportBackupJson()
        assertTrue(json.contains("worddrill-backup"))
        assertTrue(json.contains("词根助记：test"))
        val restored = backupRepo.replaceFromBackupJson(json)
        assertTrue(restored.contains("导入完成"))
        val restoredNote = bookRepo.wordsByIds(longArrayOf(w1.id)).first().note
        assertEquals("词根助记：test", restoredNote)

        val pack = reviewRepo.dailyPack(books[0].id, 20, 30, 10)
        assertEquals(20, pack.fresh.size)
        assertTrue(statsRepo.studySummary(7, 30, books[0].id).totalAnswered >= 4)
    }
}
