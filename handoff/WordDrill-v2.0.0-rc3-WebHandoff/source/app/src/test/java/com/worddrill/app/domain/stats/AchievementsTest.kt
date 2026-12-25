package com.worddrill.app.domain.stats

import org.junit.Assert.assertEquals
import org.junit.Test

class AchievementsTest {

    @Test
    fun evaluatesThresholdsAndProgress() {
        val snap = AchievementSnapshot(practicedWords = 120, streak = 7, masteredWords = 50, fastCorrect = 10)
        val keys = Achievements.reached(snap).map { it.key }.toSet()
        assertEquals(setOf("first_word", "words_100", "streak_3", "streak_7", "mastered_50"), keys)
        val fast = Achievements.ALL.first { it.key == "fast_20" }
        assertEquals(0.5f, Achievements.progressOf(fast, snap), 0.01f)
    }
}
