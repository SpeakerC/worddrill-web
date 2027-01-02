/**
 * 练习会话控制器（1:1 对齐 Android v2.0.0-rc3 `PracticeSessionViewModel.kt` + `PracticeQueue.kt`）。
 *
 * 设计要点：
 * - 纯 TypeScript 类，不依赖 React / DOM / IndexedDB；通过 `deps` 注入 store、selectors、TTS、
 *   特殊题库与时钟，因此可在 Vitest 中用假实现完整验证行为。
 * - 状态不可变替换，`subscribe` + `getState` 可直接交给 React `useSyncExternalStore`。
 * - 队列语义交给 `PracticeQueue`：
 *   · 非闪卡模式答错：每个词本次会话最多入队重排一次（追加队尾）；
 *   · 闪卡模式永不重排，`totalPlanned` 固定；
 *   · 「太简单」/「我不会」/「下一题」/撤销完全沿用 Android 的队列与索引语义。
 * - 闪卡撤销：每张「记得」「忘记」「太简单」都会压入撤销栈；不限步数；撤销时恢复队列位置、
 *   弹出对应记录并等待异步快照后回滚 5 张表 + event；进入结算后清空撤销栈（结算页无撤销）。
 */

import {
  Confuse,
  Pool,
  QuizEngine,
  PracticeQueue,
  areConfusable,
  buildCollocationQuizItems,
  buildPhraseFlashcardItems,
  buildPhraseQuizItems,
  buildRareMeaningQuizItems,
  createWord,
  dailyPackWordIds,
  exampleEn,
  hasExample,
  isPhraseMode,
  meaningWithPos,
  normalizeWordsMap,
  type Accent,
  type AchievementDef,
  type AnswerRecord,
  type CollocationEntry,
  type PhraseGroup,
  type PracticeMode,
  type QuizItem,
  type RandomFn,
  type RareMeaningEntry,
  type ReviewRating,
  type Word,
  type WordFilter,
} from '../domain';
import {
  ensurePhraseProgressLoaded,
  getPhraseProgressMap,
  recordPhraseAnswer,
  restorePhraseSnapshot,
  type PhraseUndoSnapshot,
} from '../data/phraseStore';
import type { AppState, WordProgressSnapshot } from '../data/types';
import { dueReviewWords, allReviewWords, dailyPack, pickWords } from '../data/selectors';
import type { PracticeLaunch } from './launch';

/* -------------------------------------------------------------------------- */
/* Public types                                                               */
/* -------------------------------------------------------------------------- */

export interface SessionState {
  loading: boolean;
  emptyMessage: string | null;
  /** 下一题已答完但后续题目仍在后台构建，等待追加。 */
  preparingNext: boolean;
  /** 已进入结算（等待写入落盘 + 成就检查）。 */
  finishing: boolean;
  currentItem: QuizItem | null;
  currentIndex: number;
  totalPlanned: number;
  answered: boolean;
  lastCorrect: boolean;
  selectedOption: number;
  spellInput: string;
  showHint: boolean;
  spellDiagnosis: string | null;
  selfRated: ReviewRating | null;
  lastElapsedMs: number;
  cardFlipped: boolean;
  confusedWord: Word | null;
  revealOptionMeanings: boolean;
  selfRatingEnabled: boolean;
  accent: Accent;
  ttsEnabled: boolean;
  finished: boolean;
  records: AnswerRecord[];
  newlyUnlocked: AchievementDef[];
  snackMessage: string | null;
  undoCount: number;
  /** 本次会话的启动题型（用于顶栏标题与结算后重练）。 */
  mode: PracticeMode | null;
  /** 启动时捕获的语速设置（口音 / TTS 朗读用）。 */
  speechRate: number;
}

/** 控制器需要的数据层动作子集（`typeof import('../data/store')` 结构兼容）。 */
export interface SessionActions {
  answerWord(
    wordId: number,
    mode: PracticeMode,
    correct: boolean,
    elapsedMs: number,
    markDirectMastered: boolean,
  ): Promise<WordProgressSnapshot | null>;
  setKnownWithSnapshot(wordId: number, known: boolean): Promise<WordProgressSnapshot | null>;
  restoreSnapshot(snapshot: WordProgressSnapshot): Promise<void>;
  rateWord(wordId: number, rating: ReviewRating): Promise<void>;
  setKnown(wordId: number, known: boolean): Promise<void>;
  setStar(wordId: number, starred: boolean): Promise<void>;
  setNote(wordId: number, note: string): Promise<void>;
  checkAchievements(): Promise<AchievementDef[]>;
}

/** Web Speech 包装的注入接口（对应 Android `TtsManager`）。 */
export interface SessionTts {
  speak(
    text: string,
    opts?: {
      accent: Accent;
      rate: number;
      force?: boolean;
      onError?: (msg: string) => void;
    },
  ): void;
  stopSpeaking?: () => void;
}

export interface SpecialPracticeData {
  phraseGroups: PhraseGroup[];
  rareMeanings: RareMeaningEntry[];
  collocations?: CollocationEntry[];
}

