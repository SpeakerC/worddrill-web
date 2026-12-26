# 启动性能优化记录（线上访问加速）

> 背景：线上 `https://wordrill.zzlltt.xyz/` 首次访问实测 14–30 秒、偶发卡顿（GitHub Pages 自定义域名在部分网络下 TTFB 4–5s、JS 172KB 下载 16s、词表 1.7MB 串行在 JS 之后）。
> 目标：在不牺牲功能/离线完整性的前提下，从代码层降低首访关键路径字节与串行等待，并让二次访问不再受网络抖动影响。

## 1. 诊断（优化前）

实测（真实线上，Edge，2026-12-26；本地 gzip 静态服务 + CDP 200ms RTT / 50KB/s 复现）：

| 指标 | 优化前（线上实测） | 优化前（本地弱网基准） |
| --- | ---: | ---: |
| 冷启动完成（启动页消失） | **30.2s**（另一次 24s） | 21.0s |
| FCP（首次内容绘制） | 5.17s | 5.17s |
| 首访传输（页面资源，gzip 后） | 983KB | 981KB |
| 二次启动（SW 已激活） | 1.2–1.4s（网络差时可能更久） | 1.03s |
| 断网启动 | — | 0.98s |

根因（按影响排序）：

1. **词表下载被 JS 串行阻塞**：数据 URL 写在 JS 里，必须等 550KB JS 下载并执行后（线上约 21s）才开始请求 1.7MB 词表（6–8s），再解析 + seed → 总启动 30s。
2. **首访实际要下两份大词表**：默认只学高中 3500，但启动就加载 `words3500`(776KB)+`words_cet4`(923KB)，四级词表 923KB 对首屏完全非必需。
3. **SW 安装重复下载**：安装阶段用 `cache: 'reload'` 重新拉取 index 引用的 JS/CSS/字体 + 全部词表，绕过 HTTP 缓存，与页面自身请求竞争带宽（弱网下可多下 ~1MB）。
4. **首屏无静态内容**：`#root` 为空，启动页由 JS 渲染；JS 未到前一直白屏（FCP=5.17s）。
5. **JS/CSS 单包过大**：首屏加载全部 550KB JS（含我的/报告/导入/会话等）与 134KB CSS（含各页面样式）。
6. **导航网络优先**：SW 对导航请求 `fetch` 优先，GitHub Pages 慢/抖动时二次打开也会被拖慢（实测偶发 >60s 超时）。
7. **二次启动仍读 1.8MB 词表**：即使 IndexedDB 已 seed，每次启动仍 `loadAssets()` 拉取/解析全部词表与题库、文档（SW 缓存命中也要读 1.8MB + JSON.parse）。

## 2. 已实施的代码层优化

| # | 优化 | 实现位置 | 效果 |
| ---: | --- | --- | --- |
| 1 | **词表预加载 + 首屏静态启动页 + 非阻塞 CSS** | `index.html`、`vite.config.ts` | 首访未 seed 时在 HTML 解析阶段即 `<link rel=preload as=fetch>` 预取高中 3500；`#root` 内联静态启动页与关键样式，CSS 改为 `preload as=style onload`；FCP 5.17s → **0.6s** |
| 2 | **首访只等高中 3500，四级词表后台加载** | `src/data/assets.ts`（`loadBookWords`）、`src/data/store.ts`（`deferBook2`） | 首屏关键数据 1.7MB → **776KB**；应用就绪后后台拉取 `words_cet4` 并写入 IDB/state，词库 chip 随后出现；失败下次启动重试 |
| 3 | **按需加载**：二次启动不读词表 JSON；词组/僻义/文档按需 | `assets.ts` 粒度 loader、`store.ts` `doInit` 重排 | 已 seed 后启动只取 1KB `word_renames.json`；帮助/隐私/关于与词组/僻义题库仅在使用时拉取（SW 安装时预缓存小数据，离线仍可用） |
| 4 | **路由懒加载 + 会话页预取** | `src/App.tsx` | 首屏只同步练习页；会话/复习/词库/我的/报告/导入等拆 chunk；就绪后预取会话页；主 JS 550KB→**398KB**（gzip 172→129KB），首屏 CSS 134KB→**64KB**（gzip 25→15KB） |
| 5 | **SW 导航改为 stale-while-revalidate** | `public/sw.js` `handleNavigation` | 已缓存 index 时立即返回（不再等网络），后台校验并更新（新部署先缓存新资源再替换 index，避免新旧不一致）；二次/弱网启动不再被网络拖死 |
| 6 | **SW 安装不重复下载 + 懒加载 chunk 延后预取** | `public/sw.js` | 安装只缓存 index 与首屏资源（命中 HTTP 缓存），大词表由页面拉取后经 `WD_CACHE_URLS` 消息写入 SW 缓存（命中 HTTP 缓存，不重复下载）；`sw-assets.json` 清单的懒加载 chunk 由页面就绪后 `WD_PREFETCH_CHUNKS` 后台补齐；小数据（词组/僻义/文档/映射，约 40KB gzip）随安装预缓存 |
| 7 | **资源请求重试 + 升级竞态修复** | `assets.ts` `fetchText`、`cacheUrlInServiceWorker` | 弱网/旧 SW 被替换导致在途请求中断时 3 次短退避重试；监听 `controllerchange` 把已加载数据重新交给新 SW，修复旧版用户升级后离线缺数据 |
| 8 | **SW 缓存命名空间隔离**（上一轮） | `public/sw.js` | 所有 `caches.match` 限定 `cacheName: VERSION`，避免旧版 `worddrill-3.0.0` 缓存劫持新站；清理只清 `worddrill-web-*` |
| 9 | **测试与验证工具** | `scripts/bench-boot.mjs`、`verify-gh-pages.mjs`、`verify-migration.mjs` | 可复现弱网基准；子路径/旧版/升级迁移/离线校验覆盖新缓存策略 |

