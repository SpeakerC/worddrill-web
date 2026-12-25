package com.worddrill.app.domain.scheduler

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReviewSchedulerTest {

    @Test
    fun levelProgressionMatches1xCurve() {
        assertEquals(1, ReviewScheduler.nextLevel(0, true))
        assertEquals(7, ReviewScheduler.nextLevel(7, true))
        assertEquals(0, ReviewScheduler.nextLevel(5, false))

        assertEquals(1, ReviewScheduler.intervalDays(1, true))
        assertEquals(2, ReviewScheduler.intervalDays(2, true))
        assertEquals(4, ReviewScheduler.intervalDays(3, true))
        assertEquals(7, ReviewScheduler.intervalDays(4, true))
        assertEquals(15, ReviewScheduler.intervalDays(5, true))
        assertEquals(30, ReviewScheduler.intervalDays(6, true))
        assertEquals(60, ReviewScheduler.intervalDays(7, true))
        assertEquals(1, ReviewScheduler.intervalDays(5, false))
    }

    @Test
    fun selfRatingAdjustsEaseAndMistakes() {
        assertTrue(ReviewScheduler.nextEase(2.5, ReviewRating.KNOW) > 2.5)
        assertTrue(ReviewScheduler.nextEase(2.5, ReviewRating.FUZZY) < 2.5)
        assertTrue(ReviewScheduler.nextEase(2.5, ReviewRating.FORGOT) < 2.4)
        assertTrue(ReviewScheduler.addsToMistakes(ReviewRating.FORGOT))
        assertFalse(ReviewScheduler.addsToMistakes(ReviewRating.FUZZY))
    }
}
