/**
 * 纯选择器 / 统计查询（docs/architecture.md §4.3）。
 *
 * 全部为纯函数：只读 `DataTables`（`AppState` 可直接传入），不读写 IDB、不改入参。
 * 口径严格对齐 Android `StatsRepository.kt` / `ReviewRepository.kt` /
 * `WordBookRepository.kt` / `CursorMappers.visibleIndex`：
 * - 统计默认排除 blocked；`Book.wordCount` 只计未屏蔽词；
 * - 练习范围与列表展示使用「可见序号」：按 book 内原始 ord 排序、排除 blocked 后重新 1-based 编号；
 * - 排序在 Android SQL 未指定次序的并列场景补充 wordId 升序作为确定性 tie-break。
 */

import {
  Achievements,
  DAY_MS,
  Pos,
  StreakCalc,
  dailyStat,
  dateKeysForLastDays,
  shuffled,
  todayKey,
  type AchievementDef,
  type AchievementSnapshot,
  type CsvFormat,
  type CustomQuizFilter,
  type DailyPack,
  type DailyStat,
  type LearnedScope,
  type LearnedStats,
  type MasteryStats,
  type MistakeItem,
  type MistakeRow,
  type MistakeSort,
  type ModeStat,
  type PracticeLogRow,
  type PracticeOrder,
  type QuizSourceScope,
  type ReviewRow,
  type StudySummary,
  type Word,
  type WordFilter,
  type WordProgress,
} from '../domain';
import type { DataTables } from './types';

type Tables = DataTables;

/* ------------------------------------------------------------------ */
/* 内部工具                                                             */
/* ------------------------------------------------------------------ */

function byId<T extends { id: number }>(rows: readonly T[]): Map<number, T> {
  const map = new Map<number, T>();
  for (const row of rows) if (!map.has(row.id)) map.set(row.id, row);
  return map;
}

function applyLimit<T>(items: T[], limit: number | undefined | null): T[] {
  if (limit === undefined || limit === null || limit === Infinity) return items;
  if (!Number.isFinite(limit)) return items;
  return items.slice(0, Math.max(0, Math.trunc(limit)));
}

function wordAlphaCompare(a: Word, b: Word): number {
  const la = a.word.toLowerCase();
  const lb = b.word.toLowerCase();
  if (la < lb) return -1;
  if (la > lb) return 1;
  return 0;
}

function matchesQuery(word: Word, queryLower: string): boolean {
  return word.word.toLowerCase().includes(queryLower) || word.meaning.toLowerCase().includes(queryLower);
}

interface MistakeJoin {
  word: Word;
  m: MistakeRow;
  r: ReviewRow | undefined;
}

function compareMistakeJoin(a: MistakeJoin, b: MistakeJoin, sort: MistakeSort): number {
  switch (sort) {
    case 'WRONG':
      return b.m.wrong - a.m.wrong || b.m.lastAt - a.m.lastAt || a.word.id - b.word.id;
    case 'DUE':
      return (a.r?.dueAt ?? 0) - (b.r?.dueAt ?? 0) || a.word.id - b.word.id;
    case 'ALPHABET':
      return wordAlphaCompare(a.word, b.word) || a.word.id - b.word.id;
    case 'RECENT':
    default:
      return b.m.lastAt - a.m.lastAt || a.word.id - b.word.id;
  }
}

/* ------------------------------------------------------------------ */
/* 可见序号与词库列表                                                    */
/* ------------------------------------------------------------------ */

/** 词库未屏蔽词数量（对应 Android `WordBookRepository.wordCount`）。 */
export function bookWordCount(tables: Tables, bookId: number): number {
  let count = 0;
  for (const w of tables.words) if (w.bookId === bookId && !w.blocked) count += 1;
  return count;
}

/**
 * 可见序号映射：`wordId -> 1-based 可见序号`。
 * 按 book 内原始 `ord ASC, id ASC` 排序并排除 blocked（对应 `WordCursorMappers.visibleIndex`）。
 */
export function visibleOrdMap(tables: Tables, bookId: number): Map<number, number> {
  const list = tables.words
    .filter((w) => w.bookId === bookId && !w.blocked)
    .sort((a, b) => a.ord - b.ord || a.id - b.id);
  const map = new Map<number, number>();
  for (let i = 0; i < list.length; i += 1) map.set(list[i]!.id, i + 1);
  return map;
}

function mapVisibleOrd(word: Word, ordMap: Map<number, number>): Word {
  const ord = ordMap.get(word.id);
  if (ord === undefined || ord === word.ord) return word;
  return { ...word, ord };
}

export interface VisibleWordsOptions {
  filter?: WordFilter;
  query?: string;
  sort?: MistakeSort;
  /** 可选截断；不传/Infinity 返回全部匹配。 */
  limit?: number;
}

/**
 * 词库页面列表（对应 Android `WordBookRepository.words`）：
 * - 排除 blocked（`filter='BLOCKED'` 时只返回 blocked 且保留原始 ord）；
 * - 非 BLOCKED 结果把 `word.ord` 重映射为可见序号；
 * - `query` 对英文/释义做大小写不敏感包含匹配；
 * - MISTAKES / LEARNED / STARRED / ALL 排序与 Android 一致。
 * 默认不截断（返回全部匹配），传入 `limit` 才截断（Library 可自行分页）。
 */
