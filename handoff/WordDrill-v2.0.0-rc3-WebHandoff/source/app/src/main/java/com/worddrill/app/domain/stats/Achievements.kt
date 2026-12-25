package com.worddrill.app.domain.stats

enum class AchievementMetric {
    PRACTICED_WORDS,
    STREAK,
    MASTERED_WORDS,
    FAST_CORRECT,
}

data class AchievementDef(
    val key: String,
    val title: String,
    val detail: String,
    val metric: AchievementMetric,
    val target: Int,
)

data class AchievementSnapshot(
    val practicedWords: Int = 0,
    val streak: Int = 0,
    val masteredWords: Int = 0,
    val fastCorrect: Int = 0,
)

object Achievements {

    val ALL = listOf(
        AchievementDef("first_word", "首个单词", "练会 1 个单词", AchievementMetric.PRACTICED_WORDS, 1),
        AchievementDef("words_100", "100 词", "练过 100 个单词", AchievementMetric.PRACTICED_WORDS, 100),
        AchievementDef("words_500", "500 词", "练过 500 个单词", AchievementMetric.PRACTICED_WORDS, 500),
        AchievementDef("streak_3", "连续 3 天", "连续打卡 3 天", AchievementMetric.STREAK, 3),
        AchievementDef("streak_7", "连续 7 天", "连续打卡 7 天", AchievementMetric.STREAK, 7),
        AchievementDef("streak_30", "连续 30 天", "连续打卡 30 天", AchievementMetric.STREAK, 30),
        AchievementDef("mastered_50", "掌握 50 词", "掌握 50 个单词", AchievementMetric.MASTERED_WORDS, 50),
        AchievementDef("fast_20", "快速答对", "3 秒内答对 20 题", AchievementMetric.FAST_CORRECT, 20),
    )

    fun valueOf(metric: AchievementMetric, snapshot: AchievementSnapshot): Int = when (metric) {
        AchievementMetric.PRACTICED_WORDS -> snapshot.practicedWords
        AchievementMetric.STREAK -> snapshot.streak
        AchievementMetric.MASTERED_WORDS -> snapshot.masteredWords
        AchievementMetric.FAST_CORRECT -> snapshot.fastCorrect
    }

    fun reached(snapshot: AchievementSnapshot): List<AchievementDef> =
        ALL.filter { valueOf(it.metric, snapshot) >= it.target }

    fun progressOf(def: AchievementDef, snapshot: AchievementSnapshot): Float {
        if (def.target <= 0) return 1f
        return (valueOf(def.metric, snapshot).toFloat() / def.target).coerceIn(0f, 1f)
    }
}
