package com.worddrill.app.domain.text

object Pos {

    private val MODAL_V = Regex("^modal\\s*v\\.?$", RegexOption.IGNORE_CASE)
    private val SPACES = Regex("\\s+")

    private val UNITS = mapOf(
        "a" to "adj",
        "adj" to "adj",
        "ad" to "adv",
        "adv" to "adv",
        "n" to "n",
        "v" to "v",
        "vt" to "vt",
        "vi" to "vi",
        "prep" to "prep",
        "conj" to "conj",
        "pron" to "pron",
        "num" to "num",
        "art" to "art",
        "int" to "int",
        "interj" to "int",
        "interjection" to "int",
        "aux" to "aux",
        "modal" to "modal v",
    )

    fun normalize(raw: String): String {
        val text = raw.trim()
        if (text.isEmpty()) return ""
        if (MODAL_V.matches(text)) return "modal v."

        val parts = text.split('&', '/', ',').map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return text

        val out = LinkedHashSet<String>()
        var recognized = false
        for (part in parts) {
            val unit = UNITS[key(part)]
            if (unit == null) {
                out.add(part)
            } else {
                recognized = true
                out.add("$unit.")
            }
        }
        if (!recognized) return text
        return out.joinToString("&")
    }

    fun normalizeMeaning(meaning: String): String {
        var text = meaning
        text = Regex("(^|[\\s,，;；/])a\\.").replace(text) { m -> m.groupValues[1] + "adj." }
        text = Regex("(^|[\\s,，;；/])ad\\.").replace(text) { m -> m.groupValues[1] + "adv." }
        text = Regex("\\bvnum\\.", RegexOption.IGNORE_CASE).replace(text, "num.")
        return text
    }

    fun units(raw: String): Set<String> {
        val text = raw.trim()
        if (text.isEmpty()) return emptySet()
        val out = HashSet<String>()
        for (part in text.split('&', '/', ',')) {
            val unitKey = key(part)
            if (unitKey.isEmpty()) continue
            out.add(UNITS[unitKey] ?: unitKey)
        }
        return out
    }

    fun matchesFilter(raw: String, filter: String): Boolean {
        if (filter.isBlank()) return true
        val target = UNITS[key(filter)] ?: return false
        val set = units(raw)
        return if (target == "v") {
            set.any { it == "v" || it == "vt" || it == "vi" }
        } else {
            target in set
        }
    }

    private fun key(part: String): String =
        part.trim().lowercase().removeSuffix(".").replace(SPACES, " ").trim()
}
