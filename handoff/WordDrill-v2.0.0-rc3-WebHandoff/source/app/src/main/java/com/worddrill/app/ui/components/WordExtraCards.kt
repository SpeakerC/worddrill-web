package com.worddrill.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.quiz.PhraseGroup
import com.worddrill.app.domain.quiz.RareMeaningEntry
import com.worddrill.app.ui.theme.WordDrillThemeTokens

/**
 * 双词对比辨析卡片：高亮两词拼写差异字母、音标、词性与中文释义，并支持点读发音。
 */
@Composable
fun ConfusableComparisonCard(
    target: Word,
    distractor: Word,
    accent: Accent,
    onSpeak: (String) -> Unit,
    modifier: Modifier = Modifier,
    title: String = "易混词对比辨析",
    targetLabel: String = "目标词",
    distractorLabel: String = "易混词",
) {
    val p = WordDrillThemeTokens.palette
    val (targetHighlighted, distractorHighlighted) = remember(target.text, distractor.text, p.correct, p.wrong) {
        buildDiffPair(target.text, distractor.text, p.correct, p.wrong)
    }

    GlassCard(
        modifier = modifier,
        cornerRadius = 20.dp,
        borderColor = p.brand.copy(alpha = 0.28f),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_compare),
                        contentDescription = null,
                        tint = p.brand,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = title,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = p.brand,
                    )
                }
                PillBadge(
                    text = "拼写差异已标亮",
                    containerColor = p.brandSoft,
                    contentColor = p.brand,
                )
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Max),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CompareWordColumn(
                    word = target,
                    highlightedText = targetHighlighted,
                    roleLabel = targetLabel,
                    roleBg = p.correctBg,
                    roleColor = p.correct,
                    borderColor = p.correct.copy(alpha = 0.28f),
                    accent = accent,
                    onSpeak = { onSpeak(target.text) },
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                )
                CompareWordColumn(
                    word = distractor,
                    highlightedText = distractorHighlighted,
                    roleLabel = distractorLabel,
                    roleBg = p.wrongBg,
                    roleColor = p.wrong,
                    borderColor = p.wrong.copy(alpha = 0.25f),
                    accent = accent,
                    onSpeak = { onSpeak(distractor.text) },
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                )
            }
        }
    }
}

