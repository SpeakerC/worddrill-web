package com.worddrill.app.ui.screens

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import com.worddrill.app.ui.components.AppBottomSheet
import com.worddrill.app.ui.components.AppConfirmSheet
import com.worddrill.app.ui.components.SheetOptionCard
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.CsvFormat
import com.worddrill.app.domain.model.MistakeItem
import com.worddrill.app.domain.model.MistakeSort
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PillChoiceChip
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import kotlinx.coroutines.launch

@Composable
fun MistakesScreen(
    container: AppContainer,
    bookId: Long,
    onBack: () -> Unit,
    onPracticeWords: (LongArray) -> Unit,
    onNotice: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var sort by remember { mutableStateOf(MistakeSort.RECENT) }
    var items by remember { mutableStateOf<List<MistakeItem>>(emptyList()) }
    var showClearDialog by remember { mutableStateOf(false) }
    var showCsvDialog by remember { mutableStateOf(false) }
    var pendingCsv by remember { mutableStateOf("") }

    fun reload() {
        scope.launch {
            items = container.reviewRepository.mistakes(bookId, sort)
        }
    }

    LaunchedEffect(bookId, sort) {
        reload()
    }

    val saveCsvLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("text/csv"),
    ) { uri ->
        if (uri == null || pendingCsv.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(pendingCsv.toByteArray(Charsets.UTF_8))
                }
            }.onSuccess {
                onNotice("已导出 ${items.size} 个错题")
            }.onFailure {
                onNotice("导出失败：${it.message}")
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = WordDrillDimens.ScreenPadding),
    ) {
                SubScreenTopBar(
                    title = "错题本 (${items.size})",
                    onBack = onBack,
                    trailing = if (items.isNotEmpty()) {
                        {
                            Row {
                                TextButton(onClick = { showCsvDialog = true }) { Text("导出CSV") }
                                TextButton(onClick = { showClearDialog = true }) { Text("清空", color = p.wrong) }
                            }
                        }
                    } else null,
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    MistakeSort.entries.forEach { option ->
                        PillChoiceChip(
                            selected = sort == option,
                            label = option.label,
                            onClick = { sort = option },
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                if (items.isEmpty()) {
                    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Text("暂无错题", color = p.textSecondary, fontSize = 15.sp)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(bottom = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(items, key = { it.word.id }) { item ->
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
                                            text = item.word.text,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = p.textPrimary,
                                        )
                                        Text(
                                            text = item.word.meaningWithPos,
                                            fontSize = 13.sp,
                                            color = p.textSecondary,
                                        )
                                        Text(
                                            text = "错 ${item.wrongCount} 次 · 已连对 ${item.streak}/2 次 · Lv.${item.level}",
                                            fontSize = 11.sp,
                                            color = p.textHint,
                                        )
                                    }
                                    TextButton(
                                        onClick = {
                                            scope.launch {
                                                container.reviewRepository.removeMistake(item.word.id)
                                                reload()
                                            }
                                        },
                                    ) {
                                        Text("移出", color = p.textSecondary)
                                    }
                                }
                            }
                        }
                    }

                    Button(
                        onClick = { onPracticeWords(items.map { it.word.id }.toLongArray()) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 16.dp)
                            .height(50.dp),
                        shape = RoundedCornerShape(25.dp),
                    ) {
                        Text("练习错题 (${items.size})")
                    }
                }
    }

    if (showClearDialog) {
        AppConfirmSheet(
            title = "清空错题本",
            message = "删除当前词库的错题记录，单词与复习进度不受影响。",
            confirmLabel = "确认清空",
            destructive = true,
            onDismiss = { showClearDialog = false },
            onConfirm = {
                showClearDialog = false
                scope.launch {
                    container.reviewRepository.clearMistakes(bookId)
                    reload()
                }
            },
        )
    }

    if (showCsvDialog) {
        AppBottomSheet(
            onDismissRequest = { showCsvDialog = false },
            title = "导出 CSV 版式",
            subtitle = "选择适合的表格字段格式",
        ) {
            CsvFormat.entries.forEach { fmt ->
                SheetOptionCard(
                    title = fmt.label,
                    selected = false,
                    onClick = {
                        showCsvDialog = false
                        scope.launch {
                            pendingCsv = container.backupRepository.mistakesCsv(bookId, fmt)
                            saveCsvLauncher.launch("worddrill-mistakes.csv")
                        }
                    },
                )
            }
        }
    }
}
