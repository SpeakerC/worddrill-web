package com.worddrill.app.ui.theme

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.domain.model.ColorSchemePreset
import com.worddrill.app.domain.model.ThemeMode

object WordDrillDimens {
    val ScreenPadding = 20.dp
    val CardGap = 12.dp
    val SectionGap = 20.dp
    val RadiusHero = 24.dp
    val RadiusCard = 24.dp
    val RadiusSmall = 16.dp
    val RadiusSheet = 28.dp
    val RadiusIcon = 13.dp
    val RowIcon = 40.dp
}

private val ExpressiveShapes = Shapes(
    extraSmall = RoundedCornerShape(12.dp),
    small = RoundedCornerShape(16.dp),
    medium = RoundedCornerShape(24.dp),
    large = RoundedCornerShape(28.dp),
    extraLarge = RoundedCornerShape(32.dp),
)

private val ExpressiveTypography = Typography(
    displaySmall = TextStyle(fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp),
    headlineMedium = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    headlineSmall = TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.2).sp),
    titleMedium = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Normal),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold),
    labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun WordDrillTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    colorPalette: ColorSchemePreset = ColorSchemePreset.INDIGO_MIST,
    content: @Composable () -> Unit,
) {
    val dark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    val raw = paletteFor(colorPalette, dark)
    val spec = tween<Color>(durationMillis = 260, easing = FastOutSlowInEasing)
    val animBrand by animateColorAsState(raw.brand, spec, label = "brand")
    val animBrandDark by animateColorAsState(raw.brandDark, spec, label = "brandDark")
    val animBrandContainer by animateColorAsState(raw.brandContainer, spec, label = "brandContainer")
    val animBrandSoft by animateColorAsState(raw.brandSoft, spec, label = "brandSoft")
    val animBg by animateColorAsState(raw.bg, spec, label = "bg")
    val animSurface by animateColorAsState(raw.surface, spec, label = "surface")
    val animGlassCard by animateColorAsState(raw.glassCard, spec, label = "glassCard")
    val animHeroBg by animateColorAsState(raw.heroBg, spec, label = "heroBg")
    val animHeroBgDeep by animateColorAsState(raw.heroBgDeep, spec, label = "heroBgDeep")
    val animWindowStart by animateColorAsState(raw.windowStart, spec, label = "windowStart")
    val animWindowCenter by animateColorAsState(raw.windowCenter, spec, label = "windowCenter")
    val animWindowEnd by animateColorAsState(raw.windowEnd, spec, label = "windowEnd")

    val palette = raw.copy(
        brand = animBrand,
        brandDark = animBrandDark,
        brandContainer = animBrandContainer,
        brandSoft = animBrandSoft,
        bg = animBg,
        surface = animSurface,
        glassCard = animGlassCard,
        heroBg = animHeroBg,
        heroBgDeep = animHeroBgDeep,
        windowStart = animWindowStart,
        windowCenter = animWindowCenter,
        windowEnd = animWindowEnd,
    )
    val colorScheme = if (dark) {
        darkColorScheme(
            primary = palette.brand,
            onPrimary = Color(0xFF0A143A),
            primaryContainer = palette.brandContainer,
            onPrimaryContainer = palette.brandDark,
            secondary = palette.accent,
            secondaryContainer = palette.brandContainer,
            onSecondaryContainer = palette.brandDark,
            background = palette.bg,
            onBackground = palette.textPrimary,
            surface = palette.surface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.surfaceVariant,
            onSurfaceVariant = palette.textSecondary,
            outline = palette.outline,
            outlineVariant = palette.divider,
            error = palette.wrong,
        )
    } else {
        lightColorScheme(
            primary = palette.brand,
            onPrimary = Color.White,
            primaryContainer = palette.brandContainer,
            onPrimaryContainer = palette.brandDark,
            secondary = palette.accent,
            secondaryContainer = palette.brandContainer,
            onSecondaryContainer = palette.brandDark,
            background = palette.bg,
            onBackground = palette.textPrimary,
            surface = palette.surface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.surfaceVariant,
            onSurfaceVariant = palette.textSecondary,
            outline = palette.outline,
            outlineVariant = palette.divider,
            error = palette.wrong,
        )
    }

    CompositionLocalProvider(LocalWordDrillPalette provides palette) {
        MaterialTheme(
            colorScheme = colorScheme,
            shapes = ExpressiveShapes,
            typography = ExpressiveTypography,
            content = content,
        )
    }
}

object WordDrillThemeTokens {
    val palette: WordDrillPalette
        @Composable get() = LocalWordDrillPalette.current
}
