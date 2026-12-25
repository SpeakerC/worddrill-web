package com.worddrill.app.data.prefs

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.worddrill.app.domain.model.Accent
import com.worddrill.app.domain.model.ColorSchemePreset
import com.worddrill.app.domain.model.ThemeMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SettingsStoreCompatTest {

    @Test
    fun inherits1xSharedPreferencesKeys() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        ctx.getSharedPreferences(SettingsStore.PREFS, Context.MODE_PRIVATE)
            .edit()
            .putInt("daily_goal", 45)
            .putString("accent", "UK")
            .putString("theme_mode", "DARK")
            .putBoolean("tts_offline", true)
            .putLong("selected_book", 2L)
            .commit()

        val store = SettingsStore(ctx)
        val snap = store.snapshot()
        assertEquals(45, snap.dailyGoal)
        assertEquals(Accent.UK, snap.accent)
        assertEquals(ThemeMode.DARK, snap.themeMode)
        assertEquals(ColorSchemePreset.INDIGO_MIST, snap.colorPalette)
        assertTrue(snap.offlineTtsEnabled)
        assertEquals(2L, snap.selectedBookId)

        store.setColorPalette(ColorSchemePreset.CORAL_SUNSET)
        assertEquals(ColorSchemePreset.CORAL_SUNSET, store.snapshot().colorPalette)
    }
}
