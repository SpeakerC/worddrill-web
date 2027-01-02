import { describe, expect, it } from 'vitest';
import {
  PRACTICE_MODE_META,
  createSeededRandom,
  createWord,
  makeQuizItem,
  type PracticeMode,
  type Word,
} from './models';
import {
  BASIC_MIXED_MODES,
  BASIC_MIXED_MODES_NO_TTS,
  FAST_ANSWER_MS,
  MIXED_MODES,
  MIXED_MODES_NO_TTS,
  OPTION_COUNT,
  QuizEngine,
  longHashCode,
  type ExampleBlank,
} from './quizEngine';

const w = (id: number, word: string, pos: string, meaning: string, example = '', extra: Partial<Word> = {}): Word =>
  createWord({ id, bookId: 1, ord: id, word, pos, meaning, example, ...extra });

function sampleWords(): Word[] {
  return [
    w(1, 'abandon', 'v.', '放弃；遗弃', 'Never abandon hope.||永远不要放弃希望。'),
    w(2, 'ability', 'n.', '能力；才能', 'She has the ability to succeed.||她有成功的能力。'),
    w(3, 'absent', 'adj.', '缺席的'),
    w(4, 'absorb', 'v.', '吸收'),
    w(5, 'child', 'n.', '孩子'),
  ];
}

describe('QuizEngine (ported QuizEngineTest + 12-mode coverage)', () => {
  it('builds EN_ZH items, EX_SPELL/FORM items and diagnostics (Kotlin test)', () => {
    const pool = sampleWords();
    const items = QuizEngine.build(pool, pool, 4, 'EN_ZH', createSeededRandom(1));
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.mode).toBe('EN_ZH');
      expect(item.options).toHaveLength(OPTION_COUNT);
      expect(item.optionWords).toHaveLength(OPTION_COUNT);
      expect(item.answer).toBe(item.options[item.correctOption]);
      expect(item.prompt).toBe(item.word.word);
      expect(item.answer).toBe(
        item.word.pos.trim() ? `${item.word.pos} ${item.word.meaning}` : item.word.meaning,
      );
      expect(item.optionMeanings).toEqual([]);
      expect(new Set(item.options).size).toBe(OPTION_COUNT);
    }

    const exItem = QuizEngine.makeItem(pool[0]!, pool, 'EX_SPELL', createSeededRandom(1));
    expect(exItem.longPrompt).toBe(true);
    expect(exItem.mode).toBe('EX_SPELL');
    expect(exItem.spell).toBe(true);
    expect(exItem.answer).toBe('abandon');
    expect(exItem.prompt).toBe('永远不要放弃希望。\nNever ____ hope.');
    expect(exItem.accept).toEqual(['abandon']);
    expect(QuizEngine.isAcceptable('abandon', exItem.answer, exItem.accept)).toBe(true);

    const formItem = QuizEngine.makeItem(pool[4]!, pool, 'FORM', createSeededRandom(1));
    expect(formItem.answer).toBe('children');
    expect(formItem.mode).toBe('FORM');
    expect(formItem.spell).toBe(true);
    expect(formItem.prompt).toBe('「child」的复数');

    expect(QuizEngine.diagnose('recieve', 'receive')).not.toBeNull();
    expect(QuizEngine.diagnose('receive', 'receive')).toBeNull();
    expect(QuizEngine.hint('pick up')).toContain('/');
    expect(QuizEngine.isFast(2500, true)).toBe(true);
    expect(QuizEngine.isFast(3500, true)).toBe(false);
  });

  it('mixed respects TTS and rich flags (Kotlin test)', () => {
    const pool = sampleWords();
    const pickedNoTts = QuizEngine.pickMixed(pool[2]!, false, false);
    expect(PRACTICE_MODE_META[pickedNoTts].needsTts).toBe(false);
    expect(pickedNoTts).not.toBe('EX_SPELL');
    expect(pickedNoTts).toBe('EN_ZH');
  });

  it('builds flashcard and confusable items (Kotlin test)', () => {
    const adapt = w(1, 'adapt', 'v.', '适应', '', { note: 'ad+apt 适合' });
    const adopt = w(2, 'adopt', 'v.', '采纳；收养');
    const absent = w(3, 'absent', 'adj.', '缺席的');
    const absorb = w(4, 'absorb', 'v.', '吸收');
    const pool = [adapt, adopt, absent, absorb];

    const flashItem = QuizEngine.makeItem(adapt, pool, 'FLASHCARD', createSeededRandom(1));
    expect(flashItem.flashcard).toBe(true);
    expect(flashItem.prompt).toBe('adapt');
    expect(flashItem.answer).toBe('v. 适应');
    expect(flashItem.word.note).toBe('ad+apt 适合');
    expect(flashItem.options).toEqual([]);
    expect(flashItem.optionWords).toEqual([]);
    expect(flashItem.confusablePartner?.word).toBe('adopt');

    const confusableItem = QuizEngine.makeItem(adapt, pool, 'CONFUSABLE', createSeededRandom(1));
    expect(confusableItem.optionWords).toHaveLength(4);
    expect(confusableItem.answer).toBe('adapt');
    expect(confusableItem.options[confusableItem.correctOption]).toBe('adapt');
    expect(confusableItem.optionWords.some((x) => x.word === 'adopt')).toBe(true);
    expect(confusableItem.mode).toBe('CONFUSABLE');
    expect(confusableItem.confusablePartner?.word).toBe('adopt');
    expect(confusableItem.optionMeanings).toHaveLength(4);
    expect(confusableItem.optionMeanings).toContain('v. 适应');
    expect(new Set(confusableItem.options).size).toBe(4);
  });
});

