import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  backupImportSummary,
  exportBackupJson,
  exportBackupPayload,
  importBackupJson,
  isValidBackupJson,
  parseBackupPayload,
  replaceFromBackupJson,
} from '../../../src/data/backup';
import { emptyDataTables, type DataTables } from '../../../src/data/types';
import { createWord } from '../../../src/domain/models';

function baseTables(): DataTables {
  const t = emptyDataTables();
  t.books = [
    { id: 1, name: '高中 3500 词', builtin: true, createdAt: 0 },
    { id: 2, name: '大学英语四级', builtin: true, createdAt: 0 },
    { id: 20001, name: '我的词表', builtin: false, createdAt: 0 },
  ];
  t.words = [
    createWord({ id: 1, bookId: 1, ord: 1, word: 'abandon', pos: 'v.', meaning: '放弃', starred: true, known: false, example: 'Never abandon hope.||永远不要放弃希望。', phoneticUs: 'əˈbændən', note: 'a-不 + bandon-控制' }),
    createWord({ id: 2, bookId: 1, ord: 2, word: 'child', pos: 'n.', meaning: '孩子', known: true }),
    createWord({ id: 200001, bookId: 20001, ord: 1, word: 'colour', pos: 'n.', meaning: '颜色', starred: true, blocked: true, note: '英式拼写' }),
  ];
  t.mistakes = [{ wordId: 1, mode: 'EN_ZH', wrong: 2, lastAt: 1798000000000, streak: 1 }];
  t.practiceLog = [{ wordId: 1, times: 3, lastAt: 1798000000000 }];
  t.daily = [{ date: '2026-12-25', answered: 30, correct: 26 }];
  t.review = [{ wordId: 1, level: 2, dueAt: 1798200000000, lastAt: 1798000000000, lapses: 1, ease: 2.5 }];
  t.achievements = [{ key: 'first_word', unlockedAt: 1798000000000 }];
  return t;
}

const ANDROID_BACKUP = JSON.stringify({
  format: 'worddrill-backup',
  version: 2,
  exportedAt: 1798000000000,
  books: [
    {
      name: '安卓导出词表',
      words: [
        { w: 'example', pos: 'n.', m: '例子', star: true, block: false, ex: 'This is an example.||这是一个例子。', us: 'ɪɡˈzæmpəl', uk: 'ɪɡˈzɑːmpəl', ph: 'for example=例如', known: false, note: '个人助记' },
        { w: 'address', pos: 'n.', m: '地址', star: false, block: true, ex: '', us: '', uk: '', ph: '', known: false },
        { w: 'abandon', pos: 'v.', m: '放弃', star: true, block: false, ex: '', us: '', uk: '', ph: '', known: false, note: '合并笔记' },
      ],
    },
  ],
  mistakes: [{ w: 'abandon', wrong: 4, mode: 'EN_ZH', lastAt: 1798100000000 }],
  starred: ['abandon', 'address'],
  known: ['address'],
  blocked: ['address'],
  daily: [
    { d: '2026-12-25', a: 40, c: 30 },
    { d: '2026-12-24', a: 12, c: 10 },
  ],
  review: [{ w: 'abandon', level: 3, dueAt: 1798300000000, lastAt: 1798100000000, lapses: 0 }],
  practice: [{ w: 'abandon', times: 5, lastAt: 1798100000000 }],
  notes: [{ w: 'abandon', note: '安卓笔记' }, { w: 'address', note: '地址的助记' }],
});

