package com.worddrill.app.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.R
import com.worddrill.app.ui.theme.WordDrillDimens
import com.worddrill.app.ui.theme.WordDrillThemeTokens

/** 按下时轻微回弹缩放的微动效（仅作用于 RenderNode transform，不触发重新布局）。 */
fun Modifier.pressScale(
    interactionSource: MutableInteractionSource,
    targetScale: Float = 0.972f,
): Modifier = composed {
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) targetScale else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow, dampingRatio = 0.8f),
        label = "pressScale",
    )
    graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

/** 沉浸式背景：缓存竖向渐变与光晕 Shader，避免滚动重绘时重复分配 Brush。 */
@Composable
fun WordDrillBackdrop(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    Box(
        modifier = modifier
            .fillMaxSize()
            .drawWithCache {
                val bgBrush = Brush.verticalGradient(
                    colors = listOf(p.windowStart, p.windowCenter, p.windowEnd),
                )
                val coolCenter = Offset(size.width * 0.92f, size.height * 0.08f)
                val coolRadius = size.maxDimension * 0.48f
                val coolBrush = Brush.radialGradient(
                    colors = listOf(p.bloomCool, Color.Transparent),
                    center = coolCenter,
                    radius = coolRadius,
                )
                val warmCenter = Offset(size.width * 0.08f, size.height * 0.88f)
                val warmRadius = size.maxDimension * 0.44f
                val warmBrush = Brush.radialGradient(
                    colors = listOf(p.bloomWarm, Color.Transparent),
                    center = warmCenter,
                    radius = warmRadius,
                )
                onDrawBehind {
                    drawRect(bgBrush)
                    drawCircle(brush = coolBrush, center = coolCenter, radius = coolRadius)
                    drawCircle(brush = warmBrush, center = warmCenter, radius = warmRadius)
                }
            },
        content = content,
    )
}

/** 液态玻璃卡片：半透明表面 + 1dp 高光描边 + 轻柔环境阴影。 */
@Composable
fun GlassCard(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = WordDrillDimens.RadiusCard,
    containerColor: Color = WordDrillThemeTokens.palette.glassCard,
    borderColor: Color = WordDrillThemeTokens.palette.glassStroke,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = RoundedCornerShape(cornerRadius)
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = shape,
        color = containerColor,
        border = BorderStroke(1.dp, borderColor),
        shadowElevation = 0.dp,
    ) {
        val columnMod = if (onClick != null) {
            Modifier.clickable(onClick = onClick)
        } else {
            Modifier
        }
        Column(modifier = columnMod, content = content)
    }
}

@Composable
fun HeroGradientCard(
    modifier: Modifier = Modifier,
    contentPadding: Dp = 18.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val shape = RoundedCornerShape(WordDrillDimens.RadiusHero)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .drawWithCache {
                val baseBrush = Brush.linearGradient(
                    colors = listOf(p.heroBg, p.heroBgDeep),
                    start = Offset.Zero,
                    end = Offset(size.width, size.height),
                )
                val sheenCenter = Offset(size.width * 0.88f, size.height * 0.15f)
                val sheenRadius = size.maxDimension * 0.55f
                val sheenBrush = Brush.radialGradient(
                    colors = listOf(Color.White.copy(alpha = 0.12f), Color.Transparent),
                    center = sheenCenter,
                    radius = sheenRadius,
                )
                onDrawBehind {
                    drawRect(baseBrush)
                    drawCircle(brush = sheenBrush, center = sheenCenter, radius = sheenRadius)
                }
            }
            .border(1.dp, Color.White.copy(alpha = 0.16f), shape)
            .padding(contentPadding),
    ) {
        Column(content = content)
    }
}