describe('QuizEngine module constants & hashing', () => {
  it('exposes Android constants and mixed mode lists in order', () => {
    expect(OPTION_COUNT).toBe(4);
    expect(QuizEngine.OPTION_COUNT).toBe(4);
    expect(QuizEngine.BLANK).toBe('____');
    expect(QuizEngine.FAST_ANSWER_MS).toBe(3000);
    expect(FAST_ANSWER_MS).toBe(3000);
    expect(MIXED_MODES).toEqual([
      'EN_ZH',
      'ZH_EN',
      'ZH_EN_SPELL',
      'LISTEN_SPELL',
      'LISTEN_ZH',
      'EX_SPELL',
    ]);
    expect(MIXED_MODES_NO_TTS).toEqual(['EN_ZH', 'ZH_EN', 'ZH_EN_SPELL', 'EX_SPELL']);
    expect(BASIC_MIXED_MODES).toEqual(['EN_ZH', 'ZH_EN', 'ZH_EN_SPELL', 'LISTEN_SPELL', 'LISTEN_ZH']);
    expect(BASIC_MIXED_MODES_NO_TTS).toEqual(['EN_ZH', 'ZH_EN', 'ZH_EN_SPELL']);
    expect(QuizEngine.MIXED_MODES).toBe(MIXED_MODES);
    expect(QuizEngine.MIXED_MODES_NO_TTS).toBe(MIXED_MODES_NO_TTS);
    expect(QuizEngine.BASIC_MIXED_MODES).toBe(BASIC_MIXED_MODES);
    expect(QuizEngine.BASIC_MIXED_MODES_NO_TTS).toBe(BASIC_MIXED_MODES_NO_TTS);
  });

  it('longHashCode mirrors Java/Kotlin Long.hashCode xor-fold', () => {
    expect(longHashCode(0)).toBe(0);
    expect(longHashCode(1)).toBe(1);
    expect(longHashCode(42)).toBe(42);
    expect(longHashCode(2147483647)).toBe(2147483647);
    // Negative longs: xor with high 32 bits (0xFFFFFFFF).
    expect(longHashCode(-1)).toBe(0);
    expect(longHashCode(-2)).toBe(1);
    expect(longHashCode(-3)).toBe(2);
    expect(longHashCode(-2147483648)).toBe(2147483647);
    // > 2^31 folds high bits down.
    expect(longHashCode(4294967296)).toBe(1);
    expect(longHashCode(4294967297)).toBe(0);
    expect(longHashCode(2 ** 40 + 5)).toBe(261);
  });
});

describe('QuizEngine pickMixed determinism', () => {
  const pool = sampleWords();

  it('selects stable modes per word id without any RNG', () => {
    expect(QuizEngine.pickMixed(pool[0]!, true, true)).toBe('ZH_EN');
    expect(QuizEngine.pickMixed(pool[1]!, true, true)).toBe('ZH_EN_SPELL');
    expect(QuizEngine.pickMixed(pool[2]!, true, true)).toBe('LISTEN_SPELL');
    expect(QuizEngine.pickMixed(pool[3]!, true, true)).toBe('LISTEN_ZH');
    expect(QuizEngine.pickMixed(pool[4]!, true, true)).toBe('EN_ZH');
    for (const word of pool) {
      const mode = QuizEngine.pickMixed(word, true, true);
      for (let i = 0; i < 20; i++) expect(QuizEngine.pickMixed(word, true, true)).toBe(mode);
    }
  });

  it('derives mode from word.id alone (same id, different text => same mode)', () => {
    const a = w(3, 'absent', 'adj.', '缺席的');
    const b = w(3, 'another', 'n.', '另一个');
    expect(QuizEngine.pickMixed(a, true, true)).toBe(QuizEngine.pickMixed(b, true, true));
    const c = w(4, 'absent', 'adj.', '缺席的');
    expect(QuizEngine.pickMixed(c, true, true)).toBe('LISTEN_ZH');
  });

  it('honours ttsEnabled and allowRichModes', () => {
    // No TTS, rich allowed: [EN_ZH, ZH_EN, ZH_EN_SPELL, EX_SPELL]; abandon has an example.
    expect(QuizEngine.pickMixed(pool[0]!, false, true)).toBe('ZH_EN');
    expect(QuizEngine.pickMixed(pool[1]!, false, true)).toBe('ZH_EN_SPELL');
    // absent has no example -> EX_SPELL removed -> 3 modes, 3 % 3 = 0.
    expect(QuizEngine.pickMixed(pool[2]!, false, true)).toBe('EN_ZH');
    expect(QuizEngine.pickMixed(pool[3]!, false, true)).toBe('ZH_EN');
    expect(QuizEngine.pickMixed(pool[4]!, false, true)).toBe('ZH_EN_SPELL');

    // Rich disabled, TTS on: BASIC_MIXED_MODES (no EX_SPELL). absent -> 3 % 5.
    expect(QuizEngine.pickMixed(pool[2]!, true, false)).toBe('LISTEN_SPELL');
    expect(QuizEngine.pickMixed(pool[4]!, true, false)).toBe('EN_ZH');

    // Rich disabled, TTS off: [EN_ZH, ZH_EN, ZH_EN_SPELL].
    expect(QuizEngine.pickMixed(pool[2]!, false, false)).toBe('EN_ZH');
    expect(QuizEngine.pickMixed(pool[3]!, false, false)).toBe('ZH_EN');
    expect(QuizEngine.pickMixed(pool[4]!, false, false)).toBe('ZH_EN_SPELL');
  });

  it('drops EX_SPELL when the example cannot be blanked', () => {
    const weird = w(6, 'weird', 'adj.', '奇怪的', 'Nothing matches here.||这里什么都没匹配。');
    // 6 modes -> 5 after EX_SPELL removal; 6 % 5 = 1 -> ZH_EN.
    expect(QuizEngine.pickMixed(weird, true, true)).toBe('ZH_EN');
    const word = w(7, 'seventh', 'n.', '第七', 'The seventh day.||第七天。');
    // 7 % 6 = 1 -> ZH_EN (EX_SPELL kept).
    expect(QuizEngine.pickMixed(word, true, true)).toBe('ZH_EN');
  });
});

