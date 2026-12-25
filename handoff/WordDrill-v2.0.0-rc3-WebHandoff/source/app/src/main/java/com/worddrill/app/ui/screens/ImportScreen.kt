package com.worddrill.app.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import com.worddrill.app.ui.components.AppConfirmSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Book
import com.worddrill.app.domain.parser.VocabEntry
import com.worddrill.app.domain.parser.VocabMarkdownParser
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PillChoiceChip
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.SmartParser
import com.worddrill.app.util.TextFiles
import kotlinx.coroutines.launch

@Composable
fun ImportScreen(
    container: AppContainer,
    books: List<Book>,
    initialSharedText: String?,
    onBack: () -> Unit,
    onImported: (bookId: Long, message: String) -> Unit,
    onNotice: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()

    var bookName by remember { mutableStateOf("自组词汇库") }
    var targetExistingBookId by remember { mutableStateOf<Long?>(null) }
    var rawText by remember { mutableStateOf(initialSharedText.orEmpty()) }
    var parsedEntries by remember { mutableStateOf<List<VocabEntry>>(emptyList()) }
    var aiParsing by remember { mutableStateOf(false) }
    var aiProgressText by remember { mutableStateOf("") }
    var showAiConfirm by remember { mutableStateOf(false) }

    LaunchedEffect(initialSharedText) {
        if (!initialSharedText.isNullOrBlank()) {
            rawText = initialSharedText
            parsedEntries = VocabMarkdownParser.parse(initialSharedText)
        }
    }

    val openFileLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                val content = TextFiles.read(context, uri)
                val name = TextFiles.displayName(context, uri).substringBeforeLast('.')
                content to name
            }.onSuccess { (content, name) ->
                rawText = content
                if (name.isNotBlank()) bookName = name
                parsedEntries = VocabMarkdownParser.parse(content)
                onNotice("已读取文件，识别到 ${parsedEntries.size} 条词汇")
            }.onFailure {
                onNotice("读取失败：${it.message}")
            }
        }
    }

    val promptText = context.getString(R.string.import_prompt_text)

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .imePadding(),
        contentPadding = PaddingValues(
            start = WordDrillDimens.ScreenPadding,
            end = WordDrillDimens.ScreenPadding,
            top = 6.dp,
            bottom = 24.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(WordDrillDimens.CardGap),
    ) {
                item {
                    SubScreenTopBar(title = "导入词汇表", onBack = onBack)
                }

                item {
                    GlassCard {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text("目标词库", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = p.textPrimary)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                PillChoiceChip(
                                    selected = targetExistingBookId == null,
                                    label = "新建词库",
                                    onClick = { targetExistingBookId = null },
                                )
                                books.filter { !it.builtin }.forEach { book ->
                                    PillChoiceChip(
                                        selected = targetExistingBookId == book.id,
                                        label = "追加：${book.name}",
                                        onClick = { targetExistingBookId = book.id },
                                    )
                                }
                            }
                            if (targetExistingBookId == null) {
                                OutlinedTextField(
                                    value = bookName,
                                    onValueChange = { bookName = it },
                                    label = { Text("词库名称") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(WordDrillDimens.RadiusSmall),
                                )
                            }
                        }
                    }
                }

                item {
                    GlassCard {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = { openFileLauncher.launch(arrayOf("text/*", "application/octet-stream")) },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("选文件 (.md/.txt)")
                                }
                                OutlinedButton(
                                    onClick = {
                                        val clip = clipboard.getText()?.text.orEmpty()
                                        if (clip.isBlank()) {
                                            onNotice("剪贴板为空")
                                        } else {
                                            rawText = clip
                                            parsedEntries = VocabMarkdownParser.parse(clip)
                                        }
                                    },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("粘贴剪贴板")
                                }
                            }

                            OutlinedTextField(
                                value = rawText,
                                onValueChange = {
                                    rawText = it
                                    parsedEntries = VocabMarkdownParser.parse(it)
                                },
                                label = { Text("词汇表文本（英文 | 词性 | 汉语）") },
                                minLines = 6,
                                maxLines = 12,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(WordDrillDimens.RadiusSmall),
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                TextButton(
                                    onClick = {
                                        clipboard.setText(AnnotatedString(promptText))
                                        onNotice("AI 提示词已复制")
                                    },
                                ) {
                                    Text("复制 AI 提示词")
                                }
                                OutlinedButton(
                                    onClick = {
                                        if (rawText.isBlank()) onNotice("请先粘贴需要整理的词汇")
                                        else showAiConfirm = true
                                    },
                                    enabled = !aiParsing,
                                ) {
                                    Text(if (aiParsing) aiProgressText.ifBlank { "整理中…" } else "AI 智能解析")
                                }
                            }
                        }
                    }
                }

                item {
                    GlassCard {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(
                                text = "解析预览：${parsedEntries.size} 条",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.brand,
                            )
                            parsedEntries.take(8).forEach { e ->
                                Text(
                                    text = "${e.word}  ${e.pos}  ${e.meaning}",
                                    fontSize = 12.sp,
                                    color = p.textSecondary,
                                )
                            }
                            if (parsedEntries.size > 8) {
                                Text("……其余 ${parsedEntries.size - 8} 条", fontSize = 11.sp, color = p.textHint)
                            }
                        }
                    }
                }

                item {
                    Button(
                        onClick = {
                            scope.launch {
                                val res = container.wordBookRepository.importEntries(
                                    bookId = targetExistingBookId,
                                    newBookName = if (targetExistingBookId == null) bookName else null,
                                    entries = parsedEntries,
                                )
                                onImported(
                                    res.bookId,
                                    "已导入 ${res.added} 个单词" + if (res.skipped > 0) "（跳过重复 ${res.skipped} 个）" else "",
                                )
                            }
                        },
                        enabled = parsedEntries.isNotEmpty() && !aiParsing,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp),
                        shape = RoundedCornerShape(26.dp),
                    ) {
                        Text("保存导入 (${parsedEntries.size})")
                    }
                }
    }

    if (showAiConfirm) {
        val urls = container.settingsStore.smartParseUrls()
        AppConfirmSheet(
            title = "AI 智能解析",
            message = "内容将发送至 AI 服务整理为标准三字段格式，仅用于本次转换，不保存在服务器。\n\n服务：${urls.firstOrNull() ?: "未配置"}",
            confirmLabel = "开始整理",
            onDismiss = { showAiConfirm = false },
            onConfirm = {
                showAiConfirm = false
                aiParsing = true
                aiProgressText = "正在整理…"
                scope.launch {
                    runCatching {
                        SmartParser.request(urls, rawText) { done, total ->
                            aiProgressText = "整理 $done/$total"
                        }
                    }.onSuccess { result ->
                        rawText = result.markdown
                        parsedEntries = VocabMarkdownParser.parse(result.markdown)
                        onNotice("已整理 ${parsedEntries.size} 条，核对后保存导入")
                    }.onFailure { err ->
                        onNotice("AI 解析失败：${err.message}")
                    }
                    aiParsing = false
                }
            },
        )
    }
}
