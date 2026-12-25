/**
 * 生成验收截图（桌面 1440×1000 / 移动 390×844；浅色、深色与 5 套配色）。
 * 用法：node scripts/capture-screenshots.mjs
 * 前置：npm run build && npm run preview（127.0.0.1:4178）已启动。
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

async function openPalette(page, label) {
  await page.goto(`${BASE}/#/mine`);
  await waitReady(page);
  await page.getByRole('button', { name: /配色方案/ }).click();
  await page.getByRole('dialog').locator('.sheet-option', { hasText: label }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
}

async function openTheme(page, label) {
  await page.goto(`${BASE}/#/mine`);
  await waitReady(page);
  await page.getByRole('button', { name: /深浅外观/ }).click();
  await page.getByRole('dialog').locator('.sheet-option', { hasText: label }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
}

/* ------------------------------- Desktop ------------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await shot(page, 'desktop-01-practice-light');

  // 词库：星标 + 笔记 + 详情
  await page.goto(`${BASE}/#/library`);
  await waitReady(page);
  await shot(page, 'desktop-03-library');
  await page.getByRole('searchbox', { name: '搜索单词或释义' }).fill('abandon');
  await page.waitForTimeout(400);
  await page.locator('.lib-word__main').click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: '星标' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /添加助记笔记/ }).click();
  const noteDialog = page.getByRole('dialog').filter({ hasText: '助记笔记' });
  await noteDialog.locator('textarea').fill('a-不 + bandon-控制 → 放弃；谐音「阿班等」');
  await noteDialog.getByRole('button', { name: '保存笔记' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'desktop-04-library-detail');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // 练习一轮（10 题，制造错题与结算）
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-count-chip', { hasText: '10词' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.quiz-option').first().waitFor({ timeout: 15_000 });
  await shot(page, 'desktop-05-session-quiz');
  await page.locator('.quiz-option').first().click();
  await page.waitForTimeout(700);
  await shot(page, 'desktop-06-session-feedback');
  await page.locator('.session-btn-next').click();
  await page.waitForTimeout(400);
  // 用「我不会」制造错题
  await page.locator('.session-btn-dontknow').click();
  await page.waitForTimeout(500);
  await page.locator('.session-btn-next').click();
  await page.waitForTimeout(400);
  // 其余题快速作答直到结算
  for (let i = 0; i < 60; i += 1) {
    if (await page.locator('.result-view').isVisible().catch(() => false)) break;
    const opt = page.locator('.quiz-option').first();
    if (await opt.isVisible().catch(() => false)) {
      await opt.click();
      await page.waitForTimeout(90);
    }
    const next = page.locator('.session-btn-next');
    if (await next.isVisible().catch(() => false)) {
      await next.click();
      await page.waitForTimeout(90);
    } else {
      await page.waitForTimeout(140);
    }
  }
  await page.locator('.result-view').waitFor({ timeout: 15_000 });
  await shot(page, 'desktop-07-result');
  await page.getByRole('button', { name: '完成' }).click();
  await page.waitForTimeout(600);

  // 闪卡
  await page.locator('.practice-mode-card', { hasText: '闪卡快刷' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.flashcard-card').waitFor({ timeout: 15_000 });
  await shot(page, 'desktop-08-flashcard-front');
  await page.locator('.flashcard-card').click({ position: { x: 40, y: 240 } });
  await page.waitForTimeout(800);
  await shot(page, 'desktop-09-flashcard-back');
  await page.locator('.fc-btn--keep').click();
  await page.waitForTimeout(700);
  await page.locator('button[aria-label^="撤销上一张"]').click();
  await page.waitForTimeout(700);

  // 其余页面
  for (const [name, route] of [
    ['desktop-02-review', '/#/review'],
    ['desktop-10-mine', '/#/mine'],
    ['desktop-11-report', '/#/report'],
    ['desktop-12-achievements', '/#/achievements'],
    ['desktop-13-vocab-test', '/#/vocab-test'],
    ['desktop-14-import', '/#/import'],
    ['desktop-15-mistakes', '/#/mistakes'],
    ['desktop-16-learned', '/#/learned'],
    ['desktop-17-starred', '/#/starred'],
    ['desktop-18-blocked', '/#/blocked'],
  ]) {
    await page.goto(`${BASE}${route}`);
    await waitReady(page);
    await shot(page, name);
  }

  // 深色（默认墨蓝澄雾）
  await openTheme(page, '深色');
  for (const [name, route] of [
    ['desktop-20-practice-dark', '/#/practice'],
    ['desktop-21-library-dark', '/#/library'],
    ['desktop-22-mine-dark', '/#/mine'],
    ['desktop-23-review-dark', '/#/review'],
  ]) {
    await page.goto(`${BASE}${route}`);
    await waitReady(page);
    await shot(page, name);
  }
  // 深色闪卡
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-mode-card', { hasText: '闪卡快刷' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.flashcard-card').waitFor({ timeout: 15_000 });
  await page.locator('.flashcard-card').click({ position: { x: 40, y: 240 } });
  await page.waitForTimeout(800);
  await shot(page, 'desktop-24-flashcard-dark');
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-mode-card', { hasText: '英译汉' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.quiz-option').first().waitFor({ timeout: 15_000 });
  await shot(page, 'desktop-25-session-dark');
  await page.locator('.quiz-option').first().click();
  await page.waitForTimeout(700);
  await shot(page, 'desktop-26-session-feedback-dark');

  // 5 套配色（浅色）
  await openTheme(page, '浅色');
  const palettes = [
    ['AZURE_SKY', '晴空钴蓝'],
    ['FOREST_JADE', '松烟翠青'],
    ['CORAL_SUNSET', '珊瑚暮橘'],
    ['VIOLET_AURORA', '极光靛紫'],
  ];
  for (const [key, label] of palettes) {
    await openPalette(page, label);
    await page.goto(`${BASE}/#/practice`);
    await waitReady(page);
    await shot(page, `palette-${key}-practice`);
    await page.goto(`${BASE}/#/mine`);
    await waitReady(page);
    await shot(page, `palette-${key}-mine`);
  }
  // 恢复默认
  await openPalette(page, '墨蓝澄雾');

  // 报告页分享图弹层
  await page.goto(`${BASE}/#/report`);
  await waitReady(page);
  await page.getByRole('button', { name: /分享打卡图/ }).click();
  await page.getByRole('dialog').locator('img').waitFor({ timeout: 15_000 });
  await shot(page, 'desktop-27-report-share');
  await page.keyboard.press('Escape');

  // 导入页解析预览（不保存）
  await page.goto(`${BASE}/#/import`);
  await waitReady(page);
  await page.locator('.page textarea').first().fill(
    '| 英文 | 词性 | 汉语 |\n| --- | --- | --- |\n| serendipity | n. | 意外发现珍奇事物的运气 |\n| resilient | adj. | 有弹性的；能恢复的 |\n| meticulous | adj. | 一丝不苟的 |\n',
  );
  await page.waitForTimeout(500);
  await shot(page, 'desktop-19-import-preview');

  // 旧版 web-3.0 入口（同源 /legacy/，保留旧数据）
  await page.goto(`${BASE}/legacy/`);
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  await shot(page, 'desktop-28-legacy-web-3.0');

  console.log('desktop errors:', errors.slice(0, 10));
  await ctx.close();
}

/* -------------------------------- Mobile -------------------------------- */
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await shot(page, 'mobile-01-practice');
  await page.locator('.practice-book-chip', { hasText: '大学英语四级' }).click();
  await page.waitForTimeout(400);
  await page.locator('.practice-book-chip', { hasText: '高中 3500 词' }).click();
  await page.waitForTimeout(400);

  for (const [name, route] of [
    ['mobile-02-review', '/#/review'],
    ['mobile-03-library', '/#/library'],
    ['mobile-04-mine', '/#/mine'],
    ['mobile-05-report', '/#/report'],
    ['mobile-06-achievements', '/#/achievements'],
    ['mobile-07-import', '/#/import'],
    ['mobile-08-mistakes', '/#/mistakes'],
  ]) {
    await page.goto(`${BASE}${route}`);
    await waitReady(page);
    await shot(page, name);
  }

  // 移动端词库详情底部卡片
  await page.goto(`${BASE}/#/library`);
  await waitReady(page);
  await page.getByRole('searchbox', { name: '搜索单词或释义' }).fill('abandon');
  await page.waitForTimeout(500);
  await page.locator('.lib-word__main').click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'mobile-09-library-detail');
  await page.keyboard.press('Escape');

  // 移动端选择题
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-count-chip', { hasText: '10词' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.quiz-option').first().waitFor({ timeout: 15_000 });
  await shot(page, 'mobile-10-session-quiz');
  await page.locator('.quiz-option').first().click();
  await page.waitForTimeout(700);
  await shot(page, 'mobile-11-session-feedback');
  await page.locator('.session-btn-next').click();
  await page.waitForTimeout(500);

  // 移动端闪卡
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await page.locator('.practice-mode-card', { hasText: '闪卡快刷' }).click();
  await page.locator('button[aria-label^="开始练习："]').click();
  await page.locator('.flashcard-card').waitFor({ timeout: 15_000 });
  await shot(page, 'mobile-12-flashcard-front');
  await page.locator('.flashcard-card').click({ position: { x: 30, y: 200 } });
  await page.waitForTimeout(800);
  await shot(page, 'mobile-13-flashcard-back');

  // 移动端深色
  await openTheme(page, '深色');
  await page.goto(`${BASE}/#/practice`);
  await waitReady(page);
  await shot(page, 'mobile-14-practice-dark');
  await page.goto(`${BASE}/#/mine`);
  await waitReady(page);
  await shot(page, 'mobile-15-mine-dark');
  await openTheme(page, '跟随系统');

  // 移动端旧版入口
  await page.goto(`${BASE}/legacy/`);
  await page.locator('#app').filter({ hasText: '今日学习包' }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  await shot(page, 'mobile-16-legacy-web-3.0');

  console.log('mobile errors:', errors.slice(0, 10));
  await ctx.close();
}

await browser.close();
console.log('done');