describe('QuizEngine selectWords / buildItems / build', () => {
  const pool = sampleWords();

  it('selectWords filters usable words per mode and dedupes by id', () => {
    expect(QuizEngine.selectWords([], 5, 'EN_ZH')).toEqual([]);
    expect(QuizEngine.selectWords(pool, 0, 'EN_ZH')).toEqual([]);
    expect(QuizEngine.selectWords(pool, -3, 'EN_ZH')).toEqual([]);
    expect(QuizEngine.selectWords(pool, 10, 'EN_ZH', createSeededRandom(1)).map((x) => x.id).sort()).toEqual([
      1, 2, 3, 4, 5,
    ]);

    // EX_SPELL only keeps words with a blankable example.
    expect(QuizEngine.selectWords(pool, 10, 'EX_SPELL', createSeededRandom(1)).map((x) => x.word).sort()).toEqual([
      'abandon',
      'ability',
    ]);
    // FORM keeps words with a generated form question: regular verbs (abandon/absorb) + child.
    expect(
      QuizEngine.selectWords(pool, 10, 'FORM', createSeededRandom(1))
        .map((x) => x.word)
        .sort(),
    ).toEqual(['abandon', 'absorb', 'child']);

    // allowRichModes=false falls back EX_SPELL/FORM -> EN_ZH before filtering.
    expect(QuizEngine.selectWords(pool, 10, 'EX_SPELL', createSeededRandom(1), false)).toHaveLength(5);
    expect(QuizEngine.selectWords(pool, 10, 'FORM', createSeededRandom(1), false)).toHaveLength(5);

    // Dedupe by id after shuffle.
    const dup = [w(1, 'one', 'n.', '一'), w(1, 'uno', 'n.', '一'), w(2, 'two', 'n.', '二')];
    const picked = QuizEngine.selectWords(dup, 10, 'EN_ZH', createSeededRandom(5));
    expect(picked.map((x) => x.id).sort()).toEqual([1, 2]);
    expect(chosenCount(dup, picked)).toBe(2);
  });

  it('selectWords CONFUSABLE prefers words with a partner, falls back to the whole pool', () => {
    const adapt = w(1, 'adapt', 'v.', '适应');
    const adopt = w(2, 'adopt', 'v.', '采纳');
    const absent = w(3, 'absent', 'adj.', '缺席的');
    const absorb = w(4, 'absorb', 'v.', '吸收');
    const withPairs = QuizEngine.selectWords([adapt, adopt, absent, absorb], 10, 'CONFUSABLE', createSeededRandom(1));
    expect(withPairs.map((x) => x.word).sort()).toEqual(['adapt', 'adopt']);

    const apple = w(10, 'apple', 'n.', '苹果');
    const book = w(11, 'book', 'n.', '书');
    const cat = w(12, 'cat', 'n.', '猫');
    const dog = w(13, 'dog', 'n.', '狗');
    const egg = w(14, 'egg', 'n.', '蛋');
    const fish = w(15, 'fish', 'n.', '鱼');
    const noPairsPool = [apple, book, cat, dog, egg, fish];
    const fallback = QuizEngine.selectWords(noPairsPool, 10, 'CONFUSABLE', createSeededRandom(1));
    expect(fallback.map((x) => x.id).sort()).toEqual([10, 11, 12, 13, 14, 15]);
  });

  it('buildItems empty words -> empty list', () => {
    expect(QuizEngine.buildItems([], pool, 'EN_ZH')).toEqual([]);
  });

  it('MIXED buildItems picks stable item modes for each word', () => {
    const items = QuizEngine.buildItems(pool, pool, 'MIXED', createSeededRandom(3));
    expect(items).toHaveLength(5);
    const byId = new Map(items.map((it) => [it.word.id, it]));

    const abandon = byId.get(1)!;
    expect(abandon.mode).toBe('ZH_EN');
    expect(abandon.prompt).toBe('v. 放弃；遗弃');
    expect(abandon.answer).toBe('abandon');
    expect(abandon.options).toHaveLength(4);
    expect(abandon.optionMeanings).toHaveLength(4);
    expect(abandon.optionWords).toHaveLength(4);
    expect(abandon.options[abandon.correctOption]).toBe('abandon');

    const ability = byId.get(2)!;
    expect(ability.mode).toBe('ZH_EN_SPELL');
    expect(ability.spell).toBe(true);
    expect(ability.prompt).toBe('n. 能力；才能');
    expect(ability.answer).toBe('ability');
    expect(ability.options).toEqual([]);

    const absent = byId.get(3)!;
    expect(absent.mode).toBe('LISTEN_SPELL');
    expect(absent.spell).toBe(true);
    expect(absent.prompt).toBe('点这里再听一遍');
    expect(absent.answer).toBe('absent');

    const absorb = byId.get(4)!;
    expect(absorb.mode).toBe('LISTEN_ZH');
    expect(absorb.prompt).toBe('点这里再听一遍');
    expect(absorb.answer).toBe('v. 吸收');
    expect(absorb.options).toHaveLength(4);
    expect(absorb.optionMeanings).toEqual([]);

    const child = byId.get(5)!;
    expect(child.mode).toBe('EN_ZH');
    expect(child.prompt).toBe('child');
    expect(child.answer).toBe('n. 孩子');
    expect(child.options).toHaveLength(4);

    for (const item of items) {
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, true, true));
    }
  });

  it('MIXED honours ttsEnabled=false and allowRichModes=false', () => {
    const noTts = QuizEngine.buildItems(pool, pool, 'MIXED', createSeededRandom(3), false, true);
    for (const item of noTts) {
      expect(PRACTICE_MODE_META[item.mode].needsTts).toBe(false);
      expect(['EN_ZH', 'ZH_EN', 'ZH_EN_SPELL', 'EX_SPELL']).toContain(item.mode);
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, false, true));
    }
    const noRich = QuizEngine.buildItems(pool, pool, 'MIXED', createSeededRandom(3), true, false);
    for (const item of noRich) {
      expect(item.mode).not.toBe('EX_SPELL');
      expect(item.mode).not.toBe('FORM');
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, true, false));
    }
    const neither = QuizEngine.buildItems(pool, pool, 'MIXED', createSeededRandom(3), false, false);
    for (const item of neither) {
      expect(['EN_ZH', 'ZH_EN', 'ZH_EN_SPELL']).toContain(item.mode);
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, false, false));
    }
  });

  it('allowRichModes=false turns EX_SPELL and FORM into EN_ZH items', () => {
    const ex = QuizEngine.buildItems(pool, pool, 'EX_SPELL', createSeededRandom(1), true, false);
    expect(ex).toHaveLength(5);
    for (const item of ex) {
      expect(item.mode).toBe('EN_ZH');
      expect(item.spell).toBe(false);
      expect(item.options).toHaveLength(4);
    }
    const form = QuizEngine.buildItems(pool, pool, 'FORM', createSeededRandom(1), true, false);
    expect(form).toHaveLength(5);
    for (const item of form) {
      expect(item.mode).toBe('EN_ZH');
      expect(item.answer).toBe(
        item.word.pos.trim() ? `${item.word.pos} ${item.word.meaning}` : item.word.meaning,
      );
    }
  });

  it('build() selects words then builds items; MIXED is stable per word', () => {
    const built = QuizEngine.build(pool, pool, 5, 'MIXED', createSeededRandom(11));
    expect(built).toHaveLength(5);
    expect(new Set(built.map((it) => it.word.id)).size).toBe(5);
    for (const item of built) {
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, true, true));
    }
    const again = QuizEngine.build(pool, pool, 5, 'MIXED', createSeededRandom(11));
    // Same seed yields the same selection and options; modes are id-stable.
    expect(again.map((it) => [it.word.id, it.mode, it.options])).toEqual(
      built.map((it) => [it.word.id, it.mode, it.options]),
    );
    expect(QuizEngine.build([], [], 5, 'EN_ZH')).toEqual([]);
    expect(QuizEngine.build(pool, pool, 0, 'EN_ZH')).toEqual([]);
  });
});

