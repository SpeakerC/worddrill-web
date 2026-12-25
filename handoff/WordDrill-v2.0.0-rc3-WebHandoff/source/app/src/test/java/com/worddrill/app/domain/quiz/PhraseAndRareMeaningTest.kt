package com.worddrill.app.domain.quiz

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.Word
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.random.Random

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PhraseAndRareMeaningTest {

    @Test
    fun phraseGroupsAssetIsCompleteAndBuildsValidFamilyQuizzes() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val groups = SpecialPracticeLoader.loadPhraseGroups(ctx)
        assertTrue("Expected >= 60 phrase groups, got ${groups.size}", groups.size >= 60)
        assertEquals("Heads must be unique", groups.size, groups.map { it.head }.toSet().size)
        groups.forEach { g ->
            assertEquals("Group ${g.head} must have 4 items", 4, g.items.size)
            assertEquals("Group ${g.head} phrases must be unique", 4, g.items.map { it.en }.toSet().size)
            g.items.forEach { it ->
                assertTrue("Missing blank in ${it.en}: ${it.exEn}", it.exEn.contains(QuizEngine.BLANK))
                assertTrue(it.zh.isNotBlank())
                assertTrue(it.exZh.isNotBlank())
            }
        }

        val sampleWord = Word(id = 42L, bookId = 1L, ord = 1, text = "turn", pos = "v.", meaning = "转动", starred = false)
        val items = SpecialPracticeLoader.buildPhraseQuizItems(
            groups = groups,
            count = 30,
            wordsByNorm = mapOf("turn" to sampleWord),
            random = Random(123),
        )
        assertEquals(30, items.size)
        items.forEach { item ->
            assertEquals(PracticeMode.PHRASE_DISTINCTION, item.mode)
            assertEquals(4, item.options.size)
            assertEquals(4, item.options.toSet().size)
            assertEquals(item.answer, item.options[item.correctOption])
            assertNotNull(item.phraseGroup)
            assertNotNull(item.phraseAnswer)
            assertTrue(item.phraseGroup!!.items.map { it.en }.containsAll(item.options))
            if (item.phraseGroup!!.head == "turn") {
                assertEquals(42L, item.word.id)
            }
        }
    }

    @Test
    fun rareMeaningsAssetIsCompleteAndExcludesCommonMeaningDistractors() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val entries = SpecialPracticeLoader.loadRareMeanings(ctx)
        assertTrue("Expected >= 150 rare meanings, got ${entries.size}", entries.size >= 150)
        assertEquals("Words must be unique", entries.size, entries.map { it.word.lowercase() }.toSet().size)

        val addressWord = Word(id = 77L, bookId = 1L, ord = 2, text = "address", pos = "n.", meaning = "地址", starred = true)
        val items = SpecialPracticeLoader.buildRareMeaningQuizItems(
            entries = entries,
            count = 40,
            wordsByNorm = mapOf("address" to addressWord),
            random = Random(456),
        )
        assertEquals(40, items.size)
        items.forEach { item ->
            assertEquals(PracticeMode.RARE_MEANING, item.mode)
            assertEquals(4, item.options.size)
            assertEquals(4, item.options.toSet().size)
            assertEquals(item.answer, item.options[item.correctOption])
            val entry = item.rareEntry!!
            assertFalse(item.options.contains(entry.common))
            if (entry.word.equals("address", ignoreCase = true)) {
                assertEquals(77L, item.word.id)
                assertTrue(item.word.starred)
            }
        }
    }
}