> 未做（评估后放弃或成本过高）：把词表拆成"核心字段 + 例句/搭配"二次加载（`ex` 占 3500 词表约 153KB gzip；拆分需两阶段 seed/合并，且会让首次练习缺例句）；自定义压缩二进制格式（收益有限、风险高）；切换 CDN/托管（非代码层，见 §5 建议）。

## 3. 基准对比（本地 gzip 静态服务 + CDP 200ms RTT / 50KB/s）

命令：`npm run build && npm run bench`（`scripts/bench-boot.mjs`，模拟 3G 弱网；冷启动为全新浏览器上下文，二次/断网为同上下文）。
线上实测：`npm run bench:live`（`scripts/bench-live.mjs`，访问当前线上地址，冷启动 ×2 + 二次 ×2 + 断网）。

| 场景 | 优化前 | 优化后 | 变化 |
| --- | ---: | ---: | ---: |
| 冷启动完成（应用可用） | 21.0s | **11.1s** | **-47%** |
| 冷启动 FCP | 5.17s | **0.60s** | **-88%** |
| 冷启动页面传输 | 981KB | **502KB** | **-49%** |
| 二次启动（SW） | 1.03s | **0.96s** | -7% |
| 二次启动 FCP | 0.72s | **0.46s** | -36% |
| 二次启动传输 | 2KB | **0KB** | 不再等网络 |
| 断网启动 | 0.98s | **0.93s** | -5% |

说明：
- 冷启动传输 502KB = 主 JS 129KB + 首屏 CSS 15KB + 字体 24KB + 高中 3500 词表 330KB + 少量映射/图标（gzip 后）；四级词表（387KB）与懒加载 chunk 在应用就绪后后台加载，不阻塞首屏。
- 本地 CDP 节流不作用于 Service Worker 发起的请求，因此基准里后台四级词表几乎立即完成（`full(2 books)`≈`boot`）；真实网络下四级词表会多花几秒，但此时应用已可开始练习。
- 二次启动仍 ~0.9s 主要花在：SW 启动、JS 解析执行、从 IndexedDB 读取 8,389 行、React 首屏渲染。

## 4. 线上验证（优化后，2026-12-26 晚）