@Composable
private fun CompareWordColumn(
    word: Word,
    highlightedText: AnnotatedString,
    roleLabel: String,
    roleBg: Color,
    roleColor: Color,
    borderColor: Color,
    accent: Accent,
    onSpeak: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    val ipa = word.phonetic(accent)
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = p.surfaceContainer,
        border = BorderStroke(1.dp, borderColor),
        shadowElevation = 0.dp,
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = roleBg,
                ) {
                    Text(
                        text = roleLabel,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = roleColor,
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
                IconButton(
                    onClick = onSpeak,
                    modifier = Modifier.size(24.dp),
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_volume_up),
                        contentDescription = "朗读 ${word.text}",
                        tint = p.brand,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }

            Text(
                text = highlightedText,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                color = p.textPrimary,
            )

            if (ipa.isNotBlank()) {
                Text(
                    text = "/$ipa/",
                    fontSize = 11.sp,
                    color = p.textHint,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Text(
                text = word.meaningWithPos,
                fontSize = 12.sp,
                color = p.textSecondary,
                lineHeight = 16.sp,
            )

            if (word.hasNote) {
                Text(
                    text = "注：${word.note}",
                    fontSize = 11.sp,
                    color = p.accent,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

private fun buildDiffPair(
    first: String,
    second: String,
    firstHighlight: Color,
    secondHighlight: Color,
): Pair<AnnotatedString, AnnotatedString> {
    val a = first.lowercase()
    val b = second.lowercase()
    val m = a.length
    val n = b.length
    val lcs = Array(m + 1) { IntArray(n + 1) }
    for (i in m - 1 downTo 0) {
        for (j in n - 1 downTo 0) {
            lcs[i][j] = if (a[i] == b[j]) {
                1 + lcs[i + 1][j + 1]
            } else {
                maxOf(lcs[i + 1][j], lcs[i][j + 1])
            }
        }
    }
    val keepA = BooleanArray(m)
    val keepB = BooleanArray(n)
    var i = 0
    var j = 0
    while (i < m && j < n) {
        when {
            a[i] == b[j] -> {
                keepA[i] = true
                keepB[j] = true
                i++
                j++
            }
            lcs[i + 1][j] >= lcs[i][j + 1] -> i++
            else -> j++
        }
    }
    fun buildOne(raw: String, keep: BooleanArray, color: Color): AnnotatedString = buildAnnotatedString {
        raw.forEachIndexed { idx, ch ->
            if (idx < keep.size && keep[idx]) {
                append(ch)
            } else {
                pushStyle(
                    SpanStyle(
                        color = color,
                        background = color.copy(alpha = 0.14f),
                        fontWeight = FontWeight.ExtraBold,
                    ),
                )
                append(ch)
                pop()
            }
        }
    }
    return buildOne(first, keepA, firstHighlight) to buildOne(second, keepB, secondHighlight)
}

/** 单词个人笔记 / 助记口诀展示条，支持一键打开编辑弹窗。 */
@Composable
fun WordNoteBanner(
    note: String,
    onEdit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    val hasNote = note.isNotBlank()
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onEdit),
        shape = RoundedCornerShape(14.dp),
        color = if (hasNote) p.warmBg.copy(alpha = 0.72f) else p.surfaceVariant.copy(alpha = 0.65f),
        border = BorderStroke(1.dp, if (hasNote) p.accent.copy(alpha = 0.25f) else p.glassStroke),
        shadowElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(2.dp))
                    .background(if (hasNote) p.accent else p.outline.copy(alpha = 0.5f)),
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = "个人笔记 / 助记",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (hasNote) p.accent else p.textSecondary,
                )
                Text(
                    text = if (hasNote) note else "记录词根词缀、熟词僻义或易错点…",
                    fontSize = 13.sp,
                    color = if (hasNote) p.textPrimary else p.textHint,
                )
            }
            Icon(
                painter = painterResource(R.drawable.ic_note),
                contentDescription = "编辑笔记",
                tint = if (hasNote) p.accent else p.textSecondary,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

/** 词组辨析答后家族对比卡片：列出同根易混短语及中文释义，标亮正确项与误选项，支持点读。 */
@Composable
fun PhraseFamilyCard(
    group: PhraseGroup,
    correctPhrase: String,
    pickedPhrase: String?,
    onSpeak: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    GlassCard(
        modifier = modifier,
        cornerRadius = 20.dp,
        borderColor = p.brand.copy(alpha = 0.25f),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "「${group.head}」同族易混词组对比",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = p.brand,
                )
                PillBadge(
                    text = "共 ${group.items.size} 组",
                    containerColor = p.brandSoft,
                    contentColor = p.brand,
                )
            }
            group.items.forEach { entry ->
                val isCorrect = entry.en == correctPhrase
                val isPickedWrong = !isCorrect && entry.en == pickedPhrase
                val bg = when {
                    isCorrect -> p.correctBg
                    isPickedWrong -> p.wrongBg
                    else -> p.surfaceContainer
                }
                val border = when {
                    isCorrect -> p.correct.copy(alpha = 0.45f)
                    isPickedWrong -> p.wrong.copy(alpha = 0.45f)
                    else -> p.divider
                }
                val textColor = when {
                    isCorrect -> p.correct
                    isPickedWrong -> p.wrong
                    else -> p.textPrimary
                }
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    color = bg,
                    border = BorderStroke(1.dp, border),
                    shadowElevation = 0.dp,
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = entry.en,
                                fontSize = 14.sp,
                                fontWeight = if (isCorrect || isPickedWrong) FontWeight.Bold else FontWeight.SemiBold,
                                color = textColor,
                            )
                            Text(
                                text = entry.zh,
                                fontSize = 12.sp,
                                color = p.textSecondary,
                            )
                        }
                        IconButton(
                            onClick = { onSpeak(entry.en) },
                            modifier = Modifier.size(28.dp),
                        ) {
                            Icon(
                                painter = painterResource(R.drawable.ic_volume_up),
                                contentDescription = "朗读 ${entry.en}",
                                tint = p.brand,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** 熟词僻义双栏对比解析卡片：左栏常见义，右栏本句生僻义，并附完整语境例句。 */
@Composable
fun RareMeaningComparisonCard(
    entry: RareMeaningEntry,
    onSpeak: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    GlassCard(
        modifier = modifier,
        cornerRadius = 20.dp,
        borderColor = p.brand.copy(alpha = 0.25f),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "熟词僻义辨析 · ${entry.word}",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = p.brand,
                )
                IconButton(
                    onClick = { onSpeak(entry.word) },
                    modifier = Modifier.size(26.dp),
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_volume_up),
                        contentDescription = "朗读 ${entry.word}",
                        tint = p.brand,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Max),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Surface(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    shape = RoundedCornerShape(14.dp),
                    color = p.surfaceContainer,
                    border = BorderStroke(1.dp, p.divider),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        PillBadge(
                            text = "常见义",
                            containerColor = p.surfaceVariant,
                            contentColor = p.textSecondary,
                        )
                        Text(
                            text = entry.common,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = p.textPrimary,
                            lineHeight = 18.sp,
                        )
                    }
                }
                Surface(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    shape = RoundedCornerShape(14.dp),
                    color = p.correctBg,
                    border = BorderStroke(1.dp, p.correct.copy(alpha = 0.4f)),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        PillBadge(
                            text = "本句僻义",
                            containerColor = p.correct.copy(alpha = 0.16f),
                            contentColor = p.correct,
                        )
                        Text(
                            text = entry.rareWithPos,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.correct,
                            lineHeight = 18.sp,
                        )
                    }
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .clip(RoundedCornerShape(12.dp))
                    .background(p.surfaceVariant.copy(alpha = 0.5f))
                    .padding(10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .width(3.dp)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(2.dp))
                        .background(p.brand),
                )
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(entry.exEn, fontSize = 12.5.sp, color = p.textPrimary)
                    Text(entry.exZh, fontSize = 12.sp, color = p.textSecondary)
                }
            }
        }
    }
}

