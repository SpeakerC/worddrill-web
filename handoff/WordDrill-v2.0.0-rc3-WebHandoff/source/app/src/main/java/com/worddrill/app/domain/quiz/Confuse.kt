package com.worddrill.app.domain.quiz

import com.worddrill.app.domain.model.Word
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

object Confuse {

    enum class Mode { EN_ZH, ZH_EN }

    class Pool(words: List<Word>) {
        class Entry(val word: Word, val norm: String, val core: String, val pos: Set<String>) {
            val chars: Set<Char> = core.filter { !it.isWhitespace() }.toSet()
            val bigrams: Set<String> = buildSet {
                val text = core
                for (i in 0 until text.length - 1) add(text.substring(i, i + 2))
            }
        }

        val entries: List<Entry> = words.map { Entry(it, normalizeWord(it.text), coreGloss(it.meaning), posUnits(it.pos)) }
        private val byId: Map<Long, Entry> = entries.associateBy { it.word.id }
        private val byNorm: Map<String, Entry> = entries.associateBy { it.norm }
        private val byFirstChar: Map<Char, List<Entry>> = entries
            .filter { it.norm.isNotEmpty() && isValidEntry(it) }
            .groupBy { it.norm[0] }
        private val byTail2: Map<String, List<Entry>> = entries
            .filter { it.norm.length >= 4 && isValidEntry(it) }
            .groupBy { it.norm.takeLast(2) }

        fun entryOf(word: Word): Entry? = byId[word.id] ?: byNorm[normalizeWord(word.text)]

        internal fun nearValidEntries(target: Entry): List<Entry> {
            if (entries.size <= 160) {
                return entries.filter { it.word.id != target.word.id && it.norm != target.norm && isValidEntry(it) }
            }
            val first = target.norm.firstOrNull()
            val tail = if (target.norm.length >= 4) target.norm.takeLast(2) else null
            val seen = HashSet<Long>()
            val out = ArrayList<Entry>()
            if (first != null) {
                byFirstChar[first].orEmpty().forEach { e ->
                    if (e.word.id != target.word.id && e.norm != target.norm && seen.add(e.word.id)) out.add(e)
                }
            }
            if (tail != null) {
                byTail2[tail].orEmpty().forEach { e ->
                    if (e.word.id != target.word.id && e.norm != target.norm && seen.add(e.word.id)) out.add(e)
                }
            }
            return out
        }
    }

    private val IPA = Regex("[ˈˌəɔɪʊʃʒθðŋæɑɜːɒʌɚɝ]")
    private val BAD_CHARS = Regex("[*\\[\\]{}<>\\\\|+=^%$#@!?;:\",`~]")
    private val WORD = Regex("^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9'’.\\-/&\\s]*$")
    private val POS_PREFIX = Regex("^(?:modal(?:\\s+v)?|interj|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)\\.?(?:\\s*[&/]\\s*(?:modal(?:\\s+v)?|interj|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)\\.?)*\\s*", RegexOption.IGNORE_CASE)
    private val PAREN = Regex("[（(][^）)]{0,80}[）)]")
    private val PUNCT = Regex("[，。；、：,.!?;:()（）\\[\\]“”\"'…·\\s]")
    private val STOP = Regex("[的地得了个些等或与和及]")
    private val SUFFIX = Regex("^(?:s|es|ed|ing|er|est|ly|tion|sion|ation|ition|ment|ness|ity|ive|al|ous|ic|ist|ism|ize|ise|y)$")

    fun normalizeWord(word: String): String = word
        .lowercase()
        .replace("*", "")
        .replace('ˈ', '\'')
        .replace('ˌ', '\'')
        .replace(Regex("\\s+"), " ")
        .trim()

    fun coreGloss(meaning: String): String = meaning
        .replace(POS_PREFIX, "")
        .replace(PAREN, "")
        .replace(PUNCT, "")
        .replace(STOP, "")
        .trim()

