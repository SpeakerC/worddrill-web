package com.worddrill.app.ui.practice

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.worddrill.app.R
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.Word
import com.worddrill.app.domain.quiz.QuizEngine
import com.worddrill.app.domain.scheduler.ReviewRating
import com.worddrill.app.ui.components.ConfusableComparisonCard
import com.worddrill.app.ui.components.FrostedCircleButton
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PhraseFamilyCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.RareMeaningComparisonCard
import com.worddrill.app.ui.components.WordNoteBanner
import com.worddrill.app.ui.components.WordNoteDialog
import com.worddrill.app.ui.components.pressScale
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import java.util.Locale

@Composable
fun PracticeSessionScreen(
    vm: PracticeSessionViewModel,
    onBack: () -> Unit,
    onRetryWrong: (LongArray) -> Unit,
) {
    val state by vm.uiState.collectAsStateWithLifecycle()
    val p = WordDrillThemeTokens.palette
    val snackbarHostState = remember { SnackbarHostState() }
    var editingNoteWord by remember { mutableStateOf<Word?>(null) }

    LaunchedEffect(state.snackMessage) {
        val msg = state.snackMessage ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        vm.consumeSnack()
    }

    if (state.finished) {
        ResultScreen(
            records = state.records,
            newlyUnlocked = state.newlyUnlocked,
            onRetryWrong = { wrongIds -> onRetryWrong(wrongIds) },
            onDone = onBack,
        )
        return
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
                .padding(horizontal = WordDrillDimens.ScreenPadding),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                    FrostedCircleButton(
                        iconRes = R.drawable.ic_arrow_back,
                        contentDescription = "返回",
                        onClick = onBack,
                    )
                    Text(
                        text = state.currentItem?.mode?.label ?: "练习",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = p.textPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    AnimatedVisibility(visible = state.canUndo) {
                        FrostedCircleButton(
                            iconRes = R.drawable.ic_restore,
                            contentDescription = "撤销上一张",
                            onClick = vm::undoLastFlashcard,
                            tint = p.brand,
                        )
                    }
                    if (state.totalPlanned > 0) {
                        PillBadge(
                            text = "${(state.currentIndex + 1).coerceAtMost(state.totalPlanned)} / ${state.totalPlanned}",
                            containerColor = p.brandContainer,
                            contentColor = p.brand,
                        )
                    }
                    state.currentItem?.takeIf { it.word.id > 0L }?.let { item ->
                        FrostedCircleButton(
                            iconRes = if (item.word.starred) R.drawable.ic_star_filled else R.drawable.ic_star_outline,
                            contentDescription = "星标",
                            onClick = vm::toggleStar,
                            tint = if (item.word.starred) p.star else p.textSecondary,
                        )
                    }
                }

                if (state.totalPlanned > 0) {
                    val targetProgress = ((state.currentIndex + if (state.answered) 1 else 0).toFloat() /
                        state.totalPlanned.coerceAtLeast(1)).coerceIn(0f, 1f)
                    val animatedProgress by animateFloatAsState(
                        targetValue = targetProgress,
                        animationSpec = tween(durationMillis = 260),
                        label = "sessionProgress",
                    )
                    LinearProgressIndicator(
                        progress = { animatedProgress },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp)),
                        color = p.brand,
                        trackColor = p.surfaceVariant,
                    )
                    Spacer(Modifier.height(14.dp))
                }

                when {
                    state.loading || state.preparingNext -> {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                CircularProgressIndicator(color = p.brand)
                                Text(
                                    text = if (state.preparingNext) "正在准备下一题…" else "正在抽题…",
                                    fontSize = 14.sp,
                                    color = p.textSecondary,
                                )
                            }
                        }
                    }

                    state.emptyMessage != null -> {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            GlassCard {
                                Column(
                                    modifier = Modifier.padding(24.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(16.dp),
                                ) {
                                    Text(
                                        text = state.emptyMessage.orEmpty(),
                                        fontSize = 15.sp,
                                        color = p.textPrimary,
                                        textAlign = TextAlign.Center,
                                    )
                                    Button(onClick = onBack, shape = RoundedCornerShape(24.dp)) {
                                        Text("返回")
                                    }
                                }
                            }
                        }
                    }

                    state.currentItem != null && state.currentItem!!.flashcard -> {
                        val item = state.currentItem!!
                        FlashcardDeck(
                            item = item,
                            currentIndex = state.currentIndex,
                            flipped = state.cardFlipped,
                            accent = state.accent,
                            onFlip = vm::flipFlashcard,
                            onSwipeResult = vm::submitFlashcard,
                            onSpeak = vm::speakText,
                            onMarkKnown = vm::markKnownAndSkip,
                            onEditNote = { editingNoteWord = item.word },
                            modifier = Modifier.weight(1f),
                        )
                    }

                    state.currentItem != null -> {
                        val current = state.currentItem!!
                        AnimatedContent(
                            targetState = state.currentIndex to current.word.id,
                            modifier = Modifier.weight(1f),
                            transitionSpec = {
                                (fadeIn(tween(190)) + slideInHorizontally(tween(210)) { it / 10 })
                                    .togetherWith(fadeOut(tween(110)))
                            },
                            label = "questionTransition",
                        ) { (_, _) ->
                        val item = current
                        val ipa = item.word.phonetic(state.accent)
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            GlassCard {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 20.dp, vertical = 22.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        when (item.mode) {
                                            PracticeMode.PHRASE_DISTINCTION -> {
                                                PillBadge(
                                                    text = "词组辨析",
                                                    containerColor = p.brandSoft,
                                                    contentColor = p.brand,
                                                )
                                            }
                                            PracticeMode.RARE_MEANING -> {
                                                PillBadge(
                                                    text = "熟词僻义 · 选生僻义",
                                                    containerColor = p.warmBg,
                                                    contentColor = p.warn,
                                                )
                                            }
                                            else -> {
                                                if (item.word.pos.isNotBlank() && item.mode != PracticeMode.FORM) {
                                                    PillBadge(
                                                        text = item.word.pos,
                                                        containerColor = p.surfaceVariant,
                                                        contentColor = p.textSecondary,
                                                    )
                                                }
                                                PillBadge(
                                                    text = state.accent.label,
                                                    containerColor = p.brandSoft,
                                                    contentColor = p.brand,
                                                )
                                            }
                                        }
                                    }

                                    Text(
                                        text = item.prompt,
                                        fontSize = if (item.longPrompt) 18.sp else 30.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.textPrimary,
                                        textAlign = TextAlign.Center,
                                        lineHeight = if (item.longPrompt) 26.sp else 36.sp,
                                        modifier = Modifier.clickable(enabled = item.mode.needsTts) {
                                            vm.speakCurrent()
                                        },
                                    )

                                    if (!item.mode.needsTts && ipa.isNotBlank() && (!item.spell || state.answered)) {
                                        Text(
                                            text = "/$ipa/",
                                            fontSize = 15.sp,
                                            color = p.textSecondary,
                                        )
                                    }

                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        if (item.mode != PracticeMode.PHRASE_DISTINCTION || state.answered) {
                                            Surface(
                                                onClick = vm::speakCurrent,
                                                shape = RoundedCornerShape(50),
                                                color = p.brandSoft,
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                ) {
                                                    Icon(
                                                        painter = painterResource(R.drawable.ic_volume_up),
                                                        contentDescription = "朗读",
                                                        tint = p.brand,
                                                        modifier = Modifier.size(16.dp),
                                                    )
                                                    Text(
                                                        text = "朗读发音",
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = p.brand,
                                                    )
                                                }
                                            }
                                        }
                                        if (item.firstTime && !state.answered && item.word.id > 0L &&
                                            item.mode != PracticeMode.PHRASE_DISTINCTION &&
                                            item.mode != PracticeMode.RARE_MEANING
                                        ) {
                                            Surface(
                                                onClick = vm::markKnownAndSkip,
                                                shape = RoundedCornerShape(50),
                                                color = p.surfaceVariant.copy(alpha = 0.8f),
                                            ) {
                                                Text(
                                                    text = "太简单，不再练",
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.Medium,
                                                    color = p.textSecondary,
                                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            if (!item.spell) {
                                val optionLetters = listOf("A", "B", "C", "D")
                                item.options.forEachIndexed { idx, opt ->
                                    val isCorrectOpt = idx == item.correctOption
                                    val isPicked = idx == state.selectedOption
                                    val optionInteraction = remember(item.word.id, idx) { MutableInteractionSource() }
                                    val bg by animateColorAsState(
                                        targetValue = when {
                                            !state.answered -> p.glassCard
                                            isCorrectOpt -> p.correctBg
                                            isPicked -> p.wrongBg
                                            else -> p.glassCard
                                        },
                                        animationSpec = tween(180),
                                        label = "optBg",
                                    )
                                    val borderColor by animateColorAsState(
                                        targetValue = when {
                                            !state.answered -> p.glassStroke
                                            isCorrectOpt -> p.correct
                                            isPicked -> p.wrong
                                            else -> p.glassStroke
                                        },
                                        animationSpec = tween(180),
                                        label = "optBorder",
                                    )
                                    val badgeBg by animateColorAsState(
                                        targetValue = when {
                                            state.answered && isCorrectOpt -> p.correct
                                            state.answered && isPicked -> p.wrong
                                            else -> p.surfaceVariant
                                        },
                                        animationSpec = tween(180),
                                        label = "optBadgeBg",
                                    )
                                    val badgeFg = if (state.answered && (isCorrectOpt || isPicked)) Color.White else p.textSecondary

                                    Surface(
                                        onClick = { vm.submitOption(idx) },
                                        enabled = !state.answered,
                                        interactionSource = optionInteraction,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .then(if (!state.answered) Modifier.pressScale(optionInteraction, 0.985f) else Modifier),
                                        shape = RoundedCornerShape(18.dp),
                                        color = bg,
                                        border = BorderStroke(if (state.answered && (isCorrectOpt || isPicked)) 1.5.dp else 1.dp, borderColor),
                                        shadowElevation = 0.dp,
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 14.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(28.dp)
                                                    .clip(CircleShape)
                                                    .background(badgeBg),
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                Text(
                                                    text = optionLetters.getOrElse(idx) { "${idx + 1}" },
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = badgeFg,
                                                )
                                            }
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(
                                                    text = opt,
                                                    fontSize = 15.sp,
                                                    fontWeight = if (state.answered && isCorrectOpt) FontWeight.SemiBold else FontWeight.Medium,
                                                    color = when {
                                                        state.answered && isCorrectOpt -> p.correct
                                                        state.answered && isPicked -> p.wrong
                                                        else -> p.textPrimary
                                                    },
                                                )
                                                if (state.answered && state.revealOptionMeanings && item.optionMeanings.size > idx) {
                                                    val extra = item.optionMeanings[idx]
                                                    if (extra.isNotBlank()) {
                                                        Spacer(Modifier.height(3.dp))
                                                        Text(extra, fontSize = 12.sp, color = p.textSecondary)
                                                    }
                                                }
                                            }
                                            if (state.answered && (isCorrectOpt || isPicked)) {
                                                Icon(
                                                    painter = painterResource(
                                                        if (isCorrectOpt) R.drawable.ic_check_circle else R.drawable.ic_close,
                                                    ),
                                                    contentDescription = null,
                                                    tint = if (isCorrectOpt) p.correct else p.wrong,
                                                    modifier = Modifier.size(20.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            } else {
                                OutlinedTextField(
                                    value = state.spellInput,
                                    onValueChange = vm::updateSpellInput,
                                    enabled = !state.answered,
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(18.dp),
                                    placeholder = { Text("在这里输入英文", color = p.textHint) },
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                    keyboardActions = KeyboardActions(onDone = { vm.submitSpell() }),
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedContainerColor = p.surface,
                                        unfocusedContainerColor = p.glassCard,
                                        focusedBorderColor = p.brand,
                                        unfocusedBorderColor = p.glassStroke,
                                    ),
                                )

                                if (!state.answered) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        TextButton(onClick = vm::revealHint) {
                                            Text(
                                                if (state.showHint) QuizEngine.hint(item.answer) else "显示首字母提示",
                                            )
                                        }
                                        Button(
                                            onClick = vm::submitSpell,
                                            enabled = state.spellInput.isNotBlank(),
                                            shape = RoundedCornerShape(50),
                                        ) {
                                            Text("提交")
                                        }
                                    }
                                }
                            }

                            AnimatedVisibility(
                                visible = state.answered,
                                enter = expandVertically(tween(220)) + fadeIn(tween(180)),
                                exit = shrinkVertically(tween(140)) + fadeOut(tween(120)),
                            ) {
                                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                GlassCard {
                                    Column(
                                        modifier = Modifier.padding(16.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        val isFast = QuizEngine.isFast(state.lastElapsedMs, state.lastCorrect)
                                        val secText = String.format(Locale.US, "%.1fs", state.lastElapsedMs / 1000.0)
                                        Text(
                                            text = when {
                                                state.lastCorrect && isFast -> "✓ 回答正确 · $secText 秒答"
                                                state.lastCorrect -> "✓ 回答正确 · 用时 $secText"
                                                else -> "✗ 正确答案：${item.answer}"
                                            },
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = if (state.lastCorrect) p.correct else p.wrong,
                                        )
                                        if (!state.spellDiagnosis.isNullOrBlank()) {
                                            PillBadge(
                                                text = "拼写诊断：${state.spellDiagnosis}",
                                                containerColor = p.warmBg,
                                                contentColor = p.warn,
                                            )
                                        }
                                        Text(
                                            text = "${item.word.text}  ${item.word.meaningWithPos}",
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = p.textPrimary,
                                        )
                                        if (item.word.hasPhrase) {
                                            PillBadge(
                                                text = "搭配：${item.word.phraseEn} ${item.word.phraseZh}",
                                                containerColor = p.brandSoft,
                                                contentColor = p.brand,
                                            )
                                        }
                                        if (item.word.hasExample) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(IntrinsicSize.Min)
                                                    .clip(RoundedCornerShape(12.dp))
                                                    .background(p.surfaceVariant.copy(alpha = 0.5f))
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
                                                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                    Text(item.word.exampleEn, fontSize = 13.sp, color = p.textPrimary)
                                                    if (item.word.exampleZh.isNotBlank()) {
                                                        Text(item.word.exampleZh, fontSize = 12.sp, color = p.textSecondary)
                                                    }
                                                }
                                            }
                                        }
                                        if (item.word.id > 0L) {
                                            WordNoteBanner(
                                                note = item.word.note,
                                                onEdit = { editingNoteWord = item.word },
                                            )
                                        }
                                    }
                                }

                                item.phraseGroup?.let { group ->
                                    val pickedPhrase = item.options.getOrNull(state.selectedOption)
                                    PhraseFamilyCard(
                                        group = group,
                                        correctPhrase = item.answer,
                                        pickedPhrase = pickedPhrase,
                                        onSpeak = vm::speakText,
                                    )
                                }

                                item.rareEntry?.let { entry ->
                                    RareMeaningComparisonCard(
                                        entry = entry,
                                        onSpeak = vm::speakText,
                                    )
                                }

                                state.confusedWord?.let { partner ->
                                    ConfusableComparisonCard(
                                        target = item.word,
                                        distractor = partner,
                                        accent = state.accent,
                                        title = if (!state.lastCorrect) "易混干扰词辨析" else "形近易混词对比",
                                        targetLabel = if (!state.lastCorrect) "正确答案" else "当前词",
                                        distractorLabel = when {
                                            state.lastCorrect -> "易混词"
                                            item.spell -> "误拼为"
                                            else -> "误选项"
                                        },
                                        onSpeak = vm::speakText,
                                    )
                                }

                                if (state.selfRatingEnabled) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        ReviewRating.entries.forEach { rating ->
                                            val selected = state.selfRated == rating
                                            Surface(
                                                onClick = { vm.rateSelf(rating) },
                                                modifier = Modifier.weight(1f),
                                                shape = RoundedCornerShape(50),
                                                color = if (selected) p.brand else p.glassCard,
                                                border = BorderStroke(1.dp, if (selected) p.brand else p.glassStroke),
                                            ) {
                                                Box(
                                                    modifier = Modifier.padding(vertical = 10.dp),
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    Text(
                                                        text = rating.label,
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = if (selected) Color.White else p.textPrimary,
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                                }
                            }
                        }
                        }

                        Spacer(Modifier.height(10.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (!state.answered) {
                                OutlinedButton(
                                    onClick = vm::markDontKnow,
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(52.dp),
                                    shape = RoundedCornerShape(26.dp),
                                    border = BorderStroke(1.dp, p.glassStroke),
                                ) {
                                    Text("我不会", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                                }
                            } else {
                                Button(
                                    onClick = vm::nextQuestion,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(54.dp),
                                    shape = RoundedCornerShape(27.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = p.brand, contentColor = Color.White),
                                ) {
                                    Text("下一题", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = WordDrillDimens.ScreenPadding, vertical = 12.dp),
        )
    }

    editingNoteWord?.let { w ->
        WordNoteDialog(
            word = w,
            initialNote = w.note,
            onDismiss = { editingNoteWord = null },
            onSave = { note ->
                vm.saveWordNote(w.id, note)
                editingNoteWord = null
            },
        )
    }
}
