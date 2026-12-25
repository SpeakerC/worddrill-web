package com.worddrill.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import com.worddrill.app.ui.theme.WordDrillThemeTokens

/**
 * 统一底部滑出卡片容器（与「配色方案」完全一致的视觉规范）：
 * 顶部大圆角、柔和胶囊把手、品牌主题适配、支持键盘避让与内容区插槽。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppBottomSheet(
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    subtitle: String? = null,
    trailingHeader: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        containerColor = p.surface,
        contentColor = p.textPrimary,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(top = 10.dp, bottom = 6.dp)
                    .width(38.dp)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(p.divider),
            )
        },
    ) {
        Column(
            modifier = modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(top = 4.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!title.isNullOrBlank() || !subtitle.isNullOrBlank() || trailingHeader != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        if (!title.isNullOrBlank()) {
                            Text(
                                text = title,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.textPrimary,
                            )
                        }
                        if (!subtitle.isNullOrBlank()) {
                            Text(
                                text = subtitle,
                                fontSize = 12.5.sp,
                                color = p.textSecondary,
                                lineHeight = 18.sp,
                            )
                        }
                    }
                    if (trailingHeader != null) {
                        Spacer(Modifier.width(10.dp))
                        trailingHeader()
                    }
                }
            }
            content()
        }
    }
}

/**
 * 底部卡片内统一选择项卡片：复刻「配色方案」选中描边、品牌柔底与右侧勾选徽标。
 */
@Composable
fun SheetOptionCard(
    title: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    accentColor: Color = WordDrillThemeTokens.palette.brand,
    selectedContainerColor: Color = WordDrillThemeTokens.palette.brandSoft,
    destructive: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
) {
    val p = WordDrillThemeTokens.palette
    val interactionSource = remember { MutableInteractionSource() }
    val bg by animateColorAsState(
        targetValue = if (selected) selectedContainerColor else p.surfaceContainer,
        animationSpec = tween(160),
        label = "sheetOptBg",
    )
    val borderColor by animateColorAsState(
        targetValue = if (selected) accentColor else p.divider,
        animationSpec = tween(160),
        label = "sheetOptBorder",
    )

    Surface(
        onClick = onClick,
        interactionSource = interactionSource,
        modifier = modifier
            .fillMaxWidth()
            .pressScale(interactionSource, 0.985f),
        shape = RoundedCornerShape(18.dp),
        color = bg,
        border = BorderStroke(if (selected) 1.5.dp else 1.dp, borderColor),
        shadowElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (leading != null) {
                leading()
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = title,
                    fontSize = 15.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    color = if (destructive) p.wrong else p.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        fontSize = 12.sp,
                        color = p.textSecondary,
                        lineHeight = 16.sp,
                    )
                }
            }
            AnimatedVisibility(
                visible = selected,
                enter = scaleIn(tween(160)) + fadeIn(tween(140)),
                exit = scaleOut(tween(120)) + fadeOut(tween(100)),
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_check_circle),
                    contentDescription = "已选中",
                    tint = accentColor,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

/** 底部卡片成对操作按钮行（取消/主操作）。 */
@Composable
fun SheetActionRow(
    confirmLabel: String,
    onConfirm: () -> Unit,
    modifier: Modifier = Modifier,
    dismissLabel: String? = "取消",
    onDismiss: (() -> Unit)? = null,
    confirmEnabled: Boolean = true,
    destructive: Boolean = false,
) {
    val p = WordDrillThemeTokens.palette
    val confirmInteraction = remember { MutableInteractionSource() }
    val dismissInteraction = remember { MutableInteractionSource() }
    val confirmBg = if (destructive) p.wrong else p.brand

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (onDismiss != null && !dismissLabel.isNullOrBlank()) {
            OutlinedButton(
                onClick = onDismiss,
                interactionSource = dismissInteraction,
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .pressScale(dismissInteraction, 0.97f),
                shape = RoundedCornerShape(24.dp),
                border = BorderStroke(1.dp, p.divider),
            ) {
                Text(
                    text = dismissLabel,
                    fontSize = 14.5.sp,
                    fontWeight = FontWeight.Medium,
                    color = p.textSecondary,
                )
            }
        }
        Button(
            onClick = onConfirm,
            enabled = confirmEnabled,
            interactionSource = confirmInteraction,
            modifier = Modifier
                .weight(1f)
                .height(48.dp)
                .pressScale(confirmInteraction, 0.97f),
            shape = RoundedCornerShape(24.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = confirmBg,
                contentColor = Color.White,
            ),
            elevation = ButtonDefaults.buttonElevation(defaultElevation = 0.dp),
        ) {
            Text(
                text = confirmLabel,
                fontSize = 14.5.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

/** 通用确认类底部卡片，替代系统原生 AlertDialog。 */
@Composable
fun AppConfirmSheet(
    title: String,
    message: String,
    confirmLabel: String,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
    dismissLabel: String? = "取消",
    destructive: Boolean = false,
    extraContent: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val p = WordDrillThemeTokens.palette
    AppBottomSheet(
        onDismissRequest = onDismiss,
        title = title,
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            color = p.surfaceContainer,
            border = BorderStroke(1.dp, p.divider),
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = message,
                    fontSize = 13.5.sp,
                    color = p.textSecondary,
                    lineHeight = 20.sp,
                )
                extraContent?.invoke(this)
            }
        }
        SheetActionRow(
            dismissLabel = dismissLabel,
            onDismiss = if (dismissLabel != null) onDismiss else null,
            confirmLabel = confirmLabel,
            onConfirm = onConfirm,
            destructive = destructive,
        )
    }
}

/** 长文本说明类底部卡片（帮助 / 隐私政策 / 诊断等）。 */
@Composable
fun AppTextSheet(
    title: String,
    body: String,
    onDismiss: () -> Unit,
    subtitle: String? = null,
    closeLabel: String = "关闭",
) {
    val p = WordDrillThemeTokens.palette
    AppBottomSheet(
        onDismissRequest = onDismiss,
        title = title,
        subtitle = subtitle,
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 360.dp),
            shape = RoundedCornerShape(16.dp),
            color = p.surfaceContainer,
            border = BorderStroke(1.dp, p.divider),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(14.dp),
            ) {
                Text(
                    text = body,
                    fontSize = 13.sp,
                    color = p.textPrimary,
                    lineHeight = 20.sp,
                )
            }
        }
        SheetActionRow(
            dismissLabel = null,
            onDismiss = null,
            confirmLabel = closeLabel,
            onConfirm = onDismiss,
        )
    }
}

@Composable
fun sheetTextFieldColors(): TextFieldColors {
    val p = WordDrillThemeTokens.palette
    return OutlinedTextFieldDefaults.colors(
        focusedContainerColor = p.surface,
        unfocusedContainerColor = p.surfaceContainer,
        focusedBorderColor = p.brand,
        unfocusedBorderColor = p.divider,
    )
}
