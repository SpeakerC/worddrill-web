# Add project specific ProGuard rules here.
-keep class com.worddrill.app.data.** { *; }

# Keep enum names & valueOf/values intact (persisted in SQLite & SharedPreferences)
-keep enum com.worddrill.app.domain.model.** { *; }
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# Keep WorkManager workers instantiated by reflection
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Keep widget provider & manifest components
-keep class com.worddrill.app.widget.WordDrillWidgetProvider { *; }
-keep class com.worddrill.app.util.TtsPackUninstallReceiver { *; }

# Preserve source file & line numbers for readable stack traces via mapping.txt
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Suppress harmless warnings from Android/optional references
-dontwarn org.robolectric.**
