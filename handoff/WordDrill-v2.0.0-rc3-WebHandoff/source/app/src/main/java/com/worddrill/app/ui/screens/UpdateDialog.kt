package com.worddrill.app.ui.screens

import android.app.Activity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.worddrill.app.ui.components.AppBottomSheet
import com.worddrill.app.ui.components.SheetActionRow
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.ApkDownloader
import com.worddrill.app.util.ApkInstaller
import com.worddrill.app.util.Updater
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun UpdateFoundDialog(
    info: Updater.UpdateInfo,
    onDismiss: () -> Unit,
    onNeedInstallPermission: () -> Unit,
    onNotice: (String) -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val scope = rememberCoroutineScope()

    val p = WordDrillThemeTokens.palette
    var downloading by remember { mutableStateOf(false) }
    var progress by remember { mutableIntStateOf(0) }
    var status by remember { mutableStateOf("") }
    var activeDownloader by remember { mutableStateOf<ApkDownloader?>(null) }

    AppBottomSheet(
        onDismissRequest = { if (!downloading) onDismiss() },
        title = if (downloading) "正在下载 ${info.versionName}" else "发现新版本 ${info.versionName}",
        subtitle = if (!downloading && info.size > 0) "安装包大小：${ApkDownloader.formatSize(info.size)}" else null,
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            color = p.surfaceContainer,
            border = BorderStroke(1.dp, p.divider),
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (downloading) {
                    LinearProgressIndicator(
                        progress = { progress.coerceIn(0, 100) / 100f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp)),
                        color = p.brand,
                        trackColor = p.surfaceVariant,
                    )
                    Text(status, fontSize = 12.5.sp, color = p.textSecondary)
                } else {
                    Text(
                        text = info.content.ifBlank { "建议更新至最新版本。" },
                        fontSize = 13.5.sp,
                        color = p.textPrimary,
                        lineHeight = 20.sp,
                    )
                }
            }
        }

        if (downloading) {
            SheetActionRow(
                dismissLabel = null,
                onDismiss = null,
                confirmLabel = "取消下载",
                destructive = true,
                onConfirm = {
                    activeDownloader?.cancel()
                    onDismiss()
                },
            )
        } else {
            SheetActionRow(
                dismissLabel = "稍后",
                onDismiss = {
                    Updater.skipVersion(context, info.versionCode)
                    onDismiss()
                },
                confirmLabel = "下载更新",
                onConfirm = {
                    val dir = Updater.apkDir(context)
                    if (dir == null || activity == null) {
                        onNotice("没有可用的存储空间")
                        return@SheetActionRow
                    }
                    runCatching { dir.listFiles()?.forEach { if (it.isFile) it.delete() } }
                    val safeName = info.versionName.replace(Regex("[^0-9A-Za-z._-]"), "_")
                    val target = File(dir, "WordDrill-$safeName.apk")
                    val dl = ApkDownloader(info.url, target)
                    activeDownloader = dl
                    downloading = true
                    status = "正在连接…"
                    scope.launch {
                        val res = withContext(Dispatchers.IO) {
                            runCatching {
                                dl.download { pct, done, total ->
                                    if (pct >= 0) {
                                        progress = pct
                                        status = "已下载 $pct% (${ApkDownloader.formatSize(done)} / ${ApkDownloader.formatSize(total)})"
                                    } else {
                                        status = "已下载 ${ApkDownloader.formatSize(done)}"
                                    }
                                }
                                target
                            }
                        }
                        downloading = false
                        res.onSuccess { apk ->
                            val err = ApkInstaller.verify(context, apk, info.md5, info.versionCode)
                            if (err != null) {
                                onNotice("安装包校验未通过：$err")
                                onDismiss()
                                return@onSuccess
                            }
                            when (val ir = ApkInstaller.install(activity, apk)) {
                                ApkInstaller.InstallResult.Launched -> {
                                    onNotice("下载完成，正在打开安装程序…")
                                    onDismiss()
                                }
                                ApkInstaller.InstallResult.NeedsPermission -> {
                                    onNeedInstallPermission()
                                    onDismiss()
                                }
                                is ApkInstaller.InstallResult.Failed -> {
                                    onNotice(ir.message)
                                    onDismiss()
                                }
                            }
                        }.onFailure { err ->
                            onNotice("下载失败：${err.message}")
                            onDismiss()
                        }
                    }
                },
            )
        }
    }
}