describe('QuizEngine makeItem per mode & fallbacks', () => {
  const pool = sampleWords();
  const adapt = w(1, 'adapt', 'v.', '适应');
  const adopt = w(2, 'adopt', 'v.', '采纳');
  const absent = w(3, 'absent', 'adj.', '缺席的');
  const absorb = w(4, 'absorb', 'v.', '吸收');
  const cpool = [adapt, adopt, absent, absorb];

  it('ZH_EN_SPELL and LISTEN_SPELL', () => {
    const zhSpell = QuizEngine.makeItem(pool[0]!, pool, 'ZH_EN_SPELL', createSeededRandom(1));
    expect(zhSpell).toMatchObject({
      spell: true,
      mode: 'ZH_EN_SPELL',
      prompt: 'v. 放弃；遗弃',
      answer: 'abandon',
    });
    expect(zhSpell.options).toEqual([]);
    expect(zhSpell.optionWords).toEqual([]);
    expect(zhSpell.accept).toEqual([]);

    const listenSpell = QuizEngine.makeItem(pool[0]!, pool, 'LISTEN_SPELL', createSeededRandom(1));
    expect(listenSpell).toMatchObject({
      spell: true,
      mode: 'LISTEN_SPELL',
      prompt: '点这里再听一遍',
      answer: 'abandon',
    });
    expect(listenSpell.options).toEqual([]);
  });

  it('ZH_EN fills options, optionMeanings and optionWords', () => {
    const item = QuizEngine.makeItem(pool[0]!, pool, 'ZH_EN', createSeededRandom(2));
    expect(item.mode).toBe('ZH_EN');
    expect(item.prompt).toBe('v. 放弃；遗弃');
    expect(item.answer).toBe('abandon');
    expect(item.options).toHaveLength(4);
    expect(item.options[item.correctOption]).toBe('abandon');
    expect(item.optionMeanings).toHaveLength(4);
    expect(item.optionMeanings).toContain('v. 放弃；遗弃');
    expect(item.optionWords).toHaveLength(4);
    expect(item.optionWords[item.correctOption]!.id).toBe(1);
    expect(new Set(item.options).size).toBe(4);
  });

  it('LISTEN_ZH behaves like EN_ZH but with listen prompt', () => {
    const item = QuizEngine.makeItem(pool[0]!, pool, 'LISTEN_ZH', createSeededRandom(2));
    expect(item.mode).toBe('LISTEN_ZH');
    expect(item.prompt).toBe('点这里再听一遍');
    expect(item.answer).toBe('v. 放弃；遗弃');
    expect(item.options).toHaveLength(4);
    expect(item.options[item.correctOption]).toBe(item.answer);
    expect(item.optionMeanings).toEqual([]);
  });

  it('EN_ZH excludes ambiguous distractors and still fills 4 options', () => {
    const target = w(1, 'abandon', 'v.', '放弃；遗弃');
    const local = [
      target,
      w(2, 'quit', 'v.', '放弃'),
      w(3, 'forsake', 'v.', '放弃；遗弃'),
      w(4, 'leave', 'v.', '离开'),
      w(5, 'forget', 'v.', '忘记'),
      w(6, 'ignore', 'v.', '忽视'),
    ];
    const item = QuizEngine.makeItem(target, local, 'EN_ZH', createSeededRandom(1));
    expect(item.options).toHaveLength(4);
    expect(item.options).toContain('v. 放弃；遗弃');
    for (const opt of item.options) {
      expect(opt).not.toBe('v. 放弃');
    }
    expect(new Set(item.options).size).toBe(4);
  });

  it('EX_SPELL blanking accepts both inflected token and base word', () => {
    const word = w(1, 'abandon', 'v.', '放弃', 'She abandoned the plan.||她放弃了计划。');
    const item = QuizEngine.makeItem(word, [word, ...pool], 'EX_SPELL', createSeededRandom(1));
    expect(item.mode).toBe('EX_SPELL');
    expect(item.answer).toBe('abandoned');
    expect(item.prompt).toBe('她放弃了计划。\nShe ____ the plan.');
    expect(item.accept).toEqual(['abandon']);
    expect(QuizEngine.isAcceptable('abandoned', item.answer, item.accept)).toBe(true);
    expect(QuizEngine.isAcceptable('abandon', item.answer, item.accept)).toBe(true);
    expect(QuizEngine.isAcceptable('abandond', item.answer, item.accept)).toBe(false);
  });

  it('EX_SPELL uses fallback Chinese hint when exZh is blank, and falls back to EN_ZH when no blank', () => {
    const noZh = w(1, 'abandon', 'v.', '放弃', 'Never abandon hope.');
    const item = QuizEngine.makeItem(noZh, [noZh, ...pool], 'EX_SPELL', createSeededRandom(1));
    expect(item.prompt).toBe('把这句话补完整\nNever ____ hope.');
    expect(item.answer).toBe('abandon');

    const noExample = pool[2]!;
    const fallback = QuizEngine.makeItem(noExample, pool, 'EX_SPELL', createSeededRandom(1));
    expect(fallback.mode).toBe('EN_ZH');
    expect(fallback.prompt).toBe('absent');
    expect(fallback.answer).toBe('adj. 缺席的');
    expect(fallback.options).toHaveLength(4);
  });

  it('FORM falls back to ZH_EN_SPELL when no form question can be generated', () => {
    const child = pool[4]!;
    const form = QuizEngine.makeItem(child, pool, 'FORM', createSeededRandom(1));
    expect(form.mode).toBe('FORM');
    expect(form.prompt).toBe('「child」的复数');
    expect(form.answer).toBe('children');
    expect(form.spell).toBe(true);
    expect(form.accept).toEqual([]);

    const ability = pool[1]!;
    const fallback = QuizEngine.makeItem(ability, pool, 'FORM', createSeededRandom(1));
    expect(fallback.mode).toBe('ZH_EN_SPELL');
    expect(fallback.prompt).toBe('n. 能力；才能');
    expect(fallback.answer).toBe('ability');
    expect(fallback.spell).toBe(true);
  });

  it('PHRASE_DISTINCTION and RARE_MEANING fall back to EN_ZH inside makeItem', () => {
    for (const mode of ['PHRASE_DISTINCTION', 'RARE_MEANING'] as PracticeMode[]) {
      const item = QuizEngine.makeItem(pool[0]!, pool, mode, createSeededRandom(1));
      expect(item.mode).toBe('EN_ZH');
      expect(item.prompt).toBe('abandon');
      expect(item.answer).toBe('v. 放弃；遗弃');
      expect(item.options).toHaveLength(4);
      expect(item.phraseGroup).toBeNull();
      expect(item.rareEntry).toBeNull();
    }
  });

  it('MIXED direct makeItem uses pickMixed with TTS enabled (Kotlin behavior)', () => {
    const absentItem = QuizEngine.makeItem(pool[2]!, pool, 'MIXED', createSeededRandom(1));
    expect(absentItem.mode).toBe('LISTEN_SPELL');
    expect(absentItem.spell).toBe(true);
    const abandonItem = QuizEngine.makeItem(pool[0]!, pool, 'MIXED', createSeededRandom(1));
    expect(abandonItem.mode).toBe('ZH_EN');
    expect(abandonItem.answer).toBe('abandon');
    expect(abandonItem.options).toHaveLength(4);
  });

  it('FLASHCARD/FLASHCARD without partner: options empty, partner nullable', () => {
    const apple = w(10, 'apple', 'n.', '苹果');
    const book = w(11, 'book', 'n.', '书');
    const flash = QuizEngine.makeItem(apple, [apple, book], 'FLASHCARD', createSeededRandom(1));
    expect(flash.flashcard).toBe(true);
    expect(flash.mode).toBe('FLASHCARD');
    expect(flash.options).toEqual([]);
    expect(flash.confusablePartner).toBeNull();
    expect(flash.spell).toBe(false);
  });

  it('CONFUSABLE falls back to distractors and partner=null when no partner exists', () => {
    const apple = w(10, 'apple', 'n.', '苹果');
    const book = w(11, 'book', 'n.', '书');
    const cat = w(12, 'cat', 'n.', '猫');
    const dog = w(13, 'dog', 'n.', '狗');
    const egg = w(14, 'egg', 'n.', '蛋');
    const fish = w(15, 'fish', 'n.', '鱼');
    const local = [apple, book, cat, dog, egg, fish];
    const item = QuizEngine.makeItem(apple, local, 'CONFUSABLE', createSeededRandom(1));
    expect(item.mode).toBe('CONFUSABLE');
    expect(item.answer).toBe('apple');
    expect(item.options).toHaveLength(4);
    expect(item.optionWords).toHaveLength(4);
    expect(item.options[item.correctOption]).toBe('apple');
    expect(item.confusablePartner).toBeNull();
    expect(new Set(item.options).size).toBe(4);
  });
});