export interface SessionDeps {
  getState: () => AppState;
  actions: SessionActions;
  /** 词组辨析 / 熟词僻义题库（data-core `loadAssets()` 的缓存结果）。 */
  loadSpecialData?: () => Promise<SpecialPracticeData>;
  tts?: SessionTts;
  /** 可注入时钟（测试用）；默认 `Date.now`。 */
  now?: () => number;
  /** 可注入随机源（测试用）；默认 `Math.random`。 */
  random?: RandomFn;
  /** 让出主线程的 tick（默认 `setTimeout(0)`）；测试可注入微任务。 */
  tick?: () => Promise<void>;
}

/* -------------------------------------------------------------------------- */
/* Constants & helpers                                                        */
/* -------------------------------------------------------------------------- */

/** 与 Android 一致：首轮先构建 4 题，让界面立刻出题；其余在后台按小块追加。 */
const FIRST_BATCH_SIZE = 4;
/** 后台构建批次大小；每批之间让出主线程，避免大词库卡顿。 */
const BACKGROUND_CHUNK_SIZE = 8;

export const EMPTY_MESSAGES = {
  dailyPack: '今天没有新词，也没有到期复习',
  dueReview: '今天没有待复习的单词',
  generic: '当前范围内没有可练的单词（可尝试勾选「允许重复」或放宽范围）',
  quizFilter: '所选词库没有满足该题型条件的单词',
  specialLoadFailed: '题库加载失败，请稍后重试',
} as const;

export interface FlashcardUndoEntry {
  previousIndex: number;
  item: QuizItem;
  wasRemoved: boolean;
  addedRecord: boolean;
  snapshotJob: Promise<WordProgressSnapshot | null>;
  phraseSnapshotJob?: Promise<PhraseUndoSnapshot | null>;
}

export interface InitialSessionStateInput {
  accent?: Accent;
  ttsEnabled?: boolean;
  revealOptionMeanings?: boolean;
  selfRatingEnabled?: boolean;
  speechRate?: number;
}

