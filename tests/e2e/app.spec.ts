import { expect, test, type Page } from '@playwright/test';

/**
 * WordDrill Web E2E（真实 Edge / 生产构建 / 真实 IndexedDB + Service Worker）。
 * 桌面项目 1440×1000，移动项目 390×844；数据在浏览器上下文中真实持久化。
 */

const BOOT_TIMEOUT = 30_000;

async function boot(page: Page, hash = '/#/practice') {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto(hash);
  await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
  await page.waitForTimeout(350);
  return errors;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      innerWidth: window.innerWidth,
    };
  });
  expect(
    overflow.scrollWidth <= overflow.clientWidth + 1,
    `${label}: 出现横向溢出 scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth}`,
  ).toBeTruthy();
}

async function startQuickPractice(page: Page, modeLabel: string) {
  await page.goto('/#/practice');
  await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
  if (modeLabel !== '英译汉') {
    // 汉译英等模式不在默认「精选」分组内：先切到「全部」再选。
    if ((await page.locator('.practice-mode-card', { hasText: modeLabel }).count()) === 0) {
      await page.locator('.practice-group-chip', { hasText: '全部' }).click();
    }
    await page.locator('.practice-mode-card', { hasText: modeLabel }).click();
  }
  await page.locator('button[aria-label^="开始练习："]').click();
  await expect(page).toHaveURL(/#\/session/);
}

test.describe('启动与一级导航', () => {
  test('首次启动自动装载两本内置词库并展示练习页', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.getByRole('heading', { name: '单词练习' })).toBeVisible();
    await expect(page.locator('.practice-book-chip', { hasText: '高中 3500 词 · 3846' })).toBeVisible();
    await expect(page.locator('.practice-book-chip', { hasText: '大学英语四级 · 4542' })).toBeVisible();
    await expect(page.locator('.practice-mode-card')).toHaveCount(6);
    await expect(page.locator('.hero-card')).toContainText('今日学习包');
    await expectNoHorizontalOverflow(page, 'practice');
    expect(errors).toEqual([]);
  });

  test('四个一级 Tab 可切换，导航形态随视口适配', async ({ page, isMobile }) => {
    await boot(page);
    if (isMobile) {
      await expect(page.locator('.dock')).toBeVisible();
      await expect(page.locator('.side-rail')).toBeHidden();
    } else {
      await expect(page.locator('.side-rail')).toBeVisible();
      await expect(page.locator('.dock-wrap')).toBeHidden();
    }
    const nav = page.locator(isMobile ? '.dock' : '.side-rail__tabs');
    await nav.getByRole('button', { name: '复习' }).click();
    await expect(page).toHaveURL(/#\/review/);
    await expect(page.getByRole('heading', { name: '复习', exact: true })).toBeVisible();
    await nav.getByRole('button', { name: '词库' }).click();
    await expect(page).toHaveURL(/#\/library/);
    await expect(page.getByRole('heading', { name: '词库', exact: true })).toBeVisible();
    await nav.getByRole('button', { name: '我的' }).click();
    await expect(page).toHaveURL(/#\/mine/);
    await expect(page.getByRole('heading', { name: '我的', exact: true })).toBeVisible();
    await nav.getByRole('button', { name: '练习' }).click();
    await expect(page).toHaveURL(/#\/practice/);
  });

  test('未知路由显示 404 并可返回首页', async ({ page }) => {
    await boot(page, '/#/not-a-real-page');
    await expect(page.getByRole('heading', { name: '这个页面走丢了' })).toBeVisible();
    await page.getByRole('button', { name: '回到练习首页' }).click();
    await expect(page).toHaveURL(/#\/practice/);
    await expect(page.getByRole('heading', { name: '单词练习' })).toBeVisible();
  });

  test('旧版入口：首页提示可关闭，我的入口可打开旧版 web-3.0', async ({ page }) => {
    await boot(page);
    const notice = page.locator('.legacy-notice');
    await expect(notice).toBeVisible();
    await expect(notice.locator('.legacy-notice__link')).toHaveAttribute('href', './legacy/');
    await expectNoHorizontalOverflow(page, 'practice + legacy notice');

    // 关闭提示并刷新：保持关闭（「我的」内入口始终保留）
    await notice.getByRole('button', { name: /关闭旧版提示/ }).click();
    await expect(notice).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.locator('.legacy-notice')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '单词练习' })).toBeVisible();

    // 我的 → 数据与备份 → 访问旧版
    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    const legacyRow = page.locator('a.setting-row', { hasText: '访问旧版' });
    await expect(legacyRow).toBeVisible();
    await expect(legacyRow).toHaveAttribute('href', './legacy/');
    await expect(legacyRow).toContainText('旧版 web-3.0 的记录仍保存在本机');
    await expectNoHorizontalOverflow(page, 'mine + legacy row');

    // 打开旧版（同源 /legacy/，旧版记录仍在该来源下）
    await legacyRow.click();
    await expect(page).toHaveURL(/\/legacy\/$/);
    await expect(page.locator('#app')).toContainText('今日学习包', { timeout: 20_000 });
    await expect(page.locator('#app')).toContainText('快速浏览');
    await expect(page).toHaveTitle('单词练习');

    // 新版仍可随时返回
    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.getByRole('heading', { name: '单词练习' })).toBeVisible();
    await expect(page.locator('.practice-book-chip', { hasText: '高中 3500 词 · 3846' })).toBeVisible();
  });

  test('主要页面在移动端与桌面端均无横向溢出', async ({ page }) => {
    await boot(page);
    const routes = [
      '/#/practice',
      '/#/review',
      '/#/library',
      '/#/mine',
      '/#/report',
      '/#/achievements',
      '/#/vocab-test',
      '/#/import',
      '/#/mistakes',
      '/#/learned',
      '/#/starred',
      '/#/blocked',
    ];
    for (const hash of routes) {
      await page.goto(hash);
      await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
      await expect(page.locator('.page').first()).toBeVisible({ timeout: 10_000 });
      await expectNoHorizontalOverflow(page, hash);
    }
  });
});