describe('QuizEngine blankExample', () => {
  it('blanks the first matching word including inflections, case-insensitively', () => {
    const cases: Array<[string, string, ExampleBlank | null]> = [
      ['Never abandon hope.', 'abandon', { line: 'Never ____ hope.', token: 'abandon' }],
      ['She abandoned the plan.', 'abandon', { line: 'She ____ the plan.', token: 'abandoned' }],
      ['Abandon ship!', 'abandon', { line: '____ ship!', token: 'Abandon' }],
      ['The cats ran.', 'cat', { line: 'The ____ ran.', token: 'cats' }],
      ['Never abandon', 'abandon', { line: 'Never ____', token: 'abandon' }],
      ['abandon', 'abandon', { line: '____', token: 'abandon' }],
      ['Please pick up the trash.', 'pick up', { line: 'Please ____ the trash.', token: 'pick up' }],
      ['It is well-known.', 'well-known', { line: 'It is ____.', token: 'well-known' }],
      // Trailing non-word chars cannot satisfy the trailing \b (same as Java/Kotlin).
      ['Learn c++ now.', 'c++', null],
      ['Use a.b now.', 'a.b', { line: 'Use ____ now.', token: 'a.b' }],
      // Only the first occurrence is blanked.
      ['abandon and abandon again', 'abandon', { line: '____ and abandon again', token: 'abandon' }],
    ];
    for (const [sentence, word, expected] of cases) {
      expect(QuizEngine.blankExample(sentence, word)).toEqual(expected);
    }
  });

  it('returns null for short words, blank sentences or unmatched words', () => {
    expect(QuizEngine.blankExample('I go home.', 'go')).toBeNull();
    expect(QuizEngine.blankExample('Abandon ship!', 'ab')).toBeNull();
    expect(QuizEngine.blankExample('', 'abandon')).toBeNull();
    expect(QuizEngine.blankExample('   ', 'abandon')).toBeNull();
    expect(QuizEngine.blankExample('Nothing here.', 'abandon')).toBeNull();
    expect(QuizEngine.blankExample('abandonment', 'abandon')).toEqual({
      line: '____',
      token: 'abandonment',
    });
  });
});

