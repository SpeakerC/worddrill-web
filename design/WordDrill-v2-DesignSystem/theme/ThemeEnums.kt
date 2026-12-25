package com.worddrill.app.domain.model

/**
 * 主题显示模式与多套配色方案预设（独立提取自 WordDrill 2.0 `Models.kt`，供主题系统直接引用）。
 */
enum class ThemeMode(val label: String) {
    SYSTEM("跟随系统"),
    LIGHT("浅色"),
    DARK("深色"),
}

enum class ColorSchemePreset(
    val label: String,
    val subtitle: String,
) {
    INDIGO_MIST("墨蓝澄雾", "经典克制 · 深夜靛蓝"),
    AZURE_SKY("晴空钴蓝", "明朗清透 · 活力晴空"),
    FOREST_JADE("松烟翠青", "自然森系 · 专注护眼"),
    CORAL_SUNSET("珊瑚暮橘", "温暖明快 · 热烈元气"),
    VIOLET_AURORA("极光靛紫", "摩登灵动 · 魅影星夜"),
}
