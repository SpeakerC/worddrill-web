package com.worddrill.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.widget.RemoteViews
import androidx.compose.ui.graphics.toArgb
import com.worddrill.app.R
import com.worddrill.app.WordDrillApp
import com.worddrill.app.domain.model.DailyPack
import com.worddrill.app.domain.model.ThemeMode
import com.worddrill.app.ui.MainActivity
import com.worddrill.app.ui.theme.paletteFor
import kotlinx.coroutines.launch
import kotlin.math.min

/**
 * 2×2 透明磨砂风桌面微件：展示今日目标进度圆环、待复习词数与连续打卡天数，
 * 主体点击直达「今日学习包」（清零时打开练习首页），右下角按钮快捷直达「闪卡快刷」。
 */
class WordDrillWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        if (appWidgetIds.isEmpty()) return
        val app = context.applicationContext as? WordDrillApp ?: return
        val pendingResult = goAsync()
        app.container.appScope.launch {
            try {
                updateWidgetsNow(context.applicationContext, appWidgetManager, appWidgetIds)
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        private const val REQUEST_CODE_MAIN = 2101
        private const val REQUEST_CODE_FLASHCARD = 2102

        fun refreshAll(context: Context) {
            if (Build.FINGERPRINT.contains("robolectric", ignoreCase = true)) return
            val appContext = context.applicationContext
            val app = appContext as? WordDrillApp ?: return
            val manager = runCatching { AppWidgetManager.getInstance(appContext) }.getOrNull() ?: return
            val ids = runCatching {
                manager.getAppWidgetIds(ComponentName(appContext, WordDrillWidgetProvider::class.java))
            }.getOrNull() ?: return
            if (ids.isEmpty()) return

            app.container.appScope.launch {
                updateWidgetsNow(appContext, manager, ids)
            }
        }

        fun canRequestPin(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
            val manager = runCatching { AppWidgetManager.getInstance(context) }.getOrNull() ?: return false
            return runCatching { manager.isRequestPinAppWidgetSupported }.getOrDefault(false)
        }

        fun requestPin(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
            val manager = runCatching { AppWidgetManager.getInstance(context) }.getOrNull() ?: return false
            if (!runCatching { manager.isRequestPinAppWidgetSupported }.getOrDefault(false)) return false
            val provider = ComponentName(context, WordDrillWidgetProvider::class.java)
            return runCatching {
                manager.requestPinAppWidget(provider, null, null)
            }.getOrDefault(false)
        }

        private suspend fun updateWidgetsNow(
            context: Context,
            manager: AppWidgetManager,
            appWidgetIds: IntArray,
        ) {
            val app = context.applicationContext as? WordDrillApp ?: return
            val container = app.container
            val settings = container.settingsStore.snapshot()
            val books = runCatching { container.wordBookRepository.books() }.getOrDefault(emptyList())
            val selected = books.firstOrNull { it.id == settings.selectedBookId } ?: books.firstOrNull()
            val bookId = selected?.id ?: -1L
            val summary = runCatching {
                container.statsRepository.studySummary(7, settings.dailyGoal, bookId.takeIf { it > 0 })
            }.getOrNull()
            val pack = if (bookId > 0) {
                runCatching {
                    container.reviewRepository.dailyPack(
                        bookId = bookId,
                        newLimit = settings.newQuota,
                        reviewLimit = settings.reviewQuota,
                        mistakeLimit = settings.mistakeQuota,
                    )
                }.getOrDefault(DailyPack())
            } else {
                DailyPack()
            }

            val isDark = when (settings.themeMode) {
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
                ThemeMode.SYSTEM -> {
                    val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
                    nightMask == Configuration.UI_MODE_NIGHT_YES
                }
            }
            val palette = paletteFor(settings.colorPalette, isDark)
            val brandColor = palette.brand.toArgb()

            val answered = summary?.todayAnswered ?: 0
            val goal = (summary?.dailyGoal ?: settings.dailyGoal).coerceAtLeast(1)
            val streak = summary?.streak ?: 0
            val due = summary?.dueReview ?: 0
            val bookTitle = selected?.name ?: "单词练习"

            val ringBitmap = buildProgressRingBitmap(
                context = context,
                answered = answered,
                goal = goal,
                brandColor = brandColor,
                isDark = isDark,
            )

            val mainAction = if (pack.isEmpty) {
                MainActivity.WIDGET_ACTION_HOME
            } else {
                MainActivity.WIDGET_ACTION_DAILY_PACK
            }
            val mainIntent = createLaunchPendingIntent(
                context = context,
                requestCode = REQUEST_CODE_MAIN,
                action = mainAction,
            )
            val flashcardIntent = createLaunchPendingIntent(
                context = context,
                requestCode = REQUEST_CODE_FLASHCARD,
                action = MainActivity.WIDGET_ACTION_FLASHCARD,
            )

            val bgRes = if (isDark) R.drawable.widget_frosted_dark else R.drawable.widget_frosted_light
            val streakBgRes = if (isDark) R.drawable.widget_streak_pill_dark else R.drawable.widget_streak_pill_light
            val flashBgRes = if (isDark) R.drawable.widget_flashcard_pill_dark else R.drawable.widget_flashcard_pill_light
            val textPrimary = if (isDark) 0xFFF8FAFC.toInt() else 0xFF111827.toInt()
            val textSecondary = if (isDark) 0xFFCBD5E1.toInt() else 0xFF4B5563.toInt()
            val streakTextColor = if (isDark) 0xFFFCD34D.toInt() else 0xFFB45309.toInt()

            for (widgetId in appWidgetIds) {
                val views = RemoteViews(context.packageName, R.layout.widget_worddrill_2x2)
                views.setInt(R.id.widget_root, "setBackgroundResource", bgRes)
                views.setInt(R.id.widget_streak_badge, "setBackgroundResource", streakBgRes)
                views.setInt(R.id.widget_btn_flashcard, "setBackgroundResource", flashBgRes)

                views.setTextViewText(R.id.widget_book_name, bookTitle)
                views.setTextColor(R.id.widget_book_name, textPrimary)

                views.setTextViewText(R.id.widget_streak_badge, "连续 $streak 天")
                views.setTextColor(R.id.widget_streak_badge, streakTextColor)

                views.setImageViewBitmap(R.id.widget_ring, ringBitmap)

                views.setTextViewText(R.id.widget_due_count, "待复习 $due 词")
                views.setTextColor(R.id.widget_due_count, textPrimary)

                val packText = if (pack.isEmpty) "今日学习包已完成" else "学习包 ${pack.total} 词"
                views.setTextViewText(R.id.widget_pack_status, packText)
                views.setTextColor(R.id.widget_pack_status, textSecondary)

                val hintText = if (pack.isEmpty) "点击打开练习首页" else "点击直达学习包"
                views.setTextViewText(R.id.widget_action_hint, hintText)
                views.setTextColor(R.id.widget_action_hint, textSecondary)

                views.setInt(R.id.widget_flashcard_icon, "setColorFilter", brandColor)
                views.setTextColor(R.id.widget_btn_flashcard_text, textPrimary)

                views.setOnClickPendingIntent(R.id.widget_root, mainIntent)
                views.setOnClickPendingIntent(R.id.widget_btn_flashcard, flashcardIntent)

                manager.updateAppWidget(widgetId, views)
            }
        }

        private fun createLaunchPendingIntent(
            context: Context,
            requestCode: Int,
            action: String,
        ): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).apply {
                this.action = "com.worddrill.app.WIDGET_$action"
                putExtra(MainActivity.EXTRA_WIDGET_ACTION, action)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            return PendingIntent.getActivity(context, requestCode, intent, flags)
        }

        internal fun buildProgressRingBitmap(
            context: Context,
            answered: Int,
            goal: Int,
            brandColor: Int,
            isDark: Boolean,
        ): Bitmap {
            val density = context.resources.displayMetrics.density.coerceAtLeast(2f)
            val sizePx = (56f * density).toInt().coerceAtLeast(112)
            val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)

            val stroke = 5.2f * density
            val pad = stroke / 2f + 2f * density
            val rect = RectF(pad, pad, sizePx - pad, sizePx - pad)

            val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = stroke
                color = if (isDark) 0x33FFFFFF.toInt() else 0x1F1E293B.toInt()
            }
            canvas.drawArc(rect, 0f, 360f, false, trackPaint)

            val ratio = min(1f, answered.toFloat() / goal.toFloat()).coerceAtLeast(0f)
            if (ratio > 0f) {
                val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.STROKE
                    strokeWidth = stroke
                    strokeCap = Paint.Cap.ROUND
                    color = brandColor
                }
                canvas.drawArc(rect, -90f, ratio * 360f, false, arcPaint)
            }

            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = if (isDark) 0xFFF8FAFC.toInt() else 0xFF111827.toInt()
                textAlign = Paint.Align.CENTER
                isFakeBoldText = true
                textSize = if ("$answered/$goal".length >= 5) 10.5f * density else 11.5f * density
            }
            val label = "$answered/$goal"
            val fm = textPaint.fontMetrics
            val y = sizePx / 2f - (fm.ascent + fm.descent) / 2f
            canvas.drawText(label, sizePx / 2f, y, textPaint)

            return bitmap
        }
    }
}
