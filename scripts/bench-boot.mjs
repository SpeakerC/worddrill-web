/**
 * 启动性能基准（本地 gzip 静态服务 + CDP 弱网模拟），用于对比优化前后：
 * - 首次访问（无 SW / 无缓存）：完成启动耗时、FCP、传输字节
 * - 二次访问（SW 已激活、弱网）：启动耗时、FCP、传输字节
 * - 断网重载：启动耗时
 * 用法：node scripts/bench-boot.mjs [--label baseline]
 * 前置：npm run build
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const DIST = join(process.cwd(), 'dist');
const PORT = 4185;
const LABEL = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'run';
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
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt', '.md']);
const gzipCache = new Map();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);
    if (!pathname.startsWith('/worddrill/')) {
      res.writeHead(404);
      res.end('not under /worddrill/');
      return;
    }
    pathname = pathname.slice('/worddrill/'.length) || 'index.html';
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
    let data = await readFile(filePath);
    const ext = extname(filePath);
    const headers = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=600',
      vary: 'Accept-Encoding',
    };
    if (COMPRESSIBLE.has(ext) && String(req.headers['accept-encoding'] ?? '').includes('gzip')) {
      let gz = gzipCache.get(filePath);
      if (!gz) {
        gz = gzipSync(data, { level: 9 });
        gzipCache.set(filePath, gz);
      }
      data = gz;
      headers['content-encoding'] = 'gzip';
    }
    headers['content-length'] = String(data.length);
    res.writeHead(200, headers);
    res.end(data);
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${PORT}/worddrill/`;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable');
// 弱网：200ms RTT，下载 50KB/s，上传 20KB/s
await cdp.send('Network.emulateNetworkConditions', {
  offline: false,
  latency: 200,
  downloadThroughput: 50 * 1024,
  uploadThroughput: 20 * 1024,
  connectionType: 'cellular3g',
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

async function metrics() {
  return page.evaluate(() => {
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const fp = paints.find((p) => p.name === 'first-paint');
    const res = performance.getEntriesByType('resource');
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      fp: fp ? Math.round(fp.startTime) : null,
      fcp: fcp ? Math.round(fcp.startTime) : null,
      navTransfer: nav ? Math.round(nav.transferSize) : 0,
      resTransfer: res.reduce((s, r) => s + (r.transferSize || 0), 0),
      resCount: res.length,
      dataEntries: res.filter((r) => r.name.includes('/data/')).length,
    };
  });
}

const out = {};
async function run(label, action, { waitOfflineReady = false } = {}) {
  const t0 = Date.now();
  await action();
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 120_000 });
  const bootMs = Date.now() - t0;
  let fullMs = null;
  try {
    await page.locator('.practice-book-chip', { hasText: '大学英语四级' }).waitFor({ timeout: 120_000 });
    fullMs = Date.now() - t0;
  } catch {
    /* ignore */
  }
  if (waitOfflineReady) {
    // 等页面自己的数据被 SW 缓存（给二次/离线测试用）
    await page
      .waitForFunction(
        async () => {
          if (!('caches' in window)) return false;
          const keys = await caches.keys();
          for (const k of keys) {
            if (!k.startsWith('worddrill-web-')) continue;
            const c = await caches.open(k);
            const reqs = await c.keys();
            const urls = reqs.map((r) => r.url);
            if (urls.some((u) => u.endsWith('/data/words3500.json')) && urls.some((u) => u.endsWith('/data/words_cet4.json'))) {
              return true;
            }
          }
          return false;
        },
        undefined,
        { timeout: 60_000 },
      )
      .catch(() => {});
  }
  await page.waitForTimeout(500);
  const m = await metrics();
  out[label] = { bootMs, fullMs, ...m };
  console.log(`${label}: boot=${bootMs}ms full(2 books)=${fullMs}ms fcp=${m.fcp}ms fp=${m.fp}ms transfer=${((m.navTransfer + m.resTransfer) / 1024).toFixed(0)}KB resources=${m.resCount}`);
}

try {
  await run('cold', async () => {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  }, { waitOfflineReady: true });
  await run('warm', async () => {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 120_000 });
  });
  await context.setOffline(true);
  await run('offline', async () => {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 120_000 });
  }, { waitOfflineReady: false });
  await context.setOffline(false);
  console.log(`\n[${LABEL}] errors:`, errors.slice(0, 5));
  console.log(`JSON: ${JSON.stringify({ label: LABEL, ...out })}`);
} catch (err) {
  console.error('BENCH FAILED:', err.message);
  console.log('errors:', errors.slice(0, 8));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
