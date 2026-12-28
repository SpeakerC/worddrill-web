import { beforeEach, describe, expect, it } from 'vitest';
import { __setAssetsForTests } from '../../../src/data/assets';
import { __resetDbForTests } from '../../../src/data/idb';
import {
  __resetStoreForTests,
  __setStoreForTests,
  answerWord,
  checkAchievements,
  clearMistakes,
  clearPracticeLog,
  clearSnapshots,
  deleteBook,
  exportBackup,
  getAppState,
  importBackup,
  importEntries,
  initApp,
  rateWord,
  redeployBuiltinBooks,
  refreshSnapshotMeta,
  removeMistake,
  replaceFromBackup,
  restoreLatestSnapshot,
  restoreSnapshot,
  setBlocked,
  setExample,
  setKeepMistakesForever,
  setKnown,
  setKnownWithSnapshot,
  setNote,
  setStar,
  takeSnapshotNow,
  toggleStar,
  unblockAll,
} from '../../../src/data/store';
import { makeAssets } from './fixtures';

async function boot() {
  __setAssetsForTests(makeAssets());
  await __resetDbForTests({ memory: true });
  __resetStoreForTests();
  await initApp();
  await clearSnapshots();
}

const ids = () => {
  const s = getAppState();
  return { s, w1: s.words.find((w) => w.word === 'abandon')!, w2: s.words.find((w) => w.word === 'ability')!, w3: s.words.find((w) => w.word === 'absent')!, w4: s.words.find((w) => w.word === 'absorb')!, w5: s.words.find((w) => w.word === 'child')! };
};

beforeEach(async () => {
  await boot();
});

describe('initApp / seeding', () => {
  it('seeds two builtin books deterministically with visible counts', () => {
    const s = getAppState();
    expect(s.ready).toBe(true);
    expect(s.books.map((b) => [b.id, b.name, b.builtin])).toEqual([
      [1, '高中 3500 词', true],
      [2, '大学英语四级', true],
    ]);
    expect(s.words.filter((w) => w.bookId === 1)).toHaveLength(6);
    expect(s.words.filter((w) => w.bookId === 2)).toHaveLength(3);
    expect(s.words.find((w) => w.word === 'abandon')!.id).toBe(1);
    expect(s.words.find((w) => w.word === 'address')!.id).toBe(10001);
    expect(s.settings.selectedBookId).toBe(1);
    expect(s.renames).toEqual({ colour: 'color' });
  });

  it('is idempotent and keeps progress across re-init', async () => {
    const { w1 } = ids();
    await setStar(w1.id, true);
    await answerWord(w1.id, 'EN_ZH', true, 1200, false);
    const before = getAppState();
    __resetStoreForTests();
    await initApp();
    const after = getAppState();
    expect(after.words.find((w) => w.id === w1.id)!.starred).toBe(true);
    expect(after.practiceLog).toHaveLength(1);
    expect(after.words.length).toBe(before.words.length);
  });
});