> 部署提交 `9c0a308`（Actions run [`51948732180`](https://github.com/SpeakerC/worddrill-web/actions/runs/51948732180) success），随后 `f503862`（run [`51950367443`](https://github.com/SpeakerC/worddrill-web/actions/runs/51950367443) success）补了请求超时/后台重试与文档。以下为真实网络下 Edge 实测（`scripts/bench-live.mjs`，全新浏览器上下文；国内访问 GitHub Pages 自定义域名，网络波动极大）。

| 场景 | 优化前（同日早间） | 优化后（晚间两轮实测，网络更差） |
| --- | ---: | ---: |
| 网络条件（TTFB） | 4.8s | 2.7–7.2s；一台机器上第二轮冷启动**网络层 180s 超时**（同一时段直连数据文件 90s 仅下 13KB，jsDelivr 也要 45s——外部链路极差） |
| 冷启动完成（应用可用） | 30.2s / 24.0s | 36.1s / 34.5s / 37.7s（受 TTFB/吞吐拖累，与代码优化前同一量级但传输量减半） |
| 冷启动 FCP | 5.17s | 2.74s / 4.90s / 7.80s（≈ TTFB + 1.5–2s） |
| 冷启动页面传输 | 983KB | 503KB / 529KB / 917KB（含后台四级词表） |
| 四级词库出现时间 | 首屏前（一起等） | 后台加载：本地弱网 11.2s；线上网络好时 ~11s、差时 47.7s（不影响先练高中 3500） |
| 二次启动（SW） | 1.2–1.4s（偶发卡死 >60s） | **0.43s / 0.46s / 0.93s / 1.24s**（FCP 0.10–0.42s，传输 0KB，TTFB 6–7ms） |
| 断网启动 | 0.98s | **0.40s / 1.01s** |
| 旧版 `/legacy/` | 正常 | 正常（未改动） |

**如何解读**：

- 线上晚间的网络比早间差得多（TTFB 2.7–7.2s、有效吞吐约 10–20KB/s，甚至 180s 超时），所以冷启动绝对时间仍 ~35s；这是 GitHub Pages 链路问题，不是代码回退。本地受控基准（相同 200ms RTT/50KB/s）显示代码优化把冷启动 21.0s→11.0s、FCP 5.17s→0.56s、传输 981→502KB。
- **二次/离线启动从 1.2–1.4s（且可能被网络拖死）降到 0.4–1.2s、零网络请求**，FCP 0.10–0.42s——这是用户日常打开 App 的主要路径，收益确定且不受网络波动影响。
- 首次冷启动在如此差的链路上仍受约 500KB 关键资源限制；若需 1–3s 级冷启动，请按 §5 加 Cloudflare 代理或迁移 CDN 托管。
- 晚间实测首次发现后台四级词表在极差网络下可能长时间不出现；已追加：单请求 40s 超时 + 后台 3 轮重试 + `online` 事件重试；最终部署实测四级词库在 47.7s 时出现（网络极差时），首屏高中 3500 不受影响；若仍失败会在下次启动继续 seed。

## 5. 仍受限于网络：建议（非代码层）

即使完成上述优化，GitHub Pages 自定义域名在部分国内网络下仍有 **TTFB 4–5s、单文件 10KB/s 级** 的波动，这是托管/CDN 问题，代码无法消除。若想进一步到 1–3 秒，建议按性价比选择：

1. **Cloudflare 代理**（最省事）：把 `wordrill.zzlltt.xyz` 的 DNS 托管到 Cloudflare，开启橙色云代理（CNAME → `speakerc.github.io`）。Cloudflare 会自动 Brotli 压缩、就近边缘缓存静态资源，并隐藏 GitHub Pages 源站延迟；无需改代码，`/legacy/` 与 SW 均照常工作（需确保不缓存 `sw.js` 或保留其更新检查）。
2. **迁移静态托管**：Cloudflare Pages / Vercel / Netlify 直接连接本仓库，构建命令 `npm run build`、输出 `dist`；全球边缘节点，通常国内访问显著快于 GitHub Pages。仍可用同一自定义域名，旧版 `/legacy/` 与数据来源不变。
3. **自建/国内 CDN**：把 `dist/` 放对象存储 + CDN（需备案与 HTTPS 配置），性能最佳但成本/流程更高。
4. **词表放 jsDelivr 等公共 CDN**：可把 `data/*.json` 改为 CDN URL（CORS 已支持），但需处理离线缓存与版本一致性，收益不如整体迁 CDN，暂不建议单独做。

## 6. 复现

```bash
cd worddrill-web-rebuild
npm ci
npm run build
npm run bench              # 本地弱网基准（脚本自带 gzip 静态服务 4185）
npm run verify:gh-pages    # 子路径 + 旧版 + 新旧 SW 隔离 + 离线
npm run verify:migration   # 旧版用户升级迁移
npm run test:e2e           # 26 条真实浏览器 E2E
```

## 7. v2.0.0-rc5 复测（2026-12-27）

同步 Android rc5 词库、审计修复与新功能后，在相同弱网条件（200ms RTT / 50KB/s，本地 gzip 静态服务，Edge）重新执行 `npm run bench`：

| 场景 | rc3 优化后 | **rc5 复测** | 说明 |
| --- | ---: | ---: | --- |
| 冷启动完成 | 11.1s | **11.37s** | 基本持平（+0.27s）：新增 A–Z 字母条、精选编辑、安全 Markdown、v3 备份与迁移等代码，主 JS 429KB（gzip 140KB，+11KB） |
| 冷启动 FCP | 0.60s | **0.40s** | 启动页与内联关键 CSS 策略不变，波动范围内更优 |
| 冷启动页面传输 | 502KB | **510KB** | +8KB（新功能 JS；词库因勘误略减） |
| 二次启动 | 0.96s | **1.00s** | 持平 |
| 断网启动 | 0.93s | **0.94s** | 持平 |

结论：rc5 同步未造成启动性能回退；关键路径仍为 11s 级（弱网）/ 1s 内（二次与离线）。新增数据 SWR 只影响 `/data/*` 更新，不增加首访关键路径等待（词表仍由页面加载并经 `WD_CACHE_URLS` 写入缓存）。
