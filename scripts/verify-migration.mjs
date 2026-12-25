/**
 * 模拟"旧版用户升级"场景（同一来源、同一浏览器）：
 * 1. 先在根路径运行旧版 web-3.0，让旧 Service Worker / 缓存 `worddrill-3.0.0` 落地，并写入旧 localStorage 标记；
 * 2. 同一端口切换为新版 dist/（等价于线上部署新版），刷新后必须进入新版而不是旧缓存；
 * 3. 离线刷新新版仍为 2026 新版（旧缓存不得"劫持"旧 index/style/manifest）；
 * 4. 从新版进入 /legacy/：旧版可打开、旧 SW scope=/legacy/、旧 localStorage 标记仍在（旧数据未丢）；
 * 5. 离线重开旧版成功；新开标签离线打开新版成功（新旧缓存互不删除）。
 * 用法：node scripts/verify-migration.mjs（需先 npm run build）
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { chromium } from '@playwright/test';

const DIST = join(process.cwd(), 'dist');
const OLD = join(process.cwd(), 'public', 'legacy');
const PORT = 4182;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon',
};

let currentRoot = OLD; // 先旧版，后切换为新版
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);
    const root = currentRoot;

    // 第一次切换后，新版从 dist 提供；旧版仍在 /legacy/（dist/legacy 内）
    if (currentRoot === DIST && (pathname === '/legacy' || pathname.startsWith('/legacy/'))) {
      const rel = pathname.replace(/^\/legacy\/?/, '') || 'index.html';
      let filePath = normalize(join(DIST, 'legacy', rel));
      try {
        const info = await stat(filePath);
        if (info.isDirectory()) filePath = join(filePath, 'index.html');
      } catch {
        filePath = join(DIST, 'legacy', 'index.html');
      }
      const data = await readFile(filePath);
      res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(data);
      return;
    }

    let rel = pathname.replace(/^\/+/, '') || 'index.html';
    let filePath = normalize(join(root, rel));
    if (!filePath.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const info = await stat(filePath);
      if (info.isDirectory()) filePath = join(filePath, 'index.html');
    } catch {
      // SPA/旧版根路径回退
      filePath = join(root, 'index.html');
    }
    const data = await readFile(filePath);
    res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});

await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${PORT}/`;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

let ok = true;
const steps = [];
try {
  /* 1. 旧版在根路径运行，旧 SW + 旧缓存落地，写入旧数据标记 */
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    localStorage.setItem('worddrill.legacyMarker', 'keep-me');
  });
  await page.waitForTimeout(4000);
  const oldInfo = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return { scope: reg.scope, caches: keys };
  });
  steps.push(`old root: scope=${oldInfo.scope} caches=${oldInfo.caches.join(',')}`);
  if (!oldInfo.scope.endsWith('/')) throw new Error(`old root SW scope wrong: ${oldInfo.scope}`);
  if (!oldInfo.caches.includes('worddrill-3.0.0')) throw new Error('old cache worddrill-3.0.0 missing');

  /* 2. 同一来源切换为新版（模拟部署），刷新后应进入新版 */
  currentRoot = DIST;
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 40_000 });
  await page.getByRole('heading', { name: '单词练习' }).waitFor({ timeout: 20_000 });
  await page.locator('.legacy-notice').waitFor({ timeout: 10_000 });
  const newH1 = await page.locator('h1').first().innerText();
  const chips = await page.locator('.practice-book-chip').allInnerTexts();
  if (newH1 !== '单词练习' || !chips.some((t) => t.includes('高中 3500 词 · 3846'))) {
    throw new Error(`upgrade did not land on new app: h1=${newH1} chips=${chips.join('|')}`);
  }
  await page.waitForTimeout(5000); // 等新 SW 安装/激活/预缓存
  const afterUpgrade = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return { scope: reg.scope, caches: keys };
  });
  steps.push(`after upgrade: scope=${afterUpgrade.scope} caches=${afterUpgrade.caches.join(',')}`);
  if (!afterUpgrade.scope.endsWith('/')) throw new Error(`new SW scope wrong: ${afterUpgrade.scope}`);
  if (!afterUpgrade.caches.includes('worddrill-3.0.0')) throw new Error('old cache was deleted on upgrade');
  if (!afterUpgrade.caches.some((k) => k.startsWith('worddrill-web-'))) throw new Error('new cache missing');

  /* 3. 断网刷新新版：必须是新版（旧缓存 worddrill-3.0.0 里也有 /index.html，不得被命中） */
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 40_000 });
  await page.locator('.legacy-notice').waitFor({ timeout: 15_000 });
  const offlineH1 = await page.locator('h1').first().innerText();
  const offlineChips = await page.locator('.practice-book-chip').allInnerTexts();
  if (offlineH1 !== '单词练习' || !offlineChips.some((t) => t.includes('高中 3500 词 · 3846'))) {
    throw new Error(`offline upgrade hijacked by old cache: h1=${offlineH1}`);
  }
  steps.push('offline root: new app (old cache not used)');
  await context.setOffline(false);

  /* 4. 进入 /legacy/：旧版可打开、旧 SW scope 正确、旧 localStorage 标记仍在 */
  await page.goto(`${base}legacy/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  const legacyState = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, marker: localStorage.getItem('worddrill.legacyMarker'), title: document.title };
  });
  steps.push(`legacy: scope=${legacyState.scope} marker=${legacyState.marker}`);
  if (!legacyState.scope.endsWith('/legacy/')) throw new Error(`legacy SW scope wrong: ${legacyState.scope}`);
  if (legacyState.marker !== 'keep-me') throw new Error('old localStorage data not visible under /legacy/');
  await page.waitForTimeout(4000);

  /* 5. 离线重开旧版 + 新开标签离线打开新版 */
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  steps.push('offline legacy: ok');
  const newPage = await context.newPage();
  await newPage.goto(base, { waitUntil: 'domcontentloaded' });
  await newPage.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 40_000 });
  await newPage.getByRole('heading', { name: '单词练习' }).waitFor({ timeout: 20_000 });
  await newPage.locator('.legacy-notice').waitFor({ timeout: 15_000 });
  steps.push('offline new app (new tab): ok');
  await newPage.close();
  await context.setOffline(false);

  await page.screenshot({ path: 'docs/screenshots/migration-legacy-marker.png' });
  if (errors.length > 0) {
    console.log('console errors:', errors.slice(0, 10));
    ok = false;
  }
  console.log(steps.join('\n'));
  console.log('Migration verification:', ok ? 'PASS' : 'FAIL');
} catch (err) {
  ok = false;
  console.error('Migration verification FAILED:', err.message);
  console.log('steps so far:\n' + steps.join('\n'));
  console.log('errors:', errors.slice(0, 10));
  try {
    await page.screenshot({ path: 'docs/screenshots/migration-failed.png' });
  } catch {
    /* ignore */
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(ok ? 0 : 1);