test.describe('练习会话', () => {
  test('英译汉：作答 → 反馈 → 下一题 → 结算', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖完整会话流程');
    await boot(page);
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.session-counter')).toContainText('1 / 20');

    await page.locator('.quiz-option').first().click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await expect(page.locator('.session-feedback')).toContainText(/回答正确|正确答案/);
    // 作答后选项锁定
    await expect(page.locator('.session-btn-next')).toBeVisible();
    await page.locator('.session-btn-next').click();
    // 若首题答错会追加队尾，总题数变为 21；计数仍应推进到第 2 题
    await expect(page.locator('.session-counter')).toContainText(/^2 \/ \d+$/);
    await expect(page.locator('.quiz-option').first()).toBeVisible();

    // 键盘作答：按 1 选择，Enter 进入下一题
    await page.keyboard.press('1');
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.session-counter')).toContainText(/^3 \/ \d+$/);

    // 完成整轮（20 题）：逐题按 1 + Enter
    for (let i = 0; i < 80; i += 1) {
      if (await page.locator('.result-view').isVisible().catch(() => false)) break;
      if (await page.locator('.quiz-option').first().isVisible().catch(() => false)) {
        await page.locator('.quiz-option').first().click();
        await page.waitForTimeout(80);
      }
      const nextBtn = page.locator('.session-btn-next');
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
        await page.waitForTimeout(80);
      } else {
        await page.waitForTimeout(120);
      }
    }
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.result-title')).toHaveText('练习结果');
    const tags = await page.locator('.result-hero__tags').innerText();
    const totalMatch = tags.match(/共\s*(\d+)\s*题/);
    expect(totalMatch).not.toBeNull();
    // 答错的词会追加到本轮队尾重练一次，因此总题数 ≥ 20
    expect(Number(totalMatch![1])).toBeGreaterThanOrEqual(20);
    await expect(page.locator('.session-undo-wrap')).toHaveCount(0);

    // 结算返回：首页今日已练 ≥ 1
    await page.getByRole('button', { name: '完成' }).click();
    await expect(page).toHaveURL(/#\/practice/);
    await expect(page.locator('.hero-card')).toContainText(/今日已练|今日学习包/);
  });

  test('闪卡快刷：翻面 → 记得 → 撤销 → 忘了；本轮不重练且总题数固定', async ({ page }) => {
    await boot(page);
    await startQuickPractice(page, '闪卡快刷');
    await expect(page.locator('.flashcard-card')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.session-counter')).toContainText('1 / 20');

    // 点击翻面
    await page.locator('.flashcard-card').click({ position: { x: 30, y: 200 } });
    await expect(page.locator('.flashcard-back__meaning')).toBeVisible();
    // 记得 → 进入第 2 张，出现撤销
    await page.locator('.fc-btn--keep').click();
    await expect(page.locator('.session-counter')).toContainText('2 / 20');
    const undo = page.locator('button[aria-label^="撤销上一张"]');
    await expect(undo).toBeVisible();
    await expect(undo).toHaveAttribute('aria-label', /还可撤 1 步/);
    // 撤销 → 回到第 1 张
    await undo.click();
    await expect(page.locator('.session-counter')).toContainText('1 / 20');
    await expect(page.locator('button[aria-label^="撤销上一张"]')).toHaveCount(0);
    // 忘了 → 进入第 2 张，总题数仍 20（不塞回本轮）
    await page.locator('.fc-btn--forget').click();
    await expect(page.locator('.session-counter')).toContainText('2 / 20');
    await expect(page.locator('button[aria-label^="撤销上一张"]')).toBeVisible();

    // 连续撤销（不限步数）：再答一次「记得」再撤两次
    await page.locator('.fc-btn--keep').click();
    await expect(page.locator('.session-counter')).toContainText('3 / 20');
    await page.locator('button[aria-label^="撤销上一张"]').click();
    await expect(page.locator('.session-counter')).toContainText('2 / 20');
    await page.locator('button[aria-label^="撤销上一张"]').click();
    await expect(page.locator('.session-counter')).toContainText('1 / 20');

    // 键盘：Space 翻面、→ 记得、Ctrl+Z 撤销
    await page.keyboard.press('Space');
    await expect(page.locator('.flashcard-back__meaning')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.session-counter')).toContainText('2 / 20');
    await page.keyboard.press('Control+z');
    await expect(page.locator('.session-counter')).toContainText('1 / 20');

    // 太简单，不再练 → 移出本轮（总题数 19），且进入撤销栈
    await page.getByRole('button', { name: /太简单，不再练/ }).click();
    await expect(page.locator('.session-counter')).toContainText('1 / 19');
    await page.locator('button[aria-label^="撤销上一张"]').click();
    await expect(page.locator('.session-counter')).toContainText('1 / 20');
  });

  test('答错后本轮重练一次（非闪卡）且不会无限追加', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖完整会话流程');
    await boot(page);
    await page.goto('/#/practice');
    // 用 10 题小轮次验证
    await page.locator('.practice-count-chip', { hasText: '10词' }).click();
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.session-counter')).toContainText('/ 10');

    // 连续点「我不会」直到结束；每次都会 requeue 一次（最多 10 个词各一次），最终 totalPlanned 变为 20
    let guard = 0;
    while (guard < 80 && !(await page.locator('.result-view').isVisible().catch(() => false))) {
      guard += 1;
      const dontKnow = page.locator('.session-btn-dontknow');
      if (await dontKnow.isVisible().catch(() => false)) {
        await dontKnow.click();
        await page.waitForTimeout(120);
      }
      const nextBtn = page.locator('.session-btn-next');
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
        await page.waitForTimeout(120);
      } else {
        await page.waitForTimeout(150);
      }
    }
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    const text = await page.locator('.result-hero__tags').innerText();
    const match = text.match(/共\s*(\d+)\s*题/);
    expect(match).not.toBeNull();
    // 10 个词各答错一次 → 每词重练一次 → 共 20 题（若某词二次答错不再追加）
    expect(Number(match![1])).toBeGreaterThanOrEqual(10);
    expect(Number(match![1])).toBeLessThanOrEqual(20);
  });

  test('每日学习包与词组辨析 / 熟词僻义可正常开练', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖模式矩阵');
    await boot(page);
    // 每日学习包（新词配额 20）
    await page.getByRole('button', { name: /开始今日学习包|开始学习包/ }).click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });

    // 词组辨析（独立题库）
    await startQuickPractice(page, '词组辨析');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('.quiz-option').first().click();
    await expect(page.locator('.session-feedback')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.session-feedback')).toContainText(/回答正确|正确答案/);

    // 熟词僻义
    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await startQuickPractice(page, '熟词僻义');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('.quiz-option').first().click();
    await expect(page.locator('.session-feedback')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.session-feedback')).toContainText(/回答正确|正确答案/);
  });

  test('拼写模式：首字母提示、提交与诊断', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖拼写模式');
    await boot(page);
    await startQuickPractice(page, '单词默写');
    await expect(page.locator('.spell-input')).toBeVisible({ timeout: 15_000 });
    await page.locator('.spell-hint-btn').click();
    await expect(page.locator('.spell-hint__code')).toBeVisible();
    // 输入一个明显错误的拼写
    await page.locator('.spell-input').fill('zzzz');
    await page.locator('.spell-submit').click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await expect(page.locator('.session-feedback')).toContainText(/回答正确|正确答案/);
  });
});

