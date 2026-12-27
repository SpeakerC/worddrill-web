/**
 * 验证 dist/ 部署到 GitHub Pages 项目子路径（如 https://user.github.io/repo/）时可正常工作：
 * - 以 `/worddrill/` 子路径托管 dist；
 * - 检查资源、数据、manifest、SW 作用域、Hash 路由与离线刷新；
 * - 输出截图 docs/screenshots/gh-pages-subpath.png。
 * 用法：node scripts/verify-gh-pages.mjs
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { chromium } from '@playwright/test';

const DIST = join(process.cwd(), 'dist');
const PREFIX = '/worddrill/';
const PORT = 4180;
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

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);
    if (!pathname.startsWith(PREFIX)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not under prefix');
      return;
    }
    pathname = pathname.slice(PREFIX.length) || 'index.html';
    let filePath = normalize(join(DIST, pathname));
    if (!filePath.startsWith(DIST)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const info = await stat(filePath);
      if (info.isDirectory()) filePath = join(filePath, 'index.html');
    } catch {
      filePath = join(DIST, 'index.html');
    }
    const data = await readFile(filePath);
    res.writeHead(200, {
      'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(data);
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});

await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${PORT}${PREFIX}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

let ok = true;
/** 轮询等待新版 SW 缓存就绪（首屏 + 懒加载 chunk + 页面交给 SW 的词表/映射数据）。 */
async function waitForNewCacheReady(targetPage) {
  const deadline = Date.now() + 45_000;
  let last = null;
  while (Date.now() < deadline) {
    last = await targetPage.evaluate(async () => {
      const keys = await caches.keys();
      const key = keys.find((k) => k.startsWith('worddrill-web-'));
      if (!key) return { ok: false, count: 0 };
      const cache = await caches.open(key);
      const urls = (await cache.keys()).map((r) => r.url);
      const has = (suffix) => urls.some((u) => u.endsWith(suffix));
      return {
        ok:
          has('/index.html') &&
          has('/data/words3500.json') &&
          has('/data/words_cet4.json') &&
          has('/data/word_renames.json') &&
          urls.some((u) => /\/assets\/SessionPage-.*\.js$/.test(u)) &&
          urls.some((u) => /\/assets\/MinePage-.*\.js$/.test(u)),
        count: urls.length,
      };
    });
    if (last.ok) return last;
    await targetPage.waitForTimeout(300);
  }
  throw new Error(`SW cache not ready: ${JSON.stringify(last)}`);
}

try {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.getByRole('heading', { name: '单词练习' }).waitFor({ timeout: 15_000 });
  const url = page.url();
  console.log('loaded:', url);
  if (!url.startsWith(base)) throw new Error(`redirected away from subpath: ${url}`);
  const bookText = await page.locator('.practice-book-chip').first().innerText();
  console.log('book chip:', bookText);
  if (!bookText.includes('高中 3500 词 · 3846')) throw new Error('builtin word data failed to load under subpath');

  // SW scope 应在 /worddrill/ 下
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, active: !!reg.active };
  });
  console.log('sw:', sw);
  if (!sw.scope.endsWith('/worddrill/')) throw new Error(`SW scope wrong: ${sw.scope}`);

  // 子路径下 Hash 路由可切换
  await page.goto(`${base}#/library`, { waitUntil: 'domcontentloaded' });
  await page.locator('.library-page').waitFor({ timeout: 15_000 });
  await page.getByRole('searchbox', { name: '搜索单词或释义' }).fill('abandon');
  await page.locator('.lib-word').first().waitFor({ timeout: 10_000 });
  console.log('library search under subpath: ok');

  // 新版首页的旧版入口（相对链接必须解析到 /worddrill/legacy/）
  await page.goto(`${base}#/practice`, { waitUntil: 'domcontentloaded' });
  await page.locator('.legacy-notice').waitFor({ timeout: 10_000 });
  const legacyHref = await page.locator('.legacy-notice__link').evaluate((el) => el.href);
  console.log('legacy link:', legacyHref);
  if (legacyHref !== `${base}legacy/`) throw new Error(`legacy link wrong: ${legacyHref}`);
  // 等路由页入场动画结束（page-in 从 opacity 0 开始），避免截到空白页面。
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector('.page');
        return Boolean(el) && Number(getComputedStyle(el).opacity) >= 1;
      },
      null,
      { timeout: 5_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'docs/screenshots/gh-pages-subpath.png' });

  // 等待新版 SW 预缓存完成
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // 等首屏资源 + 懒加载 chunk + 页面交给 SW 的词表数据全部进入缓存，再验证离线
  const cacheInfo = await waitForNewCacheReady(page);
  console.log('new cache ready:', cacheInfo.count, 'entries');

  // 旧版 web-3.0 必须能在子路径 /legacy/ 下正常打开（同源 → 旧数据仍在）
  await page.goto(`${base}legacy/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#app').waitFor({ timeout: 15_000 });
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  const oldTitle = await page.title();
  if (oldTitle !== '单词练习') throw new Error(`legacy title wrong: ${oldTitle}`);
  const legacySw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, active: !!reg.active };
  });
  console.log('legacy sw:', legacySw);
  if (!legacySw.scope.endsWith('/worddrill/legacy/')) {
    throw new Error(`legacy SW scope wrong: ${legacySw.scope}`);
  }
  await page.waitForTimeout(3500);
  await page.screenshot({ path: 'docs/screenshots/legacy-web-3.0.png' });

  // 断网：旧版可重开
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  console.log('offline legacy reload under subpath: ok');

  // 断网：新开标签打开新版仍可启动，且新站 INDEX_URL 未被 /legacy/ 响应污染
  // （同一标签从旧版 SW 作用域跳回根路径需联网，属浏览器 SW 作用域语义；新标签/新 PWA 窗口会命中新版 SW）
  const rootPage = await context.newPage();
  await rootPage.goto(`${base}#/practice`, { waitUntil: 'domcontentloaded' });
  await rootPage.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 30_000 });
  await rootPage.getByRole('heading', { name: '单词练习' }).waitFor({ timeout: 15_000 });
  const bookChip = await rootPage.locator('.practice-book-chip').first().innerText();
  if (!bookChip.includes('高中 3500 词 · 3846')) throw new Error('root app corrupted after legacy visit');
  console.log('offline new-app reload under subpath: ok');
  await context.setOffline(false);
  await rootPage.close();
  await page.goto(`${base}#/practice`, { waitUntil: 'domcontentloaded' });

  // 回到新版并确认旧版入口仍在
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.locator('.legacy-notice').waitFor({ timeout: 10_000 });

  if (errors.length > 0) {
    console.log('console errors:', errors.slice(0, 10));
    ok = false;
  }
  console.log('GH Pages subpath verification:', ok ? 'PASS' : 'FAIL');
} catch (err) {
  ok = false;
  console.error('GH Pages subpath verification FAILED:', err.message);
  console.log('errors:', errors.slice(0, 10));
  try {
    await page.screenshot({ path: 'docs/screenshots/gh-pages-subpath-failed.png' });
  } catch {
    /* ignore */
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(ok ? 0 : 1);