    fun posUnits(pos: String): Set<String> = Regex("(?:interj|modal(?:\\s+v)?|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)(?![a-z])")
        .findAll(pos.lowercase())
        .map { match ->
            when {
                match.value.startsWith("modal") -> "modal"
                match.value == "vt" || match.value == "vi" -> "v"
                match.value == "adv" || match.value == "adj" -> "ad"
                match.value == "interj" -> "int"
                else -> match.value
            }
        }
        .toSet()

    fun posMatch(a: Set<String>, b: Set<String>): Double = when {
        a.isEmpty() && b.isEmpty() -> 0.5
        a.isEmpty() || b.isEmpty() -> 0.35
        a.any { it in b } -> 1.0
        else -> 0.0
    }

    fun damerauLevenshtein(a: String, b: String): Int {
        if (a == b) return 0
        val s = a.toCharArray()
        val t = b.toCharArray()
        val dp = Array(s.size + 1) { IntArray(t.size + 1) }
        for (i in 0..s.size) dp[i][0] = i
        for (j in 0..t.size) dp[0][j] = j
        for (i in 1..s.size) {
            for (j in 1..t.size) {
                val cost = if (s[i - 1] == t[j - 1]) 0 else 1
                dp[i][j] = min(dp[i - 1][j] + 1, min(dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost))
                if (i > 1 && j > 1 && s[i - 1] == t[j - 2] && s[i - 2] == t[j - 1]) {
                    dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
                }
            }
        }
        return dp[s.size][t.size]
    }

    fun sameFamily(a: String, b: String): Boolean {
        if (a.length == b.length) return false
        val short = if (a.length < b.length) a else b
        val long = if (a.length < b.length) b else a
        if (short.length < 4 || !long.startsWith(short)) return false
        val suffix = long.substring(short.length)
        return suffix.length <= 3 || SUFFIX.matches(suffix)
    }

    fun orthoScore(a: Pool.Entry, b: Pool.Entry): Double {
        val x = a.norm
        val y = b.norm
        if (x.isEmpty() || y.isEmpty()) return 0.0
        if (x == y) return 1.0
        val maxLen = max(x.length, y.length)
        val edit = 1.0 - damerauLevenshtein(x, y).toDouble() / maxLen
        val prefix = min(commonPrefix(x, y), 4) / 4.0
        val suffix = min(commonSuffix(x, y), 3) / 3.0
        val length = 1.0 - abs(x.length - y.length).toDouble() / maxLen
        val family = if (sameFamily(x, y)) 1.0 else 0.0
        val score = 0.55 * edit + 0.2 * prefix + 0.1 * suffix + 0.15 * length +
            0.15 * posMatch(a.pos, b.pos) + 0.15 * family
        return score.coerceIn(0.0, 1.0)
    }

    fun glossScore(a: Pool.Entry, b: Pool.Entry): Double {
        if (a.core.isEmpty() || b.core.isEmpty()) return 0.0
        if (a.core == b.core) return 1.0
        val chars = jaccard(a.chars, b.chars)
        val bigrams = dice(a.bigrams, b.bigrams)
        return (0.7 * chars + 0.3 * bigrams).coerceIn(0.0, 1.0)
    }

    fun isAmbiguous(a: Pool.Entry, b: Pool.Entry): Boolean {
        if (a.core.isEmpty() || b.core.isEmpty()) return false
        if (a.core == b.core) return true
        if (a.core.length >= 2 && b.core.length >= 2 && (a.core.contains(b.core) || b.core.contains(a.core))) return true
        var shared = 0
        for (ch in a.chars) if (ch in b.chars) shared += 1
        if (shared >= 2 && min(a.chars.size, b.chars.size) <= 8) return true
        return glossScore(a, b) >= 0.6
    }

    fun isValidWord(text: String): Boolean {
        if (text.isEmpty() || text != text.trim()) return false
        if (!WORD.matches(text)) return false
        if (IPA.containsMatchIn(text)) return false
        if (BAD_CHARS.containsMatchIn(text)) return false
        return true
    }

    fun isValidEntry(entry: Pool.Entry): Boolean =
        isValidWord(entry.word.text) && entry.core.isNotEmpty()