describe('exportBackup', () => {
  it('exports only custom books plus cross-book progress keyed by word text', () => {
    const payload = exportBackupPayload(baseTables(), 1798000000000);
    expect(payload.format).toBe(BACKUP_FORMAT);
    expect(payload.version).toBe(3);
    expect(payload.exportedAt).toBe(1798000000000);
    expect(payload.books.map((b) => b.name)).toEqual(['我的词表']);
    expect(payload.books[0]!.words).toEqual([
      { w: 'colour', pos: 'n.', m: '颜色', star: true, block: true, ex: '', us: '', uk: '', ph: '', known: false, note: '英式拼写' },
    ]);
    expect(payload.mistakes).toEqual([{ w: 'abandon', wrong: 2, mode: 'EN_ZH', lastAt: 1798000000000, streak: 1 }]);
    expect(payload.starred).toEqual(['abandon', 'colour']);
    expect(payload.known).toEqual(['child']);
    expect(payload.blocked).toEqual(['colour']);
    expect(payload.daily).toEqual([
      { d: '2026-12-25', a: 30, c: 26 },
    ]);
    expect(payload.review).toEqual([
      { w: 'abandon', level: 2, dueAt: 1798200000000, lastAt: 1798000000000, lapses: 1, ease: 2.5 },
    ]);
    expect(payload.practice).toEqual([{ w: 'abandon', times: 3, lastAt: 1798000000000 }]);
    expect(payload.notes).toEqual([
      { w: 'abandon', note: 'a-不 + bandon-控制' },
      { w: 'colour', note: '英式拼写' },
    ]);
    expect(payload.practiceEvents).toEqual([]);
    expect(payload.achievements).toEqual([{ key: 'first_word', unlockedAt: 1798000000000 }]);
    expect(payload.settings).toBeUndefined();
    const json = exportBackupJson(baseTables());
    expect(JSON.parse(json).format).toBe('worddrill-backup');
    expect(isValidBackupJson(json)).toBe(true);
  });
});

describe('importBackup', () => {
  it('imports an Android payload: creates book, merges progress, respects renames and max semantics', () => {
    const t = baseTables();
    const renames = { colour: 'color' };
    const res = importBackupJson(t, ANDROID_BACKUP, renames, { now: 1799000000000 });
    const next = res.tables;

    const custom = next.books.find((b) => b.name === '安卓导出词表')!;
    expect(custom.id).toBeGreaterThanOrEqual(20001);
    expect(custom.builtin).toBe(false);
    const example = next.words.find((w) => w.word === 'example')!;
    expect(example.bookId).toBe(custom.id);
    expect(example).toMatchObject({
      pos: 'n.',
      meaning: '例子',
      starred: true,
      blocked: false,
      example: 'This is an example.||这是一个例子。',
      phoneticUs: 'ɪɡˈzæmpəl',
      phoneticUk: 'ɪɡˈzɑːmpəl',
      phrases: 'for example=例如',
      note: '个人助记',
      known: false,
    });

    // abandon：已有内置词，合并星标/错题/复习/练习/笔记（取 max / 仅空补）
    const ab = next.words.find((w) => w.word === 'abandon')!;
    expect(ab.starred).toBe(true);
    expect(ab.note).toBe('a-不 + bandon-控制'); // 已有笔记不覆盖
    const m = next.mistakes.find((x) => x.wordId === ab.id)!;
    expect(m.wrong).toBe(4); // max(2,4)
    expect(m.lastAt).toBe(1798100000000);
    expect(next.review.find((r) => r.wordId === ab.id)!.level).toBe(2); // 已有 review 不覆盖
    expect(next.practiceLog.find((p) => p.wordId === ab.id)).toMatchObject({ times: 5, lastAt: 1798100000000 });

    // address：随自定义词表导入，且 known/blocked/notes 数组按单词文本合并到它身上
    const addr = next.words.find((w) => w.word === 'address')!;
    expect(addr.bookId).toBe(custom.id);
    expect(addr).toMatchObject({ blocked: true, known: true, note: '地址的助记' });

    // daily 取 max
    expect(next.daily.find((d) => d.date === '2026-12-25')).toMatchObject({ answered: 40, correct: 30 });
    expect(next.daily.find((d) => d.date === '2026-12-24')).toMatchObject({ answered: 12, correct: 10 });

    // child 未被导入影响
    expect(next.words.find((w) => w.word === 'child')!.known).toBe(true);

    expect(res.summary).toBe(
      '导入完成：新增词库 1 个、单词 3 个；合并星标 4 个、错题 2 条、打卡 2 天、复习 1 条、练习记录 2 条、已掌握 1 个、已屏蔽 1 个',
    );
    expect(res.summary).toBe(backupImportSummary({
      addedBooks: 1,
      addedWords: 3,
      mergedStars: 4,
      mergedMistakes: 2,
      mergedDays: 2,
      mergedReview: 1,
      mergedPractice: 2,
      mergedKnown: 1,
      mergedBlocked: 1,
    } as never));
    expect(res.nextBookId).toBe(custom.id + 1);
    expect(res.nextWordId).toBeGreaterThan(200001);
  });

  it('merges known/blocked/stars/notes onto existing builtin words and applies renames', () => {
    const t = baseTables();
    t.words.push(createWord({ id: 10001, bookId: 2, ord: 1, word: 'address', pos: 'n.', meaning: '地址' }));
    t.words.push(createWord({ id: 10002, bookId: 2, ord: 2, word: 'color', pos: 'n.', meaning: '颜色' }));
    const payload = JSON.parse(ANDROID_BACKUP);
    payload.starred = ['colour', 'address'];
    payload.notes = [...payload.notes, { w: 'colour', note: '颜色笔记' }];
    const res = importBackupJson(t, JSON.stringify(payload), { colour: 'color' });
    const next = res.tables;
    const addr = next.words.find((w) => w.word === 'address')!;
    expect(addr).toMatchObject({ known: true, blocked: true, starred: true });
    expect(addr.note).toBe('地址的助记');
    expect(next.review.some((r) => r.wordId === addr.id)).toBe(false);
    expect(next.mistakes.some((m) => m.wordId === addr.id)).toBe(false);
    const color = next.words.find((w) => w.word === 'color')!;
    expect(color.starred).toBe(true);
    expect(color.note).toBe('颜色笔记');
  });

  it('rejects invalid payloads', () => {
    expect(() => parseBackupPayload('nope')).toThrow('备份文件不是合法的 JSON');
    expect(() => parseBackupPayload('{"format":"x"}')).toThrow('不是 WordDrill 的备份文件');
  });

  it('roundtrips its own export', () => {
    const exported = exportBackupJson(baseTables(), 1798000000000);
    const res = importBackupJson(emptyDataTables(), exported, {});
    const next = res.tables;
    expect(next.books.map((b) => b.name)).toEqual(['我的词表']);
    const colour = next.words.find((w) => w.word === 'colour')!;
    expect(colour).toMatchObject({ starred: true, blocked: true, note: '英式拼写' });
  });
});

