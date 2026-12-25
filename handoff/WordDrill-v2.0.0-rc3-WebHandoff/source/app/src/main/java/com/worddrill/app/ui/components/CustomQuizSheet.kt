package com.worddrill.app.ui.components

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Book
import com.worddrill.app.domain.model.CustomQuizFilter
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.QuizSourceScope
import com.worddrill.app.ui.theme.WordDrillThemeTokens

/**
 * 快速筛选组卷底部卡片（从「复习」与「词库」页顶部触发）：
 * 支持按词源范围、词性、熟练度与出题顺序实时组合筛选，显示命中词数并一键开练。
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CustomQuizSheet(
    container: AppContainer,
    selectedBook: Book?,
    defaultMode: PracticeMode,
    ttsEnabled: Boolean,
    onDismiss: () -> Unit,
    onLaunch: (wordIds: LongArray, mode: PracticeMode) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val bookId = selectedBook?.id ?: 1L
    val isBuiltin = selectedBook?.builtin != false

    var source by remember { mutableStateOf(QuizSourceScope.UNLEARNED) }
    var posFilter by remember { mutableStateOf("") }
    var excludeKnown by remember { mutableStateOf(true) }
    var shuffleOrder by remember { mutableStateOf(true) }
    var limit by remember { mutableIntStateOf(20) }
    var mode by remember { mutableStateOf(defaultMode) }
    var matchedIds by remember { mutableStateOf<List<Long>>(emptyList()) }
    var querying by remember { mutableStateOf(true) }

    LaunchedEffect(bookId, source, posFilter, excludeKnown, shuffleOrder) {
        querying = true
        matchedIds = container.wordBookRepository.filterQuizWordIds(
            CustomQuizFilter(
                bookId = bookId,
                source = source,
                excludeKnown = excludeKnown,
                posFilter = posFilter,
                shuffleOrder = shuffleOrder,
                limit = limit,
            ),
        )
        querying = false
    }

    val targetIds = remember(matchedIds, limit) { matchedIds.take(limit) }

    AppBottomSheet(
        onDismissRequest = onDismiss,
        title = "快速筛选组卷",
        subtitle = "词库：${selectedBook?.name ?: "核心词库"} · 多条件组合精准开练",
        trailingHeader = {
            PillBadge(
                text = if (querying) "统计中…" else "命中 ${matchedIds.size} 词",
                containerColor = if (matchedIds.isNotEmpty()) p.brandSoft else p.surfaceVariant,
                contentColor = if (matchedIds.isNotEmpty()) p.brand else p.textSecondary,
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 460.dp)
                .verticalScroll(rememberScrollState())
                .animateContentSize(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("词源范围", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.textSecondary)
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
                verticalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                QuizSourceScope.entries.forEach { scopeItem ->
                    PillChoiceChip(
                        selected = source == scopeItem,
                        label = scopeItem.label,
                        onClick = { source = scopeItem },
                    )
                }
            }

            Text("词性限定", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.textSecondary)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                listOf("" to "全部", "n" to "名词", "v" to "动词", "adj" to "形容词", "adv" to "副词", "prep" to "介词")
                    .forEach { (key, label) ->
                        PillChoiceChip(
                            selected = posFilter == key,
                            label = label,
                            onClick = { posFilter = key },
                        )
                    }
            }

            Text("组卷题型", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.textSecondary)
            val availableModes = remember(ttsEnabled, isBuiltin) {
                PracticeMode.entries.filter { m ->
                    (!m.needsTts || ttsEnabled) &&
                        (isBuiltin || (m != PracticeMode.EX_SPELL && m != PracticeMode.FORM))
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                availableModes.forEach { m ->
                    PillChoiceChip(
                        selected = mode == m,
                        label = m.label,
                        onClick = { mode = m },
                    )
                }
            }

            Text("抽取题量", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.textSecondary)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                listOf(10, 20, 30, 50, 100).forEach { cnt ->
                    PillChoiceChip(
                        selected = limit == cnt,
                        label = "${cnt}词",
                        onClick = { limit = cnt },
                    )
                }
            }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                color = p.surfaceContainer,
                border = BorderStroke(1.dp, p.divider),
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("排除已掌握单词", fontSize = 14.sp, fontWeight = FontWeight.Medium, color = p.textPrimary)
                            Text("专注未掌握或待巩固词汇", fontSize = 11.5.sp, color = p.textSecondary)
                        }
                        Switch(checked = excludeKnown, onCheckedChange = { excludeKnown = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("随机乱序出题", fontSize = 14.sp, fontWeight = FontWeight.Medium, color = p.textPrimary)
                            Text("关闭则按词库自然顺序推送", fontSize = 11.5.sp, color = p.textSecondary)
                        }
                        Switch(checked = shuffleOrder, onCheckedChange = { shuffleOrder = it })
                    }
                }
            }
        }

        SheetActionRow(
            dismissLabel = "取消",
            onDismiss = onDismiss,
            confirmLabel = if (targetIds.isNotEmpty()) {
                "立即开练 (${targetIds.size} 词)"
            } else {
                "暂无匹配单词"
            },
            confirmEnabled = !querying && targetIds.isNotEmpty(),
            onConfirm = {
                val ids = targetIds.toLongArray()
                onDismiss()
                onLaunch(ids, mode)
            },
        )
    }
}
