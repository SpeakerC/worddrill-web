import { describe, expect, it } from 'vitest';
import {
  achievementSnapshot,
  averageElapsedMs,
  buildMistakesCsv,
  dailyPack,
  filterQuizWordIds,
  letterCounts,
  learnedStats,
  learnedWords,
  masteryStats,
  mistakeCount,
  mistakes,
  modeStats,
  pickWords,
  reviewForecast,
  studySummary,
  visibleOrdMap,
  visibleWordsOfBook,
} from '../../../src/data/selectors';
import { createWord, type QuizSourceScope } from '../../../src/domain/models';
import type { DataTables } from '../../../src/data/types';
import { emptyDataTables } from '../../../src/data/types';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 25, 12, 0, 0).getTime();

function tables(): DataTables {
  const t = emptyDataTables();
  t.books = [
    { id: 1, name: '高中 3500 词', builtin: true, createdAt: 0 },
    { id: 2, name: '大学英语四级', builtin: true, createdAt: 0 },
    { id: 20001, name: '我的词表', builtin: false, createdAt: 0 },
  ];
  t.words = [
    createWord({ id: 1, bookId: 1, ord: 1, word: 'abandon', pos: 'v.', meaning: '放弃' }),
    createWord({ id: 2, bookId: 1, ord: 2, word: 'ability', pos: 'n.', meaning: '能力', starred: true }),
    createWord({ id: 3, bookId: 1, ord: 3, word: 'absent', pos: 'adj.', meaning: '缺席的', blocked: true }),
    createWord({ id: 4, bookId: 1, ord: 4, word: 'absorb', pos: 'v.', meaning: '吸收', example: 'Plants absorb water.||植物吸收水分。' }),
    createWord({ id: 5, bookId: 1, ord: 5, word: 'child', pos: 'n.', meaning: '孩子', known: true }),
    createWord({ id: 6, bookId: 1, ord: 6, word: 'adapt', pos: 'v.', meaning: '适应', note: 'ad+apt' }),
    createWord({ id: 7, bookId: 2, ord: 1, word: 'address', pos: 'n.', meaning: '地址' }),
  ];
  return t;
}

describe('visible ord & library list', () => {
  it('visibleOrdMap renumbers excluding blocked', () => {
    const map = visibleOrdMap(tables(), 1);
    expect(map.get(1)).toBe(1);
    expect(map.get(2)).toBe(2);
    expect(map.has(3)).toBe(false);
    expect(map.get(4)).toBe(3);
    expect(map.get(5)).toBe(4);
    expect(map.get(6)).toBe(5);
  });

  it('visibleWordsOfBook excludes blocked, maps visible ord, filters and searches', () => {
    const t = tables();
    const all = visibleWordsOfBook(t, 1);
    expect(all.map((w) => w.word)).toEqual(['abandon', 'ability', 'absorb', 'child', 'adapt']);
    expect(all.map((w) => w.ord)).toEqual([1, 2, 3, 4, 5]);
    expect(visibleWordsOfBook(t, 1, { filter: 'STARRED' }).map((w) => w.word)).toEqual(['ability']);
    expect(visibleWordsOfBook(t, 1, { filter: 'BLOCKED' }).map((w) => w.word)).toEqual(['absent']);
    expect(visibleWordsOfBook(t, 1, { query: '吸收' }).map((w) => w.word)).toEqual(['absorb']);
    expect(visibleWordsOfBook(t, 1, { query: 'ABAN' }).map((w) => w.word)).toEqual(['abandon']);
    expect(visibleWordsOfBook(t, 1, { filter: 'LEARNED' }).map((w) => w.word)).toEqual(['child']);
  });

  it('pickWords respects visible range, known/blocked exclusion and allowRepeat', () => {
    const t = tables();
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    // range 1..2 对应 abandon(1) 与 ability(2)；abandon 已练过，allowRepeat=false 时被排除
    const picked = pickWords(t, 1, 1, 2, 10, false, 'ALL', () => 0.5);
    expect(picked.map((w) => w.word)).toEqual(['ability']);
    const noRepeat = pickWords(t, 1, 1, 2, 10, false, 'ALL', () => 0.5);
    expect(noRepeat.map((w) => w.word)).not.toContain('abandon');
    const repeat = pickWords(t, 1, 1, 2, 10, true, 'ALL', () => 0.5);
    expect(repeat.map((w) => w.word)).toContain('abandon');
    // range 3..3 => absorb（visible ord 3）
    expect(pickWords(t, 1, 3, 3, 5, true, 'ALL').map((w) => w.word)).toEqual(['absorb']);
    // blocked filter → empty
    expect(pickWords(t, 1, 1, 10, 5, true, 'BLOCKED')).toEqual([]);
  });
});

