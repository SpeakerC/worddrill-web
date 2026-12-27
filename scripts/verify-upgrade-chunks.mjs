/**
 * 发版升级时旧页面懒加载 chunk 的恢复校验（复现「旧 index + 新 SW」场景）。
 *
 * 背景：用户停留/恢复的旧页面仍执行旧 index；新部署移除了旧 hash chunk。
 * 若新 SW 在 activate 时立即清掉旧缓存，旧页面点击懒加载路由就会 404（ReviewPage / CSS）。
 * 修复：新 SW 保留最近 2 个旧版本缓存，且 `/assets/*` 未命中当前缓存时回退旧缓存；
 * 新页面另有 `vite:preloadError` 自动刷新兜底（由 E2E 覆盖）。
 *
 * 用法：
 *   npm run build                         # 当前（新）版本 → dist/
 *   WD_OLD_DIST=<上一版本 dist 目录> node scripts/verify-upgrade-chunks.mjs
 * 可选：WD_NEW_DIST（默认 dist）、WD_UPGRADE_PORT（默认 4188）。
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const NEW_DIST = resolve(process.env.WD_NEW_DIST ?? 'dist');
const OLD_DIST = process.env.WD_OLD_DIST ? resolve(process.env.WD_OLD_DIST) : '';
const PORT = Number(process.env.WD_UPGRADE_PORT ?? 4188);
if (!OLD_DIST || !existsSync(join(OLD_DIST, 'index.html'))) {
  console.error('缺少旧版本 dist：请设置 WD_OLD_DIST=<上一版本 dist 目录>');
  process.exit(2);
}
if (!existsSync(join(NEW_DIST, 'index.html'))) {
  console.error('缺少新版本 dist：请先 npm run build');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

let root = OLD_DIST;
const server = createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(root, rel));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const ext = extname(file);
    const noCache = /(?:^|\/)(?:sw\.js|index\.html|sw-assets\.json|manifest\.webmanifest)$/.test(rel);
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=600',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(500);
    res.end('error');
  }
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

const oldAssets = JSON.parse(readFileSync(join(OLD_DIST, 'sw-assets.json'), 'utf8')).files;
const oldReviewJs = oldAssets.find((f) => /\/ReviewPage-[^/]+\.js$/.test(f));
const oldReviewCss = oldAssets.find((f) => /\/ReviewPage-[^/]+\.css$/.test(f));
const oldMineJs = oldAssets.find((f) => /\/MinePage-[^/]+\.js$/.test(f));
const oldVersion = (readFileSync(join(OLD_DIST, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/) ?? [])[1];
const newVersion = (readFileSync(join(NEW_DIST, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/) ?? [])[1];
const newIndexScript = (readFileSync(join(NEW_DIST, 'index.html'), 'utf8').match(/assets\/(index-[^"]+\.js)/) ?? [])[1];
if (!oldReviewJs || !oldReviewCss || !oldMineJs || !oldVersion || !newVersion || !newIndexScript) {
  console.error('无法解析旧/新版本资源清单', { oldReviewJs, oldReviewCss, oldVersion, newVersion, newIndexScript });
  server.close();
  process.exit(2);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
const chunkStatuses = new Map();
page.on('response', (res) => {
  const url = res.url();
  if (url.includes('/assets/ReviewPage-') || url.includes('/assets/MinePage-')) {
    chunkStatuses.set(url.replace(`http://127.0.0.1:${PORT}`, ''), res.status());
  }
});

const waitReady = async () => {
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 60_000 });
};
const cacheInfo = () =>
  page.evaluate(async () => {
    const keys = await caches.keys();
    const out = {};
    for (const key of keys) {
      if (!key.startsWith('worddrill-web-')) continue;
      const cache = await caches.open(key);
      out[key] = (await cache.keys()).length;
    }
    return out;
  });
const waitCacheFiles = async (version, files, timeout = 90_000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const missing = await page.evaluate(
      async ({ version, files }) => {
        const cache = await caches.open(version);
        const miss = [];
        for (const f of files) {
          if (!(await cache.match(new URL(f, location.href).href, { ignoreVary: true }))) miss.push(f);
        }
        return miss;
      },
      { version, files },
    );
    if (missing.length === 0) return;
    await page.waitForTimeout(500);
  }
  throw new Error(`旧缓存未在限定时间内补齐：${version}`);
};

try {
  // 1) 旧版本上线：加载页面，等待旧 SW 激活、懒加载 chunk 全部预缓存
  console.log(`[1] old=${oldVersion} new=${newVersion}`);
  await page.goto(`http://127.0.0.1:${PORT}/#/practice`, { waitUntil: 'domcontentloaded' });
  await waitReady();
  await page.locator('.practice-book-chip', { hasText: '大学英语四级 · 4542' }).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 30_000 });
  await waitCacheFiles(oldVersion, oldAssets);
  const before = await cacheInfo();
  console.log(`[2] old cache ready: ${JSON.stringify(before)}`);

  // 2) 模拟新版本部署：服务根目录切到新 dist（旧 index/chunk 不再存在）
  root = NEW_DIST;
  console.log('[3] deploy new dist; reload old page under old SW...');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady();
  // 浏览器通常在导航时检查 sw.js 更新；这里显式触发一次，保证本地模拟稳定（与真实更新检查等价）。
  await page
    .evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    })
    .catch(() => {});
  // 等新 SW 安装/激活并接管（旧页面此时仍执行旧 index）。
  // 通过 WD_GET_VERSION 消息确认当前 controller 已是新版本（旧 SW 不响应，只有新 SW 会回复）。
  const controllerVersion = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const ctrl = navigator.serviceWorker.controller;
          if (!ctrl) return resolve(null);
          let settled = false;
          const done = (v) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            navigator.serviceWorker.removeEventListener('message', onMsg);
            resolve(v);
          };
          const onMsg = (e) => {
            if (e.data && e.data.type === 'WD_VERSION') done(e.data.version);
          };
          const timer = setTimeout(() => done(null), 1000);
          navigator.serviceWorker.addEventListener('message', onMsg);
          ctrl.postMessage({ type: 'WD_GET_VERSION' });
        }),
    );
  const waitControllerVersion = async (want, timeout = 90_000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if ((await controllerVersion()) === want) return;
      await page.waitForTimeout(400);
    }
    throw new Error(`新 SW 未在限定时间内接管（期望 ${want}）`);
  };
  await waitControllerVersion(newVersion);
  const afterUpgrade = await cacheInfo();
  console.log(`[4] after upgrade caches: ${JSON.stringify(afterUpgrade)}`);
  if (!afterUpgrade[oldVersion] || !afterUpgrade[newVersion]) {
    throw new Error('旧缓存未被保留，旧页面将无法取到旧 chunk');
  }

  // 3) 旧页面点击懒加载路由「复习」：旧 ReviewPage chunk 只能由新 SW 从旧缓存回退提供
  await page.locator('.side-rail__tabs').getByRole('button', { name: '复习' }).click();
  await page.locator('.review-page').waitFor({ timeout: 30_000 });
  await page.getByRole('heading', { name: '复习', exact: true }).waitFor({ timeout: 10_000 });
  const reviewJsPath = `/${oldReviewJs}`;
  const reviewCssPath = `/${oldReviewCss}`;
  console.log(`[5] old page lazy route loaded: reviewJs=${chunkStatuses.get(reviewJsPath)} reviewCss=${chunkStatuses.get(reviewCssPath)}`);
  if (chunkStatuses.get(reviewJsPath) !== 200 || chunkStatuses.get(reviewCssPath) !== 200) {
    throw new Error(`旧页面懒加载 chunk 未成功：${JSON.stringify([...chunkStatuses])}`);
  }
  // 再点一个旧页面懒加载路由（我的），确认旧缓存可继续服务
  await page.locator('.side-rail__tabs').getByRole('button', { name: '我的' }).click();
  await page.locator('.mine-page').waitFor({ timeout: 30_000 });
  const mineJsPath = `/${oldMineJs}`;
  console.log(`[6] old page Mine loaded: mineJs=${chunkStatuses.get(mineJsPath)}`);
  if (chunkStatuses.get(mineJsPath) !== 200) throw new Error('旧页面 MinePage chunk 未成功');
  if (pageErrors.length) throw new Error(`旧页面出现未捕获错误：${JSON.stringify(pageErrors)}`);

  // 4) 刷新后应切到新 index / 新 chunk（新 SW 提供新缓存）
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady();
  await page.locator('.mine-page').waitFor({ timeout: 60_000 });
  const currentScript = await page.evaluate(() => document.querySelector('script[type="module"]')?.getAttribute('src') ?? '');
  console.log(`[7] reloaded script=${currentScript}`);
  if (!currentScript.includes(newIndexScript)) throw new Error(`刷新后未加载新 index（${currentScript}）`);
  await page.locator('.side-rail__tabs').getByRole('button', { name: '复习' }).click();
  await page.locator('.review-page').waitFor({ timeout: 30_000 });
  await page.getByRole('heading', { name: '复习', exact: true }).waitFor({ timeout: 10_000 });
  if (pageErrors.length) throw new Error(`新页面出现未捕获错误：${JSON.stringify(pageErrors)}`);

  const finalCaches = await cacheInfo();
  console.log(`[8] final caches: ${JSON.stringify(finalCaches)}`);
  console.log('Upgrade chunk verification: PASS');
} catch (err) {
  console.error('Upgrade chunk verification: FAIL');
  console.error(err);
  process.exitCode = 1;
} finally {
  await ctx.close().catch(() => {});
  await browser.close().catch(() => {});
  server.close();
}