function defaultTick(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function initialSessionState(input: InitialSessionStateInput = {}): SessionState {
  return {
    loading: false,
    emptyMessage: null,
    preparingNext: false,
    finishing: false,
    currentItem: null,
    currentIndex: 0,
    totalPlanned: 0,
    answered: false,
    lastCorrect: false,
    selectedOption: -1,
    spellInput: '',
    showHint: false,
    spellDiagnosis: null,
    selfRated: null,
    lastElapsedMs: 0,
    cardFlipped: false,
    confusedWord: null,
    revealOptionMeanings: input.revealOptionMeanings ?? false,
    selfRatingEnabled: input.selfRatingEnabled ?? false,
    accent: input.accent ?? 'US',
    ttsEnabled: input.ttsEnabled ?? true,
    finished: false,
    records: [],
    newlyUnlocked: [],
    snackMessage: null,
    undoCount: 0,
    mode: null,
    speechRate: input.speechRate ?? 1,
  };
}

function emptyMessageFor(launch: PracticeLaunch): string {
  if (launch.type === 'dailyPack') return EMPTY_MESSAGES.dailyPack;
  if (launch.type === 'dueReview') return EMPTY_MESSAGES.dueReview;
  return EMPTY_MESSAGES.generic;
}

/* -------------------------------------------------------------------------- */
/* PracticeSession                                                            */
/* -------------------------------------------------------------------------- */

export class PracticeSession {
  private readonly deps: SessionDeps;
  private readonly now: () => number;
  private readonly random: RandomFn;
  private readonly tick: () => Promise<void>;

  private state: SessionState = initialSessionState();
  private readonly listeners = new Set<() => void>();

  private readonly queue = new PracticeQueue();
  private readonly requeuedIds = new Set<number>();
  private records: AnswerRecord[] = [];
  private undoStack: FlashcardUndoEntry[] = [];
  private sessionWordsByNorm: Map<string, Word> = new Map();
  private itemShownAtMs = 0;

  /** 并发启动保护：每次 `start()` 自增；旧构建在 await 之后检测到过期即退出。 */
  private runToken = 0;
  /** 所有未完成的异步写（答题 / 快照 / 撤销恢复 / 笔记星标等），结算前全部等待。 */
  private readonly pending = new Set<Promise<unknown>>();
  /** 撤销快照恢复按 LIFO 顺序串行执行，避免并发回滚乱序。 */
  private restoreChain: Promise<void> = Promise.resolve();
  private knownSkipInFlight = false;
  private disposed = false;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.random = deps.random ?? Math.random;
    this.tick = deps.tick ?? defaultTick;
  }

  /* ------------------------------ store API ------------------------------ */

  getState = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch (err) {
        console.error('[PracticeSession] listener failed', err);
      }
    }
  }

  private update(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private replaceState(next: SessionState): void {
    this.state = next;
    this.emit();
  }

  /* ------------------------------ utilities ------------------------------ */

  /** 跟踪一次异步写：错误转成 snack，结算前会被等待；返回原 Promise 语义（失败会 reject）。 */
  private track<T>(promise: Promise<T>): Promise<T> {
    const safe = promise.catch((err: unknown) => {
      console.error('[PracticeSession] async write failed', err);
      this.update({ snackMessage: '保存进度失败，请稍后重试' });
      throw err;
    });
    const settled = safe.then(
      () => undefined,
      () => undefined,
    );
    this.pending.add(settled);
    void settled.then(() => {
      this.pending.delete(settled);
    });
    return safe;
  }

  private async waitForPending(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled(Array.from(this.pending));
    }
  }

  private stopSpeech(): void {
    try {
      this.deps.tts?.stopSpeaking?.();
    } catch {
      /* ignore */
    }
  }

  /** 页面卸载时静音（不打断后台构建，StrictMode 双挂载安全）。 */
  stopSpeechQuietly(): void {
    this.stopSpeech();
  }

  /* ------------------------------- mini TTS ------------------------------- */

  private speakAuto(text: string): void {
    const tts = this.deps.tts;
    const content = text.trim();
    if (!tts || content.length === 0) return;
    try {
      tts.speak(content, {
        accent: this.state.accent,
        rate: this.state.speechRate,
        force: false,
      });
    } catch {
      /* 自动朗读失败静默，与 Android 一致 */
    }
  }

  /** 当前题朗读：词组辨析读正确短语，其余读单词。 */
  speakCurrent(): void {
    const item = this.state.currentItem;
    if (!item) return;
    const target = item.mode === 'PHRASE_DISTINCTION' ? item.answer : item.word.word;
    this.speakText(target);
  }

  /** 显式点读：忽略 TTS 开关，失败通过 snack 提示。 */
  speakText(text: string): void {
    const content = text.trim();
    if (content.length === 0) return;
    const tts = this.deps.tts;
    if (!tts) {
      this.update({ snackMessage: '当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置' });
      return;
    }
    try {
      tts.speak(content, {
        accent: this.state.accent,
        rate: this.state.speechRate,
        force: true,
        onError: (msg) => this.update({ snackMessage: msg }),
      });
    } catch {
      this.update({ snackMessage: '朗读失败，请检查浏览器语音设置' });
    }
  }

  consumeSnack(): void {
    if (this.state.snackMessage !== null) this.update({ snackMessage: null });
  }

  /* --------------------------------- start -------------------------------- */

  /**
   * 启动 / 重启一次练习：
   * - 立即重置队列、撤销栈、记录并进入 loading；
   * - 等待上一会话未完成的异步写，避免串数据（旧构建 token 失效）；
   * - 先构建首轮 4 题立即出题，其余题目后台分块构建（`PracticeQueue` WAIT/append 语义）。
   */
  async start(launch: PracticeLaunch): Promise<void> {
    const token = ++this.runToken;
    this.disposed = false;
    this.knownSkipInFlight = false;
    this.queue.reset([], 0);
    this.requeuedIds.clear();
    this.records = [];
    this.undoStack = [];
    this.sessionWordsByNorm = new Map();
    this.itemShownAtMs = 0;

    const settings = this.deps.getState().settings;
    this.replaceState({
      ...initialSessionState({
        accent: settings.accent,
        ttsEnabled: settings.ttsEnabled,
        revealOptionMeanings: settings.revealOptionMeanings,
        selfRatingEnabled: settings.selfRatingEnabled,
        speechRate: settings.speechRate,
      }),
      loading: true,
      mode: launch.mode,
    });
    this.stopSpeech();

    // 等上一会话的写入落盘（不阻塞 loading 渲染）。
    if (this.pending.size > 0) {
      await Promise.allSettled(Array.from(this.pending));
    }
    if (token !== this.runToken) return;

    await this.tick();
    if (token !== this.runToken) return;

    try {
      if (isPhraseMode(launch.mode) || launch.mode === 'RARE_MEANING') {
        await this.startSpecial(launch, token);
      } else {
        await this.startQuiz(launch, token);
      }
    } catch (err) {
      console.error('[PracticeSession] start failed', err);
      if (token !== this.runToken) return;
      this.update({ loading: false, emptyMessage: EMPTY_MESSAGES.specialLoadFailed });
    }
  }

  /* --------------------------- special practice --------------------------- */

  private async startSpecial(launch: PracticeLaunch, token: number): Promise<void> {
    const storeState = this.deps.getState();
    const targetBookId = launch.type === 'specificWords' ? null : launch.bookId;
    const words =
      targetBookId !== null
        ? storeState.words.filter((w) => w.bookId === targetBookId)
        : storeState.words;
    const wordsByNorm = normalizeWordsMap(words);
    this.sessionWordsByNorm = wordsByNorm;

    const data = this.deps.loadSpecialData
      ? await this.deps.loadSpecialData()
      : { phraseGroups: [] as PhraseGroup[], rareMeanings: [] as RareMeaningEntry[], collocations: [] as CollocationEntry[] };
    if (token !== this.runToken) return;

    await ensurePhraseProgressLoaded();
    const progressMap = getPhraseProgressMap();
    const keepForever = storeState.settings.keepMistakesPermanently;
    const collocations = data.collocations ?? [];

    const count =
      launch.type === 'standard'
        ? launch.count
        : launch.type === 'specificWords'
          ? Math.min(Math.max(launch.wordIds.length, 1), 50)
          : 20;

    const collocationCategory = launch.type === 'standard' ? (launch.collocationCategory ?? 'ALL') : 'ALL';
    const phraseScope = launch.type === 'standard' ? (launch.phraseScope ?? 'ALL') : 'ALL';
    const phraseStatusFilter = launch.type === 'standard' ? (launch.phraseStatusFilter ?? 'ALL') : 'ALL';

    const items =
      launch.mode === 'COLLOCATION'
        ? buildCollocationQuizItems(collocations, count, collocationCategory, {
            statusFilter: phraseStatusFilter,
            progressMap,
            keepMistakesPermanently: keepForever,
            random: this.random,
          })
        : launch.mode === 'PHRASE_FLASHCARD'
          ? buildPhraseFlashcardItems(
              collocations,
              data.phraseGroups,
              count,
              phraseScope,
              collocationCategory,
              {
                statusFilter: phraseStatusFilter,
                progressMap,
                keepMistakesPermanently: keepForever,
                random: this.random,
              },
            )
          : launch.mode === 'PHRASE_DISTINCTION'
            ? buildPhraseQuizItems(data.phraseGroups, count, wordsByNorm, this.random)
            : buildRareMeaningQuizItems(data.rareMeanings, count, wordsByNorm, this.random);

    if (items.length === 0) {
      this.update({ loading: false, emptyMessage: EMPTY_MESSAGES.specialLoadFailed });
      return;
    }

    this.queue.reset(items, items.length);
    this.queue.markBuilt();
    this.showItemAt(0);
  }

  /* ------------------------------ quiz practice --------------------------- */

  private loadPool(
    storeState: AppState,
    launch: PracticeLaunch,
  ): { pool: Word[]; allowRichModes: boolean } {
    const settings = storeState.settings;
    switch (launch.type) {
      case 'standard': {
        const book = storeState.books.find((b) => b.id === launch.bookId);
        const allowRichModes = book?.builtin !== false;
        const filter: WordFilter = launch.filter ?? 'ALL';
        const pool = pickWords(
          storeState,
          launch.bookId,
          launch.startOrd,
          launch.endOrd,
          launch.count,
          launch.allowRepeat,
          filter,
          this.random,
          launch.order ?? 'SHUFFLE',
          launch.startLetter ?? null,
        );
        return { pool, allowRichModes };
      }
      case 'dailyPack': {
        const book = storeState.books.find((b) => b.id === launch.bookId);
        const allowRichModes = book?.builtin !== false;
        const pack = dailyPack(
          storeState,
          launch.bookId,
          settings.newQuota,
          settings.reviewQuota,
          settings.mistakeQuota,
          this.now(),
          settings.keepMistakesPermanently,
        );
        const byId = new Map(storeState.words.map((w) => [w.id, w]));
        const pool = dailyPackWordIds(pack)
          .map((id) => byId.get(id))
          .filter((w): w is Word => w !== undefined);
        return { pool, allowRichModes };
      }
      case 'dueReview': {
        const pool = launch.includeAll
          ? allReviewWords(storeState, 100, launch.bookId ?? undefined)
          : dueReviewWords(storeState, 100, this.now(), launch.bookId ?? undefined);
        const book =
          launch.bookId !== null
            ? storeState.books.find((b) => b.id === launch.bookId)
            : undefined;
        const allowRichModes = launch.bookId !== null ? book?.builtin !== false : true;
        return { pool, allowRichModes };
      }
      case 'specificWords': {
        const byId = new Map(storeState.words.map((w) => [w.id, w]));
        const pool = launch.wordIds
          .map((id) => byId.get(id))
          .filter((w): w is Word => w !== undefined);
        const allowRichModes =
          pool.length > 0 && pool.every((w) => hasExample(w) || w.pos.trim().length > 0);
        return { pool, allowRichModes };
      }
      default:
        return { pool: [], allowRichModes: true };
    }
  }

  private async startQuiz(launch: PracticeLaunch, token: number): Promise<void> {
    const storeState = this.deps.getState();
    const settings = storeState.settings;
    const { pool, allowRichModes } = this.loadPool(storeState, launch);

    if (pool.length === 0) {
      this.update({ loading: false, emptyMessage: emptyMessageFor(launch) });
      return;
    }

    // 形近词池与混淆来源：与 Android 相同 — 优先同词库词（≥40 才用），否则全量词。
    const bookIds = new Set(pool.map((w) => w.bookId));
    const sameBooks = storeState.words.filter((w) => bookIds.has(w.bookId));
    const allWords = sameBooks.length >= 40 ? sameBooks : storeState.words;
    const confusePool = new Pool(allWords);
    this.sessionWordsByNorm = normalizeWordsMap(allWords);

    const practicedIds = new Set(storeState.practiceLog.map((row) => row.wordId));
    const count = launch.type === 'standard' ? launch.count : pool.length;
    const shouldShuffle =
      launch.type === 'standard'
        ? (launch.order ?? 'SHUFFLE') === 'SHUFFLE'
        : launch.type === 'specificWords'
          ? launch.preserveOrder !== true
          : true;
    const selected = QuizEngine.selectWords(
      pool,
      count,
      launch.mode,
      this.random,
      allowRichModes,
      confusePool,
      shouldShuffle,
    ).map((word) => ({ word, firstTime: !practicedIds.has(word.id) }));

    if (selected.length === 0) {
      this.update({ loading: false, emptyMessage: EMPTY_MESSAGES.quizFilter });
      return;
    }

    const buildChunk = (chunk: Array<{ word: Word; firstTime: boolean }>): QuizItem[] => {
      const items = QuizEngine.buildItems(
        chunk.map((c) => c.word),
        allWords,
        launch.mode,
        this.random,
        settings.ttsEnabled,
        allowRichModes,
        settings.varyDistractors,
        confusePool,
      );
      return items.map((item, idx) => ({ ...item, firstTime: chunk[idx]!.firstTime }));
    };

    const firstSize = Math.min(FIRST_BATCH_SIZE, selected.length);
    const firstBatch = buildChunk(selected.slice(0, firstSize));
    this.queue.reset(firstBatch, selected.length);
    if (firstSize >= selected.length) this.queue.markBuilt();
    this.showItemAt(0);

    if (firstSize >= selected.length) return;

    for (let offset = firstSize; offset < selected.length; offset += BACKGROUND_CHUNK_SIZE) {
      await this.tick();
      if (token !== this.runToken) return;
      const chunk = selected.slice(offset, offset + BACKGROUND_CHUNK_SIZE);
      this.queue.append(buildChunk(chunk));
      const builtAll = offset + BACKGROUND_CHUNK_SIZE >= selected.length;
      if (builtAll) this.queue.markBuilt();
      if (this.state.preparingNext && this.queue.next(this.state.currentIndex).kind !== 'WAIT') {
        this.advanceAfterWaiting();
      } else if (builtAll) {
        this.update({ totalPlanned: this.queue.plannedTotal });
      }
    }
  }

  /* ------------------------------ item display ---------------------------- */

  private showItemAt(index: number): void {
    const item = this.queue.items[index];
    if (!item) return;
    this.itemShownAtMs = this.now();
    this.update({
      loading: false,
      preparingNext: false,
      finishing: false,
      currentItem: item,
      currentIndex: index,
      totalPlanned: this.queue.plannedTotal,
      answered: false,
      lastCorrect: false,
      selectedOption: -1,
      spellInput: '',
      showHint: false,
      spellDiagnosis: null,
      selfRated: null,
      lastElapsedMs: 0,
      cardFlipped: false,
      confusedWord: null,
      undoCount: this.undoStack.length,
    });

    // 自动朗读：开启 TTS 且当前模式不会在答前泄漏英文答案（审计 F-01）。
    // ZH_EN / CONFUSABLE / EX_SPELL 的题干不含目标英文，答前朗读/音标会直接透题；PHRASE_DISTINCTION 读正确短语同样透题。
    const settings = this.deps.getState().settings;
    if (settings.ttsEnabled && !revealsAnswerBeforeAnswer(item.mode)) {
      this.speakAuto(item.word.word);
    }
  }

  /* ------------------------------- answering ------------------------------ */

  updateSpellInput(text: string): void {
    if (this.disposed || this.state.answered) return;
    this.update({ spellInput: text });
  }

  revealHint(): void {
    if (this.disposed) return;
    this.update({ showHint: true });
  }

  submitOption(optionIndex: number): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || state.answered || item.spell || item.flashcard) return;
    if (optionIndex < 0 || optionIndex >= item.options.length) return;

    const correct = optionIndex === item.correctOption;
    const userAnswer = item.options[optionIndex] ?? '';
    const pickedWord = item.optionWords[optionIndex] ?? null;

    let confused: Word | null = null;
    if (
      !correct &&
      pickedWord !== null &&
      pickedWord.id !== item.word.id &&
      (areConfusable(item.word, pickedWord) || item.mode === 'CONFUSABLE')
    ) {
      confused = pickedWord;
    } else if (item.mode === 'CONFUSABLE') {
      confused = item.confusablePartner;
    }

    this.recordResult(item, userAnswer, correct, {
      selectedOption: optionIndex,
      confusedWord: confused,
    });
  }

  submitSpell(): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || state.answered || !item.spell) return;
    const input = state.spellInput.trim();
    if (input.length === 0) return;

    const correct = QuizEngine.isAcceptable(input, item.answer, item.accept);
    const diagnosis = correct ? null : QuizEngine.diagnose(input, item.answer);
    let confused: Word | null = null;
    if (!correct) {
      const candidate = this.sessionWordsByNorm.get(Confuse.normalizeWord(input));
      if (
        candidate !== undefined &&
        candidate.id !== item.word.id &&
        areConfusable(item.word, candidate)
      ) {
        confused = candidate;
      }
    }
    this.recordResult(item, input, correct, { diagnosis, confusedWord: confused });
  }

  flipFlashcard(): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || !item.flashcard) return;
    this.update({ cardFlipped: !state.cardFlipped });
  }

  /**
   * 闪卡「记得 / 忘记」：
   * - 记录 AnswerRecord 并压入撤销栈（`addedRecord`）；
   * - 直接掌握：记得 && knownBehavior !== ENTER_REVIEW；
   * - 队列不重排（闪卡永不加题），推进到下一题。
   */
  submitFlashcard(remembered: boolean): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || !item.flashcard) return;
    if (state.loading || state.finished || state.finishing) return;

    const elapsed = Math.max(0, this.now() - this.itemShownAtMs);
    const record: AnswerRecord = {
      wordId: item.word.id,
      word: item.word.word,
      meaning: meaningWithPos(item.word),
      answer: item.answer,
      userAnswer: remembered ? '记得' : '忘记',
      correct: remembered,
      elapsedMs: elapsed,
    };
    this.records.push(record);

    const knownBehavior = this.deps.getState().settings.knownBehavior;
    const directMaster = remembered && knownBehavior !== 'ENTER_REVIEW';
    let snapshotJob: Promise<WordProgressSnapshot | null>;
    let phraseSnapshotJob: Promise<PhraseUndoSnapshot | null> | undefined;
    if (item.phraseKey) {
      snapshotJob = Promise.resolve(null);
      phraseSnapshotJob = this.track(
        recordPhraseAnswer(
          item.phraseKey,
          item.phraseKind ?? 'collocation',
          item.collocation?.category ?? '',
          remembered,
          this.now(),
        ),
      );
    } else {
      snapshotJob = this.track(
        this.deps.actions.answerWord(item.word.id, item.mode, remembered, elapsed, directMaster),
      );
    }

    this.undoStack.push({
      previousIndex: state.currentIndex,
      item,
      wasRemoved: false,
      addedRecord: true,
      snapshotJob,
      phraseSnapshotJob,
    });
    this.update({ undoCount: this.undoStack.length, records: this.records.slice() });

    this.handleNext(this.queue.next(state.currentIndex));
  }

  /**
   * 连续撤销闪卡操作（本轮不限步数）：
   * 恢复队列位置（「太简单」需插回原位）、弹出对应记录、等待异步快照并回滚数据库。
   */
  undoLastFlashcard(): void {
    if (this.disposed) return;
    const state = this.state;
    if (state.loading || state.finishing || state.finished) return;
    if (this.undoStack.length === 0) return;

    const entry = this.undoStack.pop()!;
    if (entry.addedRecord && this.records.length > 0) {
      this.records.pop();
    }
    let restoreIndex = entry.previousIndex;
    if (entry.wasRemoved) {
      this.queue.insertAt(restoreIndex, entry.item);
    } else if (this.queue.items[restoreIndex]?.word.id !== entry.item.word.id) {
      const matched = this.queue.items.findIndex((it) => it.word.id === entry.item.word.id);
      if (matched >= 0) {
        restoreIndex = matched;
      } else {
        this.queue.insertAt(restoreIndex, entry.item);
      }
    }
    restoreIndex = Math.min(Math.max(0, restoreIndex), Math.max(0, this.queue.items.length - 1));

    const remaining = this.undoStack.length;
    this.update({
      undoCount: remaining,
      records: this.records.slice(),
      snackMessage: remaining > 0 ? `已撤销上一张，还可再撤 ${remaining} 步` : '已撤销上一张',
    });
    this.showItemAt(restoreIndex);

    // 异步快照回滚：按撤销顺序串行执行，结算前会被等待。
    const snapshotJob = entry.snapshotJob;
    const phraseSnapshotJob = entry.phraseSnapshotJob;
    const restore = this.restoreChain.then(async () => {
      if (phraseSnapshotJob) {
        const phraseSnap = await phraseSnapshotJob.catch(() => null);
        if (phraseSnap !== null) {
          await restorePhraseSnapshot(phraseSnap);
        }
        return;
      }
      const snapshot = await snapshotJob.catch(() => null);
      if (snapshot !== null) {
        await this.deps.actions.restoreSnapshot(snapshot);
      }
    });
    const guarded = restore.catch((err: unknown) => {
      console.error('[PracticeSession] restore snapshot failed', err);
      this.update({ snackMessage: '撤销恢复进度失败，请稍后重试' });
    });
    this.restoreChain = guarded;
    this.pending.add(guarded);
    void guarded.then(() => {
      this.pending.delete(guarded);
    });
  }

  /**
   * 太简单，不再练：
   * - 合成负数 ID：仅移出当前队列，不写数据库；
   * - 闪卡：setKnownWithSnapshot(true) 并压撤销栈（不记答题记录），移出队列；
   * - 其他模式：setKnown(true)，移出队列，不提供撤销。
   */
  markKnownAndSkip(): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || state.loading || state.finished || state.finishing) return;

    if (item.word.id <= 0) {
      this.queue.removeAt(state.currentIndex);
      this.update({ totalPlanned: this.queue.plannedTotal });
      this.handleNext(this.queue.next(state.currentIndex - 1));
      return;
    }

    if (item.flashcard) {
      const snapshotJob = this.track(this.deps.actions.setKnownWithSnapshot(item.word.id, true));
      this.undoStack.push({
        previousIndex: state.currentIndex,
        item,
        wasRemoved: true,
        addedRecord: false,
        snapshotJob,
      });
      this.queue.removeAt(state.currentIndex);
      this.update({
        undoCount: this.undoStack.length,
        totalPlanned: this.queue.plannedTotal,
        snackMessage: `「${item.word.word}」已标记为已掌握（可在「已学过」查看，可点右上撤销）`,
      });
      this.handleNext(this.queue.next(state.currentIndex - 1));
      return;
    }

    if (this.knownSkipInFlight) return;
    this.knownSkipInFlight = true;
    const token = this.runToken;
    const tracked = this.track(this.deps.actions.setKnown(item.word.id, true));
    void tracked
      .then(() => {
        this.knownSkipInFlight = false;
        if (token !== this.runToken) return;
        if (this.state.currentItem?.word.id !== item.word.id) return;
        this.queue.removeAt(this.state.currentIndex);
        this.update({
          snackMessage: `「${item.word.word}」已标记为已掌握（可在「已学过」查看，不进入已屏蔽列表）`,
          totalPlanned: this.queue.plannedTotal,
        });
        this.handleNext(this.queue.next(this.state.currentIndex - 1));
      })
      .catch(() => {
        this.knownSkipInFlight = false;
      });
  }

  /** 我不会：记为错误作答（非闪卡会重排一次；不设置拼写诊断）。 */
  markDontKnow(): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || state.answered || state.loading || state.finished || state.finishing) return;
    this.recordResult(item, '不会', false);
  }

  private recordResult(
    item: QuizItem,
    userAnswer: string,
    correct: boolean,
    opts: { selectedOption?: number; diagnosis?: string | null; confusedWord?: Word | null } = {},
  ): void {
    const elapsed = Math.max(0, this.now() - this.itemShownAtMs);
    const record: AnswerRecord = {
      wordId: item.word.id,
      word: item.word.word,
      meaning: meaningWithPos(item.word),
      answer: item.answer,
      userAnswer,
      correct,
      elapsedMs: elapsed,
    };
    this.records.push(record);

    // 非闪卡答错：每个词每轮最多重排一次（追加队尾）。闪卡永不重排。
    if (!correct && !item.flashcard && !this.requeuedIds.has(item.word.id)) {
      this.requeuedIds.add(item.word.id);
      this.queue.requeue(item);
    }

    this.update({
      answered: true,
      lastCorrect: correct,
      selectedOption: opts.selectedOption ?? -1,
      spellDiagnosis: opts.diagnosis ?? null,
      lastElapsedMs: elapsed,
      confusedWord: opts.confusedWord ?? null,
      totalPlanned: this.queue.plannedTotal,
      records: this.records.slice(),
    });

    const knownBehavior = this.deps.getState().settings.knownBehavior;
    const directMaster = correct && knownBehavior === 'ALL_DIRECT_MASTER';
    if (item.phraseKey) {
      void this.track(
        recordPhraseAnswer(
          item.phraseKey,
          item.phraseKind ?? 'collocation',
          item.collocation?.category ?? '',
          correct,
          this.now(),
        ),
      ).catch(() => {
        /* 错误已由 track 转为 snack；会话继续 */
      });
    } else {
      void this.track(
        this.deps.actions.answerWord(item.word.id, item.mode, correct, elapsed, directMaster),
      ).catch(() => {
        /* 错误已由 track 转为 snack；会话继续 */
      });
    }
  }

  nextQuestion(): void {
    if (this.disposed) return;
    const state = this.state;
    if (!state.answered || state.loading || state.finished || state.finishing) return;
    this.handleNext(this.queue.next(state.currentIndex));
  }

  private advanceAfterWaiting(): void {
    this.handleNext(this.queue.next(this.state.currentIndex));
  }

  private handleNext(next: ReturnType<PracticeQueue['next']>): void {
    if (next.kind === 'SHOW') {
      this.showItemAt(next.index);
    } else if (next.kind === 'WAIT') {
      this.update({ preparingNext: true });
    } else {
      void this.finishSession();
    }
  }

  /* -------------------------------- finish -------------------------------- */

  private async finishSession(): Promise<void> {
    const token = this.runToken;
    if (this.state.finishing || this.state.finished) return;
    this.update({ preparingNext: false, finishing: true });

    // 等待所有答题/快照/撤销写入落盘（包括等待期间新产生的写入）。
    await this.waitForPending();
    if (token !== this.runToken) return;

    let unlocked: AchievementDef[] = [];
    try {
      const result = await this.deps.actions.checkAchievements();
      unlocked = Array.isArray(result) ? result : [];
    } catch (err) {
      console.error('[PracticeSession] checkAchievements failed', err);
      unlocked = [];
    }
    if (token !== this.runToken) return;

    const records = this.records.slice();
    // 进入结算页后清空撤销栈（结算页无撤销入口）。
    this.undoStack = [];
    this.stopSpeech();
    this.update({
      finishing: false,
      finished: true,
      records,
      newlyUnlocked: unlocked,
      undoCount: 0,
      snackMessage: null,
    });
  }

  /* --------------------------- star / note / rating ----------------------- */

  toggleStar(): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!item || item.word.id <= 0 || state.finished) return;
    const newStar = !item.word.starred;
    const updated: QuizItem = { ...item, word: { ...item.word, starred: newStar } };
    this.queue.replaceAt(state.currentIndex, updated);
    this.update({ currentItem: updated });
    void this.track(this.deps.actions.setStar(item.word.id, newStar)).catch(() => {
      /* snack 已提示 */
    });
  }

  saveWordNote(wordId: number, note: string): void {
    if (this.disposed || wordId <= 0) return;
    const trimmed = note.trim();
    const state = this.state;
    const item = state.currentItem;
    if (item && item.word.id === wordId) {
      const updated: QuizItem = { ...item, word: { ...item.word, note: trimmed } };
      this.queue.replaceAt(state.currentIndex, updated);
      this.update({ currentItem: updated });
    }
    const token = this.runToken;
    void this.track(this.deps.actions.setNote(wordId, trimmed))
      .then(() => {
        if (token !== this.runToken) return;
        this.update({ snackMessage: trimmed.length === 0 ? '已清空笔记' : '已保存笔记' });
      })
      .catch(() => {
        /* snack 已提示 */
      });
  }

  rateSelf(rating: ReviewRating): void {
    if (this.disposed) return;
    const state = this.state;
    const item = state.currentItem;
    if (!state.answered || !item || item.word.id <= 0) return;
    this.update({ selfRated: rating });
    void this.track(this.deps.actions.rateWord(item.word.id, rating)).catch(() => {
      /* snack 已提示 */
    });
  }

  /* -------------------------------- dispose ------------------------------- */

  /**
   * 释放会话：使进行中的构建/结算失效并停止朗读。
   * 注意：页面卸载通常只调用 `stopSpeechQuietly()`；此方法供测试与明确销毁场景使用。
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.runToken += 1;
    this.stopSpeech();
    this.update({ loading: false, preparingNext: false, finishing: false });
  }
}

/** 便于测试/调试的纯函数：是否可撤销（会话未结算且栈非空）。 */
export function canUndoSession(state: SessionState): boolean {
  return state.undoCount > 0 && !state.finished && !state.finishing;
}

