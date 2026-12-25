package com.worddrill.app.ui.screens

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.res.painterResource
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.ui.MainUiState
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.SectionHeader
import com.worddrill.app.ui.components.SettingRowDivider
import com.worddrill.app.ui.components.SettingRowItem
import com.worddrill.app.ui.components.pressScale
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens

@Composable
fun ReviewScreen(
    state: MainUiState,
    onStartDueReview: () -> Unit,
    onOpenCustomQuiz: () -> Unit,
    onOpenMistakes: () -> Unit,
    onOpenLearned: () -> Unit,
    onOpenStarred: () -> Unit,
    onOpenBlocked: () -> Unit,
    onOpenReport: () -> Unit,
    onOpenAchievements: () -> Unit,
    onOpenVocabTest: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val m = state.mastery
    val total = m.total.coerceAtLeast(1).toFloat()
    val masteredWeight by animateFloatAsState(
        targetValue = (m.mastered / total).coerceAtLeast(0f),
        animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        label = "masteredRatio",
    )
    val familiarWeight by animateFloatAsState(
        targetValue = (m.familiar / total).coerceAtLeast(0f),
        animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        label = "familiarRatio",
    )
    val learningWeight by animateFloatAsState(
        targetValue = (m.learning / total).coerceAtLeast(0f),
        animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        label = "learningRatio",
    )
    val freshWeight by animateFloatAsState(
        targetValue = (m.fresh / total).coerceAtLeast(0f),
        animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        label = "freshRatio",
    )
    val reviewBtnInteraction = remember { MutableInteractionSource() }

    // 固定数量卡片采用一次性预组合 + verticalScroll，彻底消除 LazyColumn 滚动时的冷组合卡顿
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(
                start = WordDrillDimens.ScreenPadding,
                end = WordDrillDimens.ScreenPadding,
                top = 8.dp,
                bottom = 24.dp,
            ),
        verticalArrangement = Arrangement.spacedBy(WordDrillDimens.CardGap),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "复习",
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                color = p.textPrimary,
                letterSpacing = (-0.4).sp,
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val customQuizInteraction = remember { MutableInteractionSource() }
                Surface(
                    onClick = onOpenCustomQuiz,
                    interactionSource = customQuizInteraction,
                    modifier = Modifier.pressScale(customQuizInteraction, 0.96f),
                    shape = RoundedCornerShape(50),
                    color = p.brandSoft,
                    border = BorderStroke(1.dp, p.brand.copy(alpha = 0.35f)),
                    shadowElevation = 0.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_tune),
                            contentDescription = null,
                            tint = p.brand,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = "筛选组卷",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.brand,
                        )
                    }
                }
                PillBadge(
                    text = state.selectedBook?.name ?: "当前词库",
                    containerColor = p.glassCard,
                    contentColor = p.textPrimary,
                    iconRes = R.drawable.ic_book,
                )
            }
        }

        GlassCard {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("今日待复习", fontSize = 13.sp, color = p.textSecondary)
                        Row(
                            verticalAlignment = Alignment.Bottom,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = "${state.summary.dueReview}",
                                fontSize = 30.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.brand,
                            )
                            Text(
                                text = "词",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium,
                                color = p.textSecondary,
                                modifier = Modifier.padding(bottom = 5.dp),
                            )
                        }
                    }
                    Button(
                        onClick = onStartDueReview,
                        enabled = state.summary.dueReview > 0,
                        interactionSource = reviewBtnInteraction,
                        modifier = Modifier.pressScale(reviewBtnInteraction, 0.96f),
                        shape = RoundedCornerShape(50),
                        colors = ButtonDefaults.buttonColors(containerColor = p.brand, contentColor = Color.White),
                    ) {
                        Text(
                            text = if (state.summary.dueReview > 0) "立即复习" else "暂无到期",
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                HorizontalDivider(color = p.divider, thickness = 1.dp)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "掌握度分布",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = p.textPrimary,
                    )
                    Text(
                        text = "已掌握 ${m.masteredPercent}%",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = p.correct,
                    )
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(10.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(p.surfaceVariant),
                ) {
                    if (masteredWeight > 0.001f) {
                        Box(
                            Modifier
                                .weight(masteredWeight)
                                .fillMaxHeight()
                                .background(p.correct),
                        )
                    }
                    if (familiarWeight > 0.001f) {
                        Box(
                            Modifier
                                .weight(familiarWeight)
                                .fillMaxHeight()
                                .background(p.cyan),
                        )
                    }
                    if (learningWeight > 0.001f) {
                        Box(
                            Modifier
                                .weight(learningWeight)
                                .fillMaxHeight()
                                .background(p.brand),
                        )
                    }
                    if (freshWeight > 0.001f) {
                        Box(
                            Modifier
                                .weight(freshWeight)
                                .fillMaxHeight()
                                .background(p.surfaceVariant),
                        )
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        MasteryLegendPill("已掌握 ${m.mastered}", p.correct, p.surfaceVariant, Modifier.weight(1f))
                        MasteryLegendPill("较熟 ${m.familiar}", p.cyan, p.surfaceVariant, Modifier.weight(1f))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        MasteryLegendPill("学习中 ${m.learning}", p.brand, p.surfaceVariant, Modifier.weight(1f))
                        MasteryLegendPill("未学 ${m.untouched}", p.textHint, p.surfaceVariant, Modifier.weight(1f))
                    }
                }
            }
        }

        Column {
            SectionHeader(title = "复习与词本")
            GlassCard {
                SettingRowItem(
                    iconRes = R.drawable.ic_error_outline,
                    iconTint = p.wrong,
                    iconBg = p.wrongBg,
                    title = "错题本",
                    subtitle = "排序、导出 CSV、重练错题",
                    trailingText = "${state.mistakeCount} 词",
                    trailingBadgeBg = p.wrongBg,
                    trailingBadgeColor = p.wrong,
                    showChevron = true,
                    onClick = onOpenMistakes,
                )
                SettingRowDivider()
                SettingRowItem(
                    iconRes = R.drawable.ic_history,
                    iconTint = p.brand,
                    iconBg = p.brandContainer,
                    title = "已学过",
                    subtitle = "掌握度分层与进度回看",
                    showChevron = true,
                    onClick = onOpenLearned,
                )
                SettingRowDivider()
                SettingRowItem(
                    iconRes = R.drawable.ic_star_filled,
                    iconTint = p.star,
                    iconBg = p.warmBg,
                    title = "星标词汇",
                    subtitle = "重点收藏的单词",
                    trailingText = "${state.starredCount} 词",
                    trailingBadgeBg = p.warmBg,
                    trailingBadgeColor = p.accent,
                    showChevron = true,
                    onClick = onOpenStarred,
                )
                SettingRowDivider()
                SettingRowItem(
                    iconRes = R.drawable.ic_visibility,
                    iconTint = p.textSecondary,
                    iconBg = p.surfaceVariant,
                    title = "已屏蔽单词",
                    subtitle = "恢复屏蔽并重排词序",
                    showChevron = true,
                    onClick = onOpenBlocked,
                )
            }
        }

        Column {
            SectionHeader(title = "统计与挑战")
            GlassCard {
                SettingRowItem(
                    iconRes = R.drawable.ic_assessment,
                    iconTint = p.violet,
                    iconBg = p.violetContainer,
                    title = "学习报告",
                    subtitle = "打卡热力图、7 天曲线与分享图",
                    trailingText = "累计 ${state.summary.totalAnswered} 题",
                    showChevron = true,
                    onClick = onOpenReport,
                )
                SettingRowDivider()
                SettingRowItem(
                    iconRes = R.drawable.ic_grade,
                    iconTint = p.accent,
                    iconBg = p.warmBg,
                    title = "成就徽章",
                    subtitle = "连续打卡、掌握词数、秒答解锁",
                    showChevron = true,
                    onClick = onOpenAchievements,
                )
                SettingRowDivider()
                SettingRowItem(
                    iconRes = R.drawable.ic_check_circle,
                    iconTint = p.cyan,
                    iconBg = p.cyanContainer,
                    title = "词汇量自测",
                    subtitle = "抽样 30 词快速估算词汇量",
                    showChevron = true,
                    onClick = onOpenVocabTest,
                )
            }
        }
    }
}

@Composable
private fun MasteryLegendPill(
    text: String,
    dotColor: Color,
    bgColor: Color,
    modifier: Modifier = Modifier,
) {
    val p = WordDrillThemeTokens.palette
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        color = bgColor.copy(alpha = 0.6f),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(dotColor),
            )
            Text(
                text = text,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = p.textPrimary,
            )
        }
    }
}