    private fun optionKey(mode: Mode, entry: Pool.Entry): String =
        if (mode == Mode.EN_ZH) entry.core else entry.norm

    fun pickDistractors(
        correct: Word,
        pool: Pool,
        mode: Mode,
        count: Int = 3,
        random: Random = Random.Default,
        vary: Boolean = false,
    ): List<Word> {
        if (count <= 0) return emptyList()
        val target = pool.entryOf(correct) ?: return emptyList()
        if (target.norm.isEmpty() || !isValidEntry(target)) return emptyList()

        val basic = pool.entries.filter { entry ->
            entry.word.id != correct.id &&
                entry.norm != target.norm &&
                isValidEntry(entry)
        }
        if (basic.isEmpty()) return emptyList()

        val correctLen = correct.text.length
        val ortho = basic
            .filter { abs(it.word.text.length - correctLen) <= 4 }
            .map { it to orthoScore(target, it) }
            .filter { it.second >= 0.4 }
            .sortedByDescending { it.second }
            .take(max(9, count * 3))

        val picked = ArrayList<Pool.Entry>()
        val taken = HashSet<String>()

        fun take(entry: Pool.Entry): Boolean {
            val key = optionKey(mode, entry)
            if (key.isEmpty() || key in taken) return false
            if (mode == Mode.EN_ZH) {
                for (prev in picked) if (glossScore(prev, entry) >= 0.7) return false
            }
            picked.add(entry)
            taken.add(key)
            return true
        }

        fun safe(entry: Pool.Entry): Boolean {
            if (isAmbiguous(target, entry)) return false
            if (sameFamily(target.norm, entry.norm)) return false
            return true
        }

        val safeOrtho = ortho.map { it.first }.filter(::safe)
        val orthoCandidates = if (vary) safeOrtho.shuffled(random) else safeOrtho
        val orthoTarget = if (mode == Mode.EN_ZH) min(2, count) else count
        for (entry in orthoCandidates) {
            if (picked.size >= orthoTarget) break
            take(entry)
        }

        if (mode == Mode.EN_ZH && picked.size < count) {
            var best: Pool.Entry? = null
            var bestDistance = Double.MAX_VALUE
            for (entry in basic) {
                if (!safe(entry)) continue
                val score = glossScore(target, entry)
                if (score < 0.2 || score > 0.5) continue
                var shared = 0
                for (ch in target.chars) {
                    if (ch in entry.chars) {
                        shared += 1
                        if (shared >= 2) break
                    }
                }
                if (shared < 2) continue
                val distance = abs(score - 0.35)
                if (distance < bestDistance) {
                    best = entry
                    bestDistance = distance
                }
            }
            best?.let { take(it) }
        }

        if (picked.size < count) {
            val fallback = basic
                .filter(::safe)
                .sortedWith(
                    compareByDescending<Pool.Entry> { posMatch(target.pos, it.pos) }
                        .thenByDescending { firstLetterSame(target.norm, it.norm) }
                        .thenBy { abs(it.word.text.length - correctLen) },
                )
            for (entry in fallback) {
                if (picked.size >= count) break
                take(entry)
            }
        }
        return picked.map { it.word }
    }

    private fun firstLetterSame(a: String, b: String): Int =
        if (a.isNotEmpty() && b.isNotEmpty() && a[0].equals(b[0], ignoreCase = true)) 1 else 0

    private fun commonPrefix(a: String, b: String): Int {
        val n = min(a.length, b.length)
        var i = 0
        while (i < n && a[i] == b[i]) i += 1
        return i
    }

    private fun commonSuffix(a: String, b: String): Int {
        val n = min(a.length, b.length)
        var i = 0
        while (i < n && a[a.length - 1 - i] == b[b.length - 1 - i]) i += 1
        return i
    }

    private fun jaccard(a: Set<Char>, b: Set<Char>): Double {
        if (a.isEmpty() || b.isEmpty()) return 0.0
        var overlap = 0
        for (item in a) if (item in b) overlap += 1
        return overlap.toDouble() / (a.size + b.size - overlap)
    }

