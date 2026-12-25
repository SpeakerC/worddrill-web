package com.worddrill.app.data.db

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.worddrill.app.data.prefs.SettingsStore
import com.worddrill.app.data.repo.ReviewRepository
import com.worddrill.app.data.repo.StatsRepository
import com.worddrill.app.data.repo.WordBookRepository
import com.worddrill.app.di.AppDispatchers
import com.worddrill.app.domain.model.KnownBehavior
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.quiz.PracticeQueue
import com.worddrill.app.domain.quiz.QuizItem
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FlashcardUndoAndKnownBehaviorTest {

    @Test
    fun settingsStorePersistsKnownBehaviorModes() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val store = SettingsStore(ctx)
        assertEquals(KnownBehavior.ENTER_REVIEW, store.snapshot().knownBehavior)

        store.setKnownBehavior(KnownBehavior.FLASHCARD_DIRECT_MASTER)
        assertEquals(KnownBehavior.FLASHCARD_DIRECT_MASTER, store.snapshot().knownBehavior)

        store.setKnownBehavior(KnownBehavior.ALL_DIRECT_MASTER)
        assertEquals(KnownBehavior.ALL_DIRECT_MASTER, store.snapshot().knownBehavior)
    }

    @Test
    fun directMasterAndFullFiveTableSnapshotUndo() = runTest {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val db = WordDb(ctx)
        val dispatchers = AppDispatchers()
        val bookRepo = WordBookRepository(ctx, db, dispatchers)
        val reviewRepo = ReviewRepository(db, dispatchers)
        val statsRepo = StatsRepository(db, dispatchers)

        val book = bookRepo.books().first()
        val words = bookRepo.words(book.id, limit = 4)
        val wReview = words[0]
        val wDirect = words[1]
        val wForgot = words[2]
        val wSkip = words[3]

        // 1) Normal right-swipe enters review (level 1), undo restores all tables cleanly
        val snap1 = reviewRepo.recordAnswer(wReview.id, PracticeMode.FLASHCARD, correct = true, markDirectMastered = false)
        assertNotNull(snap1)
        assertEquals(1, statsRepo.masteryStats(book.id).learning)
        assertEquals(1, statsRepo.studySummary(7, 30, book.id).todayAnswered)

        reviewRepo.restoreSnapshot(snap1!!)
        assertEquals(0, statsRepo.masteryStats(book.id).learning)
        assertEquals(0, statsRepo.studySummary(7, 30, book.id).todayAnswered)

        // 2) Direct master marks known=1, clears review/mistakes, still increments daily; undo restores original state
        reviewRepo.recordAnswer(wDirect.id, PracticeMode.FLASHCARD, correct = false)
        assertEquals(1, reviewRepo.mistakeCount(book.id))

        val snap2 = reviewRepo.recordAnswer(wDirect.id, PracticeMode.FLASHCARD, correct = true, markDirectMastered = true)
        assertNotNull(snap2)
        assertTrue(bookRepo.wordsByIds(longArrayOf(wDirect.id)).first().known)
        assertEquals(0, reviewRepo.mistakeCount(book.id))
        assertEquals(2, statsRepo.studySummary(7, 30, book.id).todayAnswered)

        reviewRepo.restoreSnapshot(snap2!!)
        assertFalse(bookRepo.wordsByIds(longArrayOf(wDirect.id)).first().known)
        assertEquals(1, reviewRepo.mistakeCount(book.id))
        assertEquals(1, statsRepo.studySummary(7, 30, book.id).todayAnswered)

        // 3) Forgot swipe undo clears mistake & daily count increment
        val snap3 = reviewRepo.recordAnswer(wForgot.id, PracticeMode.FLASHCARD, correct = false)
        assertEquals(2, reviewRepo.mistakeCount(book.id))
        reviewRepo.restoreSnapshot(snap3!!)
        assertEquals(1, reviewRepo.mistakeCount(book.id))

        // 4) setKnownWithSnapshot undo restores known flag
        val snap4 = reviewRepo.setKnownWithSnapshot(wSkip.id, true)
        assertTrue(bookRepo.wordsByIds(longArrayOf(wSkip.id)).first().known)
        reviewRepo.restoreSnapshot(snap4!!)
        assertFalse(bookRepo.wordsByIds(longArrayOf(wSkip.id)).first().known)

        // 5) Synthetic negative ID only increments daily and returns null snapshot
        val answeredBefore = statsRepo.studySummary(7, 30, book.id).todayAnswered
        val synthSnap = reviewRepo.recordAnswer(-1L, PracticeMode.PHRASE_DISTINCTION, correct = true)
        assertNull(synthSnap)
        assertEquals(answeredBefore + 1, statsRepo.studySummary(7, 30, book.id).todayAnswered)
    }

    @Test
    fun queueSupportsInsertAtAndRemoveLastMatchingForUndo() {
        val w1 = com.worddrill.app.domain.model.Word(1L, 1L, 1, "one", "num.", "一", false)
        val w2 = com.worddrill.app.domain.model.Word(2L, 1L, 2, "two", "num.", "二", false)
        val i1 = QuizItem(w1, "one", "一", flashcard = true)
        val i2 = QuizItem(w2, "two", "二", flashcard = true)

        val queue = PracticeQueue()
        queue.reset(mutableListOf(i1, i2), 2)
        queue.markBuilt()

        queue.requeue(i1)
        assertEquals(3, queue.items.size)
        assertTrue(queue.removeLastIfMatching(1L))
        assertEquals(2, queue.items.size)
        assertFalse(queue.removeLastIfMatching(1L))

        queue.removeAt(0)
        assertEquals(1, queue.items.size)
        queue.insertAt(0, i1)
        assertEquals(2, queue.items.size)
        assertEquals(1L, queue.items[0].word.id)
    }
}
