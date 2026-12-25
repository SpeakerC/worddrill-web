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

  // 等待缓存填充后断网刷新
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(3500);
  await context.setOffline(true);
  await page.goto(`${base}#/practice`, { waitUntil: 'domcontentloaded' });
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.getByRole('heading', { name: '单词练习' }).waitFor({ timeout: 15_000 });
  console.log('offline reload under subpath: ok');
  await context.setOffline(false);

  await page.screenshot({ path: 'docs/screenshots/gh-pages-subpath.png' });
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