/** 单词个人笔记 / 助记口诀编辑底部卡片。 */
@Composable
fun WordNoteDialog(
    word: Word,
    initialNote: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    var text by remember(word.id, initialNote) { mutableStateOf(initialNote) }
    val templates = remember { listOf("词根词缀：", "熟词僻义：", "易错点：", "谐音助记：") }

    AppBottomSheet(
        onDismissRequest = onDismiss,
        title = "${word.text} · 助记笔记",
        subtitle = word.meaningWithPos,
        trailingHeader = if (text.isNotBlank()) {
            {
                TextButton(onClick = { onSave("") }) {
                    Text("清空", color = p.wrong, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        } else {
            null
        },
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            templates.forEach { tag ->
                Surface(
                    onClick = {
                        if (!text.contains(tag)) {
                            text = if (text.isBlank()) tag else "$text\n$tag"
                        }
                    },
                    shape = RoundedCornerShape(50),
                    color = p.brandSoft,
                    shadowElevation = 0.dp,
                ) {
                    Text(
                        text = "+ ${tag.trimEnd('：')}",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = p.brand,
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                    )
                }
            }
        }

        OutlinedTextField(
            value = text,
            onValueChange = { text = it.take(300) },
            modifier = Modifier.fillMaxWidth(),
            minLines = 3,
            maxLines = 6,
            shape = RoundedCornerShape(16.dp),
            placeholder = {
                Text("写下词根词缀、熟词僻义、谐音或易错提醒…", fontSize = 13.sp, color = p.textHint)
            },
            colors = sheetTextFieldColors(),
        )

        SheetActionRow(
            dismissLabel = "取消",
            onDismiss = onDismiss,
            confirmLabel = "保存笔记",
            onConfirm = { onSave(text) },
        )
    }
}
