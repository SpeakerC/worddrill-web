package com.worddrill.app.domain.quiz

class PracticeQueue {

    var items: MutableList<QuizItem> = mutableListOf()
        private set

    var plannedTotal: Int = 0
        private set

    var builtAll: Boolean = false
        private set

    fun reset(items: MutableList<QuizItem>, plannedTotal: Int) {
        this.items = items
        this.plannedTotal = plannedTotal
        builtAll = false
    }

    fun append(more: List<QuizItem>) {
        items += more
        plannedTotal = maxOf(plannedTotal, items.size)
    }

    fun markBuilt() {
        builtAll = true
        plannedTotal = maxOf(plannedTotal, items.size)
    }

    fun truncate() {
        builtAll = true
        plannedTotal = items.size
    }

    fun removeAt(index: Int) {
        if (index !in items.indices) return
        items.removeAt(index)
        if (plannedTotal > items.size) plannedTotal--
    }

    fun insertAt(index: Int, item: QuizItem) {
        val safe = index.coerceIn(0, items.size)
        items.add(safe, item)
        plannedTotal = maxOf(plannedTotal, items.size)
    }

    fun replaceAt(index: Int, item: QuizItem) {
        if (index in items.indices) items[index] = item
    }

    fun requeue(item: QuizItem) {
        items += item
        plannedTotal = maxOf(plannedTotal, items.size)
    }

    fun removeLastIfMatching(wordId: Long): Boolean {
        val last = items.lastOrNull() ?: return false
        if (last.word.id != wordId) return false
        items.removeAt(items.lastIndex)
        if (plannedTotal > items.size) plannedTotal--
        return true
    }

    fun next(index: Int): Next {
        val next = index + 1
        return when {
            next < items.size -> Next.Show(next)
            builtAll -> Next.Finish
            else -> Next.Wait
        }
    }

    sealed interface Next {
        data class Show(val index: Int) : Next
        data object Wait : Next
        data object Finish : Next
    }
}
