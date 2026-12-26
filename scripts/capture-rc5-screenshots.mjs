/**
 * rc5 新功能 / 审计修复补充截图（A–Z 字母序、编辑精选、隐私/许可 Markdown 渲染）。
 * 用法：npm run preview（4178）后执行 node scripts/capture-rc5-screenshots.mjs
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.WD_BASE ?? 'http://127.0.0.1:4178';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function waitReady(page) {
  await page.locator('.boot-splash').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
}

async function openRange(page) {
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-count-chip--range').click();
  await page.locator('.practice-order__chips').getByRole('button', { name: '字母 A→Z' }).click();
  await page.locator('.practice-letter__chip').filter({ hasText: /^A$/ }).click();
  await page.locator('.practice-range__card').scrollIntoViewIfNeeded();
}

/* ------------------------------- Desktop ------------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await openRange(page);
  await shot(page, 'desktop-33-range-order-az');

  await page.getByRole('button', { name: '编辑精选' }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'desktop-34-featured-editor');
  await page.keyboard.press('Escape');

  await page.goto(`${BASE}/#/mine`);
  await waitReady(page);
  await page.getByRole('button', { name: /隐私政策/ }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'desktop-35-privacy-markdown');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /开放源代码许可/ }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'desktop-36-license-markdown');
  await page.keyboard.press('Escape');

  console.log('desktop errors:', errors);
  await ctx.close();
}

/* ------------------------------- Mobile -------------------------------- */
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await openRange(page);
  await shot(page, 'mobile-17-range-order-az');

  await page.goto(`${BASE}/#/mine`);
  await waitReady(page);
  await page.getByRole('button', { name: /隐私政策/ }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'mobile-18-privacy-markdown');

  console.log('mobile errors:', errors);
  await ctx.close();
}

await browser.close();
console.log('done');