/** 合成负 ID 判断（词组辨析 `-(idx+1)` / 熟词僻义 `-(10000+idx)` 均 < 0）。 */
export function isSyntheticWordId(wordId: number): boolean {
  return wordId < 0;
}

/** 当前题是否可显示「太简单，不再练」：首次练习、正 ID、非词组/僻义、未作答。 */
export function canMarkTooEasy(state: SessionState): boolean {
  const item = state.currentItem;
  if (!item || state.answered || state.loading || state.finishing || state.finished) return false;
  if (item.word.id <= 0) return false;
  if (item.mode === 'PHRASE_DISTINCTION' || item.mode === 'RARE_MEANING') return false;
  return item.firstTime;
}

/**
 * 该题型在作答前显示/朗读目标英文是否会透题（审计 F-01）：
 * - `ZH_EN`（看中文选英文）、`CONFUSABLE`（看中文选形近词）、`EX_SPELL`（例句挖空填词）
 *   的题干不含目标英文，答前音标/朗读会直接给出答案；
 * - `PHRASE_DISTINCTION` 朗读的是正确短语，同样属于透题。
 * `EN_ZH` / `FLASHCARD` / `LISTEN_ZH` / `LISTEN_SPELL` / `RARE_MEANING` / `FORM` 的题干本身已含英文或依赖发音，不属透题。
 */
