package com.worddrill.app.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.LearnedScope
import com.worddrill.app.domain.model.LearnedStats
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.model.WordFilter
import com.worddrill.app.domain.model.WordProgress
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PillChoiceChip
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import kotlinx.coroutines.launch

@Composable
fun LearnedScreen(
    container: AppContainer,
    bookId: Long,
    onBack: () -> Unit,
    onNotice: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val scope = rememberCoroutineScope()
    var filterScope by remember { mutableStateOf(LearnedScope.ALL) }
    var stats by remember { mutableStateOf(LearnedStats(0, 0, 0, 0, 0)) }
    var words by remember { mutableStateOf<List<Word>>(emptyList()) }
    var progress by remember { mutableStateOf<Map<Long, WordProgress>>(emptyMap()) }

    fun reload() {
        scope.launch {
            stats = container.reviewRepository.learnedStats(bookId)
            val allLearned = container.wordBookRepository.words(bookId, WordFilter.LEARNED, limit = 2000)
            val prog = container.reviewRepository.progressFor(allLearned.map { it.id }.toLongArray())
            progress = prog
            words = when (filterScope) {
                LearnedScope.ALL -> allLearned
                LearnedScope.LEARNING -> allLearned.filter {
                    val lv = prog[it.id]?.level ?: 0
                    !it.known && lv in 1..4
                }
                LearnedScope.MASTERED -> allLearned.filter {
                    it.known || (prog[it.id]?.level ?: 0) >= 5
                }
                LearnedScope.WEAK -> allLearned.filter {
                    val pr = prog[it.id]
                    !it.known && pr != null && (pr.wrong > 0 || pr.lapses >= 2)
                }
            }
        }
    }

    LaunchedEffect(bookId, filterScope) { reload() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = WordDrillDimens.ScreenPadding),
    ) {
                SubScreenTopBar(
                    title = "已学过",
                    subtitle = "已学 ${stats.learned}/${stats.total} · 掌握 ${stats.mastered} · 易忘 ${stats.weak}",
                    onBack = onBack,
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    LearnedScope.entries.forEach { sc ->
                        PillChoiceChip(
                            selected = filterScope == sc,
                            label = sc.label,
                            onClick = { filterScope = sc },
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                if (words.isEmpty()) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("暂无匹配词条", color = p.textSecondary)
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(bottom = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(words, key = { it.id }) { word ->
                            val pr = progress[word.id]
                            GlassCard {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(
                                        modifier = Modifier.weight(1f),
                                        verticalArrangement = Arrangement.spacedBy(3.dp),
                                    ) {
                                        Text(
                                            text = word.text,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = p.textPrimary,
                                        )
                                        Text(
                                            text = word.meaningWithPos,
                                            fontSize = 13.sp,
                                            color = p.textSecondary,
                                        )
                                        val meta = when {
                                            word.known -> "已标「太简单，不再练」"
                                            pr != null -> "练 ${pr.times} 次 · Lv.${pr.level}" +
                                                if (pr.wrong > 0) " · 错 ${pr.wrong} 次" else ""
                                            else -> ""
                                        }
                                        if (meta.isNotEmpty()) {
                                            Text(meta, fontSize = 11.sp, color = p.textHint)
                                        }
                                    }
                                    if (word.known) {
                                        TextButton(
                                            onClick = {
                                                scope.launch {
                                                    container.wordBookRepository.setKnown(word.id, false)
                                                    onNotice("已恢复「${word.text}」参与练习")
                                                    reload()
                                                }
                                            },
                                        ) { Text("恢复练习") }
                                    } else {
                                        TextButton(
                                            onClick = {
                                                scope.launch {
                                                    container.wordBookRepository.setBlocked(word.id, true)
                                                    onNotice("已屏蔽「${word.text}」")
                                                    reload()
                                                }
                                            },
                                        ) { Text("屏蔽", color = p.textSecondary) }
                                    }
                                }
                            }
                        }
                    }
                }
    }
}
