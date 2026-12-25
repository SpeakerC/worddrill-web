package com.worddrill.app.domain.quiz

import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.Word
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class QuizEngineTest {

    private fun sampleWords(): List<Word> = listOf(
        Word(1, 1, 1, "abandon", "v.", "放弃；遗弃", false, example = "Never abandon hope.||永远不要放弃希望。"),
        Word(2, 1, 2, "ability", "n.", "能力；才能", false, example = "She has the ability to succeed.||她有成功的能力。"),
        Word(3, 1, 3, "absent", "adj.", "缺席的", false),
        Word(4, 1, 4, "absorb", "v.", "吸收", false),
        Word(5, 1, 5, "child", "n.", "孩子", false),
    )

    @Test
    fun buildsAllModesAndDiagnosesSpelling() {
        val pool = sampleWords()
        val items = QuizEngine.build(pool, pool, 4, PracticeMode.EN_ZH, Random(1))
        assertEquals(4, items.size)
        items.forEach { item ->
            assertEquals(4, item.options.size)
            assertEquals(item.answer, item.options[item.correctOption])
        }

        val exItem = QuizEngine.makeItem(pool[0], pool, PracticeMode.EX_SPELL, Random(1))
        assertTrue(exItem.longPrompt)
        assertTrue(QuizEngine.isAcceptable("abandon", exItem.answer, exItem.accept))

        val formItem = QuizEngine.makeItem(pool[4], pool, PracticeMode.FORM, Random(1))
        assertEquals("children", formItem.answer)

        assertNotNull(QuizEngine.diagnose("recieve", "receive"))
        assertNull(QuizEngine.diagnose("receive", "receive"))
        assertTrue(QuizEngine.hint("pick up").contains("/"))
        assertTrue(QuizEngine.isFast(2500L, true))
        assertFalse(QuizEngine.isFast(3500L, true))
    }

    @Test
    fun mixedRespectsTtsAndRichFlags() {
        val pool = sampleWords()
        val pickedNoTts = QuizEngine.pickMixed(pool[2], ttsEnabled = false, allowRichModes = false)
        assertFalse(pickedNoTts.needsTts)
        assertFalse(pickedNoTts == PracticeMode.EX_SPELL)
    }

    @Test
    fun buildsFlashcardAndConfusableItems() {
        val adapt = Word(1, 1, 1, "adapt", "v.", "适应", false, note = "ad+apt 适合")
        val adopt = Word(2, 1, 2, "adopt", "v.", "采纳；收养", false)
        val absent = Word(3, 1, 3, "absent", "adj.", "缺席的", false)
        val absorb = Word(4, 1, 4, "absorb", "v.", "吸收", false)
        val pool = listOf(adapt, adopt, absent, absorb)

        val flashItem = QuizEngine.makeItem(adapt, pool, PracticeMode.FLASHCARD, Random(1))
        assertTrue(flashItem.flashcard)
        assertEquals("adapt", flashItem.prompt)
        assertEquals("ad+apt 适合", flashItem.word.note)

        val confusableItem = QuizEngine.makeItem(adapt, pool, PracticeMode.CONFUSABLE, Random(1))
        assertEquals(4, confusableItem.optionWords.size)
        assertEquals("adapt", confusableItem.answer)
        assertTrue(confusableItem.optionWords.any { it.text == "adopt" })
    }
}