    private fun dice(a: Set<String>, b: Set<String>): Double {
        if (a.isEmpty() || b.isEmpty()) return 0.0
        var overlap = 0
        for (item in a) if (item in b) overlap += 1
        return 2.0 * overlap / (a.size + b.size)
    }

    private fun isOrthographicallyConfusable(normA: String, normB: String): Boolean {
        val lenA = normA.length
        val lenB = normB.length
        if (lenA < 3 || lenB < 3 || abs(lenA - lenB) > 2) return false
        if (sameFamily(normA, normB)) return false
        val dl = damerauLevenshtein(normA, normB)
        if (dl == 1) return true
        if (dl == 2 && min(lenA, lenB) >= 4) {
            return normA[0] == normB[0] || commonSuffix(normA, normB) >= 2
        }
        return false
    }

    fun isConfusableEntries(a: Pool.Entry, b: Pool.Entry): Boolean {
        if (a.word.id == b.word.id || a.norm == b.norm) return false
        if (!isValidWord(a.word.text) || !isValidWord(b.word.text)) return false
        if (!isOrthographicallyConfusable(a.norm, b.norm)) return false
        return !isAmbiguous(a, b)
    }

    fun areConfusable(a: Word, b: Word): Boolean {
        if (a.id == b.id) return false
        val normA = normalizeWord(a.text)
        val normB = normalizeWord(b.text)
        if (normA == normB || !isValidWord(a.text) || !isValidWord(b.text)) return false
        return isOrthographicallyConfusable(normA, normB)
    }

    fun hasConfusablePartner(word: Word, pool: Pool): Boolean =
        pickConfusablePartners(word, pool, limit = 1).isNotEmpty()

    fun pickConfusablePartners(target: Word, pool: Pool, limit: Int = 3): List<Word> {
        if (limit <= 0) return emptyList()
        val entry = pool.entryOf(target)
            ?: Pool.Entry(target, normalizeWord(target.text), coreGloss(target.meaning), posUnits(target.pos))
        if (entry.norm.length < 3 || !isValidEntry(entry)) return emptyList()
        return pool.nearValidEntries(entry)
            .asSequence()
            .filter { isConfusableEntries(entry, it) }
            .map { candidate ->
                val dl = damerauLevenshtein(entry.norm, candidate.norm)
                val ortho = orthoScore(entry, candidate)
                Triple(candidate.word, dl, ortho)
            }
            .sortedWith(compareBy<Triple<Word, Int, Double>> { it.second }.thenByDescending { it.third }.thenBy { it.first.ord })
            .take(limit)
            .map { it.first }
            .toList()
    }

    fun findConfusables(target: Word, candidates: List<Word>, limit: Int = 3): List<Word> {
        if (limit <= 0) return emptyList()
        val targetNorm = normalizeWord(target.text)
        if (targetNorm.length < 3 || !isValidWord(target.text)) return emptyList()
        val targetEntry = Pool.Entry(target, targetNorm, coreGloss(target.meaning), posUnits(target.pos))
        return candidates
            .asSequence()
            .filter { it.id != target.id && abs(it.text.length - target.text.length) <= 3 }
            .map { candidate ->
                candidate to Pool.Entry(candidate, normalizeWord(candidate.text), coreGloss(candidate.meaning), posUnits(candidate.pos))
            }
            .filter { (_, entry) ->
                entry.norm != targetNorm &&
                    isValidWord(entry.word.text) &&
                    isOrthographicallyConfusable(targetNorm, entry.norm)
            }
            .map { (candidate, entry) ->
                val dl = damerauLevenshtein(targetNorm, entry.norm)
                val ortho = orthoScore(targetEntry, entry)
                Triple(candidate, dl, ortho)
            }
            .sortedWith(compareBy<Triple<Word, Int, Double>> { it.second }.thenByDescending { it.third }.thenBy { it.first.ord })
            .take(limit)
            .map { it.first }
            .toList()
    }
}