describe('replaceFromBackup', () => {
  it('wipes custom books and progress first, keeps builtin books/words, then imports', () => {
    const t = baseTables();
    const res = replaceFromBackupJson(t, ANDROID_BACKUP, {});
    const next = res.tables;
    // 自定义词表被清掉，只剩内置 + 新导入
    expect(next.books.map((b) => b.name).sort()).toEqual(['安卓导出词表', '大学英语四级', '高中 3500 词'].sort());
    expect(next.words.some((w) => w.word === 'colour')).toBe(false);
    const ab = next.words.find((w) => w.word === 'abandon')!;
    // 内置词 flags/note 被重置后再按备份合并
    expect(ab.starred).toBe(true);
    expect(ab.note).toBe('安卓笔记');
    expect(next.words.find((w) => w.word === 'child')!.known).toBe(false);
    expect(next.words.find((w) => w.word === 'child')!.starred).toBe(false);
    // 旧进度被清空后按备份重建；导入词表也含 abandon，故错题/复习/练习记录按单词文本命中两处
    expect(next.mistakes).toHaveLength(2);
    expect(next.mistakes.some((m) => m.wordId === ab.id && m.wrong === 4)).toBe(true);
    expect(next.review.find((r) => r.wordId === ab.id)!.level).toBe(3);
    expect(next.practiceLog.find((p) => p.wordId === ab.id)!.times).toBe(5);
    expect(next.daily.find((d) => d.date === '2026-12-25')).toMatchObject({ answered: 40, correct: 30 });
    // 对齐 Android rc5：replace 先清空成就表，再按备份导入；v2 备份不含成就 → 成就清空。
    expect(next.achievements).toEqual([]);
  });
});

