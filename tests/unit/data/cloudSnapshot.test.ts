import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS, createWord } from '../../../src/domain';
import {
  buildCloudSnapshot,
  extractExtras,
  mergeCloudSnapshots,
  snapshotExtras,
  snapshotSettingsForApply,
  type CloudSnapshot,
} from '../../../src/data/sync/cloudSnapshot';
import { emptyDataTables } from '../../../src/data/types';

function localTables() {
  const t = emptyDataTables();
  t.books.push({ id: 20001, name: '自建词库', builtin: false, createdAt: 10 });
  t.words.push(
    createWord({ id: 200001, bookId: 20001, ord: 1, word: 'foo', pos: 'n.', meaning: '测试' }),
    createWord({ id: 200002, bookId: 20001, ord: 2, word: 'bar', pos: 'v.', meaning: '测试二' }),
  );
  t.mistakes.push({ wordId: 200001, mode: 'EN_ZH', wrong: 2, lastAt: 100, streak: 1 });
  t.review.push({ wordId: 200002, level: 2, dueAt: 500, lastAt: 100, lapses: 0, ease: 2.5 });
  t.practiceEvents.push({ id: 7, wordId: 200001, mode: 'EN_ZH', correct: true, elapsedMs: 900, at: 100 });
  t.achievements.push({ key: 'FIRST_WORD', unlockedAt: 50 });
  return t;
}

describe('云快照构造（buildCloudSnapshot）', () => {
  it('仅导出跨端设置 + settingsUpdatedAt，排除设备本地设置与 practiceEvents', () => {
    const settings = {
      ...SETTINGS_DEFAULTS,
      dailyGoal: 60,
      accent: 'UK' as const,
      speechRate: 1.25,
      reminderEnabled: true,
      selectedBookId: 20001,
      keepMistakesPermanently: true,
      settingsUpdatedAt: 123456,
    };
    const snap = buildCloudSnapshot(localTables(), settings, 999);
    expect(snap).toMatchObject({
      format: 'worddrill-backup',
      version: 3,
      exportedAt: 999,
      settingsUpdatedAt: 123456,
    });
    expect(snap.settings).toMatchObject({
      dailyGoal: 60,
      accent: 'UK',
      keepMistakesPermanently: true,
    });
    expect(snap.settings).not.toHaveProperty('speechRate');
    expect(snap.settings).not.toHaveProperty('reminderEnabled');
    expect(snap.settings).not.toHaveProperty('selectedBookId');
    expect(snap).not.toHaveProperty('practiceEvents');
    expect(snap.books[0]).toMatchObject({ name: '自建词库' });
    expect(snap.mistakes[0]).toMatchObject({ w: 'foo', wrong: 2, streak: 1 });
    expect(snap.review[0]).toMatchObject({ w: 'bar', level: 2, ease: 2.5 });
    expect(snap.achievements).toEqual([{ key: 'FIRST_WORD', unlockedAt: 50 }]);
  });

  it('透传 Android 未实现字段（phraseProgress/nextData）与未知设置项', () => {
    const extraSettings = { appMode: 'NEXT', nextSelectedBook: 'cet4' };
    const extras = {
      snapshot: {
        phraseProgress: [{ phraseKey: 'turn down', kind: 'phrase_group', category: 'verb', correctCount: 2, wrongCount: 1, streak: 1, starred: true, lastAt: 80 }],
        nextData: { progress: [{ senseId: 'foo', level: 2, dueDay: null, scheduledDay: null, mistakeActive: false, streak: 0, lastKind: 'FLASH', updatedAt: 1 }], favorites: [], attempts: [] },
      },
      settings: extraSettings,
    };
    const snap = buildCloudSnapshot(localTables(), { ...SETTINGS_DEFAULTS, settingsUpdatedAt: 5, nextSkipMastered: true }, 999, extras);
    expect(snap.phraseProgress).toEqual(extras.snapshot.phraseProgress);
    expect(snap.nextData).toEqual(extras.snapshot.nextData);
    expect(snap.settings).toMatchObject({ ...extraSettings, nextSkipMastered: true });
    // 下次透传仍能取回这些字段
    const back = snapshotExtras(snap);
    expect(back.snapshot.phraseProgress).toEqual(extras.snapshot.phraseProgress);
    expect(back.snapshot.nextData).toEqual(extras.snapshot.nextData);
    expect(back.settings).toEqual(extraSettings);
    // Web 可应用设置只含可同步字段（含已对齐的 nextSkipMastered）
    const apply = snapshotSettingsForApply(snap);
    expect(apply).toMatchObject({ dailyGoal: 30, keepMistakesPermanently: false, nextSkipMastered: true });
    expect(apply).not.toHaveProperty('appMode');
  });
});