describe('QuizEngine answer checking, hints, timing and diagnosis', () => {
  it('normalizes and checks answers', () => {
    expect(QuizEngine.normalize('  Hello   World  ')).toBe('hello world');
    expect(QuizEngine.normalize('A\tB\nC')).toBe('a b c');
    expect(QuizEngine.isCorrect(' Hello  World ', 'hello world')).toBe(true);
    expect(QuizEngine.isCorrect('HELLO', 'hello')).toBe(true);
    expect(QuizEngine.isCorrect('hello', 'hello')).toBe(true);
    expect(QuizEngine.isCorrect('', '')).toBe(false);
    expect(QuizEngine.isCorrect('   ', 'hello')).toBe(false);
    expect(QuizEngine.isCorrect('hell o', 'hello')).toBe(false);
    expect(QuizEngine.isCorrect('hello!', 'hello')).toBe(false);
  });

  it('accepts alternate answers through accept list', () => {
    expect(QuizEngine.isAcceptable('color', 'colour', ['color'])).toBe(true);
    expect(QuizEngine.isAcceptable('colour', 'color', ['color', 'colour'])).toBe(true);
    expect(QuizEngine.isAcceptable('COLOUR', 'color', ['colour'])).toBe(true);
    expect(QuizEngine.isAcceptable('colr', 'color', ['colour'])).toBe(false);
    expect(QuizEngine.isAcceptable('', 'color', ['colour'])).toBe(false);
    expect(QuizEngine.isAcceptable('', '', [])).toBe(false);
  });

  it('produces hint skeletons', () => {
    expect(QuizEngine.hint('abandon')).toBe('a _ _ _ _ _ _');
    expect(QuizEngine.hint('pick up')).toBe('p _ _ _ / u _');
    expect(QuizEngine.hint('well-known')).toBe('w _ _ _ - k _ _ _ _');
    expect(QuizEngine.hint('a')).toBe('a');
    expect(QuizEngine.hint('')).toBe('');
    expect(QuizEngine.hint('a b')).toBe('a / b');
    expect(QuizEngine.hint('x-y')).toBe('x - y');
  });

  it('isFast requires correct and elapsed within 0..3000ms inclusive', () => {
    expect(QuizEngine.isFast(0, true)).toBe(true);
    expect(QuizEngine.isFast(2500, true)).toBe(true);
    expect(QuizEngine.isFast(3000, true)).toBe(true);
    expect(QuizEngine.isFast(3001, true)).toBe(false);
    expect(QuizEngine.isFast(-1, true)).toBe(false);
    expect(QuizEngine.isFast(100, false)).toBe(false);
    expect(QuizEngine.isFast(0, false)).toBe(false);
    expect(QuizEngine.isFast(99999, false)).toBe(false);
  });

  it('diagnose returns null for correct/empty input', () => {
    expect(QuizEngine.diagnose('receive', 'receive')).toBeNull();
    expect(QuizEngine.diagnose(' ReCeIvE ', 'receive')).toBeNull();
    expect(QuizEngine.diagnose('', 'receive')).toBeNull();
    expect(QuizEngine.diagnose('   ', 'receive')).toBeNull();
    expect(QuizEngine.diagnose('', '')).toBeNull();
  });

  it('diagnose mirrors Kotlin hint order', () => {
    // Space hint only fires when the letters are identical, i.e. only spacing differs.
    expect(QuizEngine.diagnose('abandon', 'a bandon')).toBe('空格位置不对；只差 1 个字母');
    expect(QuizEngine.diagnose('icecream', 'ice cream')).toBe('空格位置不对；只差 1 个字母');
    expect(QuizEngine.diagnose('ice cream', 'icecream')).toBe('空格位置不对；只差 1 个字母');
    // Common typos: distance hint first, then the most specific confusion hint.
    expect(QuizEngine.diagnose('recieve', 'receive')).toBe('差 2 个字母；ei 和 ie 记混了');
    expect(QuizEngine.diagnose('speling', 'spelling')).toBe('只差 1 个字母；l 要双写');
    expect(QuizEngine.diagnose('receiv', 'receive')).toBe('只差 1 个字母；后面还差 1 个字母');
  });

  it('diagnose reports remaining/missing letters and distance classes', () => {
    expect(QuizEngine.diagnose('pick', 'pick up')).toBe('差 3 个字母；后面还差 3 个字母');
    expect(QuizEngine.diagnose('pick up', 'pick')).toBe('差 3 个字母；多写了 3 个字母');
    expect(QuizEngine.diagnose('abcdefgh', 'a b c d e f g h')).toBe(
      '空格位置不对；和正确答案差 7 个字母',
    );
  });

  it('diagnose surfaces ie/ei, -tion/-sion, ph and double-letter hints', () => {
    const ei = QuizEngine.diagnose('please recieve', 'receive');
    expect(ei).not.toBeNull();
    expect(ei).toContain('ei 和 ie 记混了');
    expect(ei!.startsWith('和正确答案差')).toBe(true);

    const ie = QuizEngine.diagnose('please beleive', 'believe');
    expect(ie).toContain('ie 和 ei 记混了');

    const tion = QuizEngine.diagnose('say aksion', 'action');
    expect(tion).toContain('是 -tion 不是 -sion');

    const sion = QuizEngine.diagnose('say mention', 'version');
    expect(sion).toContain('是 -sion 不是 -tion');

    const ph = QuizEngine.diagnose('my fone', 'phone');
    expect(ph).toContain('ph 发 /f/ 音，别写成 f');

    const dbl = QuizEngine.diagnose('is runing', 'running');
    expect(dbl).toContain('n 要双写');
  });

  it('editDistance and similarLength delegate to TextDistance', () => {
    expect(QuizEngine.editDistance('kitten', 'sitting')).toBe(3);
    expect(QuizEngine.editDistance('same', 'same')).toBe(0);
    expect(QuizEngine.similarLength('ab', 'abcd')).toBe(true);
    expect(QuizEngine.similarLength('ab', 'abcde')).toBe(false);
    expect(QuizEngine.similarLength('ab', 'abcde', 3)).toBe(true);
  });
});