describe('answerWord', () => {
  it('records correct answer across review / practice_log / daily / event', async () => {
    const { w1 } = ids();
    const t0 = Date.now();
    const snap = await answerWord(w1.id, 'EN_ZH', true, 1200, false);
    expect(snap).not.toBeNull();
    expect(snap!.eventId).toBeTypeOf('number');
    const s = getAppState();
    expect(s.review).toHaveLength(1);
    const r = s.review[0]!;
    expect(r.wordId).toBe(w1.id);
    expect(r.level).toBe(1);
    expect(r.ease).toBeCloseTo(2.6, 5);
    expect(r.dueAt).toBeGreaterThanOrEqual(t0 + 24 * 3600 * 1000 - 50);
    expect(r.lapses).toBe(0);
    expect(s.practiceLog[0]).toMatchObject({ wordId: w1.id, times: 1 });
    expect(s.daily).toHaveLength(1);
    expect(s.daily[0]).toMatchObject({ answered: 1, correct: 1 });
    expect(s.practiceEvents).toHaveLength(1);
    expect(s.practiceEvents[0]).toMatchObject({ wordId: w1.id, mode: 'EN_ZH', correct: true, elapsedMs: 1200 });
  });

  it('wrong answer creates mistake, resets level, increments lapses and wrong count', async () => {
    const { w1 } = ids();
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    await answerWord(w1.id, 'EN_ZH', false, 2000, false);
    const s = getAppState();
    const m = s.mistakes.find((x) => x.wordId === w1.id)!;
    expect(m.wrong).toBe(1);
    expect(m.streak).toBe(0);
    expect(m.mode).toBe('EN_ZH');
    const r = s.review.find((x) => x.wordId === w1.id)!;
    expect(r.level).toBe(0);
    expect(r.lapses).toBe(1);
    expect(r.ease).toBeCloseTo(2.4, 5);
    expect(s.daily[0]).toMatchObject({ answered: 2, correct: 1 });
    expect(s.practiceLog[0]!.times).toBe(2);
  });

  it('clears mistake after two consecutive correct answers', async () => {
    const { w1 } = ids();
    await answerWord(w1.id, 'EN_ZH', false, 1000, false);
    expect(getAppState().mistakes).toHaveLength(1);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    expect(getAppState().mistakes[0]!.streak).toBe(1);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    expect(getAppState().mistakes).toHaveLength(0);
  });

  it('direct master marks known, clears review/mistakes but still records daily & log', async () => {
    const { w2 } = ids();
    await answerWord(w2.id, 'EN_ZH', false, 1000, false);
    const snap = await answerWord(w2.id, 'EN_ZH', true, 800, true);
    const s = getAppState();
    expect(s.words.find((w) => w.id === w2.id)!.known).toBe(true);
    expect(s.review.some((r) => r.wordId === w2.id)).toBe(false);
    expect(s.mistakes.some((m) => m.wordId === w2.id)).toBe(false);
    expect(s.daily[0]).toMatchObject({ answered: 2, correct: 1 });
    expect(snap!.wasKnown).toBe(false);
    expect(snap!.mistake).not.toBeNull();
    expect(snap!.review).not.toBeNull();
    // undo restores everything
    await restoreSnapshot(snap!);
    const after = getAppState();
    expect(after.words.find((w) => w.id === w2.id)!.known).toBe(false);
    expect(after.mistakes.some((m) => m.wordId === w2.id)).toBe(true);
    expect(after.review.some((r) => r.wordId === w2.id)).toBe(true);
    expect(after.daily[0]).toMatchObject({ answered: 1, correct: 0 });
    expect(after.practiceEvents.some((e) => e.id === snap!.eventId)).toBe(false);
  });

  it('negative synthetic ID only increments daily and returns null', async () => {
    const snap = await answerWord(-1, 'PHRASE_DISTINCTION', true, 1000, false);
    expect(snap).toBeNull();
    const s = getAppState();
    expect(s.daily[0]).toMatchObject({ answered: 1, correct: 1 });
    expect(s.words.every((w) => !w.known)).toBe(true);
    expect(s.mistakes).toHaveLength(0);
    expect(s.review).toHaveLength(0);
    expect(s.practiceLog).toHaveLength(0);
    expect(s.practiceEvents).toHaveLength(0);
  });

  it('restores daily row to previous value on undo (including deletion when absent)', async () => {
    const { w1 } = ids();
    const snap = await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    expect(getAppState().daily).toHaveLength(1);
    await restoreSnapshot(snap!);
    const s = getAppState();
    expect(s.daily).toHaveLength(0);
    expect(s.review).toHaveLength(0);
    expect(s.practiceLog).toHaveLength(0);
    expect(s.practiceEvents).toHaveLength(0);
  });
});

describe('setKnownWithSnapshot / rateWord / setKnown', () => {
  it('setKnownWithSnapshot & restore', async () => {
    const { w3 } = ids();
    const snap = await setKnownWithSnapshot(w3.id, true);
    expect(getAppState().words.find((w) => w.id === w3.id)!.known).toBe(true);
    await restoreSnapshot(snap!);
    expect(getAppState().words.find((w) => w.id === w3.id)!.known).toBe(false);
  });

  it('rateWord adjusts review without touching daily/log and adds mistake on FORGOT', async () => {
    const { w1 } = ids();
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    await rateWord(w1.id, 'FORGOT');
    let s = getAppState();
    expect(s.review.find((r) => r.wordId === w1.id)!.level).toBe(0);
    expect(s.mistakes.find((m) => m.wordId === w1.id)).toMatchObject({ wrong: 1, mode: 'SELF_RATING' });
    expect(s.daily[0]!.answered).toBe(1);
    expect(s.practiceLog[0]!.times).toBe(1);
    await rateWord(w1.id, 'KNOW');
    await rateWord(w1.id, 'KNOW');
    s = getAppState();
    expect(s.mistakes.some((m) => m.wordId === w1.id)).toBe(false);
    expect(s.review.find((r) => r.wordId === w1.id)!.level).toBe(2);
  });

  it('setKnown(true) clears review & mistakes; setKnown(false) restores availability', async () => {
    const { w1 } = ids();
    await answerWord(w1.id, 'EN_ZH', false, 1000, false);
    await setKnown(w1.id, true);
    let s = getAppState();
    expect(s.words.find((w) => w.id === w1.id)!.known).toBe(true);
    expect(s.mistakes).toHaveLength(0);
    expect(s.review).toHaveLength(0);
    await setKnown(w1.id, false);
    s = getAppState();
    expect(s.words.find((w) => w.id === w1.id)!.known).toBe(false);
  });
});

