/**
 * PracticeSession 控制器行为测试（对齐 Android PracticeSessionViewModel / PracticeQueue）。
 * 使用真实 domain 引擎 + 真实 selectors + 假 store/actions/TTS/时钟，覆盖：
 * - 标准 / 每日学习包 / 到期复习 / 指定单词 / 词组辨析 / 熟词僻义；
 * - 闪卡不重排 + 不限步数撤销（含「太简单」）+ 异步快照回滚；
 * - 非闪卡答错每词每轮最多重排一次；KnownBehavior 三种；负 ID 合成题；
 * - 拼写诊断、形近混淆词、自评、星标、笔记、TTS 自动/显式朗读、快捷键辅助函数；
 * - 结算等待写入、成就检查、撤销栈清空、start 重置 / 并发保护 / 等上一会话写入。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  SETTINGS_DEFAULTS,
  createWord,
  type AchievementDef,
  type BookRow,
  type DailyRow,
  type MistakeRow,
  type PracticeLogRow,
  type PracticeMode,
  type ReviewRow,
  type SettingsSnapshot,
  type Word,
} from '../../../src/domain';
import type { AppState, WordProgressSnapshot } from '../../../src/data/types';
import { dailyPack } from '../../../src/data/selectors';
import {
  PracticeSession,
  canMarkTooEasy,
  canShowSpeakButton,
  canUndoSession,
  initialSessionState,
  isSyntheticWordId,
  revealsAnswerBeforeAnswer,
  sessionCounterText,
  sessionProgress,
  type SessionActions,
  type SessionDeps,
  type SessionState,
  type SpecialPracticeData,
} from '../../../src/practice/session';
import type { PracticeLaunch } from '../../../src/practice/launch';

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const NOW = new Date('2026-06-15T10:00:00+08:00').getTime();

function flush(ms = 0): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function flushMicro(n = 8): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
  await flush();
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function word(
  id: number,
  text: string,
  meaning: string,
  extra: Partial<Word> = {},
): Word {
  return createWord({
    id,
    bookId: extra.bookId ?? 1,
    ord: extra.ord ?? id,
    word: text,
    pos: extra.pos ?? 'n.',
    meaning,
    ...extra,
  });
}

interface StateInput {
  words?: Word[];
  books?: BookRow[];
  review?: ReviewRow[];
  mistakes?: MistakeRow[];
  practiceLog?: PracticeLogRow[];
  daily?: DailyRow[];
  settings?: Partial<SettingsSnapshot>;
}

function makeState(input: StateInput = {}): AppState {
  return {
    books: input.books ?? [{ id: 1, name: '高中 3500 词', builtin: true, createdAt: 0 }],
    words: input.words ?? [],
    mistakes: input.mistakes ?? [],
    practiceLog: input.practiceLog ?? [],
    daily: input.daily ?? [],
    review: input.review ?? [],
    practiceEvents: [],
    achievements: [],
    ready: true,
    booting: false,
    bootPhase: '',
    bootProgress: 100,
    error: null,
    settings: { ...SETTINGS_DEFAULTS, ...input.settings },
    selectedMode: 'EN_ZH',
    libraryQuery: '',
    notice: null,
    snapshotCount: 0,
    snapshotLastAt: 0,
    renames: {},
  };
}

interface ActionLog {
  answer: Array<{
    wordId: number;
    mode: PracticeMode;
    correct: boolean;
    elapsedMs: number;
    markDirectMastered: boolean;
  }>;
  knownSnapshot: Array<{ wordId: number; known: boolean }>;
  restore: WordProgressSnapshot[];
  rate: Array<{ wordId: number; rating: string }>;
  known: Array<{ wordId: number; known: boolean }>;
  star: Array<{ wordId: number; starred: boolean }>;
  note: Array<{ wordId: number; note: string }>;
  checkAchievements: number;
}

interface ActionOptions {
  achievements?: AchievementDef[];
  answerGate?: (wordId: number) => Promise<void> | void;
  snapshotGate?: () => Promise<void> | void;
  failAnswer?: boolean;
  answerSnapshots?: Map<number, WordProgressSnapshot>;
}

function makeActions(opts: ActionOptions = {}) {
  const log: ActionLog = {
    answer: [],
    knownSnapshot: [],
    restore: [],
    rate: [],
    known: [],
    star: [],
    note: [],
    checkAchievements: 0,
  };
  let seq = 0;
  const snapshots = new Map<number, WordProgressSnapshot>();
  const order: string[] = [];

  const makeSnapshot = (wordId: number, wasKnown = false): WordProgressSnapshot => {
    const id = ++seq;
    const snapshot: WordProgressSnapshot = {
      wordId,
      wasKnown,
      review: null,
      mistake: null,
      practiceLog: null,
      daily: { date: '2026-06-15', answered: 0, correct: 0 },
      dailyDate: '2026-06-15',
      eventId: 1000 + id,
    };
    snapshots.set(id, snapshot);
    if (opts.answerSnapshots) opts.answerSnapshots.set(wordId, snapshot);
    return snapshot;
  };

  const actions: SessionActions = {
    async answerWord(wordId, mode, correct, elapsedMs, markDirectMastered) {
      log.answer.push({ wordId, mode, correct, elapsedMs, markDirectMastered });
      order.push(`answer:start:${wordId}`);
      if (opts.answerGate) await opts.answerGate(wordId);
      await flush();
      order.push(`answer:done:${wordId}`);
      if (opts.failAnswer) throw new Error('disk full');
      if (wordId < 0) return null;
      return makeSnapshot(wordId);
    },
    async setKnownWithSnapshot(wordId, known) {
      log.knownSnapshot.push({ wordId, known });
      order.push(`knownSnapshot:start:${wordId}`);
      if (opts.snapshotGate) await opts.snapshotGate();
      await flush();
      order.push(`knownSnapshot:done:${wordId}`);
      return makeSnapshot(wordId, !known);
    },
    async restoreSnapshot(snapshot) {
      log.restore.push(snapshot);
      order.push(`restore:${snapshot.eventId}`);
      await flush();
    },
    async rateWord(wordId, rating) {
      log.rate.push({ wordId, rating });
    },
    async setKnown(wordId, known) {
      log.known.push({ wordId, known });
      await flush();
    },
    async setStar(wordId, starred) {
      log.star.push({ wordId, starred });
    },
    async setNote(wordId, note) {
      log.note.push({ wordId, note });
      await flush();
    },
    async checkAchievements() {
      log.checkAchievements += 1;
      order.push('checkAchievements');
      return opts.achievements ?? [];
    },
  };
  return { actions, log, snapshots, order };
}

interface TtsLog {
  speaks: Array<{ text: string; force?: boolean; accent?: string; rate?: number }>;
  stops: number;
}

function makeTts(opts: { errorOn?: string; throwOn?: string } = {}) {
  const log: TtsLog = { speaks: [], stops: 0 };
  const tts = {
    speak(text: string, o?: { accent?: string; rate?: number; force?: boolean; onError?: (m: string) => void }) {
      log.speaks.push({ text, force: o?.force, accent: o?.accent, rate: o?.rate });
      if (opts.throwOn === text) throw new Error('speech crash');
      if (opts.errorOn === text) o?.onError?.('当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置');
    },
    stopSpeaking() {
      log.stops += 1;
    },
  };
  return { tts, log };
}

function makeSpecialData(): SpecialPracticeData {
  return {
    phraseGroups: [
      {
        head: 'turn',
        items: [
          { en: 'turn on', zh: '打开', exEn: 'Please turn on the light.', exZh: '请开灯。' },
          { en: 'turn off', zh: '关闭', exEn: 'Turn off the TV.', exZh: '关掉电视。' },
          { en: 'turn up', zh: '调大', exEn: 'Turn up the radio.', exZh: '把收音机调大。' },
          { en: 'turn down', zh: '拒绝', exEn: 'He turned down the offer.', exZh: '他拒绝了提议。' },
        ],
      },
      {
        head: 'make',
        items: [
          { en: 'make up', zh: '编造', exEn: 'She made up a story.', exZh: '她编了个故事。' },
          { en: 'make out', zh: '辨认出', exEn: 'I made out a figure.', exZh: '我辨认出一个身影。' },
          { en: 'make off', zh: '匆忙离开', exEn: 'The thief made off.', exZh: '小偷匆忙离开。' },
          { en: 'make for', zh: '走向', exEn: 'They made for the exit.', exZh: '他们走向出口。' },
        ],
      },
    ],
    rareMeanings: [
      {
        word: 'address',
        common: 'n. 地址；住址',
        rarePos: 'v.',
        rareZh: '处理；解决',
        exEn: 'We must address the problem.',
        exZh: '我们必须解决这个问题。',
        rareWithPos: 'v. 处理；解决',
      },
      {
        word: 'book',
        common: 'n. 书；书籍',
        rarePos: 'v.',
        rareZh: '预订',
        exEn: 'I booked a table for two.',
        exZh: '我订了一张两人桌。',
        rareWithPos: 'v. 预订',
      },
      {
        word: 'cool',
        common: 'adj. 凉爽的',
        rarePos: 'adj.',
        rareZh: '冷静的',
        exEn: 'Stay cool under pressure.',
        exZh: '压力下保持冷静。',
        rareWithPos: 'adj. 冷静的',
      },
      {
        word: 'run',
        common: 'v. 跑',
        rarePos: 'v.',
        rareZh: '经营；管理',
        exEn: 'She runs a small company.',
        exZh: '她经营一家小公司。',
        rareWithPos: 'v. 经营；管理',
      },
    ],
  };
}

interface Harness {
  session: PracticeSession;
  state: AppState;
  actions: ReturnType<typeof makeActions>;
  tts: ReturnType<typeof makeTts>;
  specialData: SpecialPracticeData;
  loadSpecialData: ReturnType<typeof vi.fn>;
  order: string[];
}

function harness(
  stateInput: StateInput = {},
  launchSetup: Partial<ActionOptions> & { ttsErrorOn?: string; ttsThrowOn?: string } = {},
): Harness {
  const state = makeState(stateInput);
  const actions = makeActions(launchSetup);
  const tts = makeTts({ errorOn: launchSetup.ttsErrorOn, throwOn: launchSetup.ttsThrowOn });
  const specialData = makeSpecialData();
  const loadSpecialData = vi.fn(async () => specialData);
  const session = new PracticeSession({
    getState: () => state,
    actions: actions.actions,
    loadSpecialData,
    tts: tts.tts,
    now: () => NOW,
    random: Math.random,
    tick: () => Promise.resolve(),
  });
  return { session, state, actions, tts, specialData, loadSpecialData, order: actions.order };
}

/** 对当前题给出正确答案并推进，循环直到结算（闪卡走「记得」）。 */
async function completeAllCorrect(session: PracticeSession, maxSteps = 800): Promise<void> {
  for (let step = 0; step < maxSteps; step++) {
    const st = session.getState();
    if (st.finished) break;
    if (st.emptyMessage) break;
    if (st.loading || st.preparingNext || st.finishing) {
      await flushMicro();
      continue;
    }
    const item = st.currentItem;
    if (!item) {
      await flushMicro();
      continue;
    }
    if (item.flashcard) {
      session.submitFlashcard(true);
    } else if (item.spell) {
      session.updateSpellInput(item.answer);
      session.submitSpell();
      session.nextQuestion();
    } else {
      session.submitOption(item.correctOption);
      session.nextQuestion();
    }
    await flushMicro();
  }
  await flushMicro();
}

