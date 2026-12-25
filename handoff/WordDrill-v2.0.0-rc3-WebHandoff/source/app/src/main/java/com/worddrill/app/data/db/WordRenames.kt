package com.worddrill.app.data.db

import android.content.Context
import org.json.JSONObject

object WordRenames {

    private const val ASSET = "word_renames.json"

    private class Table(val lookup: Map<String, String>, val count: Int)

    @Volatile
    private var cache: Table? = null

    fun canonical(context: Context, word: String): String {
        val raw = word.trim()
        if (raw.isEmpty()) return raw
        val table = load(context).lookup
        if (table.isEmpty()) return raw
        val lower = raw.lowercase()
        table[lower]?.let { return it }
        table[fold(lower)]?.let { return it }
        return raw
    }

    fun size(context: Context): Int = load(context).count

    fun normalizeKey(word: String): String = fold(word.trim())

    private fun load(context: Context): Table {
        cache?.let { return it }
        synchronized(this) {
            cache?.let { return it }
            val table = readAsset(context)
            cache = table
            return table
        }
    }

    private fun readAsset(context: Context): Table = runCatching {
        val text = context.applicationContext.assets
            .open(ASSET)
            .bufferedReader(Charsets.UTF_8)
            .use { it.readText() }
        val root = JSONObject(text)
        val pairs = buildMap {
            for (key in root.keys()) {
                val target = root.optString(key).trim()
                if (target.isEmpty()) continue
                val normalizedKey = key.trim().lowercase()
                put(normalizedKey, target)
                put(fold(normalizedKey), target)
            }
        }
        Table(pairs, root.length())
    }.getOrDefault(Table(emptyMap(), 0))

    private fun fold(word: String): String = word
        .lowercase()
        .replace("*", "")
        .replace('ˈ', '\'')
        .replace('ˌ', '\'')
        .replace("--", "-")
        .replace(Regex("\\s*-\\s*"), "-")
        .replace(Regex("\\s+"), " ")
        .trim()
}
