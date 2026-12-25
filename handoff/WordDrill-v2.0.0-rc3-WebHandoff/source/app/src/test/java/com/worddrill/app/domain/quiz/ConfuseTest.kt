package com.worddrill.app.domain.quiz

import com.worddrill.app.domain.model.Word
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class ConfuseTest {

    @Test
    fun prefersOrthographicallySimilarAndExcludesAmbiguous() {
        val adapt = Word(1, 1, 1, "adapt", "v.", "适应；改编", false)
        val adopt = Word(2, 1, 2, "adopt", "v.", "收养；采纳", false)
        val adaptation = Word(3, 1, 3, "adaptation", "n.", "适应；改编本", false)
        val synonym = Word(4, 1, 4, "adjust", "v.", "适应", false)
        val apple = Word(5, 1, 5, "apple", "n.", "苹果", false)
        val zebra = Word(6, 1, 6, "zebra", "n.", "斑马", false)

        val pool = Confuse.Pool(listOf(adapt, adopt, adaptation, synonym, apple, zebra))
        val picked = Confuse.pickDistractors(adapt, pool, Confuse.Mode.EN_ZH, 3, Random(42), vary = false)

        assertTrue(picked.any { it.text == "adopt" })
        assertFalse(picked.any { it.text == "adaptation" })
        assertFalse(picked.any { it.text == "adjust" })
    }

    @Test
    fun detectsConfusablePairsIncludingFirstLetterDiff() {
        val adapt = Word(1, 1, 1, "adapt", "v.", "适应；改编", false)
        val adopt = Word(2, 1, 2, "adopt", "v.", "收养；采纳", false)
        val affect = Word(3, 1, 3, "affect", "v.", "影响", false)
        val effect = Word(4, 1, 4, "effect", "n.", "效果；影响", false)
        val zebra = Word(5, 1, 5, "zebra", "n.", "斑马", false)

        assertTrue(Confuse.areConfusable(adapt, adopt))
        assertTrue(Confuse.areConfusable(affect, effect))
        assertFalse(Confuse.areConfusable(adapt, zebra))

        val partners = Confuse.findConfusables(affect, listOf(adapt, adopt, affect, effect, zebra))
        assertTrue(partners.any { it.text == "effect" })
    }
}
