package com.worddrill.app.domain.model

data class Word(
    val id: Long,
    val bookId: Long,
    val ord: Int,
    val text: String,
    val pos: String,
    val meaning: String,
    val starred: Boolean,
    val blocked: Boolean = false,
    val known: Boolean = false,
    val example: String = "",
    val phoneticUs: String = "",
    val phoneticUk: String = "",
    val phrases: String = "",
    val note: String = "",
) {
    val meaningWithPos: String
        get() = if (pos.isBlank()) meaning else "$pos $meaning"

    val exampleEn: String
        get() = example.substringBefore(EXAMPLE_SEP).trim()

    val exampleZh: String
        get() = example.substringAfter(EXAMPLE_SEP, "").trim()

    val hasExample: Boolean
        get() = exampleEn.isNotEmpty()

    val phraseEn: String
        get() = phrases.substringBefore(PHRASE_SEP).trim()

    val phraseZh: String
        get() = phrases.substringAfter(PHRASE_SEP, "").trim()

    val hasPhrase: Boolean
        get() = phraseEn.isNotEmpty()

    val hasNote: Boolean
        get() = note.isNotBlank()

    fun phonetic(accent: Accent): String = when (accent) {
        Accent.UK -> phoneticUk.ifBlank { phoneticUs }
        Accent.US -> phoneticUs.ifBlank { phoneticUk }
    }

    companion object {
        const val EXAMPLE_SEP = "||"
        const val PHRASE_SEP = "="
    }
}

enum class Accent(val label: String) {
    US("美式"),
    UK("英式"),
}

enum class ThemeMode(val label: String) {
    SYSTEM("跟随系统"),
    LIGHT("浅色"),
    DARK("深色"),
}

enum class KnownBehavior(val label: String, val subtitle: String) {
    ENTER_REVIEW("进入复习系统（默认）", "按间隔重复排期，后续定期巩固复习"),
    FLASHCARD_DIRECT_MASTER("仅闪卡「记得」标已掌握", "闪卡右滑直接标为已掌握，其余模式正常复习"),
    ALL_DIRECT_MASTER("所有模式答对直接标已掌握", "任意题型答对均标为已掌握，不再重复抽取"),
}

enum class ColorSchemePreset(
    val label: String,
    val subtitle: String,
) {
    INDIGO_MIST("墨蓝澄雾", "经典克制 · 深夜靛蓝"),
    AZURE_SKY("晴空钴蓝", "明朗清透 · 活力晴空"),
    FOREST_JADE("松烟翠青", "自然森系 · 专注护眼"),
    CORAL_SUNSET("珊瑚暮橘", "温暖明快 · 热烈元气"),
    VIOLET_AURORA("极光靛紫", "摩登灵动 · 魅影星夜"),
}

data class DailyStat(
    val date: String,
    val answered: Int,
    val correct: Int,
) {
    val accuracy: Int
        get() = if (answered <= 0) 0 else correct * 100 / answered
}

data class StudySummary(
    val todayAnswered: Int,
    val dailyGoal: Int,
    val streak: Int,
    val totalAnswered: Int,
    val totalCorrect: Int,
    val dueReview: Int,
    val days: List<DailyStat>,
)

data class Book(
    val id: Long,
    val name: String,
    val builtin: Boolean,
    val wordCount: Int,
)

data class MistakeItem(
    val word: Word,
    val wrongCount: Int,
    val mode: String = "",
    val lastAt: Long = 0L,
    val streak: Int = 0,
    val level: Int = 0,
    val dueAt: Long = 0L,
    val lapses: Int = 0,
)

data class WordProgress(
    val times: Int = 0,
    val lastAt: Long = 0L,
    val level: Int = 0,
    val dueAt: Long = 0L,
    val lapses: Int = 0,
    val wrong: Int = 0,
    val lastMode: String = "",
    val streak: Int = 0,
)

data class ModeStat(
    val mode: String,
    val total: Int,
    val correct: Int,
) {
    val accuracy: Int
        get() = if (total <= 0) 0 else correct * 100 / total
}

data class ReviewForecastDay(
    val date: String,
    val count: Int,
)

data class DailyPack(
    val due: List<Long> = emptyList(),
    val mistakes: List<Long> = emptyList(),
    val fresh: List<Long> = emptyList(),
) {
    val wordIds: List<Long>
        get() = due + mistakes + fresh

    val total: Int
        get() = due.size + mistakes.size + fresh.size

    val isEmpty: Boolean
        get() = total == 0
}

