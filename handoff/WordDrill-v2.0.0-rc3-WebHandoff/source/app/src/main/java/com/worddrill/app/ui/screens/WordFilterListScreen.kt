package com.worddrill.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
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
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.model.WordFilter
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import kotlinx.coroutines.launch

@Composable
fun WordFilterListScreen(
    title: String,
    filter: WordFilter,
    container: AppContainer,
    bookId: Long,
    onBack: () -> Unit,
    onPracticeWords: ((LongArray) -> Unit)? = null,
) {
    val p = WordDrillThemeTokens.palette
    val scope = rememberCoroutineScope()
    var words by remember { mutableStateOf<List<Word>>(emptyList()) }

    fun reload() {
        scope.launch {
            words = container.wordBookRepository.words(bookId, filter)
        }
    }

    LaunchedEffect(bookId, filter) { reload() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = WordDrillDimens.ScreenPadding),
    ) {
                SubScreenTopBar(
                    title = "$title (${words.size})",
                    onBack = onBack,
                    trailing = if (filter == WordFilter.BLOCKED && words.isNotEmpty()) {
                        {
                            TextButton(
                                onClick = {
                                    scope.launch {
                                        container.wordBookRepository.unblockAll(bookId)
                                        reload()
                                    }
                                },
                            ) { Text("全部恢复") }
                        }
                    } else null,
                )

                if (words.isEmpty()) {
                    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Text("暂无词条", color = p.textSecondary)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(bottom = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(words, key = { it.id }) { w ->
                            GlassCard {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = w.text,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = p.textPrimary,
                                        )
                                        Text(w.meaningWithPos, fontSize = 13.sp, color = p.textSecondary)
                                    }
                                    if (filter == WordFilter.STARRED) {
                                        TextButton(
                                            onClick = {
                                                scope.launch {
                                                    container.wordBookRepository.setStar(w.id, false)
                                                    reload()
                                                }
                                            },
                                        ) { Text("取消星标", color = p.textSecondary) }
                                    } else if (filter == WordFilter.BLOCKED) {
                                        TextButton(
                                            onClick = {
                                                scope.launch {
                                                    container.wordBookRepository.setBlocked(w.id, false)
                                                    reload()
                                                }
                                            },
                                        ) { Text("恢复") }
                                    }
                                }
                            }
                        }
                    }

                    if (filter == WordFilter.STARRED && onPracticeWords != null) {
                        Button(
                            onClick = { onPracticeWords(words.map { it.id }.toLongArray()) },
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 16.dp)
                                .height(50.dp),
                            shape = RoundedCornerShape(25.dp),
                        ) {
                            Text("练习星标词汇 (${words.size})")
                        }
                    }
                }
    }
}
