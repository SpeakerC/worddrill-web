import { describe, expect, it } from 'vitest';
import {
  ACCENTS,
  APP_VERSION,
  EXAMPLE_SEP,
  FEATURED_MODES,
  PRACTICE_MODES,
  PRACTICE_MODE_META,
  PHRASE_SEP,
  REVIEW_RATINGS,
  SETTINGS_DEFAULTS,
  WORD_FILTERS,
  createRareMeaningEntry,
  createSeededRandom,
  createSeededRng,
  createWord,
  dailyPackTotal,
  dailyPackWordIds,
  dailyStat,
  emptyDailyPack,
  emptyMasteryStats,
  exampleEn,
  exampleZh,
  hasExample,
  hasPhrase,
  makeQuizItem,
  meaningWithPos,
  modeNeedsTts,
  phraseEn,
  phraseZh,
  rareWithPosOf,
  shuffleInPlace,
  shuffled,
  wordPhonetic,
} from './models';

describe('models · seeded RNG & shuffle helpers', () => {
  it('createSeededRandom is deterministic, ranged and seed-sensitive', () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const seqA = [a(), a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b(), b()];
    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    const c = createSeededRandom(43);
    expect([c(), c(), c(), c(), c()]).not.toEqual(seqA);
    // Seed 0 is handled without collapsing to a constant zero stream.
    const zero = createSeededRandom(0);
    const zseq = [zero(), zero(), zero()];
    expect(new Set(zseq).size).toBeGreaterThan(1);
    for (const v of zseq) expect(v).toBeLessThan(1);
    // Non-integer seeds are floored.
    const x = createSeededRandom(42.9);
    const y = createSeededRandom(42);
    expect([x(), x()]).toEqual([y(), y()]);
    // Alias kept for compatibility.
    expect(createSeededRng).toBe(createSeededRandom);
  });

  it('shuffled returns a deterministic permutation without mutating input', () => {
    const original = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const snapshot = [...original];
    const out = shuffled(original, createSeededRandom(7));
    expect(original).toEqual(snapshot);
    expect(out).not.toBe(original);
    expect([...out].sort((a, b) => a - b)).toEqual(snapshot);
    expect(shuffled(original, createSeededRandom(7))).toEqual(out);
    expect(shuffled([])).toEqual([]);
    expect(shuffled([1])).toEqual([1]);
    // Unseeded default still produces a permutation.
    expect(shuffled(original).sort((a, b) => a - b)).toEqual(snapshot);
  });

  it('shuffleInPlace mutates and returns the same array', () => {
    const arr = [1, 2, 3, 4, 5];
    const returned = shuffleInPlace(arr, createSeededRandom(3));
    expect(returned).toBe(arr);
    expect([...arr].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    const arr2 = [1, 2, 3, 4, 5];
    shuffleInPlace(arr2, createSeededRandom(3));
    expect(arr2).toEqual(arr);
  });
});

