package com.worddrill.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.di.AppContainer
import com.worddrill.app.domain.model.Word
import com.worddrill.app.ui.components.GlassCard
import com.worddrill.app.ui.components.HeroGradientCard
import com.worddrill.app.ui.components.PillBadge
import com.worddrill.app.ui.components.SubScreenTopBar
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens

@Composable
fun VocabTestScreen(
    container: AppContainer,
    bookId: Long,
    onBack: () -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    var sample by remember { mutableStateOf<List<Word>>(emptyList()) }
    var totalPool by remember { mutableIntStateOf(0) }
    var index by remember { mutableIntStateOf(0) }
    var knownCount by remember { mutableIntStateOf(0) }

    LaunchedEffect(bookId) {
        val words = container.wordBookRepository.words(bookId, limit = 5000)
        totalPool = words.size
        sample = words.shuffled().take(30)
        index = 0
        knownCount = 0
    }

    val finished = sample.isNotEmpty() && index >= sample.size

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = WordDrillDimens.ScreenPadding),
    ) {
                SubScreenTopBar(title = "词汇量自测", onBack = onBack)

                when {
                    sample.isEmpty() -> {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("当前词库暂无足够词条", color = p.textSecondary)
                        }
                    }

                    finished -> {
                        val estimated = (totalPool * (knownCount.toFloat() / sample.size)).toInt()
                        HeroGradientCard {
                            Text("估算词汇量", fontSize = 13.sp, color = p.heroSub)
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = "$estimated 词",
                                fontSize = 36.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.heroText,
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = "样本 ${sample.size} 词中认识 $knownCount 词（当前词库总计 $totalPool 词）",
                                fontSize = 12.sp,
                                color = p.heroSub,
                            )
                        }
                        Spacer(Modifier.height(16.dp))
                        Button(
                            onClick = onBack,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp),
                            shape = RoundedCornerShape(25.dp),
                        ) {
                            Text("完成")
                        }
                    }

                    else -> {
                        val word = sample[index]
                        Text(
                            text = "第 ${index + 1} / ${sample.size} 词 · 逐词判断是否认识",
                            fontSize = 13.sp,
                            color = p.textSecondary,
                        )
                        Spacer(Modifier.height(8.dp))
                        LinearProgressIndicator(
                            progress = { (index + 1f) / sample.size },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(3.dp)),
                        )
                        Spacer(Modifier.height(24.dp))
                        GlassCard {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(28.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = word.text,
                                    fontSize = 30.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = p.textPrimary,
                                )
                                val ipa = word.phonetic(container.settingsStore.snapshot().accent)
                                if (ipa.isNotBlank()) {
                                    PillBadge("/$ipa/", p.surfaceVariant, p.textSecondary)
                                }
                            }
                        }
                        Spacer(Modifier.weight(1f))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 24.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            OutlinedButton(
                                onClick = { index += 1 },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(52.dp),
                                shape = RoundedCornerShape(26.dp),
                            ) {
                                Text("不认识")
                            }
                            Button(
                                onClick = {
                                    knownCount += 1
                                    index += 1
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(52.dp),
                                shape = RoundedCornerShape(26.dp),
                            ) {
                                Text("认识")
                            }
                        }
                    }
                }
    }
}
