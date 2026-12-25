package com.worddrill.app.domain.stats

import org.junit.Assert.assertEquals
import org.junit.Test

class StreakCalcTest {

    @Test
    fun countsConsecutiveDaysIncludingYesterdayGrace() {
        val studied = setOf("2026-11-30", "2026-12-01", "2026-12-02")
        assertEquals(3, StreakCalc.current("2026-12-02", studied))
        assertEquals(3, StreakCalc.current("2026-12-03", studied))
        assertEquals(0, StreakCalc.current("2026-12-04", studied))
    }
}