describe('models · Word helpers', () => {
  it('createWord applies Android data class defaults and overrides', () => {
    const base = createWord({ id: 1, bookId: 2, ord: 3, word: 'adapt', pos: 'v.', meaning: '适应' });
    expect(base).toEqual({
      id: 1,
      bookId: 2,
      ord: 3,
      word: 'adapt',
      pos: 'v.',
      meaning: '适应',
      starred: false,
      blocked: false,
      known: false,
      example: '',
      phoneticUs: '',
      phoneticUk: '',
      phrases: '',
      note: '',
      createdAt: 0,
    });
    const full = createWord({
      id: 5,
      bookId: 1,
      ord: 1,
      word: 'x',
      pos: '',
      meaning: 'm',
      starred: true,
      blocked: true,
      known: true,
      example: 'en||zh',
      phoneticUs: 'us',
      phoneticUk: 'uk',
      phrases: 'ph=en',
      note: 'n',
      createdAt: 123,
    });
    expect(full.starred).toBe(true);
    expect(full.example).toBe('en||zh');
    expect(full.createdAt).toBe(123);
  });

  it('word display helpers split examples/phrases and fall back phonetics', () => {
    const w1 = createWord({
      id: 1,
      bookId: 1,
      ord: 1,
      word: 'adapt',
      pos: 'v.',
      meaning: '适应',
      example: '  Never abandon hope. ||  永远不要放弃希望。  ',
      phrases: ' turn down = 拒绝；调小 ',
      phoneticUs: 'əˈdæpt',
      phoneticUk: 'əˈdæpt-uk',
    });
    expect(meaningWithPos(w1)).toBe('v. 适应');
    expect(meaningWithPos({ pos: '', meaning: '适应' })).toBe('适应');
    expect(meaningWithPos({ pos: '   ', meaning: '适应' })).toBe('适应');
    expect(exampleEn(w1)).toBe('Never abandon hope.');
    expect(exampleZh(w1)).toBe('永远不要放弃希望。');
    expect(hasExample(w1)).toBe(true);
    expect(exampleEn({ example: 'only en' })).toBe('only en');
    expect(exampleZh({ example: 'only en' })).toBe('');
    expect(hasExample({ example: '' })).toBe(false);
    expect(hasExample({ example: '   ||zh' })).toBe(false);
    expect(phraseEn(w1)).toBe('turn down');
    expect(phraseZh(w1)).toBe('拒绝；调小');
    expect(hasPhrase(w1)).toBe(true);
    expect(phraseEn({ phrases: 'only' })).toBe('only');
    expect(phraseZh({ phrases: 'only' })).toBe('');
    expect(hasPhrase({ phrases: '' })).toBe(false);
    expect(wordPhonetic(w1, 'US')).toBe('əˈdæpt');
    expect(wordPhonetic(w1, 'UK')).toBe('əˈdæpt-uk');
    expect(wordPhonetic({ phoneticUs: 'us', phoneticUk: '' }, 'UK')).toBe('us');
    expect(wordPhonetic({ phoneticUs: '', phoneticUk: 'uk' }, 'US')).toBe('uk');
    expect(EXAMPLE_SEP).toBe('||');
    expect(PHRASE_SEP).toBe('=');
  });

  it('stats helpers mirror Kotlin computed properties', () => {
    expect(dailyStat('2026-12-02', 10, 7)).toEqual({ date: '2026-12-02', answered: 10, correct: 7, accuracy: 70 });
    expect(dailyStat('2026-12-02', 0, 0).accuracy).toBe(0);
    expect(dailyStat('2026-12-02', 3, 2).accuracy).toBe(66);
    const pack = emptyDailyPack();
    expect(pack).toEqual({ due: [], mistakes: [], fresh: [] });
    const filled = { due: [1, 2], mistakes: [3], fresh: [4, 5] };
    expect(dailyPackWordIds(filled)).toEqual([1, 2, 3, 4, 5]);
    expect(dailyPackTotal(filled)).toBe(5);
    expect(dailyPackTotal(emptyDailyPack())).toBe(0);
    expect(emptyMasteryStats()).toEqual({
      total: 0,
      fresh: 0,
      learning: 0,
      familiar: 0,
      mastered: 0,
      untouched: 0,
    });
  });
});

describe('models · QuizItem / phrase & rare types', () => {
  it('makeQuizItem fills Android defaults and honours extras', () => {
    const w = createWord({ id: 1, bookId: 1, ord: 1, word: 'adapt', pos: 'v.', meaning: '适应' });
    const item = makeQuizItem(w, 'prompt', 'answer');
    expect(item).toEqual({
      word: w,
      prompt: 'prompt',
      answer: 'answer',
      options: [],
      correctOption: -1,
      spell: false,
      mode: 'EN_ZH',
      accept: [],
      longPrompt: false,
      firstTime: false,
      optionMeanings: [],
      optionWords: [],
      flashcard: false,
      confusablePartner: null,
      phraseGroup: null,
      phraseAnswer: null,
      phraseKey: null,
      phraseKind: null,
      collocation: null,
      phraseStarred: false,
      rareEntry: null,
    });
    const extraWord = createWord({ id: 2, bookId: 1, ord: 2, word: 'adopt', pos: 'v.', meaning: '采纳' });
    const custom = makeQuizItem(w, 'p', 'a', {
      options: ['a', 'b'],
      correctOption: 0,
      spell: true,
      mode: 'ZH_EN',
      accept: ['x'],
      longPrompt: true,
      firstTime: true,
      optionMeanings: ['甲', '乙'],
      optionWords: [w, extraWord],
      flashcard: true,
      confusablePartner: extraWord,
    });
    expect(custom.options).toEqual(['a', 'b']);
    expect(custom.correctOption).toBe(0);
    expect(custom.spell).toBe(true);
    expect(custom.mode).toBe('ZH_EN');
    expect(custom.accept).toEqual(['x']);
    expect(custom.longPrompt).toBe(true);
    expect(custom.optionMeanings).toEqual(['甲', '乙']);
    expect(custom.optionWords).toEqual([w, extraWord]);
    expect(custom.confusablePartner).toBe(extraWord);
    // makeQuizItem returns fresh arrays each call (no shared mutable defaults).
    const again = makeQuizItem(w, 'p', 'a');
    item.options.push('mutated');
    item.accept.push('mutated');
    expect(again.options).toEqual([]);
    expect(again.accept).toEqual([]);
  });

  it('rareWithPosOf / createRareMeaningEntry compute the polymorphic label', () => {
    expect(rareWithPosOf({ rarePos: 'v.', rareZh: '演讲' })).toBe('v. 演讲');
    expect(rareWithPosOf({ rarePos: '', rareZh: '演讲' })).toBe('演讲');
    expect(rareWithPosOf({ rarePos: '  ', rareZh: '演讲' })).toBe('演讲');
    expect(rareWithPosOf({ rarePos: ' v. ', rareZh: '演讲' })).toBe('v. 演讲');
    const e = createRareMeaningEntry({
      word: 'address',
      common: 'n. 地址',
      rarePos: 'v.',
      rareZh: '演讲；处理',
      exEn: 'A.',
      exZh: '甲',
    });
    expect(e.rareWithPos).toBe('v. 演讲；处理');
    const e2 = createRareMeaningEntry({
      word: 'book',
      common: 'n. 书',
      rarePos: '',
      rareZh: '预订',
      exEn: 'B.',
      exZh: '乙',
    });
    expect(e2.rareWithPos).toBe('预订');
    const explicit = createRareMeaningEntry({
      word: 'book',
      common: 'n. 书',
      rarePos: 'v.',
      rareZh: '预订',
      exEn: 'B.',
      exZh: '乙',
      rareWithPos: 'custom',
    });
    expect(explicit.rareWithPos).toBe('custom');
  });
});