export function visibleWordsOfBook(tables: Tables, bookId: number, opts: VisibleWordsOptions = {}): Word[] {
  const filter: WordFilter = opts.filter ?? 'ALL';
  const query = (opts.query ?? '').trim();
  const sort: MistakeSort = opts.sort ?? 'RECENT';
  const limit = opts.limit;
  if (limit !== undefined && limit !== null && Number.isFinite(limit) && limit <= 0) return [];

  const practiceMap = new Map<number, PracticeLogRow>();
  for (const p of tables.practiceLog) if (!practiceMap.has(p.wordId)) practiceMap.set(p.wordId, p);
  const reviewMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!reviewMap.has(r.wordId)) reviewMap.set(r.wordId, r);
  const mistakeMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (!mistakeMap.has(m.wordId)) mistakeMap.set(m.wordId, m);

  const queryLower = query.toLowerCase();
  interface Row {
    word: Word;
    m?: MistakeRow;
    p?: PracticeLogRow;
    r?: ReviewRow;
  }
  const rows: Row[] = [];

  for (const w of tables.words) {
    if (w.bookId !== bookId) continue;
    if (filter === 'BLOCKED') {
      if (!w.blocked) continue;
    } else if (w.blocked) {
      continue;
    }
    if (filter === 'STARRED' && !w.starred) continue;
    if (filter === 'MISTAKES' && !mistakeMap.has(w.id)) continue;
    if (filter === 'LEARNED') {
      const p = practiceMap.get(w.id);
      if (!(p !== undefined || w.known)) continue;
    }
    if (queryLower.length > 0 && !matchesQuery(w, queryLower)) continue;
    rows.push({
      word: w,
      m: mistakeMap.get(w.id),
      p: practiceMap.get(w.id),
      r: reviewMap.get(w.id),
    });
  }

  if (filter === 'BLOCKED') {
    rows.sort((a, b) => a.word.ord - b.word.ord || a.word.id - b.word.id);
    return applyLimit(
      rows.map((row) => row.word),
      limit,
    );
  }

  if (filter === 'MISTAKES') {
    rows.sort((a, b) => {
      const ma = a.m as MistakeRow;
      const mb = b.m as MistakeRow;
      switch (sort) {
        case 'WRONG':
          return mb.wrong - ma.wrong || mb.lastAt - ma.lastAt || a.word.id - b.word.id;
        case 'DUE':
          return (a.r?.dueAt ?? 0) - (b.r?.dueAt ?? 0) || a.word.id - b.word.id;
        case 'ALPHABET':
          return wordAlphaCompare(a.word, b.word) || a.word.id - b.word.id;
        case 'RECENT':
        default:
          return mb.lastAt - ma.lastAt || a.word.id - b.word.id;
      }
    });
  } else if (filter === 'LEARNED') {
    rows.sort(
      (a, b) =>
        (b.p?.lastAt ?? 0) - (a.p?.lastAt ?? 0) ||
        a.word.ord - b.word.ord ||
        a.word.id - b.word.id,
    );
  } else {
    rows.sort((a, b) => a.word.ord - b.word.ord || a.word.id - b.word.id);
  }

  const limited = applyLimit(rows, limit);
  const ordMap = visibleOrdMap(tables, bookId);
  return limited.map((row) => mapVisibleOrd(row.word, ordMap));
}

