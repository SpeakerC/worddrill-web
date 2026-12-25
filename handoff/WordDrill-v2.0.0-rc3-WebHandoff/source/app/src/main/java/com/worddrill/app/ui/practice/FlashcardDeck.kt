package com.worddrill.app.ui.practice

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.quiz.QuizItem
import com.worddrill.app.ui.components.ConfusableComparisonCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.WordNoteBanner
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * 闪卡快刷手势卡片区：点击翻面（3D 翻转）看释义/例句/助记，左滑忘 / 右滑过。
 */
@Composable
fun FlashcardDeck(
    item: QuizItem,
    currentIndex: Int,
    flipped: Boolean,
    accent: Accent,
    onFlip: () -> Unit,
    onSwipeResult: (remembered: Boolean) -> Unit,
    onSpeak: (String) -> Unit,
    onMarkKnown: () -> Unit,
    onEditNote: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val swipeThresholdPx = with(density) { 105.dp.toPx() }
    val flingDistancePx = with(density) { 460.dp.toPx() }

    key(item.word.id, currentIndex) {
        val offsetX = remember { Animatable(0f) }
        var swipingOut by remember { mutableStateOf(false) }
        var showConfusableCard by remember(item.word.id) { mutableStateOf(false) }

        val flipAngle by animateFloatAsState(
            targetValue = if (flipped) 180f else 0f,
            animationSpec = spring(stiffness = Spring.StiffnessMediumLow, dampingRatio = 0.85f),
            label = "flashcardFlip",
        )

        val dragProgress = (offsetX.value / swipeThresholdPx).coerceIn(-1f, 1f)
        val swipeRightAlpha = dragProgress.coerceAtLeast(0f)
        val swipeLeftAlpha = (-dragProgress).coerceAtLeast(0f)

        val borderColor = when {
            swipeRightAlpha > 0.12f -> p.correct.copy(alpha = (0.35f + swipeRightAlpha * 0.65f).coerceAtMost(1f))
            swipeLeftAlpha > 0.12f -> p.wrong.copy(alpha = (0.35f + swipeLeftAlpha * 0.65f).coerceAtMost(1f))
            else -> p.glassStroke
        }

        fun triggerSwipe(remembered: Boolean) {
            if (swipingOut) return
            swipingOut = true
            scope.launch {
                val target = if (remembered) flingDistancePx else -flingDistancePx
                offsetX.animateTo(target, animationSpec = tween(durationMillis = 190))
                onSwipeResult(remembered)
            }
        }

        Column(
            modifier = modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .graphicsLayer {
                        translationX = offsetX.value
                        rotationZ = (offsetX.value / 28f).coerceIn(-12f, 12f)
                        rotationY = flipAngle
                        cameraDistance = 12f * density.density
                    }
                    .pointerInput(item.word.id, currentIndex) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                if (swipingOut) return@detectHorizontalDragGestures
                                val x = offsetX.value
                                if (abs(x) >= swipeThresholdPx) {
                                    triggerSwipe(x > 0f)
                                } else {
                                    scope.launch {
                                        offsetX.animateTo(
                                            0f,
                                            animationSpec = spring(stiffness = Spring.StiffnessMedium),
                                        )
                                    }
                                }
                            },
                            onDragCancel = {
                                if (!swipingOut) {
                                    scope.launch { offsetX.animateTo(0f) }
                                }
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                if (!swipingOut) {
                                    scope.launch { offsetX.snapTo(offsetX.value + dragAmount) }
                                }
                            },
                        )
                    },
            ) {
                Surface(
                    onClick = onFlip,
                    modifier = Modifier.fillMaxSize(),
                    shape = RoundedCornerShape(26.dp),
                    color = p.glassCard,
                    border = BorderStroke(if (abs(dragProgress) > 0.12f) 1.5.dp else 1.dp, borderColor),
                    shadowElevation = 0.dp,
                ) {
                    Box(modifier = Modifier.fillMaxSize()) {
                        if (flipAngle <= 90f) {
                            FlashcardFrontFace(
                                item = item,
                                accent = accent,
                                onSpeak = { onSpeak(item.word.text) },
                                onMarkKnown = onMarkKnown,
                            )
                        } else {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .graphicsLayer { rotationY = 180f },
                            ) {
                                FlashcardBackFace(
                                    item = item,
                                    accent = accent,
                                    showConfusableCard = showConfusableCard,
                                    onToggleConfusableCard = { showConfusableCard = !showConfusableCard },
                                    onSpeak = onSpeak,
                                    onEditNote = onEditNote,
                                )
                            }
                        }

                        if (swipeRightAlpha > 0.08f) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopStart)
                                    .padding(20.dp)
                                    .graphicsLayer {
                                        alpha = swipeRightAlpha
                                        if (flipAngle > 90f) rotationY = 180f
                                    },
                            ) {
                                PillBadge(
                                    text = "记得 · 下一张",
                                    containerColor = p.correctBg,
                                    contentColor = p.correct,
                                    iconRes = R.drawable.ic_check_circle,
                                )
                            }
                        }

                        if (swipeLeftAlpha > 0.08f) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(20.dp)
                                    .graphicsLayer {
                                        alpha = swipeLeftAlpha
                                        if (flipAngle > 90f) rotationY = 180f
                                    },
                            ) {
                                PillBadge(
                                    text = "忘了 · 稍后再刷",
                                    containerColor = p.wrongBg,
                                    contentColor = p.wrong,
                                    iconRes = R.drawable.ic_close,
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    onClick = { triggerSwipe(false) },
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp),
                    shape = RoundedCornerShape(26.dp),
                    color = p.wrongBg,
                    border = BorderStroke(1.dp, p.wrong.copy(alpha = 0.25f)),
                    shadowElevation = 0.dp,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            text = "忘了 (左滑)",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.wrong,
                        )
                    }
                }

                Surface(
                    onClick = onFlip,
                    modifier = Modifier.height(52.dp),
                    shape = RoundedCornerShape(26.dp),
                    color = p.glassCard,
                    border = BorderStroke(1.dp, p.glassStroke),
                    shadowElevation = 0.dp,
                ) {
                    Box(
                        modifier = Modifier.padding(horizontal = 18.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = if (flipped) "正面" else "翻面",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium,
                            color = p.textPrimary,
                        )
                    }
                }

                Surface(
                    onClick = { triggerSwipe(true) },
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp),
                    shape = RoundedCornerShape(26.dp),
                    color = p.correct,
                    shadowElevation = 0.dp,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            text = "记得 (右滑)",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FlashcardFrontFace(
    item: QuizItem,
    accent: Accent,
    onSpeak: () -> Unit,
    onMarkKnown: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val ipa = item.word.phonetic(accent)
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp, vertical = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (item.word.pos.isNotBlank()) {
                    PillBadge(item.word.pos, p.surfaceVariant, p.textSecondary)
                }
                PillBadge(accent.label, p.brandSoft, p.brand)
            }
            if (item.word.hasNote) {
                PillBadge(
                    text = "有助记",
                    containerColor = p.warmBg,
                    contentColor = p.accent,
                    iconRes = R.drawable.ic_note,
                )
            }
        }

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = item.word.text,
                fontSize = 36.sp,
                fontWeight = FontWeight.Bold,
                color = p.textPrimary,
                textAlign = TextAlign.Center,
                letterSpacing = (-0.5).sp,
            )
            if (ipa.isNotBlank()) {
                Text(
                    text = "/$ipa/",
                    fontSize = 16.sp,
                    color = p.textSecondary,
                )
            }
            Spacer(Modifier.height(4.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    onClick = onSpeak,
                    shape = RoundedCornerShape(50),
                    color = p.brandSoft,
                    shadowElevation = 0.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_volume_up),
                            contentDescription = "朗读",
                            tint = p.brand,
                            modifier = Modifier.size(16.dp),
                        )
                        Text("朗读发音", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.brand)
                    }
                }
                if (item.firstTime) {
                    Surface(
                        onClick = onMarkKnown,
                        shape = RoundedCornerShape(50),
                        color = p.surfaceVariant,
                        shadowElevation = 0.dp,
                    ) {
                        Text(
                            text = "太简单，不再练",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = p.textSecondary,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        )
                    }
                }
            }
        }

        Text(
            text = "轻点卡片翻面查看释义 · 左滑忘 / 右滑过",
            fontSize = 12.sp,
            color = p.textHint,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun FlashcardBackFace(
    item: QuizItem,
    accent: Accent,
    showConfusableCard: Boolean,
    onToggleConfusableCard: () -> Unit,
    onSpeak: (String) -> Unit,
    onEditNote: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val w = item.word
    val ipa = w.phonetic(accent)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(22.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = w.text,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                    color = p.textPrimary,
                )
                if (ipa.isNotBlank()) {
                    Text("/$ipa/", fontSize = 13.sp, color = p.textSecondary)
                }
            }
            Surface(
                onClick = { onSpeak(w.text) },
                shape = RoundedCornerShape(50),
                color = p.brandSoft,
                shadowElevation = 0.dp,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_volume_up),
                        contentDescription = "朗读",
                        tint = p.brand,
                        modifier = Modifier.size(15.dp),
                    )
                    Text("发音", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.brand)
                }
            }
        }

        HorizontalDivider(color = p.divider, thickness = 1.dp)

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("中文释义", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = p.textHint)
            Text(
                text = w.meaningWithPos,
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold,
                color = p.textPrimary,
                lineHeight = 25.sp,
            )
        }

        if (w.hasPhrase) {
            PillBadge(
                text = "固定搭配：${w.phraseEn} ${w.phraseZh}",
                containerColor = p.brandSoft,
                contentColor = p.brand,
            )
        }

        if (w.hasExample) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .clip(RoundedCornerShape(14.dp))
                    .background(p.surfaceVariant.copy(alpha = 0.55f))
                    .padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .width(3.dp)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(2.dp))
                        .background(p.brand),
                )
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(w.exampleEn, fontSize = 13.5.sp, color = p.textPrimary, lineHeight = 19.sp)
                    if (w.exampleZh.isNotBlank()) {
                        Text(w.exampleZh, fontSize = 12.5.sp, color = p.textSecondary)
                    }
                }
            }
        }

        WordNoteBanner(note = w.note, onEdit = onEditNote)

        item.confusablePartner?.let { partner ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(onClick = onToggleConfusableCard),
                    shape = RoundedCornerShape(12.dp),
                    color = p.surfaceContainer,
                    border = BorderStroke(1.dp, p.glassStroke),
                    shadowElevation = 0.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                painter = painterResource(R.drawable.ic_compare),
                                contentDescription = null,
                                tint = p.brand,
                                modifier = Modifier.size(15.dp),
                            )
                            Text(
                                text = "形近易混：${partner.text} (${partner.meaning})",
                                fontSize = 12.sp,
                                color = p.textSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Text(
                            text = if (showConfusableCard) "收起" else "对比",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.brand,
                        )
                    }
                }
                if (showConfusableCard) {
                    ConfusableComparisonCard(
                        target = w,
                        distractor = partner,
                        accent = accent,
                        onSpeak = onSpeak,
                    )
                }
            }
        }
    }
}