test.describe('词库与学习数据', () => {
  test('搜索 → 详情 → 星标 → 笔记 → 屏蔽 → 已屏蔽恢复', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖词库完整流程');
    await boot(page, '/#/library');
    const search = page.getByRole('searchbox', { name: '搜索单词或释义' });
    await search.fill('abandon');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.lib-word')).toContainText('abandon');

    // 打开详情
    await page.locator('.lib-word__main').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('单词详情');
    await expect(dialog).toContainText('放弃');

    // 星标
    await dialog.getByRole('button', { name: '星标' }).click();
    await expect(dialog.getByRole('button', { name: '取消星标' })).toBeVisible();

    // 笔记
    await dialog.getByRole('button', { name: /添加助记笔记/ }).click();
    const noteDialog = page.getByRole('dialog').filter({ hasText: '助记笔记' });
    await noteDialog.locator('textarea').fill('a-不 + bandon-控制 → 放弃');
    await noteDialog.getByRole('button', { name: '保存笔记' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: '单词详情' })).toContainText(
      'a-不 + bandon-控制 → 放弃',
    );
    // Esc 关闭详情
    await page.keyboard.press('Escape');
    await expect(page.locator('.lib-word__star.is-active')).toBeVisible();

    // 屏蔽
    await page.locator('.lib-word__main').click();
    await page.getByRole('dialog').getByRole('button', { name: '屏蔽' }).click();
    await expect(page.locator('.lib-word')).toHaveCount(0, { timeout: 10_000 });

    // 已屏蔽页恢复
    await page.goto('/#/blocked');
    await expect(page.locator('.sec-word-card').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^恢复 / }).first().click();
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 10_000 });

    // 星标页可见
    await page.goto('/#/starred');
    await expect(page.locator('.sec-word-card').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('body')).toContainText('abandon');
  });

  test('错题本：答错入错题 → 移出 / CSV / 清空', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖错题本');
    await boot(page);
    await startQuickPractice(page, '英译汉');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.session-btn-dontknow').click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await page.waitForTimeout(300);

    await page.goto('/#/mistakes');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: /错题本 \(1\)/ })).toBeVisible();
    const row = page.locator('.sec-word-card').first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(/错 1 次/);

    // 导出 CSV（REVIEW）
    const downloadPromise = page.waitForEvent('download', { timeout: 10_000 });
    await page.getByRole('button', { name: '导出错题 CSV' }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '复习版' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('worddrill-mistakes.csv');

    // 移出
    await page.getByRole('button', { name: /移出错题本/ }).first().click();
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 10_000 });
  });

  test('导入 Markdown 词表 → 新词库可搜索 → 备份导出 / 导入', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖导入与备份');
    await boot(page, '/#/import');
    const textarea = page.locator('.page textarea').first();
    await textarea.fill(
      '| 英文 | 词性 | 汉语 |\n| --- | --- | --- |\n| serendipity | n. | 意外发现珍奇事物的运气 |\n| resilient | adj. | 有弹性的；能恢复的 |\n| abandon | v. | 放弃（重复词，应跳过） |\n',
    );
    await expect(page.getByRole('button', { name: /保存导入 \(3\)/ })).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder('自建词库').fill('E2E 测试词表');
    await page.getByRole('button', { name: /保存导入 \(3\)/ }).click();
    await expect(page).toHaveURL(/#\/library/, { timeout: 15_000 });
    await expect(page.locator('.library-books')).toContainText('E2E 测试词表');

    // 新词可搜索
    await page.getByRole('searchbox', { name: '搜索单词或释义' }).fill('serendipity');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.lib-word')).toContainText('意外发现');

    // 导出备份
    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 });
    await page.getByRole('button', { name: /导出 JSON 备份/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^worddrill-backup-\d{8}\.json$/);
    const path = await download.path();
    const fs = await import('node:fs/promises');
    const payload = JSON.parse(await fs.readFile(path!, 'utf8'));
    expect(payload.format).toBe('worddrill-backup');
    expect(payload.version).toBe(3);
    expect(payload.books.some((b: { name: string }) => b.name === 'E2E 测试词表')).toBeTruthy();
    expect(payload.books[0].words).toHaveLength(3);

    // 再次导入同一备份：合并不新增
    await page.locator('input[type="file"][accept*="json"]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(payload)),
    });
    await expect(page.locator('.toast')).toContainText('新增词库 0 个、单词 0 个', { timeout: 15_000 });
  });
});