describe('keepMistakesForever（错题永远存在错题本）', () => {
  it('开启后连对 2 次 / 自评认识 / 直接掌握 / 标记掌握均保留错题；关闭时按默认规则清理', async () => {
    const { w1, w2 } = ids();
    await answerWord(w1.id, 'EN_ZH', false, 1000, false);
    await answerWord(w2.id, 'EN_ZH', false, 1000, false);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false); // streak 1
    await answerWord(w2.id, 'EN_ZH', true, 1000, false); // streak 1
    expect(await setKeepMistakesForever(true)).toBe(0);
    expect(getAppState().settings.keepMistakesForever).toBe(true);

    await answerWord(w1.id, 'EN_ZH', true, 1000, false); // streak 2：保留
    let s = getAppState();
    expect(s.mistakes.find((m) => m.wordId === w1.id)).toMatchObject({ streak: 2, wrong: 1 });
    expect(s.mistakes.find((m) => m.wordId === w2.id)).toMatchObject({ streak: 1 });

    await answerWord(w1.id, 'EN_ZH', true, 1000, false); // streak 3：继续保留
    expect(getAppState().mistakes.find((m) => m.wordId === w1.id)!.streak).toBe(3);

    // 已练会后再答错：重置连对，错次 +1，仍保留
    await answerWord(w1.id, 'EN_ZH', false, 1000, false);
    expect(getAppState().mistakes.find((m) => m.wordId === w1.id)).toMatchObject({ streak: 0, wrong: 2 });

    // 重新练会 w1（streak 2）；w2 已掌握但仍保留错题
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    await answerWord(w2.id, 'EN_ZH', true, 1000, true); // direct master：连错题一起保留
    expect(getAppState().mistakes.some((m) => m.wordId === w2.id)).toBe(true);

    // 关闭选项：按默认规则清理已练会（w1 streak 2）与已掌握（w2 known）的错题
    expect(await setKeepMistakesForever(false)).toBe(2);
    s = getAppState();
    expect(s.settings.keepMistakesForever).toBe(false);
    expect(s.mistakes.some((m) => m.wordId === w1.id)).toBe(false);
    expect(s.mistakes.some((m) => m.wordId === w2.id)).toBe(false);

    // 关闭后恢复默认：连对 2 次自动移出
    const { w3 } = ids();
    await answerWord(w3.id, 'EN_ZH', false, 1000, false);
    await answerWord(w3.id, 'EN_ZH', true, 1000, false);
    await answerWord(w3.id, 'EN_ZH', true, 1000, false);
    expect(getAppState().mistakes.some((m) => m.wordId === w3.id)).toBe(false);
  });

  it('开启时：自评/太简单/标记掌握保留；仅移出 / 清空 / 关闭清理会删除；关闭时保留未练会错题', async () => {
    const { w1, w2, w3, w4, w5 } = ids();
    await setKeepMistakesForever(true);

    // 自评：FORGOT 记错题，KNOW 累计到 2/3 仍保留，FUZZY 不影响
    await rateWord(w1.id, 'FORGOT');
    await rateWord(w1.id, 'KNOW');
    await rateWord(w1.id, 'KNOW');
    expect(getAppState().mistakes.find((m) => m.wordId === w1.id)).toMatchObject({
      streak: 2,
      mode: 'SELF_RATING',
    });
    await rateWord(w1.id, 'KNOW');
    expect(getAppState().mistakes.find((m) => m.wordId === w1.id)!.streak).toBe(3);
    await rateWord(w1.id, 'FUZZY');
    expect(getAppState().mistakes.find((m) => m.wordId === w1.id)!.streak).toBe(3);

    // 直接掌握（KnownBehavior ALL / FLASHCARD）：保留错题
    await rateWord(w2.id, 'FORGOT');
    await answerWord(w2.id, 'EN_ZH', true, 1000, true);
    expect(getAppState().words.find((w) => w.id === w2.id)!.known).toBe(true);
    expect(getAppState().mistakes.some((m) => m.wordId === w2.id)).toBe(true);

    // 标记已掌握：保留错题
    await rateWord(w3.id, 'FORGOT');
    await setKnown(w3.id, true);
    expect(getAppState().mistakes.some((m) => m.wordId === w3.id)).toBe(true);

    // 闪卡「太简单」（setKnownWithSnapshot）：保留错题
    await rateWord(w4.id, 'FORGOT');
    await setKnownWithSnapshot(w4.id, true);
    expect(getAppState().mistakes.some((m) => m.wordId === w4.id)).toBe(true);

    // 未练会、未掌握的一条（streak 0）用于验证关闭时保留
    await rateWord(w5.id, 'FORGOT');

    // 人为删除：移出单条仍有效
    await removeMistake(w3.id);
    expect(getAppState().mistakes.some((m) => m.wordId === w3.id)).toBe(false);

    // 关闭：清理已练会（w1 streak 3）与已掌握（w2、w4 known）；w5（streak 0 未掌握）保留
    expect(await setKeepMistakesForever(false)).toBe(3);
    let s = getAppState();
    expect(s.settings.keepMistakesForever).toBe(false);
    expect(s.mistakes.map((m) => m.wordId)).toEqual([w5.id]);

    // 重新开启；清空仍可人为删除全部错题
    await setKeepMistakesForever(true);
    await answerWord(w1.id, 'EN_ZH', false, 1000, false); // w1 加回错题
    expect(getAppState().mistakes.length).toBeGreaterThanOrEqual(2);
    await clearMistakes(null);
    expect(getAppState().mistakes).toHaveLength(0);
    expect(getAppState().settings.keepMistakesForever).toBe(true);
  });
});