describe('QuizEngine item shape defaults', () => {
  it('every generated item has all QuizItem fields defined with Android defaults', () => {
    const pool = sampleWords();
    const modes: PracticeMode[] = [
      'FLASHCARD',
      'CONFUSABLE',
      'PHRASE_DISTINCTION',
      'RARE_MEANING',
      'EN_ZH',
      'ZH_EN',
      'ZH_EN_SPELL',
      'LISTEN_SPELL',
      'LISTEN_ZH',
      'EX_SPELL',
      'FORM',
    ];
    for (const mode of modes) {
      const item = QuizEngine.makeItem(pool[0]!, pool, mode, createSeededRandom(1));
      expect(Object.keys(item).sort()).toEqual(
        [
          'accept',
          'answer',
          'collocation',
          'confusablePartner',
          'correctOption',
          'firstTime',
          'flashcard',
          'longPrompt',
          'mode',
          'optionMeanings',
          'optionWords',
          'options',
          'phraseAnswer',
          'phraseGroup',
          'phraseKey',
          'phraseKind',
          'phraseStarred',
          'prompt',
          'rareEntry',
          'spell',
          'word',
        ].sort(),
      );
      expect(item.firstTime).toBe(false);
      expect(item.phraseGroup).toBeNull();
      expect(item.phraseAnswer).toBeNull();
      expect(item.rareEntry).toBeNull();
    }
    // makeQuizItem defaults
    const base = makeQuizItem(w(1, 'x', 'n.', '一'), 'p', 'a');
    expect(base).toMatchObject({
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
      rareEntry: null,
    });
    expect(base.word.word).toBe('x');
    expect(base.prompt).toBe('p');
    expect(base.answer).toBe('a');
  });
});