describe('daily pack', () => {
  it('dedupes due → mistakes → fresh and respects quotas', () => {
    const t = tables();
    t.review = [
      { wordId: 1, level: 1, dueAt: NOW - 1000, lastAt: NOW - DAY, lapses: 0, ease: 2.5 },
      { wordId: 4, level: 2, dueAt: NOW - 500, lastAt: NOW - DAY, lapses: 0, ease: 2.5 },
      { wordId: 2, level: 1, dueAt: NOW + DAY, lastAt: NOW, lapses: 0, ease: 2.5 },
    ];
    t.mistakes = [
      { wordId: 1, mode: 'EN_ZH', wrong: 3, lastAt: NOW, streak: 0 },
      { wordId: 6, mode: 'EN_ZH', wrong: 2, lastAt: NOW - 10, streak: 0 },
    ];
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    const pack = dailyPack(t, 1, 1, 1, 1, NOW);
    expect(pack.due).toEqual([1]);
    expect(pack.mistakes).toEqual([6]); // 1 已在 due 中，去重
    expect(pack.fresh).toEqual([2]); // 按 ord 取第一个未练新词（2）
  });
});

describe('mastery & learned', () => {
  it('masteryStats follows five-bucket definition excluding blocked', () => {
    const t = tables();
    t.review = [
      { wordId: 1, level: 2, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 }, // learning
      { wordId: 4, level: 3, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 }, // familiar
      { wordId: 2, level: 5, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 }, // mastered by level
    ];
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    const m = masteryStats(t, 1);
    expect(m.total).toBe(5); // 排除 blocked(3)
    expect(m.mastered).toBe(2); // child(known) + ability(level5)
    expect(m.familiar).toBe(1);
    expect(m.learning).toBe(1);
    expect(m.fresh).toBe(1); // adapt: known=0 & level=0
    // 无 practice_log 且 known=0：ability、absorb、adapt
    expect(m.untouched).toBe(3);
  });

  it('learnedStats / learnedWords scopes', () => {
    const t = tables();
    t.review = [
      { wordId: 1, level: 2, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 },
      { wordId: 4, level: 5, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 },
    ];
    t.mistakes = [{ wordId: 1, mode: 'EN_ZH', wrong: 2, lastAt: NOW, streak: 0 }];
    t.practiceLog = [
      { wordId: 1, times: 2, lastAt: NOW - 100 },
      { wordId: 4, times: 1, lastAt: NOW - 50 },
    ];
    const stats = learnedStats(t, 1);
    // learned = practice_log 记录 (abandon, absorb) + known=1 (child) = 3
    expect(stats).toMatchObject({ learned: 3, total: 5, learning: 1, mastered: 2, weak: 1 });
    const all = learnedWords(t, 1, 'ALL');
    // 按最近练习时间倒序；known 但无 practice_log 的词排最后
    expect(all.words.map((w) => w.word)).toEqual(['absorb', 'abandon', 'child']);
    expect(all.progress.get(1)).toMatchObject({ times: 2, level: 2, wrong: 2 });
    expect(learnedWords(t, 1, 'LEARNING').words.map((w) => w.word)).toEqual(['abandon']);
    expect(learnedWords(t, 1, 'MASTERED').words.map((w) => w.word)).toEqual(['absorb', 'child']);
    expect(learnedWords(t, 1, 'WEAK').words.map((w) => w.word)).toEqual(['abandon']);
  });
});

