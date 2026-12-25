package com.worddrill.app.ui.practice

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.domain.model.AnswerRecord
import com.worddrill.app.domain.quiz.QuizEngine
import com.worddrill.app.domain.stats.AchievementDef
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.HeroGradientCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.SectionHeader
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens

@Composable
fun ResultScreen(
    records: List<AnswerRecord>,
    newlyUnlocked: List<AchievementDef>,
    onRetryWrong: (LongArray) -> Unit,
    onDone: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val total = records.size
    val correct = records.count { it.correct }
    val fast = records.count { QuizEngine.isFast(it.elapsedMs, it.correct) }
    val accuracy = if (total == 0) 0 else correct * 100 / total
    val wrongRecords = records.filter { !it.correct }.distinctBy { it.wordId }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(
            start = WordDrillDimens.ScreenPadding,
            end = WordDrillDimens.ScreenPadding,
            top = 10.dp,
            bottom = 24.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(WordDrillDimens.CardGap),
    ) {
                item {
                    Text(
                        text = "练习结果",
                        fontSize = 26.sp,
                        fontWeight = FontWeight.Bold,
                        color = p.textPrimary,
                        letterSpacing = (-0.4).sp,
                    )
                }

                item {
                    HeroGradientCard {
                        Text("本轮正确率", fontSize = 13.sp, color = p.heroSub)
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "$accuracy%",
                            fontSize = 40.sp,
                            fontWeight = FontWeight.Bold,
                            color = p.heroText,
                        )
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            PillBadge("共 $total 题", Color.White.copy(alpha = 0.18f), p.heroText)
                            PillBadge("答对 $correct 题", Color.White.copy(alpha = 0.18f), p.heroText)
                            PillBadge("秒答 $fast 题", Color.White.copy(alpha = 0.18f), p.heroText)
                        }
                    }
                }

                if (newlyUnlocked.isNotEmpty()) {
                    item {
                        GlassCard {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                PillBadge(
                                    text = "新解锁成就",
                                    containerColor = p.warmBg,
                                    contentColor = p.accent,
                                    iconRes = R.drawable.ic_grade,
                                )
                                newlyUnlocked.forEach { ach ->
                                    Text(
                                        text = "★ ${ach.title} — ${ach.detail}",
                                        fontSize = 14.sp,
                                        color = p.textPrimary,
                                    )
                                }
                            }
                        }
                    }
                }

                if (wrongRecords.isNotEmpty()) {
                    item { SectionHeader(title = "本轮错题", caption = "${wrongRecords.size} 词") }
                    items(wrongRecords, key = { it.wordId }) { r ->
                        GlassCard(cornerRadius = 18.dp) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Text(
                                    text = r.word,
                                    fontSize = 17.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = p.textPrimary,
                                )
                                Text(r.meaning, fontSize = 13.sp, color = p.textSecondary)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    PillBadge("你的作答: ${r.userAnswer}", p.wrongBg, p.wrong)
                                    PillBadge("正确: ${r.answer}", p.correctBg, p.correct)
                                }
                            }
                        }
                    }
                }

                item {
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (wrongRecords.isNotEmpty()) {
                            OutlinedButton(
                                onClick = { onRetryWrong(wrongRecords.map { it.wordId }.toLongArray()) },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(52.dp),
                                shape = RoundedCornerShape(26.dp),
                            ) {
                                Text("重练错题", fontWeight = FontWeight.SemiBold)
                            }
                        }
                    Button(
                        onClick = onDone,
                        modifier = Modifier
                            .weight(1f)
                            .height(52.dp),
                        shape = RoundedCornerShape(26.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.brand, contentColor = Color.White),
                    ) {
                        Text("完成", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
}