describe('models · metadata contract', () => {
  it('defines 14 practice modes in Android order with matching metadata', () => {
    expect(PRACTICE_MODES).toHaveLength(14);
    expect(PRACTICE_MODES).toEqual([
      'FLASHCARD',
      'CONFUSABLE',
      'PHRASE_DISTINCTION',
      'COLLOCATION',
      'PHRASE_FLASHCARD',
      'RARE_MEANING',
      'EN_ZH',
      'ZH_EN',
      'ZH_EN_SPELL',
      'LISTEN_SPELL',
      'LISTEN_ZH',
      'EX_SPELL',
      'FORM',
      'MIXED',
    ]);
    expect(Object.keys(PRACTICE_MODE_META)).toEqual(PRACTICE_MODES);
    for (const mode of PRACTICE_MODES) {
      expect(PRACTICE_MODE_META[mode]).toBeTruthy();
      expect(modeNeedsTts(mode)).toBe(mode === 'LISTEN_SPELL' || mode === 'LISTEN_ZH');
    }
    expect(FEATURED_MODES).toEqual(['FLASHCARD', 'CONFUSABLE', 'PHRASE_DISTINCTION', 'RARE_MEANING', 'EN_ZH', 'ZH_EN_SPELL']);
    expect(ACCENTS).toEqual(['US', 'UK']);
    expect(REVIEW_RATINGS).toEqual(['KNOW', 'FUZZY', 'FORGOT']);
    expect(WORD_FILTERS).toEqual(['ALL', 'STARRED', 'MISTAKES', 'BLOCKED', 'LEARNED']);
    expect(APP_VERSION).toBe('2.2.6');
  });

  it('settings defaults match Android contract', () => {
    expect(SETTINGS_DEFAULTS.dailyGoal).toBe(30);
    expect(SETTINGS_DEFAULTS.newQuota).toBe(20);
    expect(SETTINGS_DEFAULTS.reviewQuota).toBe(30);
    expect(SETTINGS_DEFAULTS.mistakeQuota).toBe(10);
    expect(SETTINGS_DEFAULTS.accent).toBe('US');
    expect(SETTINGS_DEFAULTS.knownBehavior).toBe('ENTER_REVIEW');
    expect(SETTINGS_DEFAULTS.varyDistractors).toBe(true);
    expect(SETTINGS_DEFAULTS.autoBackupEnabled).toBe(true);
    expect(SETTINGS_DEFAULTS.backupIntervalHours).toBe(6);
    expect(SETTINGS_DEFAULTS.backupKeepCount).toBe(3);
    expect(SETTINGS_DEFAULTS.selectedBookId).toBe(-1);
    expect(SETTINGS_DEFAULTS.themeMode).toBe('SYSTEM');
    expect(SETTINGS_DEFAULTS.colorPalette).toBe('INDIGO_MIST');
    expect(SETTINGS_DEFAULTS.practiceOrder).toBe('SHUFFLE');
    expect(SETTINGS_DEFAULTS.featuredModes).toEqual(FEATURED_MODES);
    expect(SETTINGS_DEFAULTS.keepMistakesPermanently).toBe(false);
  });
});