describe('custom quiz filter', () => {
  const base: {
    bookId: number;
    source: QuizSourceScope;
    excludeKnown: boolean;
    posFilter: string;
    order: 'SHUFFLE' | 'BOOK' | 'ALPHABET';
    limit: number;
  } = { bookId: 1, source: 'UNLEARNED', excludeKnown: true, posFilter: '', order: 'BOOK', limit: 20 };

  it('supports each source scope', () => {
    const t = tables();
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    t.mistakes = [
      { wordId: 4, mode: 'EN_ZH', wrong: 1, lastAt: NOW - 2 * DAY, streak: 0 },
      { wordId: 6, mode: 'EN_ZH', wrong: 1, lastAt: NOW - 10 * DAY, streak: 0 },
    ];
    t.review = [
      { wordId: 4, level: 1, dueAt: NOW, lastAt: NOW, lapses: 1, ease: 2.5 },
      { wordId: 2, level: 1, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.0 },
    ];
    t.practiceEvents = [{ id: 1, wordId: 6, mode: 'EN_ZH', correct: false, elapsedMs: 1000, at: NOW - DAY }];
    // 已知：child(5) 被排除；blocked：absent(3)
    const ids = (source: QuizSourceScope, extra: Partial<typeof base> = {}) =>
      filterQuizWordIds(t, { ...base, source, ...extra }, NOW);
    expect(ids('ALL')).toEqual([1, 2, 4, 6]);
    expect(ids('UNLEARNED')).toEqual([2, 4, 6]);
    expect(ids('STARRED')).toEqual([2]);
    expect(ids('MISTAKES_ALL')).toEqual([4, 6]);
    expect(ids('MISTAKES_7D')).toEqual([4, 6]); // 4 在错题且近 7 天；6 近 7 天答错过
    expect(ids('DIFFICULT')).toEqual([2, 4]); // 2: ease<2.2；4: lapses>=1
    expect(ids('WITH_NOTE')).toEqual([6]);
    expect(ids('ALL', { excludeKnown: false })).toEqual([1, 2, 4, 5, 6]);
    expect(ids('ALL', { posFilter: 'v' })).toEqual([1, 4, 6]);
    expect(ids('ALL', { posFilter: 'adj' })).toEqual([]);
    // rc5：出题顺序 ALPHABET 按英文 A→Z；SHUFFLE 使用注入随机数。
    expect(ids('ALL', { order: 'ALPHABET' })).toEqual([1, 2, 4, 6]); // abandon, ability, absorb, adapt
    const shuffledIds = filterQuizWordIds(t, { ...base, source: 'ALL', order: 'SHUFFLE' }, NOW, () => 0);
    expect(shuffledIds.slice().sort((a, b) => a - b)).toEqual([1, 2, 4, 6]);
  });

  it('letterCounts reports per-letter available/total words and respects allowRepeat', () => {
    const t = tables();
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    const counts = letterCounts(t, 1, false);
    // book1 未屏蔽/未掌握：abandon(已练), ability, absorb, adapt；absent 被屏蔽、child 已掌握
    expect(counts.A).toEqual({ available: 3, total: 4 });
    expect(counts.C).toEqual({ available: 0, total: 0 });
    expect(counts.Z).toEqual({ available: 0, total: 0 });
    expect(letterCounts(t, 1, true).A).toEqual({ available: 4, total: 4 });
  });
});

describe('stats & reports', () => {
  it('studySummary, forecast, modeStats, averageElapsedMs', () => {
    const t = tables();
    t.daily = [
      { date: '2026-12-23', answered: 10, correct: 8 },
      { date: '2026-12-24', answered: 20, correct: 15 },
      { date: '2026-12-25', answered: 30, correct: 26 },
    ];
    t.review = [
      { wordId: 1, level: 1, dueAt: NOW - 1000, lastAt: NOW, lapses: 0, ease: 2.5 },
      { wordId: 4, level: 1, dueAt: NOW + DAY + 1000, lastAt: NOW, lapses: 0, ease: 2.5 },
    ];
    t.practiceEvents = [
      { id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 2000, at: NOW - DAY },
      { id: 2, wordId: 1, mode: 'EN_ZH', correct: false, elapsedMs: 4000, at: NOW - DAY },
      { id: 3, wordId: 1, mode: 'ZH_EN', correct: true, elapsedMs: 0, at: NOW - DAY },
      { id: 4, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 1000, at: NOW - 40 * DAY },
    ];
    const summary = studySummary(t, 7, 30, 1, NOW);
    expect(summary.todayAnswered).toBe(30);
    expect(summary.totalAnswered).toBe(60);
    expect(summary.totalCorrect).toBe(49);
    expect(summary.streak).toBe(3);
    expect(summary.dueReview).toBe(1);
    expect(summary.days).toHaveLength(7);
    expect(summary.days[6]).toMatchObject({ date: '2026-12-25', answered: 30, correct: 26, accuracy: 86 });

    const forecast = reviewForecast(t, 7, NOW, 1);
    expect(forecast[0]).toBe(1);
    // dueAt = NOW + DAY + 1000ms → 向上取整落到第 2 天（索引 2），与 Android 一致
    expect(forecast[1]).toBe(0);
    expect(forecast[2]).toBe(1);
    expect(forecast.reduce((a, b) => a + b, 0)).toBe(2);

    const ms = modeStats(t, 30, NOW);
    expect(ms.find((m) => m.mode === 'EN_ZH')).toMatchObject({ total: 2, correct: 1, accuracy: 50 });
    expect(ms.find((m) => m.mode === 'ZH_EN')).toMatchObject({ total: 1, correct: 1, accuracy: 100 });
    expect(averageElapsedMs(t, 30, NOW)).toBe(3000); // (2000+4000)/2；elapsed=0 不计
  });

  it('achievementSnapshot counts practiced/mastered/fast/streak', () => {
    const t = tables();
    t.practiceLog = [{ wordId: 1, times: 1, lastAt: NOW }];
    t.review = [{ wordId: 4, level: 5, dueAt: NOW, lastAt: NOW, lapses: 0, ease: 2.5 }];
    t.practiceEvents = [
      { id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 2500, at: NOW },
      { id: 2, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 3500, at: NOW },
      { id: 3, wordId: 1, mode: 'EN_ZH', correct: false, elapsedMs: 1000, at: NOW },
    ];
    t.daily = [{ date: '2026-12-25', answered: 1, correct: 1 }];
    // 对齐 Android rc5：已掌握 = known 或 review.level>=5；tables() 中 child(known) 也计入。
    expect(achievementSnapshot(t, NOW)).toEqual({ practicedWords: 1, streak: 1, masteredWords: 2, fastCorrect: 1 });
  });
});

