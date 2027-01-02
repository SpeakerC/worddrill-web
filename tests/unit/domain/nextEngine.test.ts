import { describe, expect, it } from 'vitest';
import {
  NextCatalog,
  NextDays,
  NextPlanner,
  NextScheduler,
  createSeededRandom,
  emptyNextProgress,
  type CompactNextLexicon,
} from '../../../src/domain';

const SAMPLE_LEXICON: CompactNextLexicon = {
  format: 'wd-next-v2',
  bookId: 'gaokao_3500',
  words: [
    [
      'w_run',
      'run',
      'run',
      '/rʌn/',
      '/rʌn/',
      ['runs', 'ran', 'running'],
      'A1',
      1,
      [
        ['s_run_1', 'v.', 'common', 'to move fast on foot', '跑', 0, '', [['She runs every morning.', '她每天早上跑步。']]],
        ['s_run_2', 'v.', 'rare', 'to manage or operate a business', '经营', 0, '', [['He ran a small cafe for years.', '他经营一家小咖啡馆多年。']]],
      ],
      [
        ['p_run_out', 'run out of', 'to use all of something so none is left', '用完', 'We ran out of milk.', '我们牛奶喝光了。'],
      ],
    ],
    [
      'w_walk',
      'walk',
      'walk',
      '/wɔːk/',
      '/wɔːk/',
      ['walks', 'walked', 'walking'],
      'A1',
      1,
      [['s_walk_1', 'v.', 'common', 'to move forward by putting one foot ahead', '走', 0, '', [['They walked to school.', '他们步行去学校。']]]],
      [['p_walk_away', 'walk away', 'to leave a difficult situation calmly', '转身离开', 'She walked away calmly.', '她平静地走了。']],
    ],
    [
      'w_jump',
      'jump',
      'jump',
      '/dʒʌmp/',
      '/dʒʌmp/',
      ['jumps', 'jumped', 'jumping'],
      'A2',
      2,
      [['s_jump_1', 'v.', 'common', 'to push yourself off the ground into the air', '跳', 0, '', [['The cat jumped onto the desk.', '猫跳上了桌子。']]]],
      [['p_jump_in', 'jump in', 'to interrupt a conversation suddenly', '插话', 'He jumped in with a question.', '他插嘴提了个问题。']],
    ],
    [
      'w_swim',
      'swim',
      'swim',
      '/swɪm/',
      '/swɪm/',
      ['swims', 'swam', 'swimming'],
      'B1',
      2,
      [['s_swim_1', 'v.', 'common', 'to propel yourself through water', '游泳', 0, '', [['She swam across the pool.', '她游过了泳池。']]]],
      [['p_swim_by', 'swim against', 'to resist the majority opinion', '逆流而上', 'He swam against the tide.', '他逆流而上。']],
    ],
    [
      'w_colour',
      'colour',
      'colour',
      '/ˈkʌlər/',
      '/ˈkʌlə/',
      ['colours'],
      'A1',
      1,
      [['s_colour_1', 'n.', 'common', 'the appearance caused by reflected light', '颜色', 0, '', [['Blue is my favorite colour.', '蓝色是我最喜欢的颜色。']]]],
      [],
    ],
    [
      'w_centimetre',
      'centimetre',
      'centimetre',
      '/ˈsentɪmiːtər/',
      '/ˈsentɪmiːtə/',
      ['centimetres'],
      'B2',
      3,
      [['s_cm_1', 'n.', 'common', 'one hundredth of a metre in length', '厘米', 0, '', [['It is ten centimetres wide.', '它宽十厘米。']]]],
      [],
    ],
  ],
};

