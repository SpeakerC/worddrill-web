package com.worddrill.app.ui.screens

import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.DailyStat
import com.worddrill.app.domain.model.MistakeItem
import com.worddrill.app.domain.model.ModeStat
import com.worddrill.app.domain.model.PracticeMode
import com.worddrill.app.domain.model.StudySummary
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.HeroGradientCard
import com.worddrill.app.ui.components.SectionHeader
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.ShareCard
import java.util.Locale

@Composable
fun ReportScreen(
    container: AppContainer,
    bookId: Long,
    onBack: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val context = LocalContext.current
    var summary by remember { mutableStateOf(StudySummary(0, 30, 0, 0, 0, 0, emptyList())) }
    var forecast by remember { mutableStateOf<List<Int>>(emptyList()) }
    var heatmap by remember { mutableStateOf<List<DailyStat>>(emptyList()) }
    var modeStats by remember { mutableStateOf<List<ModeStat>>(emptyList()) }
    var avgMs by remember { mutableStateOf(0) }
    var topWrong by remember { mutableStateOf<List<MistakeItem>>(emptyList()) }

    LaunchedEffect(bookId) {
        val goal = container.settingsStore.snapshot().dailyGoal
        summary = container.statsRepository.studySummary(7, goal, bookId)
        forecast = container.statsRepository.reviewForecast(7, bookId = bookId)
        heatmap = container.statsRepository.heatmap(180)
        modeStats = container.statsRepository.modeStats(30)
        avgMs = container.statsRepository.averageElapsedMs(30)
        topWrong = container.statsRepository.topWrongWords(bookId, 6)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(
            start = WordDrillDimens.ScreenPadding,
            end = WordDrillDimens.ScreenPadding,
            top = 6.dp,
            bottom = 24.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(WordDrillDimens.CardGap),
    ) {
                item {
                    SubScreenTopBar(title = "学习报告", onBack = onBack)
                }

                item {
                    HeroGradientCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column {
                                Text("连续打卡", fontSize = 12.sp, color = p.heroSub)
                                Text("${summary.streak} 天", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = p.heroText)
                            }
                            Column {
                                Text("今日进度", fontSize = 12.sp, color = p.heroSub)
                                Text("${summary.todayAnswered}/${summary.dailyGoal}", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = p.heroText)
                            }
                            Column {
                                Text("累计答题", fontSize = 12.sp, color = p.heroSub)
                                Text("${summary.totalAnswered}", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = p.heroText)
                            }
                        }
                        if (avgMs > 0) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = "近 30 天平均反应：${String.format(Locale.US, "%.1f", avgMs / 1000.0)} 秒/题",
                                fontSize = 12.sp,
                                color = p.heroSub,
                            )
                        }
                    }
                }

                item {
                    Column {
                        SectionHeader(title = "近 7 天练习量")
                        GlassCard {
                            SimpleBarChart(
                                values = summary.days.map { it.answered },
                                labels = summary.days.map { it.date.takeLast(2) },
                                barColor = p.brand,
                                trackColor = p.surfaceVariant,
                                labelColor = p.textSecondary,
                            )
                        }
                    }
                }

                item {
                    Column {
                        SectionHeader(title = "未来 7 天到期复习")
                        GlassCard {
                            SimpleBarChart(
                                values = forecast,
                                labels = List(forecast.size) { if (it == 0) "今" else "+$it" },
                                barColor = p.cyan,
                                trackColor = p.surfaceVariant,
                                labelColor = p.textSecondary,
                            )
                        }
                    }
                }

                item {
                    Column {
                        SectionHeader(title = "近半年打卡热力图")
                        GlassCard {
                            HeatmapGrid(
                                days = heatmap,
                                emptyColor = p.surfaceVariant,
                                lowColor = p.brandContainer,
                                midColor = p.brand.copy(alpha = 0.65f),
                                highColor = p.brand,
                            )
                        }
                    }
                }

                if (modeStats.isNotEmpty()) {
                    item {
                        Column {
                            SectionHeader(title = "分题型正确率（近 30 天）")
                            GlassCard {
                                Column(
                                    modifier = Modifier.padding(16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    modeStats.forEach { st ->
                                        val label = runCatching { PracticeMode.valueOf(st.mode).label }.getOrDefault(st.mode)
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(label, fontSize = 14.sp, color = p.textPrimary)
                                            Text(
                                                "${st.accuracy}% (${st.correct}/${st.total})",
                                                fontSize = 13.sp,
                                                color = p.brand,
                                                fontWeight = FontWeight.Medium,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (topWrong.isNotEmpty()) {
                    item {
                        Column {
                            SectionHeader(title = "最该复习的词")
                            GlassCard {
                                Column(
                                    modifier = Modifier.padding(16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    topWrong.forEach { item ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text("${item.word.text} · ${item.word.meaning}", fontSize = 13.sp, color = p.textPrimary, modifier = Modifier.weight(1f))
                                            Text("错 ${item.wrongCount} 次", fontSize = 12.sp, color = p.wrong)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                item {
                    Button(
                        onClick = {
                            val acc = if (summary.totalAnswered == 0) 0 else summary.totalCorrect * 100 / summary.totalAnswered
                            val bmp = ShareCard.render(
                                context = context,
                                title = "连续 ${summary.streak} 天",
                                subtitle = "今日 ${summary.todayAnswered}/${summary.dailyGoal} 词",
                                lines = listOf(
                                    "#累计答题 ${summary.totalAnswered} 题",
                                    "总正确率 $acc%",
                                    "今日待复习 ${summary.dueReview} 词",
                                ),
                            )
                            ShareCard.share(context, bmp)
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                        shape = RoundedCornerShape(25.dp),
                    ) {
                        Text("分享打卡图")
                    }
                }
    }
}

@Composable
private fun SimpleBarChart(
    values: List<Int>,
    labels: List<String>,
    barColor: Color,
    trackColor: Color,
    labelColor: Color,
) {
    val maxVal = (values.maxOrNull() ?: 0).coerceAtLeast(1)
    Column(modifier = Modifier.padding(16.dp)) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(96.dp),
        ) {
            if (values.isEmpty()) return@Canvas
            val gap = 12.dp.toPx()
            val barWidth = ((size.width - gap * (values.size - 1)) / values.size).coerceAtLeast(6f)
            values.forEachIndexed { idx, value ->
                val x = idx * (barWidth + gap)
                drawRoundRect(
                    color = trackColor,
                    topLeft = Offset(x, 0f),
                    size = Size(barWidth, size.height),
                    cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx()),
                )
                val barHeight = (value.toFloat() / maxVal) * size.height
                if (barHeight > 0f) {
                    drawRoundRect(
                        color = barColor,
                        topLeft = Offset(x, size.height - barHeight),
                        size = Size(barWidth, barHeight),
                        cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx()),
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            labels.forEachIndexed { idx, label ->
                Text(
                    text = "$label(${values.getOrElse(idx) { 0 }})",
                    fontSize = 10.sp,
                    color = labelColor,
                )
            }
        }
    }
}

@Composable
private fun HeatmapGrid(
    days: List<DailyStat>,
    emptyColor: Color,
    lowColor: Color,
    midColor: Color,
    highColor: Color,
) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp)
            .height(96.dp),
    ) {
        if (days.isEmpty()) return@Canvas
        val rows = 7
        val cols = ((days.size + rows - 1) / rows).coerceAtLeast(1)
        val cellGap = 3.dp.toPx()
        val cellSize = minOf(
            (size.width - cellGap * (cols - 1)) / cols,
            (size.height - cellGap * (rows - 1)) / rows,
        ).coerceAtLeast(4f)
        days.forEachIndexed { idx, stat ->
            val col = idx / rows
            val row = idx % rows
            val x = col * (cellSize + cellGap)
            val y = row * (cellSize + cellGap)
            val color = when {
                stat.answered <= 0 -> emptyColor
                stat.answered < 10 -> lowColor
                stat.answered < 30 -> midColor
                else -> highColor
            }
            drawRoundRect(
                color = color,
                topLeft = Offset(x, y),
                size = Size(cellSize, cellSize),
                cornerRadius = CornerRadius(2.dp.toPx(), 2.dp.toPx()),
            )
        }
    }
}
