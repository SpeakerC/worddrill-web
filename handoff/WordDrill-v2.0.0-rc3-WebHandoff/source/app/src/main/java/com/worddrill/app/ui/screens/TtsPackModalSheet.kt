package com.worddrill.app.ui.screens

import android.app.Activity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import com.worddrill.app.ui.components.AppBottomSheet
import com.worddrill.app.ui.components.AppConfirmSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.worddrill.app.di.AppContainer
import com.worddrill.app.ui.theme.WordDrillThemeTokens
import com.worddrill.app.util.ApkDownloader
import com.worddrill.app.util.ApkInstaller
import com.worddrill.app.util.TtsPack
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun TtsPackModalSheet(
    container: AppContainer,
    initialNewest: TtsPack.Info?,
    onDismiss: () -> Unit,
    onStateChanged: () -> Unit,
    onNotice: (String) -> Unit,
) {
    val p = WordDrillThemeTokens.palette
    val context = LocalContext.current
    val activity = context as? Activity
    val scope = rememberCoroutineScope()

    var newest by remember { mutableStateOf(initialNewest) }
    var mode by remember { mutableStateOf(TtsPack.mode(context, initialNewest)) }
    var downloading by remember { mutableStateOf(false) }
    var progress by remember { mutableIntStateOf(0) }
    var statusText by remember { mutableStateOf("") }
    var activeDownloader by remember { mutableStateOf<ApkDownloader?>(null) }
    var showUninstallConfirm by remember { mutableStateOf(false) }

    fun refreshMode() {
        mode = TtsPack.mode(context, newest)
    }

    LaunchedEffect(Unit) {
        if (newest == null) {
            newest = TtsPack.newest(context, force = false)
            refreshMode()
        }
    }

    AppBottomSheet(
        onDismissRequest = {
            if (!downloading) onDismiss()
        },
        title = "离线语音包",
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {

            val installedName = TtsPack.installedName(context)
            val body = when (mode) {
                TtsPack.SheetMode.UNSUPPORTED ->
                    "离线语音包目前只提供 64 位（arm64）版本，这台设备装不了；可以继续用系统语音。"
                TtsPack.SheetMode.NO_MANIFEST ->
                    "连不上语音包清单服务器，请检查网络后重试。"
                TtsPack.SheetMode.NOT_INSTALLED ->
                    "装上之后，单词朗读由本机模型合成，完全不联网（美式 / 英式双发音，约 40MB）。"
                TtsPack.SheetMode.INSTALLED ->
                    "当前已安装 v$installedName。打开「使用离线语音」后，朗读由本机模型合成。"
                TtsPack.SheetMode.UPDATE ->
                    "发现新版本 v${newest?.versionName}，可以直接覆盖更新，已下载的模型会保留。"
            }
            Text(body, fontSize = 13.sp, color = p.textSecondary, lineHeight = 19.sp)

            if (downloading) {
                LinearProgressIndicator(
                    progress = { (progress.coerceIn(0, 100)) / 100f },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp)),
                )
                Text(statusText, fontSize = 12.sp, color = p.textSecondary)
                OutlinedButton(
                    onClick = {
                        activeDownloader?.cancel()
                        downloading = false
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("取消下载") }
            } else {
                when (mode) {
                    TtsPack.SheetMode.NO_MANIFEST -> {
                        Button(
                            onClick = {
                                scope.launch {
                                    newest = TtsPack.newest(context, force = true)
                                    refreshMode()
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                            shape = RoundedCornerShape(24.dp),
                        ) { Text("重新检查") }
                    }

                    TtsPack.SheetMode.NOT_INSTALLED, TtsPack.SheetMode.UPDATE -> {
                        val info = newest
                        if (info != null) {
                            Button(
                                onClick = {
                                    val dir = TtsPack.apkDir(context)
                                    if (dir == null || activity == null) {
                                        onNotice("无法写入下载目录")
                                        return@Button
                                    }
                                    val file = File(dir, "WordDrill-tts-engine.apk")
                                    val dl = ApkDownloader(info.url, file)
                                    activeDownloader = dl
                                    downloading = true
                                    statusText = "正在连接…"
                                    scope.launch {
                                        val res = withContext(Dispatchers.IO) {
                                            runCatching {
                                                dl.download { pct, done, total ->
                                                    if (pct >= 0) {
                                                        progress = pct
                                                        statusText = "已下载 $pct% (${ApkDownloader.formatSize(done)} / ${ApkDownloader.formatSize(total)})"
                                                    } else {
                                                        statusText = "已下载 ${ApkDownloader.formatSize(done)}"
                                                    }
                                                }
                                                file
                                            }
                                        }
                                        downloading = false
                                        res.onSuccess { apk ->
                                            val err = ApkInstaller.verify(context, apk, info.md5, info.versionCode, TtsPack.ENGINE_PACKAGE)
                                            if (err != null) {
                                                onNotice("语音包校验未通过：$err")
                                                return@onSuccess
                                            }
                                            when (val ir = ApkInstaller.install(activity, apk)) {
                                                ApkInstaller.InstallResult.Launched -> {
                                                    onNotice("下载完成，正在拉起系统安装程序…")
                                                    onStateChanged()
                                                }
                                                ApkInstaller.InstallResult.NeedsPermission ->
                                                    onNotice("请在系统设置允许「安装未知应用」后继续")
                                                is ApkInstaller.InstallResult.Failed -> onNotice(ir.message)
                                            }
                                        }.onFailure { err ->
                                            onNotice("下载失败：${err.message}")
                                        }
                                    }
                                },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                                shape = RoundedCornerShape(24.dp),
                            ) {
                                Text(
                                    if (mode == TtsPack.SheetMode.UPDATE) {
                                        "更新到 v${info.versionName}"
                                    } else if (info.size > 0L) {
                                        "下载并安装 (${ApkDownloader.formatSize(info.size)})"
                                    } else {
                                        "下载并安装"
                                    },
                                )
                            }
                        }
                    }

                    TtsPack.SheetMode.INSTALLED -> {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            OutlinedButton(
                                onClick = { showUninstallConfirm = true },
                                modifier = Modifier.weight(1f),
                            ) { Text("卸载", color = p.wrong) }
                            Button(
                                onClick = {
                                    container.ttsManager.speakIgnoringToggle("WordDrill") { onNotice(it) }
                                },
                                modifier = Modifier.weight(1f),
                            ) { Text("试听") }
                        }
                    }

                    TtsPack.SheetMode.UNSUPPORTED -> Unit
                }
            }
        }
    }

    if (showUninstallConfirm) {
        AppConfirmSheet(
            title = "卸载离线语音包？",
            message = "卸载后单词朗读会退回系统语音，已下载的模型会一起删除。",
            confirmLabel = "确认卸载",
            destructive = true,
            onDismiss = { showUninstallConfirm = false },
            onConfirm = {
                showUninstallConfirm = false
                if (activity != null) {
                    when (TtsPack.uninstall(activity)) {
                        TtsPack.UninstallResult.LAUNCHED -> onDismiss()
                        TtsPack.UninstallResult.OPENED_SETTINGS -> {
                            onNotice("已打开应用信息页，请点「卸载」")
                            onDismiss()
                        }
                        TtsPack.UninstallResult.FAILED -> onNotice("未找到系统卸载界面")
                    }
                }
            },
        )
    }
}