describe('NextCatalog', () => {
  const catalog = NextCatalog.parseCompact('gaokao_3500', SAMPLE_LEXICON);

  it('parses compact words, senses, phrases, and orderedSenses', () => {
    expect(catalog.words).toHaveLength(6);
    expect(catalog.senses).toHaveLength(7);
    // orderedSenses puts all first senses before second senses
    expect(catalog.orderedSenses[6]?.id).toBe('s_run_2');
  });

  it('resolves exact, inflected, possessive, and US/UK variant words', () => {
    expect(catalog.findWord('run')?.id).toBe('w_run');
    expect(catalog.findWord('running')?.id).toBe('w_run');
    expect(catalog.findWord('color')?.id).toBe('w_colour');
    expect(catalog.findWord('centimeters')?.id).toBe('w_centimetre');
    expect(catalog.findWord("cat's")).toBeNull();
  });

  it('generates meaning, listening, cloze, and phrase questions with 4 choices', () => {
    const rng = createSeededRandom(42);
    const run1 = catalog.sensesById.get('s_run_1')!;
    const meaning = catalog.generateMeaningQuestion(run1, rng)!;
    expect(meaning.options).toHaveLength(4);
    expect(meaning.options[meaning.answerIndex]).toBe(run1.definitionEn);

    const listenM = catalog.generateListenMeaningQuestion(run1, rng)!;
    expect(listenM.options).toHaveLength(4);

    const listenW = catalog.generateListenWordQuestion(run1, rng)!;
    expect(listenW.options).toHaveLength(4);
    expect(listenW.options[listenW.answerIndex]).toBe('run');

    const cloze = catalog.generateClozeChoiceQuestion(run1, rng)!;
    expect(cloze.options).toHaveLength(4);
    expect(cloze.options[cloze.answerIndex]?.toLowerCase()).toBe('runs');

    const spell = catalog.generateClozeSpellQuestion(run1)!;
    expect(spell.target.toLowerCase()).toBe('runs');

    const runWord = catalog.wordsById.get('w_run')!;
    const phr = catalog.generatePhraseQuestion(runWord, runWord.phrases[0]!, rng)!;
    expect(phr.options).toHaveLength(4);
    expect(phr.options[phr.answerIndex]).toBe(runWord.phrases[0]!.definitionEn);
  });
});

describe('NextScheduler & NextPlanner', () => {
  const catalog = NextCatalog.parseCompact('gaokao_3500', SAMPLE_LEXICON);

  it('unschedules mastered L7 senses (dueDay = null)', () => {
    const updated = NextScheduler.setLevel(emptyNextProgress('s_run_1'), 7, '2027-01-02', 1000);
    expect(updated.level).toBe(7);
    expect(updated.dueDay).toBeNull();
  });

  it('handles permanent mistakes and default 2-streak clear', () => {
    const wrong = NextScheduler.after(
      emptyNextProgress('s_run_1'),
      { id: 'a1', sessionId: 's', mode: 'TODAY', senseId: 's_run_1', kind: 'MEANING', correct: false, day: '2027-01-02', timeMs: 1000, choice: 'x', elapsedMs: 500 },
    );
    expect(wrong.mistakeActive).toBe(true);
    expect(wrong.streak).toBe(0);

    const ok1 = NextScheduler.after(
      wrong,
      { id: 'a2', sessionId: 's', mode: 'MISTAKES', senseId: 's_run_1', kind: 'MEANING', correct: true, day: '2027-01-02', timeMs: 2000, choice: 'x', elapsedMs: 500 },
      'LEVEL_UP',
      true,
    );
    expect(ok1.mistakeActive).toBe(true);
    expect(ok1.streak).toBe(1);

    const ok2Perm = NextScheduler.after(
      ok1,
      { id: 'a3', sessionId: 's', mode: 'MISTAKES', senseId: 's_run_1', kind: 'MEANING', correct: true, day: '2027-01-02', timeMs: 3000, choice: 'x', elapsedMs: 500 },
      'LEVEL_UP',
      true,
    );
    expect(ok2Perm.mistakeActive).toBe(true);
    expect(ok2Perm.streak).toBe(2);

    const ok2Auto = NextScheduler.after(
      ok1,
      { id: 'a4', sessionId: 's', mode: 'MISTAKES', senseId: 's_run_1', kind: 'MEANING', correct: true, day: '2027-01-02', timeMs: 4000, choice: 'x', elapsedMs: 500 },
      'LEVEL_UP',
      false,
    );
    expect(ok2Auto.mistakeActive).toBe(false);
    expect(ok2Auto.streak).toBe(0);
  });

  it('filters CEFR levels and skips mastered L7 senses', () => {
    const planner = new NextPlanner(catalog, {
      random: createSeededRandom(7),
      skipMastered: true,
      cefrLevels: ['A1'],
    });
    const states = new Map([
      ['s_run_1', { ...emptyNextProgress('s_run_1'), level: 7, dueDay: null }],
    ]);
    const today = NextDays.todayIso(Date.UTC(2027, 0, 2));
    const cards = planner.plan('TODAY', states, today, { limit: 10 });
    expect(cards.every((c) => c.word.cefrLevel === 'A1')).toBe(true);
    expect(cards.some((c) => c.sense.id === 's_run_1')).toBe(false);
  });
});