describe('word / book mutations', () => {
  it('toggles star, note, example, blocked, unblockAll', async () => {
    const { w1, w2 } = ids();
    await toggleStar(w1.id);
    expect(getAppState().words.find((w) => w.id === w1.id)!.starred).toBe(true);
    await setNote(w1.id, '  a-不 + bandon-控制  ');
    expect(getAppState().words.find((w) => w.id === w1.id)!.note).toBe('a-不 + bandon-控制');
    await setExample(w1.id, 'He abandoned it.', '他放弃了它。');
    expect(getAppState().words.find((w) => w.id === w1.id)!.example).toBe('He abandoned it.||他放弃了它。');
    await setBlocked(w1.id, true);
    await setBlocked(w2.id, true);
    expect(getAppState().words.filter((w) => w.blocked)).toHaveLength(2);
    await unblockAll(1);
    expect(getAppState().words.filter((w) => w.blocked)).toHaveLength(0);
  });

  it('importEntries creates book, dedupes, enriches from builtin, and skips duplicates', async () => {
    const res = await importEntries(null, '我的词表', [
      { word: 'abandon', pos: 'v.', meaning: '放弃' },
      { word: 'novel', pos: 'a', meaning: '新颖的' },
      { word: 'novel', pos: 'n.', meaning: '小说' },
    ]);
    expect(res).toMatchObject({ added: 2, skipped: 1 });
    const s = getAppState();
    const book = s.books.find((b) => b.id === res.bookId)!;
    expect(book).toMatchObject({ name: '我的词表', builtin: false });
    const novel = s.words.find((w) => w.bookId === res.bookId && w.word === 'novel')!;
    expect(novel.pos).toBe('adj.');
    const ab = s.words.find((w) => w.bookId === res.bookId && w.word === 'abandon')!;
    expect(ab.phoneticUs).toBe('əˈbændən');
    expect(ab.example).toContain('Never abandon hope.');
    expect(ab.ord).toBe(1);
    // append to existing book
    const res2 = await importEntries(res.bookId, null, [{ word: 'fresh', pos: 'n.', meaning: '新鲜' }]);
    expect(res2).toMatchObject({ bookId: res.bookId, added: 1, skipped: 0 });
    expect(getAppState().words.find((w) => w.word === 'fresh')!.ord).toBe(3);
  });

  it('deleteBook removes custom book, its words and progress but keeps builtin', async () => {
    const res = await importEntries(null, '临时词表', [{ word: 'temp', pos: 'n.', meaning: '临时' }]);
    const temp = getAppState().words.find((w) => w.word === 'temp')!;
    await answerWord(temp.id, 'EN_ZH', false, 1000, false);
    await deleteBook(res.bookId);
    const s = getAppState();
    expect(s.books.some((b) => b.id === res.bookId)).toBe(false);
    expect(s.words.some((w) => w.bookId === res.bookId)).toBe(false);
    expect(s.mistakes.some((m) => m.wordId === temp.id)).toBe(false);
    expect(s.words.some((w) => w.word === 'abandon')).toBe(true);
    await deleteBook(1);
    expect(getAppState().books.some((b) => b.id === 1)).toBe(true);
  });
});

