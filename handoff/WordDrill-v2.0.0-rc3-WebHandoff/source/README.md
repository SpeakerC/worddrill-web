# WordDrill 2.0 (单词练习 2.0)

Jetpack Compose + Material 3 重构版（与 1.x 系列同包名、同签名、可覆盖安装并完整继承本地 SQLite 数据与偏好设置；桌面小组件已移除）。

- 包名：`com.worddrill.app` · 起始 `versionCode = 200`（`2.0.0-alpha.1`）
- 最低系统：Android 7.0 (API 24) · 目标 SDK：36
- 架构：Single-Activity (Navigation Compose) + MVVM (`StateFlow`) + Pure Kotlin Domain + SQLite Repositories + Kotlin Coroutines
- 更新清单隔离：2.0 默认指向 `v2/update.json`（Gitee raw + Cloudflare Pages），与 1.x 线上 `update.json` 完全隔离
- 许可：GPL-3.0
