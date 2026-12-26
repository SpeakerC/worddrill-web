import { describe, expect, it } from 'vitest';
import { __setAssetsForTests, type LoadedAssets } from '../../../src/data/assets';
import { __resetDbForTests } from '../../../src/data/idb';
import {
  __resetStoreForTests,
  answerWord,
  getAppState,
  initApp,
  migrateBuiltinDataIfNeeded,
  setStar,
} from '../../../src/data/store';
import { makeAssets, raw3500, rawCet4 } from './fixtures';

/** 构造 rc3 旧内置数据（acut / cigaret / 反转例句）与 rc5 新数据（acute / 去掉 cigaret / 修正例句）。 */
function oldAssets(): LoadedAssets {
  const base = makeAssets();
  return {
    ...base,
    words3500: [
      { w: 'acut', pos: 'adj.', m: '十分严重的,（病）急性的' },
      ...raw3500.slice(1),
    ],
    wordsCet4: [
      {
        w: 'gesture',
        pos: 'n.',
        m: '手势',
        ex: '萨拉用拳头做了个威胁的手势。||Sarah made a menacing gesture with her fist.',
      },
      { w: 'cigaret', pos: 'n.', m: '香烟，纸烟，卷烟' },
      { w: 'cigarette', pos: 'n.', m: '香烟，纸烟，卷烟' },
      rawCet4[0]!,
    ],
    renames: { acut: 'acute', cigaret: 'cigarette' },
  };
}

function newAssets(): LoadedAssets {
  const base = makeAssets();
  return {
    ...base,
    words3500: [{ w: 'acute', pos: 'adj.', m: '十分严重的,（病）急性的' }, ...raw3500.slice(1)],
    wordsCet4: [
      {
        w: 'gesture',
        pos: 'n.',
        m: '手势，姿势',
        ex: 'Sarah made a menacing gesture with his fist.||萨拉用拳头做了个威胁的手势。',
      },
      { w: 'cigarette', pos: 'n.', m: '香烟，纸烟，卷烟' },
      rawCet4[0]!,
    ],
    renames: { acut: 'acute', cigaret: 'cigarette' },
  };
}

describe('内置词库迁移 v2（rc3 → rc5，对齐 Android WordlistMigration）', () => {
  it('renames acut→acute preserving ID/progress; removes cigaret; fixes broken example; keeps other progress', async () => {
    __setAssetsForTests(oldAssets());
    await __resetDbForTests({ memory: true });
    __resetStoreForTests();
    await initApp();

    const before = getAppState();
    const acut = before.words.find((w) => w.word === 'acut')!;
    expect(acut.id).toBe(1);
    const gesture = before.words.find((w) => w.word === 'gesture')!;
    const cigaret = before.words.find((w) => w.word === 'cigaret')!;
    const cigarette = before.words.find((w) => w.word === 'cigarette')!;
    expect(gesture.id).toBe(10001);
    expect(cigaret.id).toBe(10002);
    expect(cigarette.id).toBe(10003);

    // 旧词上积累进度
    await setStar(acut.id, true);
    await answerWord(acut.id, 'EN_ZH', false, 1200, false);
    await answerWord(cigaret.id, 'EN_ZH', false, 900, false);
    await setStar(cigaret.id, true);
    await answerWord(cigarette.id, 'EN_ZH', true, 800, false);
    await setStar(cigarette.id, true);

    // 切到 rc5 数据并执行迁移（首次升级）
    __setAssetsForTests(newAssets());
    const summary = await migrateBuiltinDataIfNeeded();
    expect(summary).toContain('内置词库已重建');
    expect(summary).toContain('改名 1 条');
    expect(summary).toContain('删除 1 条');

    const s = getAppState();
    // acut → acute：复用原 ID 与进度
    const acute = s.words.find((w) => w.word === 'acute')!;
    expect(acute.id).toBe(1);
    expect(acute.starred).toBe(true);
    expect(s.mistakes.some((m) => m.wordId === 1)).toBe(true);
    expect(s.review.some((r) => r.wordId === 1)).toBe(true);
    expect(s.practiceLog.some((p) => p.wordId === 1)).toBe(true);
    expect(s.words.find((w) => w.word === 'acut')).toBeUndefined();

    // cigaret 删除：词与其进度一起清理
    expect(s.words.find((w) => w.word === 'cigaret')).toBeUndefined();
    expect(s.words.some((w) => w.id === 10002)).toBe(false);
    expect(s.mistakes.some((m) => m.wordId === 10002)).toBe(false);
    expect(s.review.some((r) => r.wordId === 10002)).toBe(false);
    expect(s.practiceLog.some((p) => p.wordId === 10002)).toBe(false);

    // cigarette 保留原 ID 与进度；gesture 例句由中英反转修正为新例句
    const cig = s.words.find((w) => w.word === 'cigarette')!;
    expect(cig.id).toBe(10003);
    expect(cig.starred).toBe(true);
    expect(s.practiceLog.some((p) => p.wordId === 10003)).toBe(true);
    const fixedGesture = s.words.find((w) => w.word === 'gesture')!;
    expect(fixedGesture.id).toBe(10001);
    expect(fixedGesture.meaning).toBe('手势，姿势');
    expect(fixedGesture.example.startsWith('Sarah made a menacing gesture')).toBe(true);

    // 再次调用迁移：版本已是当前（Node 环境 localStorage 不可用，用已无 acut/cigaret 验证幂等重建不产生副作用）
    const again = await migrateBuiltinDataIfNeeded();
    // Node 测试环境无 localStorage，版本无法持久化，因此允许再次重建；结果应保持稳定。
    if (again !== null) {
      expect(again).toContain('内置词库已重建');
      const s2 = getAppState();
      expect(s2.words.find((w) => w.word === 'acute')!.id).toBe(1);
      expect(s2.words.find((w) => w.word === 'cigaret')).toBeUndefined();
    }
  });
});