test.describe('我的 / 设置 / 外观', () => {
  test('切换深色与配色方案，刷新后保持', async ({ page, isMobile }) => {
    await boot(page, '/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });

    // 深色
    await page.getByRole('button', { name: /深浅外观/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '深色' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('Escape');

    // 配色方案
    await page.getByRole('button', { name: /配色方案/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '极光靛紫' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'VIOLET_AURORA');
    await page.keyboard.press('Escape');

    // 刷新后保持
    await page.reload();
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'VIOLET_AURORA');
    if (isMobile) await expectNoHorizontalOverflow(page, 'mine dark mobile');

    // 恢复默认外观，避免影响其他用例（同上下文）
    await page.getByRole('button', { name: /深浅外观/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '跟随系统' }).click();
    await page.getByRole('button', { name: /配色方案/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '墨蓝澄雾' }).click();
    await page.keyboard.press('Escape');
  });

  test('设置：每日目标 / 配额 / KnownBehavior / 语速 生效并持久化', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖设置持久化');
    await boot(page, '/#/mine');
    await page.getByRole('button', { name: /^每日目标/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '50 词' }).click();
    await expect(page.locator('.mine-page')).toContainText('50 词');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /“会 \/ 记得”处理方式/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '所有模式答对直接标已掌握' }).click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^语速/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '1.25×' }).click();
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.locator('.mine-page')).toContainText('50 词');
    await expect(page.locator('.mine-page')).toContainText('全部已掌握');
    await expect(page.locator('.mine-page')).toContainText('1.25×');
  });

  test('每日学习包配额与清空练习记录', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖数据操作');
    await boot(page, '/#/mine');
    // 先完成一题，产生练习记录
    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.quiz-option').first().click();
    await page.locator('.session-btn-next').click();
    await page.waitForTimeout(500);

    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /清空练习记录/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认清空' }).click();
    await expect(page.locator('.toast')).toContainText('已清空练习记录', { timeout: 10_000 });
    // 已学过变为空
    await page.goto('/#/learned');
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('报告 / 成就 / 自测 / 组卷', () => {
  test('学习报告、成就墙、词汇量自测、筛选组卷可用', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖次级页面');
    await boot(page, '/#/report');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sec-page')).toContainText('近 7 天练习量');
    await expect(page.locator('.sec-page')).toContainText('近半年打卡热力图');
    // 分享图生成
    await page.getByRole('button', { name: /分享打卡图|生成打卡图/ }).first().click();
    await expect(page.getByRole('dialog').locator('img')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');

    await page.goto('/#/achievements');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sec-page')).toContainText(/0\s*\/\s*8/);
    await expect(page.locator('.sec-page')).toContainText('首个单词');

    await page.goto('/#/vocab-test');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    for (let i = 0; i < 30; i += 1) {
      await page.getByRole('button', { name: '认识，下一词', exact: true }).click();
      await page.waitForTimeout(40);
    }
    await expect(page.locator('.sec-page')).toContainText('估算词汇量', { timeout: 10_000 });
    await expect(page.locator('.sec-page')).toContainText('3846');

    // 筛选组卷（复习页）
    await page.goto('/#/review');
    await expect(page.locator('.review-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /筛选组卷/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('快速筛选组卷');
    await dialog.getByRole('button', { name: '整本词库' }).click();
    await expect(dialog).toContainText(/命中 \d+ 词/, { timeout: 10_000 });
    await dialog.getByRole('button', { name: /立即开练/ }).click();
    await expect(page).toHaveURL(/#\/session/, { timeout: 10_000 });
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 20_000 });
  });

  test('KnownBehavior 全部直接掌握：答对后不再抽取', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖 KnownBehavior');
    await boot(page, '/#/mine');
    await page.getByRole('button', { name: /“会 \/ 记得”处理方式/ }).click();
    await page.getByRole('dialog').locator('.sheet-option', { hasText: '所有模式答对直接标已掌握' }).click();
    await page.keyboard.press('Escape');

    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    // 找到正确选项：答错时从反馈中记住正确答案；错词会被重排到本轮队尾，
    // 下一轮遇到同一词时按记忆选择即可确定答对（避免随机猜 8 次的偶发失败）。
    const knownAnswers = new Map<string, string>();
    let correctSeen = false;
    for (let i = 0; i < 30 && !correctSeen; i += 1) {
      if (await page.locator('.result-view').isVisible().catch(() => false)) break;
      await page.locator('.quiz-option').first().waitFor({ timeout: 8_000 });
      const prompt = (await page.locator('.quiz-prompt').innerText()).trim();
      const labels = await page
        .locator('.quiz-option')
        .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));
      const remembered = knownAnswers.get(prompt);
      const rememberedIdx = remembered ? labels.findIndex((label) => label.includes(remembered)) : -1;
      await page.locator('.quiz-option').nth(rememberedIdx >= 0 ? rememberedIdx : 0).click();
      await page.waitForTimeout(140);
      const fb = await page.locator('.session-feedback').innerText().catch(() => '');
      if (fb.includes('回答正确')) {
        correctSeen = true;
        break;
      }
      const correctLabel = await page
        .locator('.quiz-option[aria-label*="正确答案"]')
        .first()
        .getAttribute('aria-label')
        .catch(() => null);
      if (correctLabel) {
        knownAnswers.set(prompt, correctLabel.replace(/^选项 [A-D]：/, '').replace(/，正确答案$/, ''));
      }
      await page.locator('.session-btn-next').click();
      await page.waitForTimeout(200);
    }
    expect(correctSeen).toBeTruthy();
    // 已掌握计数增加
    await page.goto('/#/learned');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sec-page')).toContainText('已掌握');
    await page.getByRole('button', { name: '已掌握' }).first().click();
    await expect(page.locator('.sec-page')).toContainText(/练 \d+ 次|已掌握/);
  });
});