/** 搜索词库（对应 Android `WordBookRepository.searchWords`）。 */
export function searchWords(
  tables: Tables,
  query: string,
  bookId: number | null = null,
  limit = 200,
): Word[] {
  const q = (query ?? '').trim();
  if (q.length === 0) {
    if (bookId === null || bookId === undefined) return [];
    if (Number.isFinite(limit) && limit <= 0) return [];
    const rows = tables.words
      .filter((w) => w.bookId === bookId && !w.blocked)
      .sort((a, b) => a.ord - b.ord || a.id - b.id);
    const ordMap = visibleOrdMap(tables, bookId);
    return applyLimit(rows, limit).map((w) => mapVisibleOrd(w, ordMap));
  }
  if (Number.isFinite(limit) && limit <= 0) return [];
  const qLower = q.toLowerCase();
  interface Ranked {
    word: Word;
    rank: number;
  }
  const ranked: Ranked[] = [];
  for (const w of tables.words) {
    if (w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    if (!matchesQuery(w, qLower)) continue;
    const wl = w.word.toLowerCase();
    const rank = wl === qLower ? 0 : wl.startsWith(qLower) ? 1 : 2;
    ranked.push({ word: w, rank });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.word.word.length - b.word.word.length ||
      wordAlphaCompare(a.word, b.word) ||
      a.word.id - b.word.id,
  );
  const limited = applyLimit(ranked, limit);
  if (bookId !== null && bookId !== undefined) {
    const ordMap = visibleOrdMap(tables, bookId);
    return limited.map(({ word }) => mapVisibleOrd(word, ordMap));
  }
  return limited.map(({ word }) => word);
}

/**
 * 按可见序号区间抽词（对应 Android `WordBookRepository.pickWords`）。
 * - 排除 blocked / known；`filter='BLOCKED'` 直接返回空；
 * - 候选词先映射为可见序号，再筛选 `startOrd..endOrd`（含端点）；
 * - `filter='ALL' && !allowRepeat` 时排除已有 `practice_log` 的词（其余 filter 不排除）；
 * - 结果随机打乱后取前 `count` 个；`word.ord` 为可见序号。
 */
export function pickWords(
  tables: Tables,
  bookId: number,
  startOrd: number,
  endOrd: number,
  count: number,
  allowRepeat: boolean,
  filter: WordFilter = 'ALL',
  random: () => number = Math.random,
  order: PracticeOrder = 'SHUFFLE',
  startLetter: string | null = null,
): Word[] {
  if (count <= 0 || filter === 'BLOCKED') return [];
  const ordMap = visibleOrdMap(tables, bookId);
  const logSet = new Set<number>();
  for (const p of tables.practiceLog) logSet.add(p.wordId);
  const mistakeSet = new Set<number>();
  for (const m of tables.mistakes) mistakeSet.add(m.wordId);

  const pool: Word[] = [];
  const targetLetter = startLetter?.trim().toUpperCase() || null;
  for (const w of tables.words) {
    if (w.bookId !== bookId || w.blocked || w.known) continue;
    if (filter === 'MISTAKES' && !mistakeSet.has(w.id)) continue;
    if (filter === 'LEARNED' && !logSet.has(w.id)) continue;
    if (filter === 'STARRED' && !w.starred) continue;
    const ord = ordMap.get(w.id) ?? w.ord;
    if (ord < startOrd || ord > endOrd) continue;
    if (targetLetter !== null && w.word.trimStart().slice(0, 1).toUpperCase() !== targetLetter) continue;
    const mapped = ord === w.ord ? w : { ...w, ord };
    pool.push(mapped);
  }

  let finalPool = pool;
  if (filter === 'ALL' && !allowRepeat) {
    finalPool = pool.filter((w) => !logSet.has(w.id));
  }
  let ordered: Word[];
  switch (order) {
    case 'BOOK':
      ordered = finalPool.slice().sort((a, b) => a.ord - b.ord || a.id - b.id);
      break;
    case 'ALPHABET':
      ordered = finalPool
        .slice()
        .sort((a, b) => a.word.trim().toLowerCase().localeCompare(b.word.trim().toLowerCase()) || a.id - b.id);
      break;
    case 'SHUFFLE':
    default:
      ordered = shuffled(finalPool, random);
      break;
  }
  return ordered.slice(0, Math.floor(count));
}

/** 各首字母（A–Z）的总词数与当前可用词数（对齐 Android rc5 `letterCounts`，供首页字母条）。 */
export function letterCounts(
  tables: Tables,
  bookId: number,
  allowRepeat: boolean,
): Record<string, { available: number; total: number }> {
  const practiced = new Set<number>();
  if (!allowRepeat) for (const p of tables.practiceLog) practiced.add(p.wordId);
  const totals = new Array<number>(26).fill(0);
  const avail = new Array<number>(26).fill(0);
  for (const w of tables.words) {
    if (w.bookId !== bookId || w.blocked || w.known) continue;
    const ch = w.word.trimStart().slice(0, 1).toUpperCase();
    if (ch.length === 0 || ch < 'A' || ch > 'Z') continue;
    const idx = ch.charCodeAt(0) - 65;
    totals[idx] = (totals[idx] ?? 0) + 1;
    if (allowRepeat || !practiced.has(w.id)) avail[idx] = (avail[idx] ?? 0) + 1;
  }
  const out: Record<string, { available: number; total: number }> = {};
  for (let i = 0; i < 26; i += 1) {
    out[String.fromCharCode(65 + i)] = { available: avail[i] ?? 0, total: totals[i] ?? 0 };
  }
  return out;
}

/**
 * 快速筛选组卷（对应 Android `WordBookRepository.filterQuizWordIds`）。
 * 返回全部命中 wordId，按原始 `ord ASC` 排序；`shuffleOrder=true` 时再打乱。
 * 注意：与 Android 一样**不应用 `filter.limit`**（`CustomQuizSheet` 自行 `take(limit)`，
 * 并将完整长度作为「命中数」展示）。
 */
export function filterQuizWordIds(
  tables: Tables,
  filter: CustomQuizFilter,
  now: number = Date.now(),
  random: () => number = Math.random,
): number[] {
  const { bookId, source, excludeKnown, posFilter, order } = filter;
  const cutoff = now - 7 * DAY_MS;

  const logSet = new Set<number>();
  for (const p of tables.practiceLog) logSet.add(p.wordId);
  const misMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (!misMap.has(m.wordId)) misMap.set(m.wordId, m);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!revMap.has(r.wordId)) revMap.set(r.wordId, r);
  const wrongEventWords = new Set<number>();
  for (const e of tables.practiceEvents) {
    if (!e.correct && e.at >= cutoff) wrongEventWords.add(e.wordId);
  }

  const matched: Word[] = [];
  for (const w of tables.words) {
    if (w.bookId !== bookId || w.blocked) continue;
    if (excludeKnown && w.known) continue;

    const scope: QuizSourceScope = source;
    switch (scope) {
      case 'ALL':
        break;
      case 'UNLEARNED':
        if (logSet.has(w.id)) continue;
        break;
      case 'STARRED':
        if (!w.starred) continue;
        break;
      case 'MISTAKES_ALL':
        if (!misMap.has(w.id)) continue;
        break;
      case 'MISTAKES_7D': {
        const m = misMap.get(w.id);
        const recentMistake = m !== undefined && m.lastAt >= cutoff;
        if (!recentMistake && !wrongEventWords.has(w.id)) continue;
        break;
      }
      case 'DIFFICULT': {
        const m = misMap.get(w.id);
        const r = revMap.get(w.id);
        const difficult =
          (m?.wrong ?? 0) >= 2 || (r?.lapses ?? 0) >= 1 || (r !== undefined && r.ease < 2.2);
        if (!difficult) continue;
        break;
      }
      case 'WITH_NOTE':
        if (w.note.trim().length === 0) continue;
        break;
      default:
        break;
    }

    if (posFilter.trim().length > 0 && !Pos.matchesFilter(w.pos, posFilter)) continue;
    matched.push(w);
  }

  if (order === 'ALPHABET') {
    matched.sort(
      (a, b) => a.word.trim().toLowerCase().localeCompare(b.word.trim().toLowerCase()) || a.id - b.id,
    );
  } else {
    matched.sort((a, b) => a.ord - b.ord || a.id - b.id);
  }
  const ids = matched.map((w) => w.id);
  return order === 'SHUFFLE' ? shuffled(ids, random) : ids;
}