describe('achievements', () => {
  it('unlocks first_word after first practice and does not duplicate', async () => {
    const { w1 } = ids();
    expect(await checkAchievements()).toEqual([]);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    const unlocked = await checkAchievements();
    expect(unlocked.map((a) => a.key)).toEqual(['first_word']);
    expect(await checkAchievements()).toEqual([]);
    expect(getAppState().achievements).toHaveLength(1);
  });

  it('fast_20 counts fast correct events', async () => {
    for (let i = 0; i < 20; i += 1) {
      await answerWord(1, 'EN_ZH', true, 1500, false);
    }
    const unlocked = await checkAchievements();
    expect(unlocked.map((a) => a.key)).toEqual(expect.arrayContaining(['first_word', 'fast_20']));
  });
});

describe('backup / snapshots', () => {
  it('exports custom books and progress; merges import into fresh store; replace restores', async () => {
    const { w1 } = ids();
    await setStar(w1.id, true);
    await setNote(w1.id, '助记一');
    await answerWord(w1.id, 'EN_ZH', false, 1000, false);
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    await checkAchievements();
    await setKeepMistakesForever(true);
    const imported = await importEntries(null, '导出词表', [{ word: 'exported', pos: 'n.', meaning: '导出的' }]);
    const json = await exportBackup();
    const payload = JSON.parse(json);
    expect(payload.format).toBe('worddrill-backup');
    expect(payload.version).toBe(3);
    expect(payload.books.map((b: { name: string }) => b.name)).toEqual(['导出词表']);
    expect(payload.starred).toContain('abandon');
    expect(payload.mistakes).toHaveLength(1);
    expect(payload.practice).toEqual(expect.arrayContaining([expect.objectContaining({ w: 'abandon', times: 2 })]));
    expect(payload.notes).toEqual(expect.arrayContaining([expect.objectContaining({ w: 'abandon', note: '助记一' })]));
    expect(payload.review).toEqual(expect.arrayContaining([expect.objectContaining({ w: 'abandon', level: 1 })]));
    expect(payload.practiceEvents).toEqual(expect.arrayContaining([expect.objectContaining({ w: 'abandon' })]));
    expect(payload.settings).toMatchObject({ dailyGoal: 30, keepMistakesForever: true });

    // 新库导入
    __setAssetsForTests(makeAssets());
    await __resetDbForTests({ memory: true });
    __resetStoreForTests();
    await initApp();
    const summary = await importBackup(json);
    expect(summary).toContain('导入完成：新增词库 1 个、单词 1 个');
    let s = getAppState();
    const custom = s.books.find((b) => b.name === '导出词表')!;
    expect(custom.id).toBeGreaterThanOrEqual(20001);
    expect(s.words.find((w) => w.word === 'exported')!.bookId).toBe(custom.id);
    expect(s.words.find((w) => w.word === 'abandon')!.starred).toBe(true);
    expect(s.mistakes).toHaveLength(1);
    expect(s.review).toHaveLength(1);
    expect(s.daily).toHaveLength(1);
    expect(s.practiceEvents).toHaveLength(2);
    expect(s.achievements).toHaveLength(1);
    expect(s.settings.keepMistakesForever).toBe(true);
    expect(imported.bookId).toBeGreaterThanOrEqual(20001);

    // 再次合并导入：不新增词库/单词，已存在进度
    const summary2 = await importBackup(json);
    expect(summary2).toContain('新增词库 0 个、单词 0 个');

    // 覆盖恢复：清空后还原
    await setStar(1, false);
    await clearPracticeLog();
    await clearMistakes(null);
    const summary3 = await replaceFromBackup(json);
    expect(summary3).toContain('恢复完成');
    s = getAppState();
    expect(s.words.find((w) => w.word === 'abandon')!.starred).toBe(true);
    expect(s.practiceLog.some((p) => p.wordId === 1)).toBe(true);
    expect(s.mistakes).toHaveLength(1);
    expect(s.settings.keepMistakesForever).toBe(true);
  });

  it('rejects invalid backup JSON', async () => {
    await expect(importBackup('{"format":"other"}')).rejects.toThrow('不是 WordDrill 的备份文件');
    await expect(importBackup('not-json')).rejects.toThrow('备份文件不是合法的 JSON');
  });

  it('takeSnapshotNow / restoreLatestSnapshot / clearSnapshots', async () => {
    const { w1 } = ids();
    await setStar(w1.id, true);
    expect(await takeSnapshotNow()).toBe(true);
    await refreshSnapshotMeta();
    expect(getAppState().snapshotCount).toBe(1);
    expect(getAppState().snapshotLastAt).toBeGreaterThan(0);
    await setStar(w1.id, false);
    const msg = await restoreLatestSnapshot();
    expect(msg).toContain('恢复完成');
    expect(getAppState().words.find((w) => w.id === w1.id)!.starred).toBe(true);
    await clearSnapshots();
    expect(getAppState().snapshotCount).toBe(0);
    expect(await restoreLatestSnapshot()).toBeNull();
  });

  it('keeps only configured backupKeepCount snapshots', async () => {
    __setStoreForTests(
      {
        books: getAppState().books,
        words: getAppState().words,
        mistakes: [],
        practiceLog: [],
        daily: [],
        review: [],
        practiceEvents: [],
        achievements: [],
      },
      { backupKeepCount: 2 },
    );
    for (let i = 0; i < 4; i += 1) await takeSnapshotNow();
    await refreshSnapshotMeta();
    expect(getAppState().snapshotCount).toBe(2);
  });
});