test.describe('GA 审计修复与 rc5 同步', () => {
  test('F-01：汉译英 / 易混词辨析答前不显示音标与朗读按钮，答后恢复', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖透题回归');
    await boot(page);
    await startQuickPractice(page, '汉译英');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.quiz-ipa')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '朗读发音' })).toHaveCount(0);
    await page.locator('.quiz-option').first().click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await expect(page.getByRole('button', { name: '朗读发音' })).toBeVisible();

    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await startQuickPractice(page, '易混词辨析');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.quiz-ipa')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '朗读发音' })).toHaveCount(0);
    await page.locator('.quiz-option').first().click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await expect(page.getByRole('button', { name: '朗读发音' })).toBeVisible();
  });

  test('F-03：词组辨析答错不污染母词错题本', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖词组错题隔离');
    await boot(page);
    await startQuickPractice(page, '词组辨析');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('.session-btn-dontknow').click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await page.waitForTimeout(300);
    await page.goto('/#/mistakes');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    // 合成负 ID 不写错题本：母词（如 turn/stick）不应被污染
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 10_000 });
  });

  test('F-04：复习页掌握度图例合计等于总词数（含 Lv.0 错词）', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖图例口径');
    await boot(page);
    await startQuickPractice(page, '英译汉');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.session-btn-dontknow').click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await page.waitForTimeout(400);
    await page.goto('/#/review');
    await expect(page.locator('.review-page')).toBeVisible({ timeout: 10_000 });
    const totalText = await page.locator('.review-mastery__total').innerText();
    const total = Number(totalText.replace(/\D/g, ''));
    const legendTexts = await page.locator('.review-legend__text').allInnerTexts();
    const sum = legendTexts.reduce((acc, t) => acc + Number(t.replace(/\D/g, '')), 0);
    expect(total).toBe(3846);
    expect(legendTexts.some((t) => t.includes('新词'))).toBe(true);
    expect(sum).toBe(total);
  });

  test('F-08：报告页分享按钮不遮挡热力图（桌面 + 移动）', async ({ page }) => {
    await boot(page, '/#/report');
    await expect(page.locator('.sec-page')).toBeVisible({ timeout: 10_000 });
    const cta = page.locator('.list-cta');
    await cta.scrollIntoViewIfNeeded();
    const result = await page.evaluate(() => {
      const ctaEl = document.querySelector('.list-cta') as HTMLElement | null;
      const heatEl = document.querySelector('.heatmap-figure') as HTMLElement | null;
      if (!ctaEl || !heatEl) return null;
      const c = ctaEl.getBoundingClientRect();
      const h = heatEl.getBoundingClientRect();
      return {
        position: getComputedStyle(ctaEl).position,
        ctaTop: c.top,
        ctaBottom: c.bottom,
        heatTop: h.top,
        heatBottom: h.bottom,
      };
    });
    expect(result).not.toBeNull();
    expect(result!.position).toBe('static');
    // 普通文档流排在热力图之后：按钮顶部不应进入热力图区域
    expect(result!.ctaTop).toBeGreaterThanOrEqual(result!.heatBottom - 1);
  });

  test('F-09 / F-13：闪卡背面有内边距与滚动容器，左滑徽章文案为「加入复习」', async ({ page, isMobile }) => {
    await boot(page);
    await startQuickPractice(page, '闪卡快刷');
    await expect(page.locator('.flashcard-card')).toBeVisible({ timeout: 15_000 });
    await page.locator('.flashcard-card').click({ position: { x: 30, y: 200 } });
    await expect(page.locator('.flashcard-back__meaning')).toBeVisible();
    const styles = await page.evaluate(() => {
      const scroll = document.querySelector('.flashcard-back__scroll') as HTMLElement | null;
      const title = document.querySelector('.flashcard-back__title') as HTMLElement | null;
      const stage = document.querySelector('.flashcard-stage') as HTMLElement | null;
      if (!scroll || !title || !stage) return null;
      const cs = getComputedStyle(scroll);
      const t = title.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      return {
        paddingLeft: parseFloat(cs.paddingLeft),
        paddingTop: parseFloat(cs.paddingTop),
        overflowY: cs.overflowY,
        titleLeft: t.left,
        stageLeft: s.left,
      };
    });
    expect(styles).not.toBeNull();
    expect(styles!.paddingLeft).toBeGreaterThanOrEqual(16);
    expect(styles!.paddingTop).toBeGreaterThanOrEqual(16);
    expect(styles!.overflowY).toBe('auto');
    expect(styles!.titleLeft).toBeGreaterThan(styles!.stageLeft + 8);
    // 左滑拖拽（未过阈值）时显示红标；文案应为「忘了 · 加入复习」
    const box = await page.locator('.flashcard-back__meaning').boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 80, cy, { steps: 6 });
    await expect(page.locator('.swipe-badge--forget')).toContainText('忘了 · 加入复习');
    await page.mouse.move(cx, cy, { steps: 6 });
    await page.mouse.up();
    await expectNoHorizontalOverflow(page, 'flashcard back');
  });

  test('F-10：词库已显示 rc5 勘误（accuse / statue / acute）', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖词库勘误');
    await boot(page, '/#/library');
    const search = page.getByRole('searchbox', { name: '搜索单词或释义' });
    await search.fill('accuse');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.lib-word')).toContainText('指责；控告');
    await search.fill('statue');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.lib-word')).toContainText('塑像，雕像');
    await search.fill('acute');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.lib-word')).toContainText('急性的');
  });

  test('F-11：隐私政策/许可安全渲染（无裸 Markdown/Android 残留），AI 例句需二次确认', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖合规与 AI 确认');
    await boot(page, '/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /隐私政策/ }).click();
    let dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('WordDrill 隐私政策（Web / PWA 版）');
    await expect(dialog).not.toContainText('##');
    await expect(dialog).not.toContainText('Android 平台');
    await expect(dialog.locator('h1')).toContainText('隐私政策');
    await expect(dialog.locator('table')).toBeVisible();
    await expect(dialog.locator('a[href^="https://"]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: /开放源代码许可/ }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('开放源代码许可');
    await expect(dialog).toContainText('Manrope');
    await expect(dialog).toContainText('SIL Open Font License 1.1');
    await expect(dialog).toContainText('React');
    await expect(dialog).not.toContainText('Jetpack Compose');
    await expect(dialog).not.toContainText('**');
    await expect(dialog.locator('pre')).toBeVisible();
    await page.keyboard.press('Escape');

    // 词条详情：AI 生成双语例句必须先确认（不点击确认，避免消耗线上额度）
    await page.goto('/#/library');
    await expect(page.locator('.library-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('searchbox', { name: '搜索单词或释义' }).fill('acute');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await page.locator('.lib-word__main').click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /AI 生成双语例句/ }).click();
    await expect(dialog.locator('.word-detail__ai-confirm')).toBeVisible();
    await expect(dialog.locator('.word-detail__ai-confirm')).toContainText('发送至 AI 服务');
    await dialog.locator('.word-detail__ai-confirm').getByRole('button', { name: '取消' }).click();
    await expect(dialog.locator('.word-detail__ai-confirm')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /AI 生成双语例句/ })).toBeVisible();
  });

  test('rc5：首页精选自定义、字母 A→Z 练习与 Esc 退出确认', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖 rc5 新功能');
    await boot(page);
    // 编辑精选：移除一个 → 保存 → 首页 5 个；恢复默认 → 6 个
    await page.getByRole('button', { name: '编辑精选' }).click();
    let dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('自定义精选模式');
    await dialog.getByRole('button', { name: '移除 闪卡快刷' }).click();
    await dialog.getByRole('button', { name: /保存 \(5\)/ }).click();
    await expect(page.locator('.practice-mode-card')).toHaveCount(5);
    await page.getByRole('button', { name: '编辑精选' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '恢复默认' }).click();
    await dialog.getByRole('button', { name: /保存 \(6\)/ }).click();
    await expect(page.locator('.practice-mode-card')).toHaveCount(6);

    // 出题顺序：字母 A→Z + 首字母 A
    await page.locator('.practice-count-chip--range').click();
    await page.locator('.practice-order__chips').getByRole('button', { name: '字母 A→Z' }).click();
    await page.locator('.practice-letter__chip').filter({ hasText: /^A$/ }).click();
    await page.locator('.practice-mode-card', { hasText: '英译汉' }).click();
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-prompt')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.quiz-prompt')).toHaveText(/^[Aa]/);

    // Esc 退出需二次确认
    await page.keyboard.press('Escape');
    dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('退出本次练习？');
    await dialog.getByRole('button', { name: '继续练习' }).click();
    await expect(page.locator('.session-page')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').getByRole('button', { name: '退出练习' }).click();
    await expect(page).toHaveURL(/#\/practice/);
  });

  test('F-12：特殊题型结算页不显示「重练错题」', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖特殊题型结算');
    await boot(page);
    await page.locator('.practice-count-chip', { hasText: '10词' }).click();
    await startQuickPractice(page, '词组辨析');
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 20_000 });
    for (let i = 0; i < 80; i += 1) {
      if (await page.locator('.result-view').isVisible().catch(() => false)) break;
      const dontKnow = page.locator('.session-btn-dontknow');
      if (await dontKnow.isVisible().catch(() => false)) {
        await dontKnow.click();
        await page.waitForTimeout(100);
      }
      const nextBtn = page.locator('.session-btn-next');
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
        await page.waitForTimeout(100);
      } else {
        await page.waitForTimeout(120);
      }
    }
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: '重练错题' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '完成' })).toBeVisible();
  });

  test('F-24：移动端 Dock 上方快捷深浅切换', async ({ page, isMobile }) => {
    test.skip(!isMobile, '仅移动端显示快捷切换按钮');
    await boot(page);
    const btn = page.locator('.dock-theme-btn');
    await expect(btn).toBeVisible();
    const before = await page.locator('html').getAttribute('data-theme');
    await btn.click();
    await expect.poll(async () => page.locator('html').getAttribute('data-theme')).not.toBe(before);
    const after = await page.locator('html').getAttribute('data-theme');
    await btn.click();
    await expect.poll(async () => page.locator('html').getAttribute('data-theme')).toBe(before);
    expect(after).not.toBe(before);
  });
});