describe('云快照合并（mergeCloudSnapshots；对齐 WEB_INTEGRATION §6）', () => {
  const local: CloudSnapshot = {
    format: 'worddrill-backup',
    version: 3,
    exportedAt: 1,
    settingsUpdatedAt: 100,
    settings: { dailyGoal: 40, accent: 'US', themeMode: 'LIGHT', appMode: 'NEXT' },
    books: [
      {
        name: '我的词库',
        words: [{ w: 'apple', pos: 'n.', m: '苹果', star: true, block: false, ex: '', us: '', uk: '', ph: '', known: false, note: '本地笔记' }],
      },
      { name: '仅本地', words: [{ w: 'loc', pos: 'n.', m: '本地', star: false, block: false, ex: '', us: '', uk: '', ph: '', known: false }] },
    ],
    mistakes: [
      { w: 'apple', wrong: 1, mode: 'EN_ZH', lastAt: 200, streak: 0 },
      { w: 'knownword', wrong: 2, mode: 'EN_ZH', lastAt: 100, streak: 1 },
    ],
    starred: ['apple', 'OnlyLocal'],
    known: ['knownword'],
    blocked: [],
    daily: [{ d: '2027-01-01', a: 10, c: 6 }],
    phraseProgress: [
      { phraseKey: 'turn down', kind: 'phrase_group', category: 'verb', correctCount: 2, wrongCount: 1, streak: 2, starred: false, lastAt: 50, extra: 'keep' },
    ],
    review: [
      { w: 'apple', level: 1, dueAt: 300, lastAt: 100, lapses: 0, ease: 2.5 },
      { w: 'knownword', level: 2, dueAt: 400, lastAt: 100, lapses: 0, ease: 2.5 },
    ],
    practice: [{ w: 'apple', times: 3, lastAt: 100 }],
    notes: [{ w: 'apple', note: '本地笔记' }],
    achievements: [{ key: 'A', unlockedAt: 10 }],
    nextData: { progress: { apple: 1 } },
  };
  const remote: CloudSnapshot = {
    format: 'worddrill-backup',
    version: 3,
    exportedAt: 2,
    settingsUpdatedAt: 200,
    settings: { dailyGoal: 50, accent: 'UK', appMode: 'STANDARD', nextSkipMastered: true },
    books: [
      {
        name: '我的词库',
        words: [
          { w: 'Apple', pos: 'n.', m: '苹果', star: false, block: true, ex: '', us: '', uk: '', ph: '', known: true, note: '云端笔记' },
          { w: 'banana', pos: 'n.', m: '香蕉', star: false, block: false, ex: '', us: '', uk: '', ph: '', known: false, note: '香蕉笔记' },
        ],
      },
      { name: '仅云端', words: [{ w: 'rem', pos: 'n.', m: '远端', star: false, block: false, ex: '', us: '', uk: '', ph: '', known: false }] },
    ],
    mistakes: [
      { w: 'apple', wrong: 4, mode: 'ZH_EN', lastAt: 300, streak: 3 },
      { w: 'knownword', wrong: 5, mode: 'EN_ZH', lastAt: 400, streak: 0 },
      { w: 'banana', wrong: 1, mode: 'EN_ZH', lastAt: 350, streak: 1 },
    ],
    starred: ['apple', 'OnlyRemote'],
    known: ['KnownWord'],
    blocked: ['banana'],
    daily: [{ d: '2027-01-01', a: 8, c: 9 }, { d: '2027-01-02', a: 3, c: 1 }],
    phraseProgress: [
      { phraseKey: 'turn down', kind: 'phrase_group', category: 'verb', correctCount: 1, wrongCount: 3, streak: 1, starred: true, lastAt: 90 },
      { phraseKey: 'take off', kind: 'phrase_group', category: 'verb', correctCount: 1, wrongCount: 0, streak: 1, starred: false, lastAt: 10 },
    ],
    review: [
      { w: 'apple', level: 4, dueAt: 900, lastAt: 250, lapses: 1, ease: 2.8 },
      { w: 'knownword', level: 4, dueAt: 900, lastAt: 250, lapses: 0, ease: 2.5 },
    ],
    practice: [{ w: 'apple', times: 2, lastAt: 250 }, { w: 'banana', times: 1, lastAt: 250 }],
    notes: [{ w: 'apple', note: '云端笔记' }, { w: 'banana', note: '香蕉笔记' }],
    achievements: [{ key: 'A', unlockedAt: 5 }, { key: 'B', unlockedAt: 20 }],
    nextData: { progress: { apple: 2 } },
  };

  it('books/starred/blocked/known/notes/achievements 合并', () => {
    const merged = mergeCloudSnapshots(local, remote, 500);
    const mine = merged.books.find((b) => b.name === '我的词库')!;
    expect(mine.words.map((w) => w.w)).toEqual(['apple', 'banana']);
    const apple = mine.words.find((w) => w.w.toLowerCase() === 'apple')!;
    expect(apple).toMatchObject({ star: true, block: true, known: true, note: '本地笔记' });
    expect(mine.words.find((w) => w.w === 'banana')!.note).toBe('香蕉笔记');
    expect(merged.books.map((b) => b.name).sort()).toEqual(['仅云端', '仅本地', '我的词库'].sort());
    expect(merged.starred.sort()).toEqual(['OnlyLocal', 'OnlyRemote', 'apple'].sort());
    // known 按 lower(word) 去重合并，保留首次出现的写法
    expect(merged.known).toEqual(['knownword']);
    expect(merged.blocked).toEqual(['banana']);
    expect(merged.notes).toEqual(
      expect.arrayContaining([
        { w: 'apple', note: '本地笔记' },
        { w: 'banana', note: '香蕉笔记' },
      ]),
    );
    expect((merged.achievements ?? []).sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      { key: 'A', unlockedAt: 5 },
      { key: 'B', unlockedAt: 20 },
    ]);
  });

  it('known 词清理 review/mistakes；review 取 lastAt 较新；mistakes 取大且 streak/mode 取较新', () => {
    const merged = mergeCloudSnapshots(local, remote, 500);
    expect(merged.mistakes.map((m) => m.w)).toEqual(['apple', 'banana']);
    expect(merged.mistakes.find((m) => m.w === 'apple')).toMatchObject({
      wrong: 4,
      lastAt: 300,
      streak: 3,
      mode: 'ZH_EN',
    });
    expect(merged.review.map((r) => r.w)).toEqual(['apple']);
    expect(merged.review[0]).toMatchObject({ level: 4, dueAt: 900, lastAt: 250, lapses: 1, ease: 2.8 });
  });

  it('daily/practice 取大；phraseProgress 合并并保留未知字段；settings 按时间戳覆盖且保留未提供字段', () => {
    const merged = mergeCloudSnapshots(local, remote, 500);
    expect(merged.daily).toEqual([
      { d: '2027-01-01', a: 10, c: 9 },
      { d: '2027-01-02', a: 3, c: 1 },
    ]);
    expect(merged.practice).toEqual(
      expect.arrayContaining([
        { w: 'apple', times: 3, lastAt: 250 },
        { w: 'banana', times: 1, lastAt: 250 },
      ]),
    );
    expect(merged.phraseProgress).toEqual(
      expect.arrayContaining([
        {
          phraseKey: 'turn down',
          kind: 'phrase_group',
          category: 'verb',
          correctCount: 2,
          wrongCount: 3,
          streak: 1,
          starred: true,
          lastAt: 90,
          extra: 'keep',
        },
        expect.objectContaining({ phraseKey: 'take off' }),
      ]),
    );
    // remote updatedAt 更新 → remote 值覆盖；本地独有的 appMode 保留（未提供字段保持原值）
    expect(merged.settingsUpdatedAt).toBe(200);
    expect(merged.settings).toMatchObject({
      dailyGoal: 50,
      accent: 'UK',
      themeMode: 'LIGHT',
      appMode: 'STANDARD',
      nextSkipMastered: true,
    });
  });

  it('remote 时间戳更旧时保留本地设置；未知顶层字段以云端最新为准', () => {
    const merged = mergeCloudSnapshots(remote, { ...local, settingsUpdatedAt: 300 }, 500);
    expect(merged.settingsUpdatedAt).toBe(300);
    expect(merged.settings).toMatchObject({ dailyGoal: 40, accent: 'US', appMode: 'NEXT', nextSkipMastered: true });
    expect(merged.nextData).toEqual({ progress: { apple: 1 } });
  });

  it('extractExtras：只取未实现字段且不修改入参', () => {
    const extras = extractExtras(local);
    expect(extras.snapshot.nextData).toEqual({ progress: { apple: 1 } });
    expect(extras.snapshot).not.toHaveProperty('books');
    expect(extras.settings).toEqual({ appMode: 'NEXT' });
    const merged = mergeCloudSnapshots(local, remote, 500);
    expect(local.settingsUpdatedAt).toBe(100);
    expect(merged.exportedAt).toBe(500);
  });
});
