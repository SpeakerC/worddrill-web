/**
 * 新功能端到端冒烟（Web 3.0）：学习包 / 自评 / 闪卡 / 成就 / 词汇量自测 /
 * 词条详情与笔记 / 筛选组卷 / 考试倒计时 / 设置项。
 *
 *   node scripts/ui-smoke-features.js
 */
import { launchBrowser, startServer } from './lib.js';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const server = await startServer();
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const bodyText = async () => (await page.innerText('body')).replace(/\s+/g, ' ');

  try {
    await page.goto(server.base, { waitUntil: 'networkidle' });
    await page.waitForSelector('.hero');

    /* ---------- 建一本 6 个词的小词库，便于快速跑完流程 ---------- */
    const created = await page.evaluate(() => {
      const repo = window.worddrill.repo;
      const result = repo.createBook('特性测试词库', [
        { word: 'go', pos: 'v.', meaning: '去', exampleEn: 'I go to school.', exampleZh: '我去上学。' },
        { word: 'child', pos: 'n.', meaning: '孩子' },
        { word: 'adapt', pos: 'v.', meaning: '适应' },
        { word: 'adopt', pos: 'v.', meaning: '采用' },
        { word: 'quiet', pos: 'adj.', meaning: '安静的' },
        { word: 'quite', pos: 'adv.', meaning: '相当' },
      ]);
      localStorage.setItem('worddrill.bookId', String(result.bookId));
      localStorage.setItem('worddrill.selfRating', 'on');
      return result;
    });
    check(created.bookId > 0 && created.added === 6, `应创建 6 词自建词库，实际 ${JSON.stringify(created)}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.hero');
    check((await page.textContent('.hero-pick-name')).includes('特性测试词库'), '刷新后应选中刚建的词库');

    /* ---------- 今日学习包 ---------- */
    check(Boolean(await page.$('.daily-pack')), '首页应有今日学习包');
    check((await bodyText()).includes('今日学习包'), '学习包标题');
    await page.click('[data-action="start-pack"]');
    await page.waitForSelector('.practice-top');
    check((await bodyText()).includes('今日学习包'), '学习包应带着标题进入练习');
    await page.click('[data-action="exit"]');
    await page.waitForSelector('.hero');

    /* ---------- 筛选组卷 ---------- */
    await page.click('[data-action="custom-quiz"]');
    await page.waitForFunction(() => location.hash === '#/custom-quiz');
    await page.waitForSelector('.custom-quiz-page');
    check((await page.textContent('.custom-quiz-summary')).includes('命中'), '组卷应显示命中词数');
    check(Boolean(await page.$('#customSource')), '组卷应有词源范围');
    check(Boolean(await page.$('#customMode')), '组卷应能选题型');
    await page.selectOption('#customSource', { label: '整本词库' });
    await page.waitForTimeout(200);
    await page.selectOption('#customPos', { label: '动词' });
    await page.waitForTimeout(200);
    check((await page.textContent('.custom-quiz-summary')).includes('命中'), '切换筛选后仍应显示命中');
    await page.click('[data-action="custom-start"]');
    await page.waitForSelector('.practice-top');
    await page.click('[data-action="exit"]');
    await page.waitForSelector('.hero');

    /* ---------- 自评：答完题后可标认识 / 模糊 / 忘了 ---------- */
    await page.click('[data-action="mode"][data-mode="en_zh"]');
    await page.waitForFunction(() => document.querySelector('.mode.on b')?.textContent === '英译汉');
    await page.click('[data-action="start"]');
    await page.waitForSelector('.opt');
    const ratingWordId = await page.evaluate(() => {
      const book = window.worddrill.repo.bootstrap().books.find((b) => b.name === '特性测试词库');
      return window.worddrill.repo.stats(book.id).fresh;
    });
    await page.click('[data-action="dont-know"]');
    await page.waitForSelector('.feedback');
    check((await page.textContent('.progress-text')).includes('共 7 题'), '答错的题应排到本轮末尾再练一次');
    check((await page.$$('.self-rate')).length === 3, '开自评后应出现三个自评按钮');
    await page.click('.self-rate[data-rating="fuzzy"]');
    await page.waitForSelector('.self-rate.on');
    check((await page.textContent('.self-rate.on')).includes('模糊'), '自评选中态应保留在「模糊」');
    await page.click('[data-action="exit"]');
    await page.waitForSelector('.modal [data-ok]');
    await page.click('.modal [data-ok]');
    await page.waitForSelector('.hero');

    /* ---------- 闪卡快刷 ---------- */
    await page.click('[data-action="mode"][data-mode="flashcard"]');
    await page.waitForFunction(() => document.querySelector('.mode.on b')?.textContent === '闪卡快刷');
    await page.click('[data-action="start"]');
    await page.waitForSelector('.flashcard-wrap');
    check((await page.textContent('.flashcard-front')).length > 0, '闪卡应有正面');
    await page.click('.flashcard-wrap');
    await page.waitForSelector('.flashcard.is-flipped');
    check((await page.textContent('.flashcard-back')).includes('中文释义'), '翻面后应显示释义区');
    await page.click('[data-action="flashcard-remembered"]');
    await page.waitForFunction(() => document.querySelector('.progress-text')?.textContent.includes('第 2 张'));
    await page.click('[data-action="exit"]');
    await page.waitForSelector('.modal [data-ok]');
    await page.click('.modal [data-ok]');
    await page.waitForSelector('.hero');
    check(ratingWordId > 0, '练习前应有新词');

    /* ---------- 成就徽章 ---------- */
    await page.evaluate(() => { location.hash = '#/achievements'; });
    await page.waitForSelector('.achievement-page');
    check((await page.$$('.achievement-card')).length === 8, '应有 8 个成就徽章');
    check((await page.$$('.achievement-card.is-unlocked')).length >= 1, '练过之后应解锁「首个单词」');
    check((await page.textContent('.achievement-page')).includes('已获得'), '成就页应显示已获得数量');

    /* ---------- 词汇量自测：逐词认识/不认识直到结果 ---------- */
    await page.evaluate(() => { location.hash = '#/vocab-test'; });
    await page.waitForSelector('.vocab-word-card');
    for (let i = 0; i < 40; i += 1) {
      const hasCard = Boolean(await page.$('.vocab-word-card'));
      if (!hasCard) break;
      await page.click('[data-action="vocab-known"]');
      await page.waitForTimeout(40);
    }
    await page.waitForSelector('.vocab-result-number');
    check((await page.textContent('.vocab-result-number')).includes('词'), '自测结果应显示估算词汇量');
    check(Boolean(await page.$('[data-action="vocab-restart"]')), '自测结果应能再测一次');

    /* ---------- 词条详情 + 个人笔记 ---------- */
    await page.evaluate(() => { location.hash = '#/list'; });
    await page.waitForSelector('.word-link');
    const detailWordId = await page.getAttribute('.word-link', 'data-id');
    await page.click('.word-link');
    await page.waitForSelector('.word-detail-card');
    check((await page.textContent('.word-detail-card')).includes('美 /'), '词条详情应显示音标');
    await page.click('.word-detail-card [data-action="note"]');
    await page.waitForSelector('#noteInput');
    await page.fill('#noteInput', 'go 的助记：go-going');
    await page.click('[data-note-save]');
    await page.waitForFunction(() => document.querySelector('.word-detail-card')?.textContent.includes('go 的助记'));
    const savedNote = await page.evaluate((id) => window.worddrill.repo.word(Number(id)).note, detailWordId);
    check(savedNote === 'go 的助记：go-going', `笔记应写入数据，实际 ${savedNote}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });

    /* ---------- 设置：口音、语速、考试倒计时、新开关 ---------- */
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.waitForSelector('.settings-grid');
    for (const id of ['selfRatingInput', 'exampleAiInput', 'speechRateInput', 'reminderInput', 'reminderHourInput']) {
      check(Boolean(await page.$(`#${id}`)), `设置页应有 #${id}`);
    }
    check(await page.isChecked('#selfRatingInput'), '自评开关应保持开启');
    await page.click('[data-action="toggle-accent"]');
    check((await page.evaluate(() => localStorage.getItem('worddrill.accent'))) === 'UK', '口音应切换到英式');
    await page.selectOption('#speechRateInput', '1.25');
    check((await page.evaluate(() => localStorage.getItem('worddrill.speechRate'))) === '1.25', '语速应保存');
    await page.selectOption('#paletteSelect', 'forest');
    check((await page.evaluate(() => document.documentElement.dataset.palette)) === 'forest', '配色方案应生效');
    check((await page.evaluate(() => localStorage.getItem('worddrill.palette'))) === 'forest', '配色方案应保存');
    await page.click('[data-action="open-exam"]');
    await page.waitForSelector('#examDaysInput');
    await page.fill('#examNameInput', '四级');
    await page.fill('#examDaysInput', '10');
    await page.click('[data-exam-save]');
    await page.waitForFunction(() => document.querySelector('#examNameInput') === null);
    await page.click('[data-action="open-quotas"]');
    await page.waitForSelector('#quotaReviewInput');
    await page.click('[data-quota-save]');
    await page.waitForFunction(() => document.querySelector('#quotaReviewInput') === null);
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForSelector('.hero');
    check((await page.textContent('.exam-banner')).includes('四级'), '首页应显示考试名称');
    check((await page.textContent('.exam-banner')).includes('10'), '首页应显示剩余天数');
    check((await page.textContent('.daily-pack')).length > 0, '首页学习包应仍在');

    /* ---------- 词形 / 听音选义 / 混合 / 易混词 题型 ---------- */
    const modes = ['form', 'listen_zh', 'confusable', 'mixed'];
    for (const mode of modes) {
      await page.evaluate(() => { location.hash = '#/'; });
      await page.waitForSelector('.hero');
      await page.click(`[data-action="mode"][data-mode="${mode}"]`);
      await page.waitForFunction((key) => document.querySelector('.mode.on')?.dataset.mode === key, mode);
      const start = await page.$('[data-action="start"]');
      check(Boolean(start), `题型 ${mode} 应有开始按钮`);
      if (await start.isDisabled()) {
        check(true, `题型 ${mode} 需要更多例句/词形数据，跳过`);
        continue;
      }
      await start.click();
      const practiceShown = await Promise.race([
        page.waitForSelector('.practice-top').then(() => true).catch(() => false),
        page.waitForTimeout(1200).then(() => false),
      ]);
      if (!practiceShown) {
        check((await bodyText()).includes('没有') || (await bodyText()).includes('不足'),
          `题型 ${mode} 若无题应给出提示`);
        continue;
      }
      check(Boolean(await page.$('#practiceWrap')), `题型 ${mode} 应进入练习`);
      await page.click('[data-action="exit"]');
      const modal = await page.$('.modal [data-ok]');
      if (modal) await modal.click();
      await page.waitForSelector('.hero');
    }

    check(errors.length === 0, `页面脚本报错：\n${errors.join('\n')}`);
    console.log('✔ 新功能冒烟通过：学习包 / 筛选组卷 / 自评 / 闪卡 / 成就 / 词汇量自测 / 词条详情与笔记 / 口音语速 / 考试倒计时 / 新题型入口');
  } finally {
    await context.close();
    await browser.close();
    server.stop();
  }
}

main().catch((err) => {
  console.error('✖ 新功能冒烟失败：', err.message);
  process.exit(1);
});