@Composable
fun PillBadge(
    text: String,
    containerColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier,
    dotColor: Color? = null,
    @DrawableRes iconRes: Int? = null,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = containerColor,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (dotColor != null) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(dotColor),
                )
            }
            if (iconRes != null) {
                Icon(
                    painter = painterResource(iconRes),
                    contentDescription = null,
                    tint = contentColor,
                    modifier = Modifier.size(14.dp),
                )
            }
            Text(
                text = text,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = contentColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun PillChoiceChip(
    selected: Boolean,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes leadingIconRes: Int? = null,
) {
    val p = WordDrillThemeTokens.palette
    val bg = if (selected) p.brand else p.glassCard
    val fg = if (selected) Color.White else p.textPrimary
    val borderColor = if (selected) p.brand else p.glassStroke
    Surface(
        modifier = modifier,
        onClick = onClick,
        shape = RoundedCornerShape(50),
        color = bg,
        border = BorderStroke(1.dp, borderColor),
        shadowElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (leadingIconRes != null) {
                Icon(
                    painter = painterResource(leadingIconRes),
                    contentDescription = null,
                    tint = fg,
                    modifier = Modifier.size(15.dp),
                )
            }
            Text(
                text = label,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = fg,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun FrostedCircleButton(
    @DrawableRes iconRes: Int,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tint: Color = WordDrillThemeTokens.palette.textPrimary,
    active: Boolean = false,
) {
    val p = WordDrillThemeTokens.palette
    Surface(
        modifier = modifier.size(40.dp),
        onClick = onClick,
        shape = CircleShape,
        color = if (active) p.brandContainer else p.glassCard,
        border = BorderStroke(1.dp, if (active) p.brand.copy(alpha = 0.4f) else p.glassStroke),
        shadowElevation = 0.dp,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                painter = painterResource(iconRes),
                contentDescription = contentDescription,
                tint = if (active) p.brand else tint,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
fun SubScreenTopBar(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val p = WordDrillThemeTokens.palette
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        FrostedCircleButton(
            iconRes = R.drawable.ic_arrow_back,
            contentDescription = "返回",
            onClick = onBack,
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = p.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    text = subtitle,
                    fontSize = 12.sp,
                    color = p.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (trailing != null) {
            trailing()
        }
    }
}

@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    caption: String? = null,
) {
    val p = WordDrillThemeTokens.palette
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(bottom = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium.copy(
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                color = p.textPrimary,
            ),
        )
        if (!caption.isNullOrBlank()) {
            Text(
                text = caption,
                fontSize = 12.sp,
                color = p.textSecondary,
            )
        }
    }
}

@Composable
fun IconTile(
    @DrawableRes iconRes: Int,
    tint: Color,
    containerColor: Color,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .size(WordDrillDimens.RowIcon)
            .clip(RoundedCornerShape(WordDrillDimens.RadiusIcon))
            .background(containerColor),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(20.dp),
        )
    }
}

@Composable
fun SettingRowItem(
    @DrawableRes iconRes: Int,
    iconTint: Color,
    iconBg: Color,
    title: String,
    subtitle: String? = null,
    trailingText: String? = null,
    trailingBadgeBg: Color? = null,
    trailingBadgeColor: Color? = null,
    showChevron: Boolean = false,
    onClick: (() -> Unit)? = null,
    trailingContent: (@Composable () -> Unit)? = null,
) {
    val p = WordDrillThemeTokens.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconTile(iconRes = iconRes, tint = iconTint, containerColor = iconBg)
        Spacer(Modifier.width(14.dp))
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium,
                color = p.textPrimary,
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
        if (trailingText != null) {
            Spacer(Modifier.width(8.dp))
            if (trailingBadgeBg != null) {
                PillBadge(
                    text = trailingText,
                    containerColor = trailingBadgeBg,
                    contentColor = trailingBadgeColor ?: p.brand,
                )
            } else {
                Text(
                    text = trailingText,
                    fontSize = 13.sp,
                    color = p.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (trailingContent != null) {
            Spacer(Modifier.width(8.dp))
            trailingContent()
        } else if (showChevron && onClick != null) {
            Spacer(Modifier.width(4.dp))
            Icon(
                painter = painterResource(R.drawable.ic_chevron_right),
                contentDescription = null,
                tint = p.textHint,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Composable
fun SettingRowDivider() {
    val p = WordDrillThemeTokens.palette
    HorizontalDivider(
        modifier = Modifier.padding(start = 70.dp, end = 16.dp),
        thickness = 1.dp,
        color = p.divider,
    )
}