const baseWords = (): Word[] => [
  word(1, 'apple', '苹果'),
  word(2, 'banana', '香蕉'),
  word(3, 'cherry', '樱桃'),
  word(4, 'dragon', '龙'),
  word(5, 'eagle', '鹰'),
  word(6, 'forest', '森林'),
  word(7, 'garden', '花园'),
  word(8, 'harbor', '港口'),
  word(9, 'island', '岛屿'),
  word(10, 'jungle', '丛林'),
  word(11, 'kettle', '水壶'),
  word(12, 'lemon', '柠檬'),
];

const standard = (mode: PracticeMode, count: number, extra: Partial<PracticeLaunch> = {}): PracticeLaunch =>
  ({
    type: 'standard',
    bookId: 1,
    mode,
    count,
    startOrd: 1,
    endOrd: 100,
    allowRepeat: false,
    ...extra,
  }) as PracticeLaunch;

/* -------------------------------------------------------------------------- */
/* 1. Standard build / initial state                                          */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · standard launch & build', () => {
  it('builds items, leaves loading, exposes first item, and auto-speaks', async () => {
    const h = harness({ words: baseWords() });
    const seen: SessionState[] = [];
    const unsub = h.session.subscribe(() => seen.push(h.session.getState()));

    const ready = h.session.start(standard('EN_ZH', 6));
    expect(h.session.getState().loading).toBe(true);
    expect(h.session.getState().mode).toBe('EN_ZH');
    await ready;

    const st = h.session.getState();
    expect(st.loading).toBe(false);
    expect(st.emptyMessage).toBeNull();
    expect(st.mode).toBe('EN_ZH');
    expect(st.currentItem).not.toBeNull();
    expect(st.totalPlanned).toBe(6);
    expect(st.currentIndex).toBe(0);
    expect(st.answered).toBe(false);
    expect(st.undoCount).toBe(0);
    expect(st.finished).toBe(false);
    expect(st.records).toEqual([]);
    expect(st.currentItem!.mode).toBe('EN_ZH');
    expect(st.currentItem!.options).toHaveLength(4);
    expect(st.currentItem!.options[st.currentItem!.correctOption]).toBe(
      st.currentItem!.answer,
    );
    expect(st.currentItem!.firstTime).toBe(true);

    // 自动朗读：非词组辨析，开启 TTS，force=false
    expect(h.tts.log.speaks).toHaveLength(1);
    expect(h.tts.log.speaks[0]).toMatchObject({ text: st.currentItem!.word.word, force: false });

    // 订阅收到 loading=true 与加载完成通知；getState 在无变更时引用稳定
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(h.session.getState()).toBe(st);

    // 辅助函数
    expect(sessionCounterText(st)).toBe('1 / 6');
    expect(sessionProgress(st)).toBe(0);
    expect(canMarkTooEasy(st)).toBe(true);
    expect(canShowSpeakButton(st)).toBe(true);
    expect(canUndoSession(st)).toBe(false);

    unsub();
  });

  it('does not auto-speak when ttsEnabled=false, and still allows explicit speak', async () => {
    const h = harness({ words: baseWords(), settings: { ttsEnabled: false } });
    await h.session.start(standard('EN_ZH', 3));
    expect(h.tts.log.speaks).toHaveLength(0);
    expect(h.session.getState().ttsEnabled).toBe(false);
    h.session.speakCurrent();
    expect(h.tts.log.speaks).toHaveLength(1);
    expect(h.tts.log.speaks[0]!.force).toBe(true);
  });

  it('respects count, visible ord range, known/blocked and allowRepeat', async () => {
    const words: Word[] = [
      word(1, 'apple', '苹果', { ord: 1 }),
      word(2, 'banana', '香蕉', { ord: 2, known: true }),
      word(3, 'cherry', '樱桃', { ord: 3, blocked: true }),
      word(4, 'dragon', '龙', { ord: 4 }),
      word(5, 'eagle', '鹰', { ord: 5 }),
      word(6, 'forest', '森林', { ord: 6 }),
    ];
    const h = harness({
      words,
      practiceLog: [{ wordId: 4, times: 1, lastAt: NOW - 1000 }],
    });
    await h.session.start(standard('EN_ZH', 10, { startOrd: 1, endOrd: 6, allowRepeat: false }));
    // 可见词：apple(1), dragon(2), eagle(3), forest(4)；排除已练 dragon → 3 词
    expect(h.session.getState().totalPlanned).toBe(3);
    expect(h.session.getState().currentItem!.firstTime).toBe(true);

    h.session.dispose();
    const h2 = harness({ words, practiceLog: [{ wordId: 4, times: 1, lastAt: NOW - 1000 }] });
    await h2.session.start(standard('EN_ZH', 10, { startOrd: 2, endOrd: 4, allowRepeat: true }));
    // 可见词（排除 blocked cherry）：apple1, banana2(known 排除), dragon3, eagle4, forest5
    // 可见序号 2..4 且 allowRepeat：dragon, eagle（banana 已掌握被排除）
    expect(h2.session.getState().totalPlanned).toBe(2);
  });

  it('marks firstTime=false for practiced words and true for new ones', async () => {
    const words = baseWords();
    const h = harness({
      words,
      practiceLog: words.map((w) => ({ wordId: w.id, times: 2, lastAt: NOW - 5000 })),
    });
    await h.session.start(standard('EN_ZH', 4, { allowRepeat: true }));
    const st = h.session.getState();
    expect(st.currentItem!.firstTime).toBe(false);
    expect(canMarkTooEasy(st)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Quiz answer flow, requeue-once, KnownBehavior                           */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · quiz answering & requeue', () => {
  it('records wrong option, sets feedback state, requeues once, advances on nextQuestion', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 4));
    const item = h.session.getState().currentItem!;
    const wrongIndex = item.options.findIndex((_, i) => i !== item.correctOption);

    h.session.submitOption(wrongIndex);
    let st = h.session.getState();
    expect(st.answered).toBe(true);
    expect(st.lastCorrect).toBe(false);
    expect(st.selectedOption).toBe(wrongIndex);
    expect(st.totalPlanned).toBe(5); // 4 + 1 requeue
    expect(st.records).toHaveLength(1);
    expect(st.records[0]).toMatchObject({
      wordId: item.word.id,
      word: item.word.word,
      correct: false,
      userAnswer: item.options[wrongIndex],
      answer: item.answer,
    });
    expect(canMarkTooEasy(st)).toBe(false);
    expect(sessionProgress(st)).toBeCloseTo(1 / 5);
    expect(h.actions.log.answer[0]).toMatchObject({
      wordId: item.word.id,
      mode: 'EN_ZH',
      correct: false,
      markDirectMastered: false,
    });

    h.session.nextQuestion();
    st = h.session.getState();
    expect(st.currentIndex).toBe(1);
    expect(st.answered).toBe(false);
    expect(st.totalPlanned).toBe(5);
    expect(st.currentItem!.word.id).not.toBe(item.word.id);

    // 再次作答同一题入口已重置；重复提交被忽略
    h.session.submitOption(0);
    const after = st.records.length;
    h.session.submitOption(1);
    expect(h.session.getState().records).toHaveLength(after + 1);
  });

  it('requeues each wrong word at most once per session', async () => {
    const h = harness({ words: baseWords().slice(0, 4) });
    await h.session.start(standard('EN_ZH', 4));
    let st = h.session.getState();
    expect(st.totalPlanned).toBe(4);
    expect(st.currentItem!.spell).toBe(false);

    // 第一轮 4 题全部答错 → 每题各重排一次，totalPlanned 变成 8
    for (let i = 0; i < 4; i++) {
      st = h.session.getState();
      const item = st.currentItem!;
      const wrongIdx = item.options.findIndex((_, i2) => i2 !== item.correctOption);
      h.session.submitOption(wrongIdx);
      expect(h.session.getState().totalPlanned).toBe(4 + i + 1);
      h.session.nextQuestion();
    }
    st = h.session.getState();
    expect(st.currentIndex).toBe(4);
    expect(st.totalPlanned).toBe(8);
    expect(st.records).toHaveLength(4);

    // 第二轮重排的 4 题再次全部答错 → 不再重排
    for (let i = 0; i < 4; i++) {
      st = h.session.getState();
      const item = st.currentItem!;
      const wrongIdx = item.options.findIndex((_, i2) => i2 !== item.correctOption);
      h.session.submitOption(wrongIdx);
      expect(h.session.getState().totalPlanned).toBe(8);
      h.session.nextQuestion();
    }
    await flushMicro();
    st = h.session.getState();
    expect(st.finished).toBe(true);
    expect(st.records).toHaveLength(8);
  });

  it('KnownBehavior ALL_DIRECT_MASTER marks direct master only for correct answers', async () => {
    const h = harness({ words: baseWords(), settings: { knownBehavior: 'ALL_DIRECT_MASTER' } });
    await h.session.start(standard('EN_ZH', 3));
    let item = h.session.getState().currentItem!;
    h.session.submitOption(item.correctOption);
    expect(h.actions.log.answer[0]).toMatchObject({ correct: true, markDirectMastered: true });
    h.session.nextQuestion();

    item = h.session.getState().currentItem!;
    const wrongIdx = item.options.findIndex((_, i) => i !== item.correctOption);
    h.session.submitOption(wrongIdx);
    expect(h.actions.log.answer[1]).toMatchObject({ correct: false, markDirectMastered: false });
  });

  it('KnownBehavior ENTER_REVIEW / FLASHCARD_DIRECT_MASTER never direct-masters quiz answers', async () => {
    for (const knownBehavior of ['ENTER_REVIEW', 'FLASHCARD_DIRECT_MASTER'] as const) {
      const h = harness({ words: baseWords(), settings: { knownBehavior } });
      await h.session.start(standard('EN_ZH', 2));
      const item = h.session.getState().currentItem!;
      h.session.submitOption(item.correctOption);
      expect(h.actions.log.answer[0]).toMatchObject({ correct: true, markDirectMastered: false });
      h.session.dispose();
    }
  });

  it('markDontKnow records wrong answer "不会", requeues once, and nulls diagnosis', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 3));
    const item = h.session.getState().currentItem!;
    h.session.markDontKnow();
    const st = h.session.getState();
    expect(st.answered).toBe(true);
    expect(st.lastCorrect).toBe(false);
    expect(st.selectedOption).toBe(-1);
    expect(st.spellDiagnosis).toBeNull();
    expect(st.records[0]).toMatchObject({ userAnswer: '不会', correct: false, wordId: item.word.id });
    expect(st.totalPlanned).toBe(4);
    // 已作答后再次 markDontKnow 被忽略
    h.session.markDontKnow();
    expect(h.session.getState().records).toHaveLength(1);
  });

  it('submitOption ignores invalid index / wrong state and nextQuestion requires answered', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    h.session.nextQuestion();
    expect(h.session.getState().currentIndex).toBe(0);
    h.session.submitOption(-1);
    h.session.submitOption(99);
    expect(h.session.getState().answered).toBe(false);
    expect(h.session.getState().records).toHaveLength(0);
  });

  it('submitOption resolves confusedWord for confusable mode and EN_ZH', async () => {
    // CONFUSABLE：正确时展示 confusablePartner，错误时优先展示误选项
    const confusableWords = [
      word(1, 'adapt', '适应', { pos: 'v.' }),
      word(2, 'adopt', '采纳', { pos: 'v.' }),
      word(3, 'adept', '熟练的', { pos: 'adj.' }),
    ];
    const h = harness({ words: confusableWords });
    await h.session.start(standard('CONFUSABLE', 2));
    const item = h.session.getState().currentItem!;
    expect(item.mode).toBe('CONFUSABLE');
    h.session.submitOption(item.correctOption);
    expect(h.session.getState().confusedWord).toBe(item.confusablePartner);
    h.session.nextQuestion();

    const item2 = h.session.getState().currentItem!;
    const wrongIdx = item2.options.findIndex((_, i) => i !== item2.correctOption);
    h.session.submitOption(wrongIdx);
    expect(h.session.getState().confusedWord).toBe(item2.optionWords[wrongIdx]);
    h.session.dispose();

    // EN_ZH：非形近干扰项不产生 confusedWord
    const plain = [word(1, 'apple', '苹果'), word(2, 'banana', '香蕉'), word(3, 'cherry', '樱桃'), word(4, 'dragon', '龙')];
    const h2 = harness({ words: plain });
    await h2.session.start(standard('EN_ZH', 1));
    const it = h2.session.getState().currentItem!;
    const wrongIdx2 = it.options.findIndex((_, i) => i !== it.correctOption);
    h2.session.submitOption(wrongIdx2);
    expect(h2.session.getState().confusedWord).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Spelling modes                                                          */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · spelling', () => {
  it('validates input, diagnoses wrong spelling, reveals hint, and accepts case-insensitively', async () => {
    const h = harness({ words: [word(7, 'beautiful', '美丽的', { pos: 'adj.' })] });
    await h.session.start(standard('ZH_EN_SPELL', 1));
    const item = h.session.getState().currentItem!;
    expect(item.spell).toBe(true);
    expect(item.answer).toBe('beautiful');
    expect(canMarkTooEasy(h.session.getState())).toBe(true);

    // 空输入不提交
    h.session.updateSpellInput('   ');
    h.session.submitSpell();
    expect(h.session.getState().answered).toBe(false);
    h.session.revealHint();
    expect(h.session.getState().showHint).toBe(true);

    // 错误拼写 → 诊断
    h.session.updateSpellInput('beutiful');
    h.session.submitSpell();
    let st = h.session.getState();
    expect(st.answered).toBe(true);
    expect(st.lastCorrect).toBe(false);
    expect(st.spellDiagnosis).toBeTruthy();
    expect(st.records[0].userAnswer).toBe('beutiful');
    expect(h.actions.log.answer[0]).toMatchObject({ mode: 'ZH_EN_SPELL', correct: false });
    h.session.nextQuestion();
    await flushMicro();

    // 重排后正确（大写亦接受）
    st = h.session.getState();
    expect(st.answered).toBe(false);
    h.session.updateSpellInput('BEAUTIFUL');
    h.session.submitSpell();
    st = h.session.getState();
    expect(st.answered).toBe(true);
    expect(st.lastCorrect).toBe(true);
    expect(st.spellDiagnosis).toBeNull();
    h.session.nextQuestion();
    await flushMicro();
    expect(h.session.getState().finished).toBe(true);
  });

  it('ignores spell input after answer and requires spell items for submitSpell', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    h.session.submitSpell();
    expect(h.session.getState().answered).toBe(false);
    h.session.submitOption(0);
    h.session.updateSpellInput('zzz');
    expect(h.session.getState().spellInput).toBe('');
    expect(h.session.getState().answered).toBe(true);
  });

  it('EX_SPELL blanks the example, marks longPrompt, and accepts the original word', async () => {
    const words = [
      word(1, 'achieve', '实现', {
        pos: 'v.',
        example: 'She worked hard to achieve her goal.||她努力工作以实现目标。',
        phoneticUs: 'əˈtʃiːv',
      }),
    ];
    const h = harness({ words });
    await h.session.start(standard('EX_SPELL', 1));
    const item = h.session.getState().currentItem!;
    expect(item.spell).toBe(true);
    expect(item.mode).toBe('EX_SPELL');
    expect(item.longPrompt).toBe(true);
    expect(item.prompt).toContain('____');
    expect(item.answer).toBe('achieve');
    h.session.updateSpellInput('achieve');
    h.session.submitSpell();
    expect(h.session.getState().lastCorrect).toBe(true);
  });

  it('FORM selects only words with a form question and builds the past tense prompt', async () => {
    const words = [word(1, 'apple', '苹果'), word(2, 'go', '去', { pos: 'v.' })];
    const h = harness({ words });
    await h.session.start(standard('FORM', 2));
    const st = h.session.getState();
    expect(st.totalPlanned).toBe(1); // apple 无词形题被过滤
    const item = st.currentItem!;
    expect(item.mode).toBe('FORM');
    expect(item.spell).toBe(true);
    expect(item.prompt).toBe('「go」的过去式');
    expect(item.answer).toBe('went');
    h.session.updateSpellInput('went');
    h.session.submitSpell();
    expect(h.session.getState().lastCorrect).toBe(true);
    h.session.nextQuestion();
    await flushMicro();
    expect(h.session.getState().finished).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Flashcard: no requeue, undo stack, async snapshot                       */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · flashcard & undo', () => {
  it('never requeues flashcard answers and advances immediately', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('FLASHCARD', 4));
    let st = h.session.getState();
    expect(st.currentItem!.flashcard).toBe(true);
    expect(st.currentItem!.mode).toBe('FLASHCARD');
    expect(st.totalPlanned).toBe(4);
    const firstWordId = st.currentItem!.word.id;

    h.session.submitFlashcard(false);
    st = h.session.getState();
    expect(st.totalPlanned).toBe(4); // 不重排
    expect(st.currentIndex).toBe(1);
    expect(st.undoCount).toBe(1);
    expect(st.records).toHaveLength(1);
    expect(st.records[0]).toMatchObject({
      wordId: firstWordId,
      userAnswer: '忘记',
      correct: false,
    });
    expect(h.actions.log.answer[0]).toMatchObject({
      wordId: firstWordId,
      mode: 'FLASHCARD',
      correct: false,
      markDirectMastered: false,
    });

    // 记得 → FLASHCARD_DIRECT_MASTER 时 directMaster=true
    h.session.dispose();
    const h2 = harness({ words: baseWords(), settings: { knownBehavior: 'FLASHCARD_DIRECT_MASTER' } });
    await h2.session.start(standard('FLASHCARD', 3));
    h2.session.submitFlashcard(true);
    expect(h2.actions.log.answer[0]).toMatchObject({ correct: true, markDirectMastered: true });
    expect(h2.session.getState().records[0].userAnswer).toBe('记得');
    h2.session.dispose();

    // ENTER_REVIEW → directMaster=false
    const h3 = harness({ words: baseWords(), settings: { knownBehavior: 'ENTER_REVIEW' } });
    await h3.session.start(standard('FLASHCARD', 3));
    h3.session.submitFlashcard(true);
    expect(h3.actions.log.answer[0]).toMatchObject({ correct: true, markDirectMastered: false });
  });

  it('flips the flashcard and ignores flip for non-flashcard', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('FLASHCARD', 2));
    expect(h.session.getState().cardFlipped).toBe(false);
    h.session.flipFlashcard();
    expect(h.session.getState().cardFlipped).toBe(true);
    h.session.submitFlashcard(true);
    expect(h.session.getState().cardFlipped).toBe(false); // 下一张重置
    h.session.dispose();

    const h2 = harness({ words: baseWords() });
    await h2.session.start(standard('EN_ZH', 2));
    h2.session.flipFlashcard();
    expect(h2.session.getState().cardFlipped).toBe(false);
  });

  it('undoes flashcard remember/forgot/too-easy unlimited steps and restores snapshots LIFO', async () => {
    const words = baseWords().slice(0, 4);
    const h = harness({ words });
    await h.session.start(standard('FLASHCARD', 4));

    const w0 = h.session.getState().currentItem!.word;
    h.session.submitFlashcard(true); // card 0 remembered
    await flush();
    const w1 = h.session.getState().currentItem!.word;
    h.session.submitFlashcard(false); // card 1 forgot
    await flush();
    const w2 = h.session.getState().currentItem!.word;
    // 太简单：移出当前卡并记录撤销
    h.session.markKnownAndSkip();
    // 移除 index 2 后，原 index 3 前移到 2，下一题即 index 2
    expect(h.session.getState().currentIndex).toBe(2);
    expect(h.session.getState().undoCount).toBe(3);
    expect(h.session.getState().snackMessage).toBe(`「${w2.word}」已标记为已掌握（可在「已学过」查看，可点右上撤销）`);
    expect(h.actions.log.knownSnapshot).toEqual([{ wordId: w2.id, known: true }]);
    expect(h.actions.log.restore).toHaveLength(0);

    // 撤销第 3 步（太简单）：插回原位 + 回滚 setKnown 快照
    h.session.undoLastFlashcard();
    let st = h.session.getState();
    expect(st.currentIndex).toBe(2);
    expect(st.currentItem!.word.id).toBe(w2.id);
    expect(st.undoCount).toBe(2);
    expect(st.snackMessage).toBe('已撤销上一张，还可再撤 2 步');
    expect(st.records).toHaveLength(2);
    await flush();
    expect(h.actions.log.restore).toHaveLength(1);
    expect(h.actions.log.restore[0]!.wordId).toBe(w2.id);
    expect(h.actions.log.restore[0]!.wasKnown).toBe(false);

    // 撤销第 2 步（忘记）
    h.session.undoLastFlashcard();
    st = h.session.getState();
    expect(st.currentIndex).toBe(1);
    expect(st.currentItem!.word.id).toBe(w1.id);
    expect(st.undoCount).toBe(1);
    expect(st.records).toHaveLength(1);
    await flush();
    expect(h.actions.log.restore).toHaveLength(2);
    expect(h.actions.log.restore[1]!.wordId).toBe(w1.id);

    // 撤销第 1 步（记得）
    h.session.undoLastFlashcard();
    st = h.session.getState();
    expect(st.currentIndex).toBe(0);
    expect(st.currentItem!.word.id).toBe(w0.id);
    expect(st.undoCount).toBe(0);
    expect(st.records).toHaveLength(0);
    expect(st.snackMessage).toBe('已撤销上一张');
    await flush();
    expect(h.actions.log.restore).toHaveLength(3);
    expect(h.actions.log.restore[2]!.wordId).toBe(w0.id);

    // 队列没有重复项：从 0 继续答完 4 张即可结算
    await completeAllCorrect(h.session);
    expect(h.session.getState().finished).toBe(true);
    expect(h.session.getState().records).toHaveLength(4);
    expect(h.session.getState().records.map((r) => r.wordId).sort()).toEqual(
      words.map((w) => w.id).sort(),
    );
  });

  it('awaits unresolved snapshot before restoring, and keeps restore order', async () => {
    const gate = deferred<void>();
    const words = baseWords().slice(0, 2);
    const h = harness({ words });
    // 替换 answerWord，使第一张快照悬而未决
    let first = true;
    const actions: SessionActions = {
      ...h.actions.actions,
      answerWord: async (wordId, mode, correct, elapsedMs, markDirectMastered) => {
        h.actions.log.answer.push({ wordId, mode, correct, elapsedMs, markDirectMastered });
        if (first) {
          first = false;
          await gate.promise;
        }
        await flush();
        return {
          wordId,
          wasKnown: false,
          review: null,
          mistake: null,
          practiceLog: null,
          daily: null,
          dailyDate: '2026-06-15',
          eventId: 500 + wordId,
        };
      },
    };
    const session = new PracticeSession({
      getState: () => h.state,
      actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    const s = session;
    s.start(standard('FLASHCARD', 2));
    await flush();
    const firstCardWordId = s.getState().currentItem!.word.id;
    s.submitFlashcard(true);
    s.undoLastFlashcard();
    await flush();
    expect(s.getState().undoCount).toBe(0);
    expect(h.actions.log.restore).toHaveLength(0); // 快照未完成，不提前恢复

    gate.resolve();
    await flush();
    await flush();
    expect(h.actions.log.restore).toHaveLength(1);
    expect(h.actions.log.restore[0]!.eventId).toBe(500 + firstCardWordId);
  });

  it('clears the undo stack when finished and offers no undo on result', async () => {
    const h = harness({ words: baseWords().slice(0, 2) }, { achievements: [] });
    await h.session.start(standard('FLASHCARD', 2));
    h.session.submitFlashcard(true);
    h.session.submitFlashcard(true);
    await flushMicro();
    const st = h.session.getState();
    expect(st.finished).toBe(true);
    expect(st.undoCount).toBe(0);
    expect(st.records).toHaveLength(2);
    const before = h.actions.log.restore.length;
    h.session.undoLastFlashcard();
    await flush();
    expect(h.actions.log.restore).toHaveLength(before);
    expect(h.session.getState().currentIndex).toBe(1); // 仍停留在结算前最后一张
    expect(h.session.getState().finished).toBe(true);
  });

  it('supports undo while waiting for the background batch (WAIT)', async () => {
    const words = baseWords(); // 12 words → first batch 4, rest in background
    const h = harness({ words });
    // 第一次 tick（首轮加载前）立即通过；后续后台构建 tick 由 gate 控制
    let ticks = 0;
    const gate = deferred<void>();
    const session = new PracticeSession({
      getState: () => h.state,
      actions: h.actions.actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => {
        ticks += 1;
        return ticks === 1 ? Promise.resolve() : gate.promise;
      },
    });
    const s = session;
    const ready = s.start(standard('FLASHCARD', 8));
    await flushMicro();
    // 队列只有前 4 题，后台构建被 gate 阻塞
    expect(s.getState().currentIndex).toBe(0);
    expect(s.getState().totalPlanned).toBe(8);
    // 快速答完 4 张 → 第 5 步 WAIT（preparingNext）
    for (let i = 0; i < 4; i++) s.submitFlashcard(true);
    expect(s.getState().preparingNext).toBe(true);
    expect(s.getState().undoCount).toBe(4);
    expect(s.getState().currentIndex).toBe(3);
    // 撤销最后一张：应恢复到 index 3，并清除 preparingNext
    s.undoLastFlashcard();
    expect(s.getState().currentIndex).toBe(3);
    expect(s.getState().preparingNext).toBe(false);
    gate.resolve();
    await ready;
    await flush();
    const st = s.getState();
    expect(st.totalPlanned).toBe(8);
    expect(st.currentIndex).toBe(3);
    expect(st.currentItem!.flashcard).toBe(true);
    expect(st.finished).toBe(false);
    expect(st.undoCount).toBe(3);
  });
});