describe('mistakes & CSV', () => {
  it('已掌握词的错题可留在错题本（新设置），但不进入每日学习包错题配额', () => {
    const t = tables();
    t.mistakes = [{ wordId: 5, mode: 'EN_ZH', wrong: 2, lastAt: NOW, streak: 0 }]; // child: known=true
    const list = mistakes(t, 1, 'RECENT');
    expect(list.map((x) => x.word.word)).toEqual(['child']);
    expect(list[0]!.word.known).toBe(true);
    expect(mistakeCount(t, 1)).toBe(1);
    const pack = dailyPack(t, 1, 20, 30, 10, NOW);
    expect(pack.mistakes).not.toContain(5);
  });

  it('错题永久保留时每日学习包只抽待巩固错题（streak < 2）', () => {
    const t = tables();
    t.mistakes = [
      { wordId: 1, mode: 'EN_ZH', wrong: 5, lastAt: NOW, streak: 2 },
      { wordId: 2, mode: 'EN_ZH', wrong: 1, lastAt: NOW - 1000, streak: 1 },
    ];
    const all = dailyPack(t, 1, 0, 0, 10, NOW);
    expect(all.mistakes).toEqual([1, 2]);
    const active = dailyPack(t, 1, 0, 0, 10, NOW, true);
    expect(active.mistakes).toEqual([2]);
  });

  it('sorts mistakes by RECENT / WRONG / DUE / ALPHABET and builds CSV with BOM', () => {
    const t = tables();
    t.mistakes = [
      { wordId: 1, mode: 'EN_ZH', wrong: 2, lastAt: NOW - 10, streak: 1 },
      { wordId: 4, mode: 'ZH_EN', wrong: 5, lastAt: NOW - 100, streak: 0 },
      { wordId: 6, mode: 'EN_ZH', wrong: 1, lastAt: NOW - 5, streak: 0 },
    ];
    t.review = [
      { wordId: 1, level: 2, dueAt: NOW + 500, lastAt: NOW, lapses: 1, ease: 2.5 },
      { wordId: 4, level: 1, dueAt: NOW + 100, lastAt: NOW, lapses: 0, ease: 2.5 },
    ];
    expect(mistakes(t, 1, 'RECENT').map((m) => m.word.word)).toEqual(['adapt', 'abandon', 'absorb']);
    expect(mistakes(t, 1, 'WRONG').map((m) => m.word.word)).toEqual(['absorb', 'abandon', 'adapt']);
    expect(mistakes(t, 1, 'DUE').map((m) => m.word.word)).toEqual(['adapt', 'absorb', 'abandon']);
    expect(mistakes(t, 1, 'ALPHABET').map((m) => m.word.word)).toEqual(['abandon', 'absorb', 'adapt']);

    const review = buildMistakesCsv(t, 1, 'REVIEW');
    expect(review.startsWith('\uFEFF')).toBe(true);
    expect(review).toContain('英文,词性,中文释义,复习提示');
    expect(review).toContain('abandon,v.,放弃,错 2 次，已连对 1 次');
    const en = buildMistakesCsv(t, 1, 'PRACTICE_EN');
    expect(en.split('\r\n').filter(Boolean)).toEqual(['\uFEFF英文', 'adapt', 'abandon', 'absorb']);
    const zh = buildMistakesCsv(t, 1, 'PRACTICE_ZH');
    expect(zh).toContain('中文释义');
    expect(zh).toContain('吸收');

    // 审计 F-19：公式注入中和（= + - @ 开头前置单引号）
    const inj = tables();
    inj.words[0]!.word = '=SUM(A1:A2)';
    inj.words[3]!.word = '@cmd';
    inj.mistakes = [
      { wordId: 1, mode: 'EN_ZH', wrong: 1, lastAt: NOW, streak: 0 },
      { wordId: 4, mode: 'EN_ZH', wrong: 1, lastAt: NOW, streak: 0 },
    ];
    const csv = buildMistakesCsv(inj, 1, 'PRACTICE_EN');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain("'@cmd");
  });
});