describe('rc5 / 审计 F-02 F-14：FORM 备选答案、顺序出题与 ZH_EN 同义排除', () => {
  it('FORM passes accept alternatives (burnt/burned) and isAcceptable honors them', () => {
    const burn = w(1, 'burn', 'v.', '燃烧');
    const item = QuizEngine.makeItem(burn, [burn], 'FORM', createSeededRandom(1));
    expect(item.answer).toBe('burnt');
    expect(item.accept).toEqual(['burned']);
    expect(QuizEngine.isAcceptable('burnt', item.answer, item.accept)).toBe(true);
    expect(QuizEngine.isAcceptable('burned', item.answer, item.accept)).toBe(true);
    expect(QuizEngine.isAcceptable('burn', item.answer, item.accept)).toBe(false);
  });

  it('selectWords(shuffle=false) keeps pool order for 词库序/字母序/A→Z 与组卷顺序', () => {
    const pool = [w(1, 'alpha', 'n.', '甲'), w(2, 'beta', 'n.', '乙'), w(3, 'gamma', 'n.', '丙')];
    expect(QuizEngine.selectWords(pool, 2, 'EN_ZH', createSeededRandom(1), true, undefined, false).map((x) => x.id)).toEqual([1, 2]);
    expect(QuizEngine.selectWords(pool, 3, 'EN_ZH', createSeededRandom(1), true, undefined, false).map((x) => x.word)).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('ZH_EN fallback distractors skip synonyms with overlapping gloss', () => {
    const pool = [
      w(1, 'big', 'adj.', '大的'),
      w(2, 'large', 'adj.', '大的'),
      w(3, 'small', 'adj.', '小的'),
      w(4, 'tiny', 'adj.', '微小的'),
      w(5, 'huge', 'adj.', '巨大的'),
      w(6, 'vast', 'adj.', '广阔的'),
    ];
    for (let seed = 1; seed <= 12; seed += 1) {
      const item = QuizEngine.makeItem(pool[0]!, pool, 'ZH_EN', createSeededRandom(seed));
      expect(item.options).toHaveLength(4);
      expect(item.options[item.correctOption]).toBe('big');
      // 「large」与 big 释义完全相同，不应作为干扰项（否则同义也判错）
      expect(item.options).not.toContain('large');
    }
  });
});

/** Count how many of `items` appear in the original array by identity (not value). */
function chosenCount(original: Word[], picked: Word[]): number {
  let count = 0;
  for (const word of picked) {
    if (original.includes(word)) count += 1;
  }
  return count;
}
