package com.worddrill.app.util

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.worddrill.app.R
import java.io.File

object ApkInstaller {

    const val MIME_APK = "application/vnd.android.package-archive"

    private var pending: File? = null

    sealed interface InstallResult {
        data object Launched : InstallResult
        data object NeedsPermission : InstallResult
        data class Failed(val message: String) : InstallResult
    }

    fun authority(context: Context): String = "${context.packageName}.fileprovider"

    fun needsGrant(context: Context): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()

    fun install(activity: Activity, file: File): InstallResult {
        if (!file.isFile || file.length() <= 0L) {
            return InstallResult.Failed(activity.getString(R.string.update_apk_missing))
        }
        if (needsGrant(activity)) {
            pending = file
            return InstallResult.NeedsPermission
        }
        return doInstall(activity, file)
    }

    fun onActivityResume(activity: Activity): InstallResult? {
        val file = pending ?: return null
        if (needsGrant(activity)) return null
        pending = null
        return doInstall(activity, file)
    }

    fun cancelPending() {
        pending = null
    }

    fun openUnknownSourcesSettings(activity: Activity): Boolean {
        val packageUri = Uri.parse("package:${activity.packageName}")
        val candidates = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                add(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, packageUri))
                add(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES))
            }
            add(Intent(Settings.ACTION_SECURITY_SETTINGS))
            add(Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS))
            add(Intent(Settings.ACTION_SETTINGS))
        }
        for (intent in candidates) {
            if (runCatching { activity.startActivity(intent) }.isSuccess) return true
        }
        return false
    }

    private fun doInstall(activity: Activity, file: File): InstallResult {
        val uri = runCatching {
            FileProvider.getUriForFile(activity, authority(activity), file)
        }.getOrNull() ?: return InstallResult.Failed(activity.getString(R.string.update_apk_missing))

        for (pkg in INSTALLER_PACKAGES) {
            runCatching {
                activity.grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }

        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, MIME_APK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
            }
        }
        return if (runCatching { activity.startActivity(intent) }.isSuccess) {
            InstallResult.Launched
        } else {
            InstallResult.Failed(activity.getString(R.string.update_install_no_installer))
        }
    }

    fun verify(
        context: Context,
        file: File,
        expectedMd5: String?,
        minVersionCode: Int,
        expectedPackage: String = context.packageName,
    ): String? {
        if (!file.isFile || file.length() <= 0L) return "文件为空"
        if (!ApkDownloader.looksLikeApk(file)) return "不是有效的 APK 文件"

        if (!expectedMd5.isNullOrBlank()) {
            val actual = ApkDownloader.md5(file)
            if (!actual.equals(expectedMd5.trim(), ignoreCase = true)) {
                return "MD5 校验失败（期望 $expectedMd5，实际 $actual）"
            }
        }

        val info = runCatching {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageArchiveInfo(file.absolutePath, 0)
        }.getOrNull() ?: return "无法读取安装包信息"

        if (info.packageName != expectedPackage) {
            return "安装包包名是 ${info.packageName}，期望的是 $expectedPackage"
        }

        @Suppress("DEPRECATION")
        val code = info.versionCode
        if (minVersionCode > 0 && code < minVersionCode) {
            return "安装包版本是 $code，低于更新清单里的 $minVersionCode"
        }
        return null
    }

    private val INSTALLER_PACKAGES = listOf(
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.android.package_installer",
        "com.miui.packageinstaller",
        "com.samsung.android.packageinstaller",
        "com.oppo.packageinstaller",
        "com.vivo.packageinstaller",
        "com.huawei.packageinstaller",
    )
}