test.describe('云同步（mock EdgeOne 服务）', () => {
  test('创建同步空间 → 自动同步本地改动 → 解绑 → 绑定已有同步码并智能合并', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖云同步完整流程');

    // 内存版 v1 同步服务：乐观锁、409 内联快照、meta/snapshot。
    const server: {
      revision: number;
      updatedAt: number;
      snapshot: Record<string, unknown> | null;
      prevUpdatedAt: number | null;
    } = { revision: 0, updatedAt: 0, snapshot: null, prevUpdatedAt: null };
    let putCount = 0;
    const meta = () => ({
      revision: server.revision,
      updatedAt: server.updatedAt,
      schemaVersion: 3,
      payloadBytes: 100,
      sha256: 'mock-sha',
      deviceName: 'Mock Edge',
      clientPlatform: 'android',
      hasPrev: server.prevUpdatedAt !== null,
      prevRevision: server.prevUpdatedAt !== null ? Math.max(1, server.revision - 1) : null,
      prevUpdatedAt: server.prevUpdatedAt,
    });
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WordDrill-Client, X-WordDrill-Device',
      'Cache-Control': 'no-store',
    };
    await page.route('**/api/v1/sync/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors, body: '' });
        return;
      }
      if (path.endsWith('/meta')) {
        if (!server.snapshot) {
          await route.fulfill({
            status: 404,
            headers: { ...cors, 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'VAULT_NOT_FOUND', message: '云端暂无数据' }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify(meta()),
        });
        return;
      }
      if (path.endsWith('/snapshot') && req.method() === 'GET') {
        if (!server.snapshot) {
          await route.fulfill({
            status: 404,
            headers: { ...cors, 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'VAULT_NOT_FOUND', message: '云端暂无数据' }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify({ meta: meta(), snapshot: server.snapshot }),
        });
        return;
      }
      if (path.endsWith('/snapshot') && req.method() === 'PUT') {
        putCount += 1;
        const body = req.postDataJSON() as {
          baseRevision: number;
          force: boolean;
          snapshot: Record<string, unknown>;
        };
        if (!body.force && body.baseRevision !== server.revision) {
          await route.fulfill({
            status: 409,
            headers: { ...cors, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              error: 'REVISION_CONFLICT',
              message: '云端已有更新版本',
              meta: server.snapshot ? meta() : null,
              snapshot: server.snapshot,
            }),
          });
          return;
        }
        const hadSnapshot = server.snapshot !== null;
        server.prevUpdatedAt = hadSnapshot ? server.updatedAt : null;
        server.revision += 1;
        server.updatedAt = Date.now();
        server.snapshot = body.snapshot;
        await route.fulfill({
          status: 200,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ok: true, meta: meta() }),
        });
        return;
      }
      await route.fulfill({ status: 404, headers: cors, body: '{}' });
    });

    const errors = await boot(page, '/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /云同步/ }).click();
    const sheet = page.getByRole('dialog', { name: '云同步' });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet).toContainText('无账号同步码 · 跨设备同步');

    // 创建新同步空间：生成同步码、上传首包、显示我的同步码
    await sheet.getByRole('button', { name: '创建新同步空间' }).click();
    await expect(sheet.getByTestId('cloud-sync-code')).toBeVisible({ timeout: 15_000 });
    await expect(sheet).toContainText('我的同步码');
    const codeEl = sheet.getByTestId('cloud-sync-code');
    // 新建后完整展示同步码，方便用户立即保存；可切换隐藏为脱敏格式
    const code = (await codeEl.textContent())?.trim() ?? '';
    expect(code).toMatch(/^WD(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/);
    await sheet.getByRole('button', { name: '隐藏' }).click();
    await expect(codeEl).toContainText('••••');
    await sheet.getByRole('button', { name: '显示' }).click();
    await expect(codeEl).toContainText(code);
    await expect(page.locator('.toast')).toContainText('已开启云同步并上传当前数据', { timeout: 10_000 });
    expect(putCount).toBe(1);
    expect(server.revision).toBe(1);
    expect((server.snapshot?.settings as Record<string, unknown>).dailyGoal).toBe(30);
    await sheet.getByRole('button', { name: '完成' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: /云同步/ })).toContainText('已同步');

    // 修改可同步设置 → 本地脏标记 → 4s 防抖自动推送
    await page.getByRole('switch', { name: '答完题后自评' }).click();
    await expect(page.locator('.toast')).toContainText('已开启答完题后自评');
    await expect.poll(() => server.revision, { timeout: 12_000 }).toBe(2);
    expect(putCount).toBe(2);
    expect((server.snapshot?.settings as Record<string, unknown>).selfRatingEnabled).toBe(true);

    // 星标一个词 → 本地数据变更 → 自动推送（revision 3）
    await page.goto('/#/library');
    const search = page.getByRole('searchbox', { name: '搜索单词或释义' });
    await search.fill('abandon');
    await expect(page.locator('.lib-word')).toHaveCount(1, { timeout: 10_000 });
    await page.locator('.lib-word__star').click();
    await expect(page.locator('.lib-word__star.is-active')).toBeVisible();
    await expect.poll(() => server.revision, { timeout: 12_000 }).toBe(3);
    expect(putCount).toBe(3);
    expect(server.snapshot?.starred).toContain('abandon');

    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    // 打开云同步：状态已同步；解除绑定
    await page.getByRole('button', { name: /云同步/ }).click();
    const boundSheet = page.getByRole('dialog', { name: '云同步' });
    await expect(boundSheet).toBeVisible({ timeout: 10_000 });
    await expect(boundSheet).toContainText('已同步');
    await boundSheet.getByRole('button', { name: /高级恢复与容灾操作/ }).click();
    await boundSheet.getByRole('button', { name: /解除同步码绑定/ }).click();
    await boundSheet.getByRole('button', { name: '确认解绑' }).click();
    await expect(page.locator('.toast')).toContainText('已解除云同步绑定', { timeout: 10_000 });
    await expect(boundSheet.getByRole('button', { name: '创建新同步空间' })).toBeVisible({ timeout: 10_000 });

    // 重新绑定已有同步码：本机与云端均有数据 → 选择智能合并 → 推送合并结果
    await boundSheet.getByRole('textbox', { name: '同步码' }).fill(code);
    await boundSheet.getByRole('button', { name: '绑定已有同步码' }).click();
    await expect(boundSheet.getByText('检测到本机与云端均有学习记录')).toBeVisible({ timeout: 15_000 });
    await boundSheet.getByRole('button', { name: /智能合并两边数据（推荐）/ }).click();
    await expect(page.locator('.toast')).toContainText('已智能合并并同步完成', { timeout: 15_000 });
    await expect(boundSheet.getByTestId('cloud-sync-code')).toBeVisible({ timeout: 10_000 });
    expect(server.revision).toBe(4);
    expect(putCount).toBe(4);
    const mergedSettings = server.snapshot?.settings as Record<string, unknown>;
    expect(mergedSettings.selfRatingEnabled).toBe(true);
    expect(mergedSettings.dailyGoal).toBe(30);
    // 本机设置与云端设置均保留；星标/错题等核心数组仍是合法结构
    expect(Array.isArray(server.snapshot?.starred)).toBe(true);
    expect(Array.isArray(server.snapshot?.mistakes)).toBe(true);
    expect(errors).toEqual([]);
  });
});

