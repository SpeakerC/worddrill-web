package com.worddrill.app.domain.quiz

import android.content.Context
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.Word
import org.json.JSONArray
import kotlin.random.Random

data class PhraseEntry(
    val en: String,
    val zh: String,
    val exEn: String,
    val exZh: String,
)

data class PhraseGroup(
    val head: String,
    val items: List<PhraseEntry>,
)

data class RareMeaningEntry(
    val word: String,
    val common: String,
    val rarePos: String,
    val rareZh: String,
    val exEn: String,
    val exZh: String,
) {
    val rareWithPos: String
        get() = if (rarePos.isBlank()) rareZh else "$rarePos $rareZh"
}

/**
 * 词组辨析 & 熟词僻义内置题库加载与出题引擎。
 * 与词库解耦，可在任意词库下直接开练，并自动匹配当前词库中的同名单词以联动星标/笔记/进度。
 */
object SpecialPracticeLoader {

    @Volatile
    private var cachedPhraseGroups: List<PhraseGroup>? = null

    @Volatile
    private var cachedRareMeanings: List<RareMeaningEntry>? = null

    fun loadPhraseGroups(context: Context): List<PhraseGroup> {
        cachedPhraseGroups?.let { return it }
        val raw = context.assets.open("phrase_groups.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        return parsePhraseGroups(raw).also { cachedPhraseGroups = it }
    }

    fun loadRareMeanings(context: Context): List<RareMeaningEntry> {
        cachedRareMeanings?.let { return it }
        val raw = context.assets.open("rare_meanings.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        return parseRareMeanings(raw).also { cachedRareMeanings = it }
    }

    fun parsePhraseGroups(json: String): List<PhraseGroup> {
        val arr = JSONArray(json)
        return buildList(arr.length()) {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val head = obj.getString("head").trim()
                val itemsArr = obj.getJSONArray("items")
                val items = buildList(itemsArr.length()) {
                    for (j in 0 until itemsArr.length()) {
                        val it = itemsArr.getJSONObject(j)
                        add(
                            PhraseEntry(
                                en = it.getString("en").trim(),
                                zh = it.getString("zh").trim(),
                                exEn = it.getString("exEn").trim(),
                                exZh = it.getString("exZh").trim(),
                            ),
                        )
                    }
                }
                if (head.isNotEmpty() && items.size >= 4) {
                    add(PhraseGroup(head = head, items = items))
                }
            }
        }
    }

    fun parseRareMeanings(json: String): List<RareMeaningEntry> {
        val arr = JSONArray(json)
        return buildList(arr.length()) {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val w = obj.getString("w").trim()
                val common = obj.getString("common").trim()
                val rarePos = obj.optString("rarePos", "").trim()
                val rareZh = obj.getString("rareZh").trim()
                val exEn = obj.getString("exEn").trim()
                val exZh = obj.getString("exZh").trim()
                if (w.isNotEmpty() && rareZh.isNotEmpty()) {
                    add(
                        RareMeaningEntry(
                            word = w,
                            common = common,
                            rarePos = rarePos,
                            rareZh = rareZh,
                            exEn = exEn,
                            exZh = exZh,
                        ),
                    )
                }
            }
        }
    }

    fun buildPhraseQuizItems(
        groups: List<PhraseGroup>,
        count: Int,
        wordsByNorm: Map<String, Word>,
        random: Random = Random.Default,
    ): List<QuizItem> {
        if (groups.isEmpty() || count <= 0) return emptyList()
        val allPairs = groups.flatMap { group -> group.items.map { entry -> group to entry } }
        val picked = allPairs.shuffled(random).take(count)
        return picked.mapIndexed { idx, (group, answer) ->
            val optionsEntries = buildList {
                add(answer)
                addAll(group.items.filter { it.en != answer.en }.shuffled(random).take(QuizEngine.OPTION_COUNT - 1))
            }.shuffled(random)
            val matchedWord = wordsByNorm[group.head.lowercase()]
            val word = matchedWord ?: Word(
                id = -(idx + 1L),
                bookId = -1L,
                ord = idx + 1,
                text = answer.en,
                pos = "phr.",
                meaning = answer.zh,
                starred = false,
                example = "${answer.exEn.replace(QuizEngine.BLANK, answer.en)}${Word.EXAMPLE_SEP}${answer.exZh}",
            )
            QuizItem(
                word = word,
                prompt = "${answer.exZh}\n${answer.exEn}",
                answer = answer.en,
                options = optionsEntries.map { it.en },
                correctOption = optionsEntries.indexOfFirst { it.en == answer.en },
                mode = PracticeMode.PHRASE_DISTINCTION,
                longPrompt = true,
                optionMeanings = optionsEntries.map { it.zh },
                phraseGroup = group,
                phraseAnswer = answer,
            )
        }
    }

    fun buildRareMeaningQuizItems(
        entries: List<RareMeaningEntry>,
        count: Int,
        wordsByNorm: Map<String, Word>,
        random: Random = Random.Default,
    ): List<QuizItem> {
        if (entries.isEmpty() || count <= 0) return emptyList()
        val picked = entries.shuffled(random).take(count)
        return picked.mapIndexed { idx, entry ->
            val commonTokens = meaningTokens(entry.common)
            val answerTokens = meaningTokens(entry.rareZh)
            val distractors = entries
                .asSequence()
                .filter { it.word.lowercase() != entry.word.lowercase() && it.rareWithPos != entry.rareWithPos }
                .filter { candidate ->
                    val candTokens = meaningTokens(candidate.rareZh)
                    candTokens.none { it in commonTokens } && candTokens.none { it in answerTokens }
                }
                .toList()
                .shuffled(random)
                .distinctBy { it.rareWithPos }
                .take(QuizEngine.OPTION_COUNT - 1)
                .map { it.rareWithPos }
            val options = (listOf(entry.rareWithPos) + distractors).shuffled(random)
            val matchedWord = wordsByNorm[entry.word.lowercase()]
            val word = matchedWord ?: Word(
                id = -(10_000L + idx),
                bookId = -1L,
                ord = idx + 1,
                text = entry.word,
                pos = entry.rarePos,
                meaning = entry.rareZh,
                starred = false,
                example = "${entry.exEn}${Word.EXAMPLE_SEP}${entry.exZh}",
            )
            QuizItem(
                word = word,
                prompt = "${entry.word}\n${entry.exEn}",
                answer = entry.rareWithPos,
                options = options,
                correctOption = options.indexOf(entry.rareWithPos),
                mode = PracticeMode.RARE_MEANING,
                longPrompt = true,
                rareEntry = entry,
            )
        }
    }

    private fun meaningTokens(raw: String): Set<String> = raw
        .replace(Regex("[a-zA-Z.（）()\\[\\]/]+"), " ")
        .split('；', ';', '，', ',', '、', ' ')
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .toSet()
}