/* ------------------------------------------------------------------ */
/* 错题 / 星标                                                          */
/* ------------------------------------------------------------------ */

/**
 * 错题列表（对应 Android `ReviewRepository.mistakes`）。
 * 排除 blocked；传入 bookId 时把 `word.ord` 重映射为可见序号，并只取该库。
 */
export function mistakes(
  tables: Tables,
  bookId: number | null = null,
  sort: MistakeSort = 'RECENT',
): MistakeItem[] {
  const misMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (!misMap.has(m.wordId)) misMap.set(m.wordId, m);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!revMap.has(r.wordId)) revMap.set(r.wordId, r);

  const joins: MistakeJoin[] = [];
  for (const w of tables.words) {
    if (w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    const m = misMap.get(w.id);
    if (!m) continue;
    joins.push({ word: w, m, r: revMap.get(w.id) });
  }
  joins.sort((a, b) => compareMistakeJoin(a, b, sort));

  const ordMap =
    bookId !== null && bookId !== undefined ? visibleOrdMap(tables, bookId) : null;
  return joins.map(({ word, m, r }) => ({
    word: ordMap ? mapVisibleOrd(word, ordMap) : word,
    wrongCount: m.wrong,
    mode: m.mode,
    lastAt: m.lastAt,
    streak: m.streak,
    level: r?.level ?? 0,
    dueAt: r?.dueAt ?? 0,
    lapses: r?.lapses ?? 0,
  }));
}

/** 错题数量（排除 blocked；可选按词库）。 */
export function mistakeCount(tables: Tables, bookId: number | null = null): number {
  if (bookId === null || bookId === undefined) {
    const wordIds = new Set<number>();
    for (const w of tables.words) if (!w.blocked) wordIds.add(w.id);
    let count = 0;
    for (const m of tables.mistakes) if (wordIds.has(m.wordId)) count += 1;
    return count;
  }
  const wordIds = new Set<number>();
  for (const w of tables.words) if (!w.blocked && w.bookId === bookId) wordIds.add(w.id);
  let count = 0;
  for (const m of tables.mistakes) if (wordIds.has(m.wordId)) count += 1;
  return count;
}

/** 星标数量（排除 blocked；可选按词库）。 */
export function starredCount(tables: Tables, bookId: number | null = null): number {
  let count = 0;
  for (const w of tables.words) {
    if (!w.starred || w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    count += 1;
  }
  return count;
}

/* ------------------------------------------------------------------ */
/* 已学 / 进度 / 掌握度                                                  */
/* ------------------------------------------------------------------ */

/**
 * 已学统计（对应 Android `ReviewRepository.learnedStats`）。
 * 已学集合 = 有 practice_log 记录 或 known=1；在此集合内统计 learning/mastered/weak，
 * 口径与原 SQL 的 SUM(CASE ...) 一致（weak 可与 learning 重叠）。
 */
export function learnedStats(tables: Tables, bookId: number): LearnedStats {
  const logSet = new Set<number>();
  for (const p of tables.practiceLog) logSet.add(p.wordId);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!revMap.has(r.wordId)) revMap.set(r.wordId, r);
  const misMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (!misMap.has(m.wordId)) misMap.set(m.wordId, m);

  let total = 0;
  let learned = 0;
  let learning = 0;
  let mastered = 0;
  let weak = 0;
  for (const w of tables.words) {
    if (w.bookId !== bookId || w.blocked) continue;
    total += 1;
    const hasLog = logSet.has(w.id);
    if (!hasLog && !w.known) continue;
    learned += 1;
    const level = revMap.get(w.id)?.level ?? 0;
    const lapses = revMap.get(w.id)?.lapses ?? 0;
    const wrong = misMap.get(w.id)?.wrong ?? 0;
    if (!w.known && level >= 1 && level <= 4) learning += 1;
    if (w.known || level >= 5) mastered += 1;
    if (!w.known && (wrong > 0 || lapses >= 2)) weak += 1;
  }
  return { learned, total, learning, mastered, weak };
}