describe('redeployBuiltinBooks', () => {
  it('rebuilds builtin books, keeps progress by word text, removes stale words', async () => {
    const { w1 } = ids();
    await setStar(w1.id, true);
    await setNote(w1.id, '保留笔记');
    await answerWord(w1.id, 'EN_ZH', true, 1000, false);
    const assets = makeAssets();
    // 新词表：删除 child，新增 bonus，abandon 改名/更新释义
    assets.words3500 = [
      { w: 'abandon', pos: 'v.', m: '放弃（新释义）', ex: 'Never abandon hope.||永远不要放弃希望。' },
      { w: 'ability', pos: 'n.', m: '能力；才能' },
      { w: 'absent', pos: 'adj.', m: '缺席的' },
      { w: 'absorb', pos: 'v.', m: '吸收' },
      { w: 'adapt', pos: 'v.', m: '适应' },
      { w: 'bonus', pos: 'n.', m: '奖金；额外好处' },
    ];
    __setAssetsForTests(assets);
    const msg = await redeployBuiltinBooks();
    expect(msg).toContain('内置词库已重建');
    const s = getAppState();
    const book1 = s.words.filter((w) => w.bookId === 1);
    expect(book1).toHaveLength(6);
    expect(book1.find((w) => w.word === 'child')).toBeUndefined();
    const bonus = book1.find((w) => w.word === 'bonus')!;
    expect(bonus.id).toBeGreaterThanOrEqual(200001);
    const ab = book1.find((w) => w.word === 'abandon')!;
    expect(ab.id).toBe(1);
    expect(ab.starred).toBe(true);
    expect(ab.note).toBe('保留笔记');
    expect(ab.meaning).toBe('放弃（新释义）');
    expect(s.review.some((r) => r.wordId === 1)).toBe(true);
    expect(s.practiceEvents.some((e) => e.wordId === 1)).toBe(true);
    // 被删词 child 的进度也被清理
    expect(s.review.some((r) => r.wordId === 5)).toBe(false);
  });
});