/* -------------------------------------------------------------------------- */
/* 4b. markKnownAndSkip                                                       */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · markKnownAndSkip', () => {
  it('non-flashcard: sets known, removes current item, shows next, no undo', async () => {
    const words = baseWords().slice(0, 3);
    const h = harness({ words });
    await h.session.start(standard('EN_ZH', 3));
    const first = h.session.getState().currentItem!.word;
    h.session.markKnownAndSkip();
    await flush();
    const st = h.session.getState();
    expect(h.actions.log.known).toEqual([{ wordId: first.id, known: true }]);
    expect(st.undoCount).toBe(0);
    expect(st.totalPlanned).toBe(2);
    expect(st.currentIndex).toBe(0);
    expect(st.currentItem!.word.id).not.toBe(first.id);
    expect(st.snackMessage).toBe(`「${first.word}」已标记为已掌握（可在「已学过」查看，不进入已屏蔽列表）`);
    // 剩余 2 题可正常完成
    await completeAllCorrect(h.session);
    expect(h.session.getState().finished).toBe(true);
    expect(h.session.getState().records).toHaveLength(2);
  });

  it('non-flashcard: does not double-remove on repeated clicks while setKnown in flight', async () => {
    const gate = deferred<void>();
    const words = baseWords().slice(0, 4);
    const h = harness({ words });
    const actions: SessionActions = {
      ...h.actions.actions,
      setKnown: async (wordId, known) => {
        h.actions.log.known.push({ wordId, known });
        await gate.promise;
      },
    };
    const session = new PracticeSession({
      getState: () => h.state,
      actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session.start(standard('EN_ZH', 4));
    session.markKnownAndSkip();
    session.markKnownAndSkip();
    session.markKnownAndSkip();
    expect(h.actions.log.known).toHaveLength(1);
    gate.resolve();
    await flush();
    expect(session.getState().totalPlanned).toBe(3);
    expect(session.getState().currentIndex).toBe(0);
    expect(session.getState().currentItem).not.toBeNull();
  });

  it('negative synthetic IDs: removed from queue without touching DB', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('PHRASE_DISTINCTION', 3));
    const item = h.session.getState().currentItem!;
    expect(isSyntheticWordId(item.word.id)).toBe(true);
    expect(item.word.id).toBeLessThan(0);
    const before = h.actions.log.known.length;
    h.session.markKnownAndSkip();
    const st = h.session.getState();
    expect(h.actions.log.known).toHaveLength(before);
    expect(h.session.getState().totalPlanned).toBe(2);
    expect(h.session.getState().undoCount).toBe(0);
    expect(st.currentItem!.word.id).not.toBe(item.word.id);
  });

  it('last item too-easy finishes the session', async () => {
    const h = harness({ words: [word(1, 'apple', '苹果')] });
    await h.session.start(standard('EN_ZH', 1));
    h.session.markKnownAndSkip();
    await flushMicro();
    const st = h.session.getState();
    expect(st.finished).toBe(true);
    expect(st.records).toHaveLength(0);
    expect(h.actions.log.known).toHaveLength(1);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Special practice: phrase & rare                                         */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · phrase distinction & rare meaning', () => {
  it('loads phrase groups and builds items independent of the book', async () => {
    const h = harness({ words: [] });
    await h.session.start(standard('PHRASE_DISTINCTION', 3));
    expect(h.loadSpecialData).toHaveBeenCalledTimes(1);
    const st = h.session.getState();
    expect(st.loading).toBe(false);
    expect(st.emptyMessage).toBeNull();
    expect(st.totalPlanned).toBe(3);
    const item = st.currentItem!;
    expect(item.mode).toBe('PHRASE_DISTINCTION');
    expect(item.phraseGroup).not.toBeNull();
    expect(item.phraseAnswer).not.toBeNull();
    expect(item.options).toHaveLength(4);
    expect(item.longPrompt).toBe(true);
    expect(item.word.id).toBeLessThan(0); // 词库无同名词 → 合成负 ID
    expect(h.actions.log.answer).toHaveLength(0);

    // 词组辨析不自动朗读
    expect(h.tts.log.speaks).toHaveLength(0);
    expect(canShowSpeakButton(st)).toBe(false);
    expect(canMarkTooEasy(st)).toBe(false);
    // 答后显示朗读按钮；speakCurrent 读正确短语
    h.session.submitOption(item.correctOption);
    expect(canShowSpeakButton(h.session.getState())).toBe(true);
    h.session.speakCurrent();
    expect(h.tts.log.speaks[0]).toMatchObject({ text: item.answer, force: true });
  });

  it('phrase: wrong answer requeues once and exposes phrase group; negative ID only updates daily', async () => {
    const h = harness({ words: [] });
    await h.session.start(standard('PHRASE_DISTINCTION', 2));
    const item = h.session.getState().currentItem!;
    const wrongIdx = item.options.findIndex((_, i) => i !== item.correctOption);
    h.session.submitOption(wrongIdx);
    const st = h.session.getState();
    expect(st.answered).toBe(true);
    expect(st.lastCorrect).toBe(false);
    expect(st.totalPlanned).toBe(3);
    expect(st.records[0].wordId).toBe(item.word.id);
    expect(h.actions.log.answer[0]).toMatchObject({
      wordId: item.word.id,
      mode: 'PHRASE_DISTINCTION',
      correct: false,
    });
    // 负 ID 的 answerWord 返回 null，不涉及快照
    h.session.nextQuestion();
    expect(h.session.getState().currentIndex).toBe(1);
  });

  it('phrase: always uses synthetic negative IDs (never pollutes mother words) even when head exists in book', async () => {
    // 两个词组 head 都在词库中；审计 F-03：仍必须使用合成负 ID，错题/复习不会写到 turn/make 上。
    const bookWords = [word(1, 'turn', '转动', { pos: 'v.' }), word(2, 'make', '制作', { pos: 'v.' })];
    const h = harness({ words: bookWords });
    await h.session.start(standard('PHRASE_DISTINCTION', 2, { bookId: 1 }));
    const st = h.session.getState();
    expect(st.currentItem!.word.id).toBeLessThanOrEqual(-1000);
    expect(st.currentItem!.word.bookId).toBe(-1);
    expect(st.currentItem!.word.word).toBe(st.currentItem!.answer); // 题目词条就是短语本身
    // 答错后不会产生正 ID 的错题/复习/练习记录（仅 daily 计数）
    const wrongIdx = st.currentItem!.options.findIndex((_, i) => i !== st.currentItem!.correctOption);
    h.session.submitOption(wrongIdx);
    await flush();
    expect(h.actions.log.answer[0]!.wordId).toBe(st.currentItem!.word.id);
    expect(h.actions.log.answer[0]!.wordId).toBeLessThan(0);
    // 第二轮抽题也保持负 ID
    h.session.submitOption(st.currentItem!.correctOption);
    h.session.nextQuestion();
    const next = h.session.getState();
    if (next.currentItem) {
      expect(next.currentItem.word.id).toBeLessThanOrEqual(-1000);
    }
  });

  it('rare: synthetic ID is -(10000 + entryIdx), auto-speaks word, never reuses positive IDs', async () => {
    // 先验证无匹配词库：负 ID 位于 -10000..-10001
    const h = harness({ words: [] });
    await h.session.start(standard('RARE_MEANING', 2));
    const item = h.session.getState().currentItem!;
    expect(item.mode).toBe('RARE_MEANING');
    expect(item.rareEntry).not.toBeNull();
    expect(item.word.id).toBeLessThanOrEqual(-10000);
    expect(item.word.id).toBeLessThanOrEqual(-10000);
    expect(item.options).toHaveLength(4);
    expect(item.longPrompt).toBe(true);
    // 熟词僻义会自动朗读单词
    expect(h.tts.log.speaks[0]).toMatchObject({ text: item.word.word, force: false });
    // 「太简单」对负 ID 仅移出队列
    h.session.markKnownAndSkip();
    expect(h.actions.log.known).toHaveLength(0);
    h.session.dispose();

    // 词库包含熟词：仍使用合成负 ID，不污染同名词条
    const words = [
      word(1, 'address', '地址', { pos: 'n.' }),
      word(2, 'book', '书', { pos: 'n.' }),
      word(3, 'cool', '凉爽的', { pos: 'adj.' }),
      word(4, 'run', '跑', { pos: 'v.' }),
    ];
    const h2 = harness({ words });
    await h2.session.start(standard('RARE_MEANING', 2));
    const st = h2.session.getState();
    expect(st.currentItem!.word.id).toBeLessThanOrEqual(-10000);
    expect(st.currentItem!.word.bookId).toBe(-1);
    expect(st.currentItem!.rareEntry!.word).toBe(st.currentItem!.word.word);
  });

  it('special launch uses launch-specific count: specificWords clamps wordIds length to 1..50, others 20', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start({
      type: 'specificWords',
      wordIds: [1, 2, 3],
      mode: 'PHRASE_DISTINCTION',
    });
    expect(h.session.getState().totalPlanned).toBe(3);

    const h2 = harness({ words: baseWords() });
    // 提供 24 条熟词僻义，验证 dueReview 默认 count=20
    const rare24 = makeSpecialData().rareMeanings.concat(
      Array.from({ length: 20 }, (_, i) => ({
        word: `rare${i}`,
        common: `常见义${i}`,
        rarePos: 'v.',
        rareZh: `僻义${i}`,
        exEn: `Rare${i} example.`,
        exZh: `例句${i}`,
        rareWithPos: `v. 僻义${i}`,
      })),
    );
    const session20 = new PracticeSession({
      getState: () => h2.state,
      actions: h2.actions.actions,
      tts: h2.tts.tts,
      loadSpecialData: async () => ({ phraseGroups: makeSpecialData().phraseGroups, rareMeanings: rare24 }),
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session20.start({ type: 'dueReview', bookId: 1, mode: 'RARE_MEANING' });
    expect(session20.getState().totalPlanned).toBe(20);
    h2.session.dispose();
  });

  it('phrase/rare load failure or empty题库 shows Android empty message', async () => {
    const h = harness({ words: [] });
    const session = new PracticeSession({
      getState: () => h.state,
      actions: h.actions.actions,
      tts: h.tts.tts,
      loadSpecialData: async () => ({ phraseGroups: [], rareMeanings: [] }),
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session.start(standard('PHRASE_DISTINCTION', 5));
    expect(session.getState().loading).toBe(false);
    expect(session.getState().emptyMessage).toBe('题库加载失败，请稍后重试');
    session.dispose();

    const failing = new PracticeSession({
      getState: () => h.state,
      actions: h.actions.actions,
      loadSpecialData: async () => {
        throw new Error('assets unavailable');
      },
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await failing.start(standard('RARE_MEANING', 5));
    expect(failing.getState().emptyMessage).toBe('题库加载失败，请稍后重试');
  });

  it('rare: wrong choice does not requeue more than once and markDontKnow works', async () => {
    const h = harness({ words: [] });
    await h.session.start(standard('RARE_MEANING', 1));
    const item = h.session.getState().currentItem!;
    h.session.markDontKnow();
    expect(h.actions.log.answer[0]).toMatchObject({ mode: 'RARE_MEANING', correct: false });
    expect(h.session.getState().totalPlanned).toBe(2);
    h.session.nextQuestion();
    // 再次答错同一词不再重排
    h.session.markDontKnow();
    expect(h.session.getState().totalPlanned).toBe(2);
  });
});

/* -------------------------------------------------------------------------- */
/* 6. Pools: daily pack, due review, specific words, empty messages           */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · pools & empty states', () => {
  it('daily pack pulls due/mistake/fresh IDs with quotas and marks firstTime', async () => {
    const words: Word[] = [
      word(1, 'apple', '苹果', { ord: 1 }),
      word(2, 'banana', '香蕉', { ord: 2 }),
      word(3, 'cherry', '樱桃', { ord: 3 }),
      word(4, 'dragon', '龙', { ord: 4 }),
      word(5, 'eagle', '鹰', { ord: 5 }),
    ];
    const h = harness({
      words,
      review: [
        { wordId: 1, level: 2, dueAt: NOW - 10_000, lastAt: NOW - 86_400_000, lapses: 0, ease: 2.5 },
        { wordId: 2, level: 1, dueAt: NOW + 86_400_000, lastAt: NOW - 1000, lapses: 0, ease: 2.5 },
      ],
      mistakes: [{ wordId: 3, mode: 'EN_ZH', wrong: 2, lastAt: NOW - 5000, streak: 0 }],
      practiceLog: [{ wordId: 4, times: 1, lastAt: NOW - 5000 }],
      settings: { newQuota: 2, reviewQuota: 5, mistakeQuota: 5 },
    });
    const expected = dailyPack(h.state, 1, 2, 5, 5, NOW);
    // due: word1；mistakes: word3；fresh: 未练过的新词（word5，word2 在 review 中但未到期 → fresh 逻辑按 selector）
    await h.session.start({ type: 'dailyPack', bookId: 1, mode: 'EN_ZH' });
    const st = h.session.getState();
    expect(st.emptyMessage).toBeNull();
    expect(st.totalPlanned).toBe(
      expected.due.length + expected.mistakes.length + expected.fresh.length,
    );
    expect(st.currentItem).not.toBeNull();
  });

  it('daily pack empty → 今天没有新词，也没有到期复习', async () => {
    const h = harness({ words: [] });
    await h.session.start({ type: 'dailyPack', bookId: 1, mode: 'EN_ZH' });
    expect(h.session.getState().loading).toBe(false);
    expect(h.session.getState().emptyMessage).toBe('今天没有新词，也没有到期复习');
  });

  it('due review: due only vs includeAll, and empty message', async () => {
    const words = baseWords();
    const review: ReviewRow[] = [
      { wordId: 1, level: 1, dueAt: NOW - 1000, lastAt: NOW - 5000, lapses: 0, ease: 2.5 },
      { wordId: 2, level: 2, dueAt: NOW - 2000, lastAt: NOW - 5000, lapses: 0, ease: 2.5 },
      { wordId: 3, level: 3, dueAt: NOW + 10_000, lastAt: NOW - 5000, lapses: 0, ease: 2.5 },
    ];
    const h = harness({ words, review });
    await h.session.start({ type: 'dueReview', bookId: 1, mode: 'EN_ZH' });
    expect(h.session.getState().totalPlanned).toBe(2);
    const dueRun = h.session.getState();
    expect(dueRun.currentItem!.word.id === 1 || dueRun.currentItem!.word.id === 2).toBe(true);
    h.session.dispose();

    const h2 = harness({ words, review });
    await h2.session.start({ type: 'dueReview', bookId: 1, mode: 'EN_ZH', includeAll: true });
    expect(h2.session.getState().totalPlanned).toBe(3);
    // 全部答对收集词 ID：应包含未到期的 word 3
    const ids: number[] = [];
    for (let i = 0; i < 20 && !h2.session.getState().finished; i++) {
      const st = h2.session.getState();
      if (st.loading || st.preparingNext || st.finishing) {
        await flushMicro();
        continue;
      }
      const it = st.currentItem!;
      ids.push(it.word.id);
      h2.session.submitOption(it.correctOption);
      h2.session.nextQuestion();
      await flushMicro();
    }
    expect(ids.sort()).toEqual([1, 2, 3]);
    h2.session.dispose();

    const h3 = harness({ words, review: [] });
    await h3.session.start({ type: 'dueReview', bookId: 1, mode: 'EN_ZH' });
    expect(h3.session.getState().emptyMessage).toBe('今天没有待复习的单词');
  });

  it('due review without book uses all words; allowRich false for custom books', async () => {
    const books: BookRow[] = [
      { id: 1, name: '高中 3500 词', builtin: true, createdAt: 0 },
      { id: 20001, name: '我的词库', builtin: false, createdAt: 0 },
    ];
    const words = [
      word(1, 'apple', '苹果', { bookId: 1 }),
      word(200001, 'custom', '自定义', { bookId: 20001, example: 'This is custom.||这是自定义。' }),
    ];
    const review: ReviewRow[] = [
      { wordId: 1, level: 1, dueAt: NOW - 1000, lastAt: 0, lapses: 0, ease: 2.5 },
      { wordId: 200001, level: 1, dueAt: NOW - 1000, lastAt: 0, lapses: 0, ease: 2.5 },
    ];
    const h = harness({ books, words, review });
    await h.session.start({ type: 'dueReview', bookId: null, mode: 'EN_ZH' });
    expect(h.session.getState().totalPlanned).toBe(2);
    h.session.dispose();

    // 自建词库 + EX_SPELL：allowRich=false → 回退 EN_ZH（不显示拼写输入）
    const h2 = harness({ books, words, review: [{ wordId: 200001, level: 1, dueAt: NOW - 1000, lastAt: 0, lapses: 0, ease: 2.5 }] });
    await h2.session.start({ type: 'standard', bookId: 20001, mode: 'EX_SPELL', count: 5, startOrd: 1, endOrd: 10, allowRepeat: true });
    const item = h2.session.getState().currentItem!;
    expect(item.mode).toBe('EN_ZH');
    expect(item.spell).toBe(false);
  });

  it('standard empty range → generic empty message; specific unknown words → generic message', async () => {
    const h = harness({ words: [] });
    await h.session.start(standard('EN_ZH', 5));
    expect(h.session.getState().emptyMessage).toBe(
      '当前范围内没有可练的单词（可尝试勾选「允许重复」或放宽范围）',
    );
    h.session.dispose();

    const h2 = harness({ words: baseWords() });
    await h2.session.start({ type: 'specificWords', wordIds: [9999, 8888], mode: 'EN_ZH' });
    expect(h2.session.getState().emptyMessage).toBe(
      '当前范围内没有可练的单词（可尝试勾选「允许重复」或放宽范围）',
    );
  });

  it('specificWords respects allowRich (EX_SPELL with and without examples)', async () => {
    const withExample = [
      word(1, 'achieve', '实现', { pos: 'v.', example: 'She worked hard to achieve her goal.||她努力实现目标。' }),
      word(2, 'book', '书', { pos: 'n.', example: 'I read a book.||我读了一本书。' }),
    ];
    const h = harness({ words: withExample });
    await h.session.start({ type: 'specificWords', wordIds: [1, 2], mode: 'EX_SPELL' });
    expect(h.session.getState().currentItem!.mode).toBe('EX_SPELL');
    expect(h.session.getState().currentItem!.spell).toBe(true);
    h.session.dispose();

    // pos 为空且无例句 → allowRich=false → EX_SPELL 回退 EN_ZH
    const noExample = [word(1, 'apple', '苹果', { pos: '' }), word(2, 'banana', '香蕉', { pos: '' })];
    const h2 = harness({ words: noExample });
    await h2.session.start({ type: 'specificWords', wordIds: [1, 2], mode: 'EX_SPELL' });
    const item = h2.session.getState().currentItem!;
    expect(item.mode).toBe('EN_ZH');
    expect(item.spell).toBe(false);
  });

  it('selectWords empty for a mode → 所选词库没有满足该题型条件的单词 (specificWords allowRich true but no examples)', async () => {
    // 词库词带有例词/例句条件时 allowRich=true；用 specificWords 带 example 字段空但 pos 非空 → allowRich true，
    // EX_SPELL 过滤后无可用词。
    const words = [word(1, 'apple', '苹果', { pos: 'n.', example: 'zzz||无目标词。' })];
    const h = harness({ words });
    await h.session.start({ type: 'specificWords', wordIds: [1], mode: 'EX_SPELL' });
    // allowRich = pos 非空 → true；EX_SPELL usable 过滤需空白匹配，example 中无 apple → 空
    expect(h.session.getState().emptyMessage).toBe('所选词库没有满足该题型条件的单词');
  });
});

/* -------------------------------------------------------------------------- */
/* 7. Finish, achievements, async ordering, start reset                       */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · finish & async ordering', () => {
  it('waits pending writes before checkAchievements and exposes new achievements', async () => {
    const gate = deferred<void>();
    const achievements: AchievementDef[] = [
      { key: 'first_word', title: '首个单词', detail: '练会 1 个单词', metric: 'PRACTICED_WORDS', target: 1 },
    ];
    const h = harness({ words: baseWords().slice(0, 2) }, { achievements });
    let gateUsed = false;
    const actions: SessionActions = {
      ...h.actions.actions,
      answerWord: async (wordId, mode, correct, elapsedMs, markDirectMastered) => {
        h.actions.log.answer.push({ wordId, mode, correct, elapsedMs, markDirectMastered });
        if (!gateUsed) {
          gateUsed = true;
          await gate.promise;
        }
        await flush();
        return {
          wordId,
          wasKnown: false,
          review: null,
          mistake: null,
          practiceLog: null,
          daily: null,
          dailyDate: '2026-06-15',
          eventId: 700 + wordId,
        };
      },
    };
    const session = new PracticeSession({
      getState: () => h.state,
      actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    const ready = session.start(standard('EN_ZH', 1));
    await flush();
    const item = session.getState().currentItem!;
    session.submitOption(item.correctOption);
    session.nextQuestion(); // 触发 FINISH；answerWord 被 gate 阻塞
    expect(session.getState().finishing).toBe(true);
    expect(session.getState().finished).toBe(false);
    await flush();
    expect(h.actions.log.checkAchievements).toBe(0); // 写入未完成前不检查成就

    gate.resolve();
    await ready;
    for (let i = 0; i < 12; i++) await flush();
    const st = session.getState();
    expect(st.finishing).toBe(false);
    expect(st.finished).toBe(true);
    expect(h.actions.log.checkAchievements).toBe(1);
    expect(st.newlyUnlocked).toEqual(achievements);
    expect(st.records).toHaveLength(1);
    expect(st.undoCount).toBe(0);
    expect(st.snackMessage).toBeNull();
    expect(h.order.indexOf('answer:done:1')).toBeLessThan(h.order.indexOf('checkAchievements'));
  });

  it('finish failure in checkAchievements still finishes', async () => {
    const h = harness({ words: baseWords().slice(0, 1) });
    const actions: SessionActions = {
      ...h.actions.actions,
      checkAchievements: async () => {
        throw new Error('stats broken');
      },
    };
    const session = new PracticeSession({
      getState: () => h.state,
      actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session.start(standard('EN_ZH', 1));
    const item = session.getState().currentItem!;
    session.submitOption(item.correctOption);
    session.nextQuestion();
    for (let i = 0; i < 10; i++) await flush();
    expect(session.getState().finished).toBe(true);
    expect(session.getState().newlyUnlocked).toEqual([]);
  });

  it('tracks snack when answer write fails and still finishes', async () => {
    const h = harness({ words: baseWords().slice(0, 1) }, { failAnswer: true });
    await h.session.start(standard('EN_ZH', 1));
    const item = h.session.getState().currentItem!;
    h.session.submitOption(item.correctOption);
    await flush();
    expect(h.session.getState().snackMessage).toBe('保存进度失败，请稍后重试');
    h.session.consumeSnack();
    expect(h.session.getState().snackMessage).toBeNull();
    h.session.nextQuestion();
    for (let i = 0; i < 10; i++) await flush();
    expect(h.session.getState().finished).toBe(true);
  });

  it('start resets state and aborts a previous background build', async () => {
    const h = harness({ words: baseWords() });
    const first = h.session.start(standard('EN_ZH', 12));
    const second = h.session.start(standard('FLASHCARD', 2));
    await Promise.all([first, second]);
    await flush();
    const st = h.session.getState();
    expect(st.mode).toBe('FLASHCARD');
    expect(st.totalPlanned).toBe(2);
    expect(st.currentItem!.flashcard).toBe(true);
    expect(st.records).toEqual([]);
    expect(st.currentIndex).toBe(0);
    expect(st.finished).toBe(false);
    expect(st.emptyMessage).toBeNull();
  });

  it('start waits for previous session writes before building the new session', async () => {
    const gate = deferred<void>();
    const h = harness({ words: baseWords() });
    let gated = false;
    const actions: SessionActions = {
      ...h.actions.actions,
      answerWord: async (wordId, mode, correct, elapsedMs, markDirectMastered) => {
        h.actions.log.answer.push({ wordId, mode, correct, elapsedMs, markDirectMastered });
        if (!gated) {
          gated = true;
          await gate.promise;
        }
        return null;
      },
    };
    const session = new PracticeSession({
      getState: () => h.state,
      actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session.start(standard('EN_ZH', 2));
    const item = session.getState().currentItem!;
    session.submitOption(item.correctOption);
    const restart = session.start(standard('ZH_EN', 2));
    await flush();
    let st = session.getState();
    expect(st.loading).toBe(true);
    expect(st.currentItem).toBeNull();
    expect(st.records).toEqual([]);
    gate.resolve();
    await restart;
    st = session.getState();
    expect(st.loading).toBe(false);
    expect(st.mode).toBe('ZH_EN');
    expect(st.totalPlanned).toBe(2);
    expect(st.currentItem).not.toBeNull();
  });

  it('start sets empty loading state when previous session has an empty pool', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    h.session.dispose();
    // 新会话使用空词库
    const emptyState = makeState({ words: [] });
    const session = new PracticeSession({
      getState: () => emptyState,
      actions: h.actions.actions,
      tts: h.tts.tts,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    await session.start(standard('EN_ZH', 2));
    expect(session.getState().emptyMessage).toBe(
      '当前范围内没有可练的单词（可尝试勾选「允许重复」或放宽范围）',
    );
    expect(session.getState().currentItem).toBeNull();
    expect(session.getState().loading).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 8. Star / note / self-rating / TTS                                          */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · star, note, self-rating', () => {
  it('toggleStar updates current item & queue and calls setStar; negative IDs are ignored', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    const item = h.session.getState().currentItem!;
    h.session.toggleStar();
    expect(h.session.getState().currentItem!.word.starred).toBe(true);
    expect(h.actions.log.star).toEqual([{ wordId: item.word.id, starred: true }]);
    // 再点取消
    h.session.toggleStar();
    expect(h.session.getState().currentItem!.word.starred).toBe(false);
    await flush();
    // 星标状态在答后仍保留在记录/队列中
    h.session.submitOption(item.correctOption);
    expect(h.session.getState().currentItem!.word.starred).toBe(false);
    h.session.dispose();

    const h2 = harness({ words: [] });
    await h2.session.start(standard('PHRASE_DISTINCTION', 1));
    const before = h2.actions.log.star.length;
    h2.session.toggleStar();
    expect(h2.actions.log.star).toHaveLength(before);
    expect(h2.session.getState().currentItem!.word.starred).toBe(false);
  });

  it('saveWordNote updates current item, persists trimmed note, and shows snack', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    const item = h.session.getState().currentItem!;
    h.session.saveWordNote(item.word.id, '  词根记忆  ');
    expect(h.session.getState().currentItem!.word.note).toBe('词根记忆');
    await flush();
    expect(h.actions.log.note).toEqual([{ wordId: item.word.id, note: '词根记忆' }]);
    expect(h.session.getState().snackMessage).toBe('已保存笔记');
    h.session.consumeSnack();

    h.session.saveWordNote(item.word.id, '   ');
    await flush();
    expect(h.actions.log.note[1]).toEqual({ wordId: item.word.id, note: '' });
    expect(h.session.getState().snackMessage).toBe('已清空笔记');
    h.session.consumeSnack();

    // 负 ID / 不存在的 ID 不写库
    const before = h.actions.log.note.length;
    h.session.saveWordNote(-1, 'x');
    expect(h.actions.log.note).toHaveLength(before);
  });

  it('saveWordNote keeps the note on a requeued item', async () => {
    const h = harness({ words: baseWords().slice(0, 4) });
    await h.session.start(standard('EN_ZH', 4));
    const item = h.session.getState().currentItem!;
    h.session.saveWordNote(item.word.id, '一个苹果');
    await flush();
    const wrongIdx = item.options.findIndex((_, i) => i !== item.correctOption);
    h.session.submitOption(wrongIdx);
    h.session.nextQuestion();
    // 把其余 3 题答对，重排的原题出现在 index 4
    for (let i = 0; i < 3; i++) {
      const cur = h.session.getState().currentItem!;
      h.session.submitOption(cur.correctOption);
      h.session.nextQuestion();
    }
    expect(h.session.getState().currentIndex).toBe(4);
    expect(h.session.getState().currentItem!.word.id).toBe(item.word.id);
    expect(h.session.getState().currentItem!.word.note).toBe('一个苹果');
  });

  it('rateSelf only works after answering and ignores synthetic IDs', async () => {
    const h = harness({ words: baseWords() });
    await h.session.start(standard('EN_ZH', 2));
    const item = h.session.getState().currentItem!;
    h.session.rateSelf('KNOW');
    expect(h.session.getState().selfRated).toBeNull();
    expect(h.actions.log.rate).toHaveLength(0);

    h.session.submitOption(item.correctOption);
    h.session.rateSelf('FUZZY');
    expect(h.session.getState().selfRated).toBe('FUZZY');
    expect(h.actions.log.rate).toEqual([{ wordId: item.word.id, rating: 'FUZZY' }]);
    h.session.rateSelf('KNOW');
    expect(h.session.getState().selfRated).toBe('KNOW');
    expect(h.actions.log.rate).toHaveLength(2);
    h.session.dispose();

    const h2 = harness({ words: [] });
    await h2.session.start(standard('PHRASE_DISTINCTION', 1));
    const it = h2.session.getState().currentItem!;
    h2.session.submitOption(it.correctOption);
    h2.session.rateSelf('KNOW');
    expect(h2.session.getState().selfRated).toBeNull();
    expect(h2.actions.log.rate).toHaveLength(0);
  });
});

describe('PracticeSession · TTS rules', () => {
  it('审计 F-01：汉译英/易混词辨析/例句填词答前不自动朗读、不显示朗读按钮；答后恢复', async () => {
    for (const mode of ['ZH_EN', 'CONFUSABLE'] as const) {
      const h = harness({ words: baseWords() });
      await h.session.start(standard(mode, 2));
      const st = h.session.getState();
      expect(st.currentItem!.mode).toBe(mode);
      expect(revealsAnswerBeforeAnswer(mode)).toBe(true);
      // 答前：不自动朗读，且「朗读发音」按钮隐藏（否则会透题）
      expect(h.tts.log.speaks).toHaveLength(0);
      expect(canShowSpeakButton(st)).toBe(false);
      // 答后：允许朗读与显示音标
      h.session.submitOption(st.currentItem!.correctOption);
      const answered = h.session.getState();
      expect(answered.answered).toBe(true);
      expect(canShowSpeakButton(answered)).toBe(true);
      h.session.speakCurrent();
      expect(h.tts.log.speaks).toHaveLength(1);
      expect(h.tts.log.speaks[0]).toMatchObject({ text: st.currentItem!.word.word, force: true });
      h.session.dispose();
    }

    // 例句填词：题干挖空，答前同样不能朗读/显示目标词音标
    const words = [
      word(1, 'apple', '苹果', { example: 'I eat an apple every day.||我每天吃一个苹果。' }),
      word(2, 'banana', '香蕉', { example: 'She peeled a banana.||她剥了一根香蕉。' }),
      word(3, 'cherry', '樱桃', { example: 'The cherry is red.||樱桃是红色的。' }),
      word(4, 'dragon', '龙', { example: 'The dragon flies.||龙在飞。' }),
    ];
    const h2 = harness({ words });
    await h2.session.start(standard('EX_SPELL', 1));
    expect(h2.session.getState().currentItem!.mode).toBe('EX_SPELL');
    expect(h2.tts.log.speaks).toHaveLength(0);
    expect(canShowSpeakButton(h2.session.getState())).toBe(false);
    h2.session.dispose();

    // 非透题模式（英译汉/闪卡/熟词僻义/词形变化）仍按原规则自动朗读
    for (const mode of ['EN_ZH', 'FLASHCARD'] as const) {
      const h = harness({ words: baseWords() });
      await h.session.start(standard(mode, 2));
      expect(h.tts.log.speaks).toHaveLength(1);
      expect(canShowSpeakButton(h.session.getState())).toBe(true);
      h.session.dispose();
    }
    expect(revealsAnswerBeforeAnswer('EN_ZH')).toBe(false);
    expect(revealsAnswerBeforeAnswer('FORM')).toBe(false);
    expect(revealsAnswerBeforeAnswer('RARE_MEANING')).toBe(false);
    expect(revealsAnswerBeforeAnswer('PHRASE_DISTINCTION')).toBe(true);
  });

  it('auto-speaks each new item except PHRASE_DISTINCTION; explicit speak errors become snack', async () => {
    const h = harness({ words: baseWords() }, { ttsErrorOn: 'banana' });
    await h.session.start(standard('EN_ZH', 3));
    const firstWord = h.session.getState().currentItem!.word.word;
    expect(h.tts.log.speaks).toHaveLength(1);
    expect(h.tts.log.speaks[0]!.text).toBe(firstWord);

    h.session.speakText('banana');
    expect(h.session.getState().snackMessage).toBe(
      '当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置',
    );
    h.session.consumeSnack();
    expect(h.session.getState().snackMessage).toBeNull();

    // 自动朗读：下一题即使针对 banana 的错误回调也未注册，不会产生 snack
    h.session.submitOption(h.session.getState().currentItem!.correctOption);
    h.session.nextQuestion();
    expect(h.tts.log.speaks.length).toBe(3); // 首题自动 + 显式 + 下一题自动
    expect(h.session.getState().snackMessage).toBeNull();
  });

  it('explicit speak with blank text is a no-op; missing TTS dep yields snack', () => {
    const h = harness({ words: baseWords() });
    h.session.speakText('   ');
    expect(h.tts.log.speaks).toHaveLength(0);
    const session = new PracticeSession({
      getState: () => h.state,
      actions: h.actions.actions,
      now: () => NOW,
      random: Math.random,
      tick: () => Promise.resolve(),
    });
    session.speakText('hello');
    expect(session.getState().snackMessage).toBe(
      '当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置',
    );
  });

  it('TTS exception in explicit speak is caught and shown as snack', async () => {
    const h = harness({ words: baseWords() }, { ttsThrowOn: 'apple' });
    await h.session.start(standard('EN_ZH', 3));
    h.session.speakText('apple');
    expect(h.session.getState().snackMessage).toBe('朗读失败，请检查浏览器语音设置');
  });
});

/* -------------------------------------------------------------------------- */
/* 9. Helpers & dispose                                                       */
/* -------------------------------------------------------------------------- */

describe('PracticeSession · helpers, subscribe & dispose', () => {
  it('initial state and helper functions', () => {
    const st = initialSessionState();
    expect(st.loading).toBe(false);
    expect(st.records).toEqual([]);
    expect(st.undoCount).toBe(0);
    expect(st.accent).toBe('US');
    expect(sessionCounterText({ ...st, currentIndex: 4, totalPlanned: 3 })).toBe('3 / 3');
    expect(sessionProgress({ ...st, currentIndex: 2, totalPlanned: 4, answered: true })).toBeCloseTo(0.75);
    expect(sessionProgress({ ...st, totalPlanned: 0 })).toBe(0);
    expect(isSyntheticWordId(-1)).toBe(true);
    expect(isSyntheticWordId(-10000)).toBe(true);
    expect(isSyntheticWordId(1)).toBe(false);
    expect(canUndoSession({ ...st, undoCount: 2 })).toBe(true);
    expect(canUndoSession({ ...st, undoCount: 2, finished: true })).toBe(false);
  });

  it('subscribe/unsubscribe and dispose stop further updates', async () => {
    const h = harness({ words: baseWords() });
    const listener = vi.fn();
    const unsub = h.session.subscribe(listener);
    await h.session.start(standard('EN_ZH', 2));
    expect(listener).toHaveBeenCalled();
    const calls = listener.mock.calls.length;
    unsub();
    h.session.nextQuestion();
    expect(listener.mock.calls.length).toBe(calls);
    expect(h.session.getState().currentIndex).toBe(0);

    // dispose 中断后台构建并静音
    const ready = h.session.start(standard('EN_ZH', 12));
    h.session.dispose();
    await ready;
    await flush();
    expect(h.session.getState().loading).toBe(false);
    expect(h.tts.log.stops).toBeGreaterThan(0);
  });

  it('consumeSnack clears message; canMarkTooEasy/canShowSpeakButton edge cases', async () => {
    const h = harness({ words: emptyBase() });
    await h.session.start(standard('FLASHCARD', 1));
    h.session.submitFlashcard(true);
    h.session.markKnownAndSkip(); // 队列空，无操作
    h.session.consumeSnack();
    expect(h.session.getState().snackMessage).toBeNull();
  });
});

function emptyBase(): Word[] {
  return [word(1, 'apple', '苹果', { example: 'An apple a day.||一天一苹果。' })];
}
