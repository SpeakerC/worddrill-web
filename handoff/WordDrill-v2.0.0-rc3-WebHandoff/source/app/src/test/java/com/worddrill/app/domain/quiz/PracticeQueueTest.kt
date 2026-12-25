package com.worddrill.app.domain.quiz

import com.worddrill.app.domain.model.Word
import org.junit.Assert.assertEquals
import org.junit.Test

class PracticeQueueTest {

    private fun item(id: Long) = QuizItem(
        word = Word(id, 1, id.toInt(), "w$id", "n.", "m$id", false),
        prompt = "w$id",
        answer = "m$id",
    )

    @Test
    fun tracksWaitingBuiltAndRequeue() {
        val q = PracticeQueue()
        q.reset(mutableListOf(item(1)), plannedTotal = 2)
        assertEquals(PracticeQueue.Next.Wait, q.next(0))

        q.append(listOf(item(2)))
        q.markBuilt()
        assertEquals(PracticeQueue.Next.Show(1), q.next(0))
        assertEquals(PracticeQueue.Next.Finish, q.next(1))

        q.requeue(item(1))
        assertEquals(3, q.plannedTotal)
        assertEquals(PracticeQueue.Next.Show(2), q.next(1))
    }
}
