package com.worddrill.app.domain.parser

import com.worddrill.app.domain.text.Pos
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VocabMarkdownParserTest {

    @Test
    fun parsesMarkdownTablesAndPosNormalizes() {
        val md = """
            | # | 英文 | 词性 | 汉语 |
            |---|---|---|---|
            | 1 | pick out | 动词短语 | 精心挑选 |
            | 2 | **ability** | `n.` | 能力 |
            | 3 | ability | n. | 重复应跳过 |
            | abandon | v. | 放弃 |
        """.trimIndent()
        val parsed = VocabMarkdownParser.parse(md)
        assertEquals(3, parsed.size)
        assertEquals("pick out", parsed[0].word)
        assertEquals("ability", parsed[1].word)
        assertEquals("abandon", parsed[2].word)

        assertEquals("adj.&adv.", Pos.normalize("a./ad."))
        assertTrue(Pos.matchesFilter("vt.", "v"))
    }
}
