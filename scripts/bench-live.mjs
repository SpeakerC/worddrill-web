/**
 * 线上启动性能实测（真实网络）：冷启动 ×2（独立上下文）、二次启动 ×2、断网重载。
 * 用法：node scripts/bench-live.mjs [--url https://wordrill.zzlltt.xyz/]
 */
import { chromium } from '@playwright/test';

const urlArg = process.argv.indexOf('--url');
const URL = urlArg >= 0 ? process.argv[urlArg + 1] : 'https://wordrill.zzlltt.xyz/';
const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function snapshot(page) {
  return page.evaluate(() => {
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    return {
      fcp: fcp ? Math.round(fcp.startTime) : null,
      ttfb: nav ? Math.round(nav.responseStart) : null,
      navTransfer: nav ? Math.round(nav.transferSize) : 0,
      resTransfer: res.reduce((s, r) => s + (r.transferSize || 0), 0),
      resCount: res.length,
      dataEntries: res.filter((r) => r.name.includes('/data/')).length,
    };
  });
}

async function cold(i) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 180_000 });
  const bootMs = Date.now() - t0;
  let book2Ms = null;
  try {
    await page.locator('.practice-book-chip', { hasText: '大学英语四级' }).waitFor({ timeout: 180_000 });
    book2Ms = Date.now() - t0;
  } catch {
    /* ignore */
  }
  await page.waitForTimeout(1200);
  const m = await snapshot(page);
  console.log(
    `cold#${i}: boot=${bootMs}ms book2=${book2Ms}ms fcp=${m.fcp}ms ttfb=${m.ttfb}ms transfer=${((m.navTransfer + m.resTransfer) / 1024).toFixed(0)}KB resources=${m.resCount} dataEntries=${m.dataEntries} errors=${errors.length}`,
  );
  return { ctx, page, bootMs, book2Ms, ...m };
}

const out = {};
try {
  // 冷启动 1（后续复用它测 warm/offline）
  const c1 = await cold(1);
  out.cold1 = { bootMs: c1.bootMs, book2Ms: c1.book2Ms, fcp: c1.fcp, ttfb: c1.ttfb, transferKB: Math.round((c1.navTransfer + c1.resTransfer) / 1024) };
  for (let i = 1; i <= 2; i += 1) {
    const t0 = Date.now();
    await c1.page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await c1.page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 180_000 });
    const bootMs = Date.now() - t0;
    await c1.page.waitForTimeout(800);
    const m = await snapshot(c1.page);
    console.log(`warm#${i}: boot=${bootMs}ms fcp=${m.fcp}ms ttfb=${m.ttfb}ms transfer=${((m.navTransfer + m.resTransfer) / 1024).toFixed(0)}KB`);
    out[`warm${i}`] = { bootMs, fcp: m.fcp, ttfb: m.ttfb, transferKB: Math.round((m.navTransfer + m.resTransfer) / 1024) };
  }
  await c1.ctx.setOffline(true);
  {
    const t0 = Date.now();
    await c1.page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await c1.page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 180_000 });
    const bootMs = Date.now() - t0;
    console.log(`offline: boot=${bootMs}ms`);
    out.offline = { bootMs };
  }
  await c1.ctx.setOffline(false);
  await c1.ctx.close();
  // 冷启动 2（独立上下文）
  const c2 = await cold(2);
  out.cold2 = { bootMs: c2.bootMs, book2Ms: c2.book2Ms, fcp: c2.fcp, ttfb: c2.ttfb, transferKB: Math.round((c2.navTransfer + c2.resTransfer) / 1024) };
  await c2.ctx.close();
  console.log(`\nJSON: ${JSON.stringify({ url: URL, ...out })}`);
} catch (err) {
  console.error('LIVE BENCH FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