/**
 * 单词进度映射（对应 Android `ReviewRepository.progressFor`）：
 * 仅返回有 `practice_log` 的 wordId；review / mistakes 缺失时取 0 / ''。
 */
export function progressFor(tables: Tables, wordIds: readonly number[]): Map<number, WordProgress> {
  if (wordIds.length === 0) return new Map();
  const wanted = new Set<number>(wordIds);
  const logMap = new Map<number, PracticeLogRow>();
  for (const p of tables.practiceLog) if (wanted.has(p.wordId) && !logMap.has(p.wordId)) logMap.set(p.wordId, p);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (wanted.has(r.wordId) && !revMap.has(r.wordId)) revMap.set(r.wordId, r);
  const misMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (wanted.has(m.wordId) && !misMap.has(m.wordId)) misMap.set(m.wordId, m);

  const out = new Map<number, WordProgress>();
  for (const id of wanted) {
    const p = logMap.get(id);
    if (!p) continue;
    const r = revMap.get(id);
    const m = misMap.get(id);
    out.set(id, {
      times: p.times,
      lastAt: p.lastAt,
      level: r?.level ?? 0,
      dueAt: r?.dueAt ?? 0,
      lapses: r?.lapses ?? 0,
      wrong: m?.wrong ?? 0,
      lastMode: m?.mode ?? '',
      streak: m?.streak ?? 0,
    });
  }
  return out;
}

/**
 * 已学单词列表（对应 Android `LearnedScreen` + `words(bookId, LEARNED)`）：
 * - 已学 = practice_log 或 known=1，排除 blocked；按 `practice_log.last_at DESC`（known-only 视为 0）；
 * - `scope` 过滤与 Android LearnedScreen 一致（MASTERED: known || level>=5；
 *   WEAK: !known && progress 存在 && (wrong>0 || lapses>=2)）；
 * - 返回 `progress` 覆盖全部已学词（未按 scope 过滤，与 Android 一致）；words 的 ord 为可见序号。
 */
export function learnedWords(
  tables: Tables,
  bookId: number,
  scope: LearnedScope = 'ALL',
): { words: Word[]; progress: Map<number, WordProgress>; stats: LearnedStats } {
  const logMap = new Map<number, PracticeLogRow>();
  for (const p of tables.practiceLog) if (!logMap.has(p.wordId)) logMap.set(p.wordId, p);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!revMap.has(r.wordId)) revMap.set(r.wordId, r);
  const misMap = new Map<number, MistakeRow>();
  for (const m of tables.mistakes) if (!misMap.has(m.wordId)) misMap.set(m.wordId, m);

  const allLearned: Word[] = [];
  for (const w of tables.words) {
    if (w.bookId !== bookId || w.blocked) continue;
    if (!logMap.has(w.id) && !w.known) continue;
    allLearned.push(w);
  }
  allLearned.sort(
    (a, b) =>
      (logMap.get(b.id)?.lastAt ?? 0) - (logMap.get(a.id)?.lastAt ?? 0) ||
      a.ord - b.ord ||
      a.id - b.id,
  );

  const progress = progressFor(tables, allLearned.map((w) => w.id));
  const stats = learnedStats(tables, bookId);
  const ordMap = visibleOrdMap(tables, bookId);

  let filtered: Word[];
  switch (scope) {
    case 'LEARNING':
      filtered = allLearned.filter((w) => !w.known && (revMap.get(w.id)?.level ?? 0) >= 1 && (revMap.get(w.id)?.level ?? 0) <= 4);
      break;
    case 'MASTERED':
      filtered = allLearned.filter((w) => w.known || (revMap.get(w.id)?.level ?? 0) >= 5);
      break;
    case 'WEAK':
      filtered = allLearned.filter((w) => {
        if (w.known) return false;
        const pr = progress.get(w.id);
        if (!pr) return false;
        return pr.wrong > 0 || pr.lapses >= 2;
      });
      break;
    case 'ALL':
    default:
      filtered = allLearned;
      break;
  }

  return { words: filtered.map((w) => mapVisibleOrd(w, ordMap)), progress, stats };
}

/**
 * 掌握度分桶（对应 Android `StatsRepository.masteryStats`）。
 * 排除 blocked；可选按 bookId；`now` 保留占位（口径与当前时间无关）。
 * - fresh: known=0 && level=0；learning: known=0 && level 1..2；familiar: known=0 && level 3..4；
 * - mastered: known=1 || level>=5；untouched: 无 practice_log && known=0。
 */