describe('v3 backup（审计 F-06/F-17）', () => {
  it('exports and restores ease / streak / practiceEvents / achievements / settings', () => {
    const t = baseTables();
    t.practiceEvents = [
      { id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 1200, at: 1798000000000 },
      { id: 2, wordId: 2, mode: 'ZH_EN', correct: false, elapsedMs: 4000, at: 1798000001000 },
    ];
    t.mistakes[0]!.streak = 1;
    t.review[0]!.ease = 2.15;
    const settings = { dailyGoal: 50, newQuota: 12, accent: 'UK', keepMistakesPermanently: true } as never;
    const payload = exportBackupPayload(t, 1798000000000, settings);
    expect(payload.version).toBe(3);
    expect(payload.mistakes[0]!.streak).toBe(1);
    expect(payload.review[0]!.ease).toBe(2.15);
    expect(payload.practiceEvents).toHaveLength(2);
    expect(payload.achievements).toEqual([{ key: 'first_word', unlockedAt: 1798000000000 }]);
    expect(payload.settings).toMatchObject({
      dailyGoal: 50,
      newQuota: 12,
      accent: 'UK',
      keepMistakesPermanently: true,
    });

    const target = baseTables();
    target.mistakes = [];
    target.review = [];
    target.practiceLog = [];
    target.daily = [];
    target.practiceEvents = [];
    target.achievements = [];
    const res = importBackupJson(target, JSON.stringify(payload), {}, { nextEventId: 7 });
    const next = res.tables;
    const ab = next.words.find((w) => w.word === 'abandon')!;
    expect(next.mistakes.find((m) => m.wordId === ab.id)!.streak).toBe(1);
    expect(next.review.find((r) => r.wordId === ab.id)!.ease).toBe(2.15);
    expect(next.practiceEvents).toHaveLength(2);
    expect(next.practiceEvents.map((e) => e.id)).toEqual([7, 8]);
    expect(res.nextEventId).toBe(9);
    expect(next.achievements).toEqual([{ key: 'first_word', unlockedAt: 1798000000000 }]);
    expect(res.settings).toMatchObject({
      dailyGoal: 50,
      newQuota: 12,
      accent: 'UK',
      keepMistakesPermanently: true,
    });
  });

  it('imports v3 into existing tables with max semantics for streak/ease and dedupes events', () => {
    const t = baseTables();
    t.mistakes[0]!.streak = 1;
    t.review[0]!.ease = 2.5;
    t.practiceEvents = [{ id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 1200, at: 1798000000000 }];
    const payload = exportBackupPayload(
      (() => {
        const src = baseTables();
        src.mistakes[0]!.streak = 2;
        src.review[0]!.ease = 1.9;
        src.practiceEvents = [{ id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 1200, at: 1798000000000 }];
        return src;
      })(),
      1798000000000,
    );
    const res = importBackupJson(t, JSON.stringify(payload), {}, {});
    expect(res.tables.mistakes.find((m) => m.wordId === 1)!.streak).toBe(2);
    // 已有 review 不覆盖（保持 ease 2.5）
    expect(res.tables.review.find((r) => r.wordId === 1)!.ease).toBe(2.5);
    // 同事件不重复追加
    expect(res.tables.practiceEvents).toHaveLength(1);
  });

  it('validates backup version and trims book names for merge', () => {
    expect(() => parseBackupPayload(JSON.stringify({ format: 'worddrill-backup', version: 0 }))).toThrow(
      '备份文件版本不受支持',
    );
    expect(() => parseBackupPayload(JSON.stringify({ format: 'worddrill-backup', version: 99 }))).toThrow(
      '备份文件版本不受支持',
    );
    expect(() => parseBackupPayload(JSON.stringify({ format: 'worddrill-backup' }))).toThrow(
      '备份文件版本不受支持',
    );
    const t = baseTables();
    const payload = JSON.parse(ANDROID_BACKUP);
    payload.version = 3;
    payload.books[0].name = '  安卓导出词表  ';
    const res = importBackupJson(t, JSON.stringify(payload), {});
    expect(res.tables.books.filter((b) => b.name === '安卓导出词表')).toHaveLength(1);
  });
});
