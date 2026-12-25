package com.worddrill.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.data.prefs.SettingsSnapshot
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Book
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.text.Pos
import com.worddrill.app.ui.MainUiState
import com.worddrill.app.ui.components.AppBottomSheet
import com.worddrill.app.ui.components.AppConfirmSheet
import com.worddrill.app.ui.components.ConfusableComparisonCard
import com.worddrill.app.ui.components.FrostedCircleButton
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.PillChoiceChip
import com.worddrill.app.ui.components.SheetActionRow
import com.worddrill.app.ui.components.SheetOptionCard
import com.worddrill.app.ui.components.WordNoteBanner
import com.worddrill.app.ui.components.WordNoteDialog
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.ApkDownloader
import com.worddrill.app.util.ExampleClient
import kotlinx.coroutines.launch

@Composable
fun LibraryScreen(
    container: AppContainer,
    state: MainUiState,
    settings: SettingsSnapshot,
    onSelectBook: (Book) -> Unit,
    onSearchChange: (String) -> Unit,
    onToggleStar: (Word) -> Unit,
    onOpenImport: () -> Unit,
    onOpenCustomQuiz: () -> Unit,
    onPracticeWord: (Long) -> Unit,
    onRefreshAll: () -> Unit,
    onNotice: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val scope = rememberCoroutineScope()

    var selectedLetter by remember { mutableStateOf("") }
    var selectedPos by remember { mutableStateOf("") }
    var showFilterSheet by remember { mutableStateOf(false) }
    var showManageDialog by remember { mutableStateOf(false) }
    var showRedeployConfirm by remember { mutableStateOf(false) }
    var storageLabel by remember { mutableStateOf("") }
    var detailWord by remember { mutableStateOf<Word?>(null) }
    var editingNoteWord by remember { mutableStateOf<Word?>(null) }
    var confusables by remember { mutableStateOf<List<Word>>(emptyList()) }
    var selectedConfusable by remember { mutableStateOf<Word?>(null) }
    var generatingExample by remember { mutableStateOf(false) }

    LaunchedEffect(detailWord?.id) {
        val w = detailWord ?: return@LaunchedEffect
        val list = container.wordBookRepository.confusableWords(w.id)
        confusables = list
        selectedConfusable = list.firstOrNull()
    }

    val filteredWords = remember(state.libraryWords, selectedLetter, selectedPos) {
        state.libraryWords.filter { w ->
            val letterOk = selectedLetter.isEmpty() || w.text.startsWith(selectedLetter, ignoreCase = true)
            val posOk = selectedPos.isEmpty() || Pos.matchesFilter(w.pos, selectedPos)
            letterOk && posOk
        }
    }

    val filterActive = selectedLetter.isNotEmpty() || selectedPos.isNotEmpty()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = WordDrillDimens.ScreenPadding),
    ) {
        Spacer(Modifier.height(16.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "词库",
                fontSize = 26.sp,
                fontWeight = FontWeight.Bold,
                color = p.textPrimary,
                letterSpacing = (-0.4).sp,
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    onClick = onOpenCustomQuiz,
                    shape = RoundedCornerShape(50),
                    color = p.brandSoft,
                    border = BorderStroke(1.dp, p.brand.copy(alpha = 0.35f)),
                    shadowElevation = 0.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_tune),
                            contentDescription = "筛选组卷",
                            tint = p.brand,
                            modifier = Modifier.size(15.dp),
                        )
                        Text(
                            text = "组卷",
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.brand,
                        )
                    }
                }
                FrostedCircleButton(
                    iconRes = R.drawable.ic_filter,
                    contentDescription = "筛选",
                    active = filterActive,
                    onClick = { showFilterSheet = true },
                )
                FrostedCircleButton(
                    iconRes = R.drawable.ic_cloud_upload,
                    contentDescription = "导入词表",
                    onClick = onOpenImport,
                )
                FrostedCircleButton(
                    iconRes = R.drawable.ic_book,
                    contentDescription = "词库管理",
                    onClick = {
                        scope.launch {
                            storageLabel = ApkDownloader.formatSize(container.backupRepository.storageBytes())
                            showManageDialog = true
                        }
                    },
                )
            }
        }
        Spacer(Modifier.height(12.dp))

        OutlinedTextField(
            value = state.libraryQuery,
            onValueChange = onSearchChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            shape = RoundedCornerShape(50),
            placeholder = { Text("搜索单词或释义", color = p.textHint, fontSize = 14.sp) },
            leadingIcon = {
                Icon(
                    painter = painterResource(R.drawable.ic_search),
                    contentDescription = null,
                    tint = p.textSecondary,
                    modifier = Modifier.size(20.dp),
                )
            },
            trailingIcon = {
                if (state.libraryQuery.isNotEmpty()) {
                    IconButton(onClick = { onSearchChange("") }) {
                        Icon(
                            painter = painterResource(R.drawable.ic_close),
                            contentDescription = "清空",
                            tint = p.textHint,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            },
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = p.surface,
                unfocusedContainerColor = p.glassCard,
                focusedBorderColor = p.brand,
                unfocusedBorderColor = p.glassStroke,
            ),
        )

        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            state.books.forEach { book ->
                val selected = book.id == state.selectedBook?.id
                PillChoiceChip(
                    selected = selected,
                    label = "${book.name} · ${book.wordCount}",
                    onClick = { onSelectBook(book) },
                )
            }
        }

        if (filterActive) {
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (selectedPos.isNotEmpty()) {
                    Surface(
                        onClick = { selectedPos = "" },
                        shape = RoundedCornerShape(50),
                        color = p.brandContainer,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text("词性: $selectedPos", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = p.brand)
                            Icon(painterResource(R.drawable.ic_close), "清除", tint = p.brand, modifier = Modifier.size(14.dp))
                        }
                    }
                }
                if (selectedLetter.isNotEmpty()) {
                    Surface(
                        onClick = { selectedLetter = "" },
                        shape = RoundedCornerShape(50),
                        color = p.brandContainer,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text("首字母: $selectedLetter", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = p.brand)
                            Icon(painterResource(R.drawable.ic_close), "清除", tint = p.brand, modifier = Modifier.size(14.dp))
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(10.dp))
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(filteredWords, key = { it.id }) { word ->
                val ipa = word.phonetic(settings.accent)
                GlassCard(cornerRadius = 20.dp, onClick = { detailWord = word }) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = word.text,
                                fontSize = 17.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.textPrimary,
                            )
                            if (ipa.isNotBlank()) {
                                PillBadge(
                                    text = "/$ipa/",
                                    containerColor = p.surfaceVariant,
                                    contentColor = p.textSecondary,
                                )
                            }
                            if (word.pos.isNotBlank()) {
                                PillBadge(
                                    text = word.pos,
                                    containerColor = p.brandSoft,
                                    contentColor = p.brand,
                                )
                            }
                            Spacer(Modifier.weight(1f))
                            if (word.hasNote) {
                                PillBadge(
                                    text = "笔记",
                                    containerColor = p.warmBg,
                                    contentColor = p.accent,
                                )
                            }
                            if (word.known) {
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(p.correct),
                                )
                            }
                            IconButton(
                                onClick = { onToggleStar(word) },
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(
                                    painter = painterResource(
                                        if (word.starred) R.drawable.ic_star_filled else R.drawable.ic_star_outline,
                                    ),
                                    contentDescription = if (word.starred) "取消星标" else "星标",
                                    tint = if (word.starred) p.star else p.textHint,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }

                        Text(
                            text = if (word.pos.isNotBlank()) word.meaning else word.meaningWithPos,
                            fontSize = 14.sp,
                            color = p.textPrimary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )

                        if (word.hasNote) {
                            Text(
                                text = "助记：${word.note}",
                                fontSize = 12.sp,
                                color = p.accent,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        if (word.hasPhrase) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = p.surfaceVariant.copy(alpha = 0.6f),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    text = "搭配：${word.phraseEn}  ${word.phraseZh}",
                                    fontSize = 12.sp,
                                    color = p.textSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    detailWord?.let { w ->
        AppBottomSheet(onDismissRequest = { detailWord = null }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(w.text, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = p.textPrimary)
                        val us = w.phoneticUs
                        val uk = w.phoneticUk
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (w.pos.isNotBlank()) {
                                PillBadge(w.pos, p.brandSoft, p.brand)
                            }
                            if (us.isNotBlank()) {
                                PillBadge("美 /$us/", p.surfaceVariant, p.textSecondary)
                            }
                            if (uk.isNotBlank()) {
                                PillBadge("英 /$uk/", p.surfaceVariant, p.textSecondary)
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FrostedCircleButton(
                            iconRes = R.drawable.ic_volume_up,
                            contentDescription = "发音",
                            tint = p.brand,
                            onClick = { container.ttsManager.speakIgnoringToggle(w.text) },
                        )
                        FrostedCircleButton(
                            iconRes = if (w.starred) R.drawable.ic_star_filled else R.drawable.ic_star_outline,
                            contentDescription = "星标",
                            tint = if (w.starred) p.star else p.textSecondary,
                            onClick = {
                                onToggleStar(w)
                                detailWord = w.copy(starred = !w.starred)
                            },
                        )
                    }
                }

                Text(w.meaningWithPos, fontSize = 16.sp, color = p.textPrimary)

                if (w.hasPhrase) {
                    PillBadge(
                        text = "固定搭配：${w.phraseEn} ${w.phraseZh}",
                        containerColor = p.brandSoft,
                        contentColor = p.brand,
                    )
                }

                if (w.hasExample) {
                    GlassCard(cornerRadius = 16.dp) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(w.exampleEn, fontSize = 14.sp, color = p.textPrimary)
                            if (w.exampleZh.isNotBlank()) Text(w.exampleZh, fontSize = 13.sp, color = p.textSecondary)
                        }
                    }
                } else {
                    OutlinedButton(
                        onClick = {
                            generatingExample = true
                            scope.launch {
                                runCatching {
                                    ExampleClient.fetch(container.settingsStore.smartParseUrls(), w.text, w.meaning)
                                }.onSuccess { ex ->
                                    container.wordBookRepository.setExample(w.id, ex.en, ex.zh)
                                    detailWord = w.copy(example = "${ex.en}||${ex.zh}")
                                    onRefreshAll()
                                }.onFailure { err ->
                                    onNotice("例句生成失败：${err.message}")
                                }
                                generatingExample = false
                            }
                        },
                        enabled = !generatingExample,
                        shape = RoundedCornerShape(50),
                    ) {
                        Text(if (generatingExample) "正在生成例句…" else "AI 生成双语例句")
                    }
                }

                WordNoteBanner(
                    note = w.note,
                    onEdit = { editingNoteWord = w },
                )

                if (confusables.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "形近易混词（点击对比）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.textSecondary,
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            confusables.forEach { cw ->
                                PillChoiceChip(
                                    selected = selectedConfusable?.id == cw.id,
                                    label = cw.text,
                                    onClick = {
                                        selectedConfusable = if (selectedConfusable?.id == cw.id) null else cw
                                    },
                                )
                            }
                        }
                        selectedConfusable?.let { cw ->
                            ConfusableComparisonCard(
                                target = w,
                                distractor = cw,
                                accent = settings.accent,
                                onSpeak = { text -> container.ttsManager.speakIgnoringToggle(text) },
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 6.dp, bottom = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                container.wordBookRepository.setBlocked(w.id, true)
                                detailWord = null
                                onRefreshAll()
                                onNotice("已屏蔽「${w.text}」")
                            }
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        shape = RoundedCornerShape(50),
                    ) {
                        Text("屏蔽")
                    }
                    Button(
                        onClick = {
                            detailWord = null
                            onPracticeWord(w.id)
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        shape = RoundedCornerShape(50),
                    ) {
                        Text("练这个词")
                    }
                }
            }
        }
    }

    if (showFilterSheet) {
        AppBottomSheet(
            onDismissRequest = { showFilterSheet = false },
            title = "筛选词表",
            subtitle = "按词性与首字母快速缩小范围",
            trailingHeader = if (filterActive) {
                {
                    TextButton(onClick = { selectedPos = ""; selectedLetter = "" }) {
                        Text("重置", color = p.brand, fontWeight = FontWeight.SemiBold)
                    }
                }
            } else {
                null
            },
        ) {
            Text("词性", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = p.textSecondary)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf("" to "全部", "n" to "名词", "v" to "动词", "adj" to "形容词", "adv" to "副词", "prep" to "介词")
                    .forEach { (key, label) ->
                        PillChoiceChip(
                            selected = selectedPos == key,
                            label = label,
                            onClick = { selectedPos = key },
                        )
                    }
            }
            Text("首字母", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = p.textSecondary)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                PillChoiceChip(
                    selected = selectedLetter == "",
                    label = "全部",
                    onClick = { selectedLetter = "" },
                )
                ('A'..'Z').forEach { ch ->
                    val s = ch.toString()
                    PillChoiceChip(
                        selected = selectedLetter == s,
                        label = s,
                        onClick = { selectedLetter = s },
                    )
                }
            }
            SheetActionRow(
                dismissLabel = null,
                onDismiss = null,
                confirmLabel = "完成",
                onConfirm = { showFilterSheet = false },
            )
        }
    }

    if (showManageDialog) {
        AppBottomSheet(
            onDismissRequest = { showManageDialog = false },
            title = "词库管理",
            subtitle = if (storageLabel.isNotBlank()) "已用 $storageLabel · 数据保存在本机" else "管理内置与本地导入词库",
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                state.books.forEach { b ->
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(18.dp),
                        color = p.surfaceContainer,
                        border = BorderStroke(1.dp, p.divider),
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(b.name, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold, color = p.textPrimary)
                                Text("共 ${b.wordCount} 词", fontSize = 12.sp, color = p.textSecondary)
                            }
                            if (!b.builtin) {
                                TextButton(
                                    onClick = {
                                        scope.launch {
                                            container.wordBookRepository.deleteBook(b.id)
                                            onRefreshAll()
                                        }
                                    },
                                ) { Text("删除", color = p.wrong, fontWeight = FontWeight.SemiBold) }
                            } else {
                                PillBadge(
                                    text = "内置",
                                    containerColor = p.brandSoft,
                                    contentColor = p.brand,
                                )
                            }
                        }
                    }
                }
            }
            SheetOptionCard(
                title = "重新部署内置词库",
                subtitle = "按最新词表重建高中 / 四级词库，保留已有学习记录",
                selected = false,
                onClick = {
                    showManageDialog = false
                    showRedeployConfirm = true
                },
            )
            SheetActionRow(
                dismissLabel = null,
                onDismiss = null,
                confirmLabel = "关闭",
                onConfirm = { showManageDialog = false },
            )
        }
    }

    if (showRedeployConfirm) {
        AppConfirmSheet(
            title = "重新部署内置词库",
            message = "将按最新词表重建「高中 3500 词」与「大学英语四级」，尽量保留星标、错题与复习进度；自建词库不受影响。",
            confirmLabel = "确认重建",
            onDismiss = { showRedeployConfirm = false },
            onConfirm = {
                showRedeployConfirm = false
                scope.launch {
                    val msg = container.wordBookRepository.redeployBuiltinBooks()
                    onRefreshAll()
                    onNotice(msg)
                }
            },
        )
    }

    editingNoteWord?.let { w ->
        WordNoteDialog(
            word = w,
            initialNote = w.note,
            onDismiss = { editingNoteWord = null },
            onSave = { note ->
                val trimmed = note.trim()
                editingNoteWord = null
                scope.launch {
                    container.wordBookRepository.setNote(w.id, trimmed)
                    if (detailWord?.id == w.id) {
                        detailWord = detailWord?.copy(note = trimmed)
                    }
                    onRefreshAll()
                    onNotice(if (trimmed.isEmpty()) "已清空笔记" else "已保存笔记")
                }
            },
        )
    }
}
