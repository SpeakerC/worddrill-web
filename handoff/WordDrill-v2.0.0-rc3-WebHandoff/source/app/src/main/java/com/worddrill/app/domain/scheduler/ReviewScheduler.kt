package com.worddrill.app.domain.scheduler

/** 三档自评。 */
enum class ReviewRating(val label: String) {
    KNOW("认识"),
    FUZZY("模糊"),
    FORGOT("忘了"),
}

/**
 * 间隔重复（SM-2 变体）：与 1.x 完全一致，保证老用户复习间隔平滑继承。
 */
object ReviewScheduler {

    const val DAY_MS = 24L * 60 * 60 * 1000
    const val MAX_LEVEL = 7

    const val DEFAULT_EASE = 2.5
    const val MIN_EASE = 1.3
    const val MAX_EASE = 3.0

    private val INTERVALS = intArrayOf(1, 2, 4, 7, 15, 30, 60)

    fun nextLevel(currentLevel: Int, correct: Boolean): Int =
        if (correct) (currentLevel.coerceAtLeast(0) + 1).coerceAtMost(MAX_LEVEL) else 0

    fun intervalDays(level: Int, correct: Boolean): Int =
        if (!correct) 1 else INTERVALS[(level.coerceIn(1, MAX_LEVEL)) - 1]

    fun nextDueAt(currentLevel: Int, correct: Boolean, now: Long): Long {
        val level = nextLevel(currentLevel, correct)
        return now + intervalDays(level, correct) * DAY_MS
    }

    fun nextLevel(currentLevel: Int, rating: ReviewRating): Int = when (rating) {
        ReviewRating.KNOW -> (currentLevel.coerceAtLeast(0) + 1).coerceAtMost(MAX_LEVEL)
        ReviewRating.FUZZY -> currentLevel.coerceAtLeast(1)
        ReviewRating.FORGOT -> 0
    }

    fun nextEase(currentEase: Double, rating: ReviewRating): Double {
        val base = currentEase.takeIf { it > 0.0 } ?: DEFAULT_EASE
        val delta = when (rating) {
            ReviewRating.KNOW -> 0.10
            ReviewRating.FUZZY -> -0.14
            ReviewRating.FORGOT -> -0.20
        }
        return (base + delta).coerceIn(MIN_EASE, MAX_EASE)
    }

    fun intervalDays(level: Int, rating: ReviewRating, ease: Double = DEFAULT_EASE): Int {
        if (rating != ReviewRating.KNOW) return 1
        val base = INTERVALS[(level.coerceIn(1, MAX_LEVEL)) - 1]
        val factor = (ease.takeIf { it > 0.0 } ?: DEFAULT_EASE) / DEFAULT_EASE
        return Math.round(base * factor).toInt().coerceIn(1, 365)
    }

    fun nextDueAt(
        currentLevel: Int,
        rating: ReviewRating,
        now: Long,
        ease: Double = DEFAULT_EASE,
    ): Long {
        val level = nextLevel(currentLevel, rating)
        return now + intervalDays(level, rating, ease) * DAY_MS
    }

    fun addsToMistakes(rating: ReviewRating): Boolean = rating == ReviewRating.FORGOT
}
