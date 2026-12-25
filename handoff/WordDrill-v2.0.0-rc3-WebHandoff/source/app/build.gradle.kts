plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.worddrill.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.worddrill.app"
        minSdk = 24
        targetSdk = 36
        versionCode = 207
        versionName = "2.0.0-rc3"

        // 2.0 独立更新清单（Gitee raw 优先，Cloudflare Pages 兜底），与 1.x 主清单完全隔离，发版前不改 1.x 清单
        buildConfigField(
            "String",
            "UPDATE_URL",
            "\"https://gitee.com/MTeaCase/worddrill/raw/master/v2/update.json,https://worddrill-update.pages.dev/v2/update.json\"",
        )

        buildConfigField(
            "String",
            "TTS_ENGINE_MANIFEST",
            "\"https://gitee.com/MTeaCase/worddrilltts/raw/main/tts-engine.json,https://worddrill-update.pages.dev/tts-engine.json,https://raw.githubusercontent.com/MTeaCase/worddrilltts/main/tts-engine.json\"",
        )

        buildConfigField(
            "String",
            "SMART_PARSE_URL",
            "\"https://api.zzlltt.xyz/api/smart-parse,https://worddrill-ai.netlify.app/api/smart-parse\"",
        )
    }

    // 与 1.x 系列共用同一把调试签名，保证可覆盖安装且数据无缝继承
    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("keystore/worddrill-debug.p12")
            storePassword = "android"
            keyAlias = "worddrill"
            keyPassword = "android"
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            // 与 1.x / 2.0 历史版本共用同一把签名证书，保证混淆裁剪后的 release 包可无缝覆盖安装
            signingConfig = signingConfigs.getByName("debug")
            isMinifyEnabled = true
            isShrinkResources = true
            ndk {
                // 仅保留 arm64-v8a，裁剪 x86/x86_64/armeabi-v7a 等多余原生库
                abiFilters += listOf("arm64-v8a")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.09.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")

    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.navigation:navigation-compose:2.9.5")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")

    debugImplementation("androidx.compose.ui:ui-tooling")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core:1.6.1")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}