export function masteryStats(tables: Tables, bookId: number | null = null, _now?: number): MasteryStats {
  const logSet = new Set<number>();
  for (const p of tables.practiceLog) logSet.add(p.wordId);
  const revMap = new Map<number, ReviewRow>();
  for (const r of tables.review) if (!revMap.has(r.wordId)) revMap.set(r.wordId, r);

  let total = 0;
  let fresh = 0;
  let learning = 0;
  let familiar = 0;
  let mastered = 0;
  let untouched = 0;

  for (const w of tables.words) {
    if (w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    total += 1;
    const r = revMap.get(w.id);
    const level = r?.level ?? 0;
    const hasLog = logSet.has(w.id);
    if (!w.known && level === 0 && !hasLog) fresh += 1;
    if (!w.known && ((level >= 1 && level <= 2) || (level === 0 && hasLog))) learning += 1;
    if (!w.known && level >= 3 && level <= 4) familiar += 1;
    if (w.known || level >= 5) mastered += 1;
    if (!hasLog && !w.known) untouched += 1;
  }
  return { total, fresh, learning, familiar, mastered, untouched };
}

/* ------------------------------------------------------------------ */
/* 学习包 / 复习                                                        */
/* ------------------------------------------------------------------ */

/**
 * 每日学习包（对应 Android `ReviewRepository.dailyPack`）：
 * 返回 wordId 数组 `{due, mistakes, fresh}`，三段互斥（后段排除前段已选）。
 * - due: 到期 review（known=0，dueAt<=now），按 dueAt ASC，上限 reviewLimit；
 * - mistakes: 错题（known=0），按 wrong DESC, lastAt DESC，排除 due 后取前 mistakeLimit；
 *   开启「错题永久保留」时只抽待巩固错题（streak < 2），与 Android `activeMistakesOnly` 一致；
 * - fresh: 未学新词（known=0 且无 practice_log），按 ord ASC，排除已选后取前 newLimit。
 * 配额 <=0 时对应段为空；blocked 一律排除。
 */
export function dailyPack(
  tables: Tables,
  bookId: number,
  newLimit: number,
  reviewLimit: number,
  mistakeLimit: number,
  now: number = Date.now(),
  activeMistakesOnly = false,
): DailyPack {
  const wordMap = byId(tables.words);

  const due: number[] = [];
  if (reviewLimit > 0) {
    const rows: ReviewRow[] = [];
    for (const r of tables.review) {
      const w = wordMap.get(r.wordId);
      if (!w || w.bookId !== bookId || w.blocked || w.known) continue;
      if (r.dueAt > now) continue;
      rows.push(r);
    }
    // review 表 wordId 唯一；若异常重复，先到先得
    rows.sort((a, b) => a.dueAt - b.dueAt || a.wordId - b.wordId);
    const seen = new Set<number>();
    for (const r of rows) {
      if (seen.has(r.wordId)) continue;
      seen.add(r.wordId);
      due.push(r.wordId);
      if (due.length >= reviewLimit) break;
    }
  }

  const picked = new Set<number>(due);

  const mistakesIds: number[] = [];
  if (mistakeLimit > 0) {
    const rows = tables.mistakes
      .filter((m) => {
        const w = wordMap.get(m.wordId);
        return (
          !!w &&
          w.bookId === bookId &&
          !w.blocked &&
          !w.known &&
          (!activeMistakesOnly || m.streak < 2)
        );
      })
      .sort((a, b) => b.wrong - a.wrong || b.lastAt - a.lastAt || a.wordId - b.wordId);
    const seen = new Set<number>();
    for (const m of rows) {
      if (seen.has(m.wordId) || picked.has(m.wordId)) continue;
      seen.add(m.wordId);
      mistakesIds.push(m.wordId);
      picked.add(m.wordId);
      if (mistakesIds.length >= mistakeLimit) break;
    }
  }

  const logSet = new Set<number>();
  for (const p of tables.practiceLog) logSet.add(p.wordId);

  const fresh: number[] = [];
  if (newLimit > 0) {
    const candidates = tables.words
      .filter((w) => w.bookId === bookId && !w.blocked && !w.known && !logSet.has(w.id))
      .sort((a, b) => a.ord - b.ord || a.id - b.id);
    for (const w of candidates) {
      if (picked.has(w.id)) continue;
      fresh.push(w.id);
      picked.add(w.id);
      if (fresh.length >= newLimit) break;
    }
  }

  return { due, mistakes: mistakesIds, fresh };
}

/**
 * 到期复习词（对应 Android `ReviewRepository.dueReviewWords`）：
 * review.due_at <= now 且未屏蔽，可选按词库；按 level ASC, dueAt ASC；不额外过滤 known；不重映射 ord。
 */
export function dueReviewWords(
  tables: Tables,
  limit = 100,
  now: number = Date.now(),
  bookId: number | null = null,
): Word[] {
  if (Number.isFinite(limit) && limit <= 0) return [];
  const wordMap = byId(tables.words);
  const rows: { word: Word; r: ReviewRow }[] = [];
  for (const r of tables.review) {
    if (r.dueAt > now) continue;
    const w = wordMap.get(r.wordId);
    if (!w || w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    rows.push({ word: w, r });
  }
  rows.sort(
    (a, b) => a.r.level - b.r.level || a.r.dueAt - b.r.dueAt || a.word.id - b.word.id,
  );
  return applyLimit(rows, limit).map((row) => row.word);
}

/**
 * 全部复习词（对应 Android `ReviewRepository.allReviewWords`）：
 * 未屏蔽、known=0，可选按词库；按 dueAt ASC, level ASC；不重映射 ord。
 */
export function allReviewWords(
  tables: Tables,
  limit = 200,
  bookId: number | null = null,
): Word[] {
  if (Number.isFinite(limit) && limit <= 0) return [];
  const wordMap = byId(tables.words);
  const rows: { word: Word; r: ReviewRow }[] = [];
  for (const r of tables.review) {
    const w = wordMap.get(r.wordId);
    if (!w || w.blocked || w.known) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    rows.push({ word: w, r });
  }
  rows.sort(
    (a, b) => a.r.dueAt - b.r.dueAt || a.r.level - b.r.level || a.word.id - b.word.id,
  );
  return applyLimit(rows, limit).map((row) => row.word);
}

/* ------------------------------------------------------------------ */
/* 学习统计 / 报告                                                       */
/* ------------------------------------------------------------------ */

/**
 * 近 N 天每日统计（对应 Android `StatsRepository.dailyStats`）：
 * 返回 `days` 天（旧 → 新，末尾为 now 当天）的完整序列；缺失日期补 0。
 * `days <= 0` 返回 []。
 */
export function dailyStats(tables: Tables, days: number, now: number = Date.now()): DailyStat[] {
  if (days <= 0) return [];
  const keys = dateKeysForLastDays(Math.floor(days), now);
  if (keys.length === 0) return [];
  const first = keys[0]!;
  const map = new Map<string, { answered: number; correct: number }>();
  for (const d of tables.daily) {
    if (d.date >= first) map.set(d.date, { answered: d.answered, correct: d.correct });
  }
  return keys.map((key) => {
    const v = map.get(key);
    return dailyStat(key, v?.answered ?? 0, v?.correct ?? 0);
  });
}

/**
 * 学习总览（对应 Android `StatsRepository.studySummary`）：
 * - todayAnswered = 近 days 序列最后一天（days<=0 时为 0，与 Android 一致）；
 * - totalAnswered/totalCorrect 累计整张 daily 表；
 * - streak 基于 daily.answered>0 的日期集合，今天未学给一天宽限；
 * - dueReview 为 review.due_at <= now 且未屏蔽数量（可选按词库，不筛 known）。
 */
export function studySummary(
  tables: Tables,
  days: number,
  dailyGoal: number,
  bookId: number | null = null,
  now: number = Date.now(),
): StudySummary {
  const stats = dailyStats(tables, days, now);
  let totalAnswered = 0;
  let totalCorrect = 0;
  const studied = new Set<string>();
  for (const d of tables.daily) {
    totalAnswered += d.answered;
    totalCorrect += d.correct;
    if (d.answered > 0) studied.add(d.date);
  }
  const todayAnswered = stats.length > 0 ? stats[stats.length - 1]!.answered : 0;

  const wordMap = byId(tables.words);
  let dueReview = 0;
  for (const r of tables.review) {
    if (r.dueAt > now) continue;
    const w = wordMap.get(r.wordId);
    if (!w || w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    dueReview += 1;
  }

  return {
    todayAnswered,
    dailyGoal,
    streak: StreakCalc.current(todayKey(now), studied),
    totalAnswered,
    totalCorrect,
    dueReview,
    days: stats,
  };
}

/**
 * 未来 N 天到期预测（对应 Android `StatsRepository.reviewForecast`）：
 * 统计 review.due_at <= now + days*DAY_MS；已到期（delta<=0）计入 index 0；
 * 其余按 ceil(delta/DAY_MS) 分桶；不筛 known / 不重映射 ord。
 */
export function reviewForecast(
  tables: Tables,
  days = 7,
  now: number = Date.now(),
  bookId: number | null = null,
): number[] {
  if (days <= 0) return [];
  const count = Math.floor(days);
  const counts = new Array<number>(count).fill(0);
  const end = now + count * DAY_MS;
  const wordMap = byId(tables.words);
  for (const r of tables.review) {
    if (r.dueAt > end) continue;
    const w = wordMap.get(r.wordId);
    if (!w || w.blocked) continue;
    if (bookId !== null && bookId !== undefined && w.bookId !== bookId) continue;
    const delta = r.dueAt - now;
    const index =
      delta <= 0 ? 0 : Math.floor((delta + DAY_MS - 1) / DAY_MS);
    if (index >= 0 && index < count) counts[index] = (counts[index] ?? 0) + 1;
  }
  return counts;
}

/**
 * 分题型统计（对应 Android `StatsRepository.modeStats`）：
 * 取近 `days` 天 `practice_event`（at >= now - days*DAY_MS），按 mode 聚合；
 * accuracy = floor(correct*100/total)；返回顺序为各 mode 在事件表中首次出现顺序。
 */
export function modeStats(tables: Tables, days = 30, now: number = Date.now()): ModeStat[] {
  const since = now - days * DAY_MS;
  const groups = new Map<string, { total: number; correct: number }>();
  for (const e of tables.practiceEvents) {
    if (e.at < since) continue;
    const g = groups.get(e.mode);
    if (g) {
      g.total += 1;
      if (e.correct) g.correct += 1;
    } else {
      groups.set(e.mode, { total: 1, correct: e.correct ? 1 : 0 });
    }
  }
  const out: ModeStat[] = [];
  for (const [mode, g] of groups) {
    out.push({
      mode,
      total: g.total,
      correct: g.correct,
      accuracy: g.total <= 0 ? 0 : Math.floor((g.correct * 100) / g.total),
    });
  }
  return out;
}

/**
 * 近 N 天平均作答耗时（对应 Android `StatsRepository.averageElapsedMs`）：
 * 仅统计 at >= now - days*DAY_MS 且 elapsedMs > 0 的事件；AVG 后向零截断。
 */
export function averageElapsedMs(tables: Tables, days = 30, now: number = Date.now()): number {
  const since = now - days * DAY_MS;
  let sum = 0;
  let count = 0;
  for (const e of tables.practiceEvents) {
    if (e.at < since || e.elapsedMs <= 0) continue;
    sum += e.elapsedMs;
    count += 1;
  }
  if (count === 0) return 0;
  return Math.trunc(sum / count);
}

/**
 * 最该复习的词（对应 Android `StatsRepository.topWrongWords`）：
 * 按错题 wrong DESC, lastAt DESC 取前 limit 个；排除 blocked；可选按词库（ord 可见映射）。
 */
export function topWrongWords(
  tables: Tables,
  bookId: number | null = null,
  limit = 8,
  _now?: number,
): MistakeItem[] {
  if (Number.isFinite(limit) && limit <= 0) return [];
  return applyLimit(mistakes(tables, bookId, 'WRONG'), limit);
}

/* ------------------------------------------------------------------ */
/* 成就                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 成就统计快照（对应 Android `StatsRepository.achievementSnapshot`）：
 * - practicedWords = practice_log 记录数（每词一条）；
 * - masteredWords = review.level >= 5 的行数（不排除 blocked，与 Android 一致）；
 * - fastCorrect = practice_event 中 correct 且 1 <= elapsedMs <= 3000 的数量；
 * - streak = daily.answered > 0 的连续打卡天数（今天未学宽限一天）。
 */
export function achievementSnapshot(tables: Tables, now: number = Date.now()): AchievementSnapshot {
  const practicedWords = tables.practiceLog.length;

  // 对齐 Android rc5 StatsRepository：已掌握 = 未屏蔽 且（known=1 或 review.level>=5）。
  const reviewLevelById = new Map<number, number>();
  for (const r of tables.review) reviewLevelById.set(r.wordId, r.level);
  let masteredWords = 0;
  for (const w of tables.words) {
    if (w.blocked) continue;
    if (w.known || (reviewLevelById.get(w.id) ?? 0) >= 5) masteredWords += 1;
  }

  let fastCorrect = 0;
  for (const e of tables.practiceEvents) {
    if (e.correct && e.elapsedMs >= 1 && e.elapsedMs <= 3000) fastCorrect += 1;
  }

  const studied = new Set<string>();
  for (const d of tables.daily) if (d.answered > 0) studied.add(d.date);

  return {
    practicedWords,
    streak: StreakCalc.current(todayKey(now), studied),
    masteredWords,
    fastCorrect,
  };
}

/** 全部成就 + 解锁时间（未解锁为 0，对应 Android `achievementState`）。 */
export function achievementState(tables: Tables): { def: AchievementDef; unlockedAt: number }[] {
  const unlocked = new Map<string, number>();
  for (const row of tables.achievements) unlocked.set(row.key, row.unlockedAt);
  return Achievements.ALL.map((def) => ({
    def,
    unlockedAt: unlocked.get(def.key) ?? 0,
  }));
}

/* ------------------------------------------------------------------ */
/* CSV 导出                                                             */
/* ------------------------------------------------------------------ */

function csvCell(value: string): string {
  const text = String(value ?? '')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\r/g, ' ');
  // 审计 F-19：CSV 公式注入中和（Excel 会把 = + - @ 开头单元格当公式执行）；前置单引号并保持 CSV 转义。
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (safe.includes(',') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvLine(cells: string[]): string {
  return `${cells.map(csvCell).join(',')}\r\n`;
}

/**
 * 错题本 CSV（对应 Android `BackupRepository.mistakesCsv`）：
 * UTF-8 BOM 开头 + CRLF 行尾；REVIEW 版含复习提示（错 N 次 / 已连对 N 次，全角逗号连接）。
 */
export function buildMistakesCsv(tables: Tables, bookId: number, format: CsvFormat): string {
  const items = mistakes(tables, bookId, 'RECENT');
  let out = '\uFEFF';
  switch (format) {
    case 'REVIEW': {
      out += csvLine(['英文', '词性', '中文释义', '复习提示']);
      for (const item of items) {
        const parts: string[] = [];
        if (item.wrongCount > 0) parts.push(`错 ${item.wrongCount} 次`);
        if (item.streak > 0) parts.push(`已连对 ${item.streak} 次`);
        out += csvLine([item.word.word, item.word.pos, item.word.meaning, parts.join('，')]);
      }
      break;
    }
    case 'PRACTICE_EN': {
      out += csvLine(['英文']);
      for (const item of items) out += csvLine([item.word.word]);
      break;
    }
    case 'PRACTICE_ZH': {
      out += csvLine(['中文释义']);
      for (const item of items) out += csvLine([item.word.meaning]);
      break;
    }
    default:
      break;
  }
  return out;
}