export function revealsAnswerBeforeAnswer(mode: PracticeMode): boolean {
  return (
    mode === 'ZH_EN' ||
    mode === 'CONFUSABLE' ||
    mode === 'EX_SPELL' ||
    mode === 'PHRASE_DISTINCTION' ||
    mode === 'COLLOCATION'
  );
}

/** 当前题是否可显示「朗读发音」按钮：透题模式仅在作答后显示。 */
export function canShowSpeakButton(state: SessionState): boolean {
  const item = state.currentItem;
  if (!item) return false;
  return !revealsAnswerBeforeAnswer(item.mode) || state.answered;
}

/** 顶栏进度文案：与 Android `${(currentIndex + 1).coerceAtMost(totalPlanned)} / ${totalPlanned}` 一致。 */
export function sessionCounterText(state: SessionState): string {
  const index = Math.min(state.currentIndex + 1, state.totalPlanned);
  return `${index} / ${state.totalPlanned}`;
}

/** 进度条比例：`(currentIndex + (answered ? 1 : 0)) / max(1, totalPlanned)`。 */
export function sessionProgress(state: SessionState): number {
  if (state.totalPlanned <= 0) return 0;
  const done = state.currentIndex + (state.answered ? 1 : 0);
  return Math.min(Math.max(done / state.totalPlanned, 0), 1);
}

/** 合成一个最小可用的 `Word`（测试与空态占位用；不写数据库）。 */
export function syntheticWord(input: {
  id: number;
  word: string;
  pos?: string;
  meaning?: string;
  bookId?: number;
  ord?: number;
}): Word {
  return createWord({
    id: input.id,
    bookId: input.bookId ?? -1,
    ord: input.ord ?? 1,
    word: input.word,
    pos: input.pos ?? '',
    meaning: input.meaning ?? '',
  });
}

export { exampleEn };
export default PracticeSession;