test.describe('错题本 · 错题永远存在错题本设置', () => {
  test('错题永远存在错题本：开启后连对 2 次仍保留，关闭时按默认规则移出', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖错题保留设置');
    await boot(page, '/#/import');
    const textarea = page.locator('.page textarea').first();
    await textarea.fill(
      '| 英文 | 词性 | 汉语 |\n| --- | --- | --- |\n| keepme | n. | 保留测试 |\n',
    );
    await expect(page.getByRole('button', { name: /保存导入 \(1\)/ })).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder('自建词库').fill('E2E 保留错题');
    await page.getByRole('button', { name: /保存导入 \(1\)/ }).click();
    await expect(page).toHaveURL(/#\/library/, { timeout: 15_000 });
    await expect(page.locator('.library-books')).toContainText('E2E 保留错题');

    // 用 1 个词的自建词库：第一题答错，重练时唯一选项即正确答案 → 错题 streak=1
    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await page.locator('.practice-book-chip', { hasText: 'E2E 保留错题' }).click();
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.session-btn-dontknow').click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 10_000 });
    // 第二次（重练）选包含「保留测试」的选项（正确释义；其余为内置词干扰项）
    await page.locator('.quiz-option', { hasText: '保留测试' }).click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '完成' }).click();
    await expect(page).toHaveURL(/#\/practice/);

    // 错题本默认：显示已连对 1/2 次与自动移出提示
    await page.goto('/#/mistakes');
    await expect(page.getByRole('heading', { name: '错题本 (1)' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sec-toolbar__meta')).toContainText('已连对 2 次自动移出');
    const row = page.locator('.sec-word-card').first();
    await expect(row).toContainText('keepme');
    await expect(row).toContainText('已连对 1/2 次');

    // 我的 → 学习设置：开启「错题永远存在错题本」，刷新后保持
    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    const keepSwitch = page.getByRole('switch', { name: '错题永远存在错题本' });
    await expect(keepSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.mine-page')).toContainText('开启后，除人为删除外，错题不会离开错题本');
    await keepSwitch.click();
    await expect(page.locator('.toast')).toContainText('已开启：错题将永远存在错题本中', { timeout: 10_000 });
    await expect(keepSwitch).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('switch', { name: '错题永远存在错题本' })).toHaveAttribute('aria-checked', 'true');

    // 错题本：提示改为永久保留；练习错题 → 唯一选项答对 → streak 2，仍保留且显示已练会
    await page.goto('/#/mistakes');
    await expect(page.locator('.sec-toolbar__meta')).toContainText('错题永久保留中', { timeout: 10_000 });
    await page.getByRole('button', { name: /练习错题 \(1\)/ }).click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.quiz-option', { hasText: '保留测试' }).click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '完成' }).click();
    // 从错题本发起的练习，完成后返回错题本
    await expect(page).toHaveURL(/#\/mistakes/);

    await page.goto('/#/mistakes');
    await expect(page.getByRole('heading', { name: '错题本 (1)' })).toBeVisible({ timeout: 10_000 });
    const keptRow = page.locator('.sec-word-card').first();
    await expect(keptRow).toContainText('keepme');
    await expect(keptRow).toContainText('已练会（连对 2 次）');
    await expect(keptRow).not.toContainText('已连对 2/2 次');

    // 关闭选项：不立即清理已有错题；恢复自动移出后，再答对一次即移出
    await page.goto('/#/mine');
    await expect(page.locator('.mine-page')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('switch', { name: '错题永远存在错题本' }).click();
    await expect(page.locator('.toast')).toContainText('已关闭：错题将在练会后自动移出', { timeout: 10_000 });
    await expect(page.getByRole('switch', { name: '错题永远存在错题本' })).toHaveAttribute('aria-checked', 'false');
    await page.goto('/#/mistakes');
    await expect(page.getByRole('heading', { name: '错题本 (1)' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sec-toolbar__meta')).toContainText('已连对 2 次自动移出');
    await page.getByRole('button', { name: /练习错题 \(1\)/ }).click();
    await expect(page).toHaveURL(/#\/session/);
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.quiz-option', { hasText: '保留测试' }).click();
    await expect(page.locator('.session-feedback')).toBeVisible();
    await page.locator('.session-btn-next').click();
    await expect(page.locator('.result-view')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '完成' }).click();
    await expect(page).toHaveURL(/#\/mistakes/);
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.empty-state')).toContainText('连续答对 2 次');
  });
});

test.describe('发版后 chunk 恢复（旧页面懒加载 404）', () => {
  // 禁用 SW，直接让懒加载 chunk 请求命中网络/路由拦截，验证 Vite preloadError 自动刷新恢复。
  test.use({ serviceWorkers: 'block' });

  test('懒加载 chunk 404 时自动刷新一次并进入目标页', async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面端覆盖 chunk 恢复');
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    let reviewJsRequests = 0;
    await page.route(/\/assets\/ReviewPage-[^/]+\.js$/, async (route) => {
      reviewJsRequests += 1;
      if (reviewJsRequests === 1) {
        await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      } else {
        await route.continue();
      }
    });

    await page.goto('/#/practice');
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await page.waitForTimeout(300);
    // 首次进入复习：chunk 404 → 自动刷新；刷新后第二次请求成功 → 正常进入复习页
    await page.locator('.side-rail__tabs').getByRole('button', { name: '复习' }).click();
    await expect(page).toHaveURL(/#\/review/, { timeout: 30_000 });
    await expect(page.locator('.review-page')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: '复习', exact: true })).toBeVisible();
    expect(reviewJsRequests).toBeGreaterThanOrEqual(2);
    // 刷新恢复后不应留下未捕获异常/白屏
    expect(pageErrors).toEqual([]);
    await expect(page.locator('.review-mastery__total')).toContainText('共 3846 词');
  });
});

test.describe('PWA 与离线', () => {
  test('manifest / service worker 注册，首次访问后断网可重新打开并练习', async ({ page, context }) => {
    test.skip(test.info().project.name !== 'desktop-edge', '离线测试仅在桌面项目运行一次');
    await boot(page);
    // manifest 可访问
    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBeTruthy();
    const manifest = await manifestRes.json();
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    // 等待 SW ready 且预缓存完成：首屏资源 + 懒加载 chunk + 页面加载后交给 SW 的词表数据
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            const keys = await caches.keys();
            const key = keys.find((k) => k.startsWith('worddrill-web-'));
            if (!key) return 0;
            const cache = await caches.open(key);
            const urls = (await cache.keys()).map((r) => r.url);
            const has = (suffix: string) => urls.some((u) => u.endsWith(suffix));
            const complete =
              has('/index.html') &&
              has('/data/words3500.json') &&
              has('/data/words_cet4.json') &&
              has('/data/word_renames.json') &&
              urls.some((u) => /\/assets\/SessionPage-.*\.js$/.test(u)) &&
              urls.some((u) => /\/assets\/MinePage-.*\.js$/.test(u));
            return complete ? urls.length : 0;
          }),
        { timeout: 45_000 },
      )
      .toBeGreaterThan(12);

    // 断网刷新
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.boot-splash')).toBeHidden({ timeout: BOOT_TIMEOUT });
    await expect(page.getByRole('heading', { name: '单词练习' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.practice-book-chip', { hasText: '高中 3500 词 · 3846' })).toBeVisible();
    // 断网仍可开始练习
    await page.locator('button[aria-label^="开始练习："]').click();
    await expect(page.locator('.quiz-option').first()).toBeVisible({ timeout: 15_000 });
    await context.setOffline(false);
  });
});