data class LearnedStats(
    val learned: Int,
    val total: Int,
    val learning: Int,
    val mastered: Int,
    val weak: Int,
)

enum class LearnedScope(val label: String) {
    ALL("全部"),
    LEARNING("还没掌握"),
    MASTERED("已掌握"),
    WEAK("易忘"),
}

data class MasteryStats(
    val total: Int,
    val fresh: Int,
    val learning: Int,
    val familiar: Int = 0,
    val mastered: Int = 0,
    val untouched: Int = 0,
) {
    val masteredPercent: Int
        get() = if (total <= 0) 0 else mastered * 100 / total

    val learningPercent: Int
        get() = if (total <= 0) 0 else learning * 100 / total
}

enum class CsvFormat(val label: String) {
    REVIEW("复习版：英文、词性、释义、复习提示"),
    PRACTICE_EN("练习版：只保留英文"),
    PRACTICE_ZH("练习版：只保留中文释义"),
}

enum class MistakeSort(val label: String) {
    RECENT("最近错的"),
    WRONG("错得最多"),
    DUE("最该复习"),
    ALPHABET("按字母"),
}

data class ImportResult(
    val bookId: Long,
    val added: Int,
    val skipped: Int,
)

enum class PracticeModeGroup(val label: String) {
    FEATURED("精选"),
    CHOICE("词义选择"),
    SPELL("拼写听力"),
    ALL("全部"),
}

enum class PracticeMode(
    val label: String,
    val subtitle: String,
    val shortHint: String,
    val group: PracticeModeGroup,
) {
    FLASHCARD("闪卡快刷", "点卡翻面看释义例句，左滑忘 / 右滑过", "点卡翻面 · 左滑忘右滑过", PracticeModeGroup.FEATURED),
    CONFUSABLE("易混词辨析", "专练形近易混词，答错弹出双词对比", "双词对比 · 专克形近词", PracticeModeGroup.CHOICE),
    PHRASE_DISTINCTION("词组辨析", "同根易混短语 4 选 1，答后展开全组对比", "同族短语 · 语境辨析", PracticeModeGroup.CHOICE),
    RARE_MEANING("熟词僻义", "结合例句专考高频熟词的不常见释义", "语境选义 · 熟词生义", PracticeModeGroup.CHOICE),
    EN_ZH("英译汉", "看英文，从四个中文释义中选", "看英文 · 选中文释义", PracticeModeGroup.CHOICE),
    ZH_EN("汉译英", "看中文，从四个英文单词中选", "看中文 · 选英文单词", PracticeModeGroup.CHOICE),
    ZH_EN_SPELL("单词默写", "看中文，自己拼写英文", "看中文 · 拼写英文", PracticeModeGroup.SPELL),
    LISTEN_SPELL("听音拼写", "听发音，自己拼出英文单词", "听发音 · 拼写单词", PracticeModeGroup.SPELL),
    LISTEN_ZH("听音选义", "听发音，从四个中文释义中选", "听发音 · 选中文释义", PracticeModeGroup.CHOICE),
    EX_SPELL("例句填词", "看中文句意，把例句里挖掉的词填上", "读语境 · 例句填空", PracticeModeGroup.SPELL),
    FORM("词形变化", "填过去式，或常见名词的复数", "变时态 · 练单复数", PracticeModeGroup.SPELL),
    MIXED("混合题型", "多种题型混着来，同一个词每次都是同一题", "多题型 · 综合训练", PracticeModeGroup.FEATURED);

    val needsTts: Boolean
        get() = this == LISTEN_SPELL || this == LISTEN_ZH
}

enum class WordFilter {
    ALL,
    STARRED,
    MISTAKES,
    BLOCKED,
    LEARNED,
}

enum class QuizSourceScope(val label: String) {
    UNLEARNED("仅未学新词"),
    STARRED("仅星标"),
    MISTAKES_ALL("全部错题"),
    MISTAKES_7D("近7天错题"),
    DIFFICULT("难词低熟练"),
    WITH_NOTE("带助记笔记"),
    ALL("整本词库"),
}

data class CustomQuizFilter(
    val bookId: Long,
    val source: QuizSourceScope = QuizSourceScope.UNLEARNED,
    val excludeKnown: Boolean = true,
    val posFilter: String = "",
    val shuffleOrder: Boolean = true,
    val limit: Int = 20,
)

data class AnswerRecord(
    val wordId: Long,
    val word: String,
    val meaning: String,
    val answer: String,
    val userAnswer: String,
    val correct: Boolean,
    val elapsedMs: Long = 0L,
)
