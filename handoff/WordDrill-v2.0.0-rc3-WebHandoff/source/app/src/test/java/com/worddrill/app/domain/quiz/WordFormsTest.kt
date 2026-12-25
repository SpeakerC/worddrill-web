package com.worddrill.app.domain.quiz

import com.worddrill.app.domain.model.Word
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WordFormsTest {

    @Test
    fun producesPastAndIrregularPlurals() {
        assertEquals("went", WordForms.pastForm("go"))
        assertEquals("stopped", WordForms.pastForm("stop"))
        assertEquals("visited", WordForms.pastForm("visit"))
        assertEquals("studied", WordForms.pastForm("study"))
        assertEquals("children", WordForms.questionFor(Word(1, 1, 1, "child", "n.", "孩子", false))?.answer)
        assertNull(WordForms.questionFor(Word(2, 1, 2, "book", "n.", "书", false)))
    }
}
