/**
 * WordDrill Web 单一外部 store（docs/architecture.md §4.2）。
 *
 * 设计：
 * - 单一可变真相 `state: AppState`；任何 action 先在内存里同步更新并通知订阅者，
 *   再通过串行写队列异步持久化到 IndexedDB（内存降级时写内存）；action 返回的 Promise
 *   在持久化完成后 resolve，便于会话层排序（如 `answerWord` → `restoreSnapshot`）。
 * - 写失败：`setNotice` 提示并尽可能回滚内存（仅当没有更新的变更覆盖时）。
 * - 内置词库首次启动批量写入（book1 = 1..N，book2 = 10001..10000+N）；自建从 20001 /
 *   200001 起，计数器存 meta。
 * - 自动备份快照存 meta `auto_backup = { lastAt, items: [{ at, json }] }`。
 * - React 侧通过 `useAppState()`（`useSyncExternalStore`）订阅；非 React 用 `getAppState()`。
 */

import { useSyncExternalStore } from 'react';
import {
  Achievements,
  BACKUP_RANGE,
  EXAMPLE_SEP,
  Pos,
  ReviewScheduler,
  SETTINGS_DEFAULTS,
  SYNCABLE_SETTING_KEYS,
  todayKey,
  type AchievementDef,
  type Accent,
  type BookRow,
  type ColorSchemePreset,
  type DailyRow,
  type ImportResult,
  type KnownBehavior,
  type MetaRow,
  type MistakeRow,
  type PracticeEventRow,
  type PracticeLogRow,
  type PracticeMode,
  type ReviewRating,
  type ReviewRow,
  type SettingsSnapshot,
  type ThemeMode,
  type VocabEntry,
  type Word,
} from '../domain';
import {
  __setAssetsForTests as setAssetsCacheForTests,
  canonicalWord,
  getAssets,
  loadBookWords,
  loadAssets,
  loadRenames,
  normalizeRenameKey,
  rawAssetsToEntries,
  rawWordsToWordRows,
  type LoadedAssets,
  type RenameMap,
} from './assets';
import {
  exportBackupJson,
  importBackupJson,
  isValidBackupJson,
  replaceFromBackupJson,
  CUSTOM_BOOK_ID_START,
  CUSTOM_WORD_ID_START,
  type BackupApplyResult,
} from './backup';
import { getStorage, isMemoryFallback, type TableOps } from './idb';
import {
  applyThemeSettings,
  loadSettings,
  parseSmartParseUrls,
  sanitizeSettings,
  saveSettings,
} from './settings';
import { achievementSnapshot } from './selectors';
import {
  emptyDataTables,
  type AppState,
  type AutoBackupItem,
  type AutoBackupMeta,
  type DataTables,
  type Notice,
  type WordProgressSnapshot,
} from './types';

/* ------------------------------------------------------------------ */
/* 常量与模块状态                                                       */
/* ------------------------------------------------------------------ */

const MISTAKE_STREAK_TO_CLEAR = 2;
const RATING_MODE = 'SELF_RATING';
const EVENT_KEEP_MS = 90 * ReviewScheduler.DAY_MS;

const META_NEXT_BOOK_ID = 'next_book_id';
const META_NEXT_WORD_ID = 'next_word_id';
const META_NEXT_EVENT_ID = 'next_event_id';
const META_AUTO_BACKUP = 'auto_backup';

/**
 * 内置词库数据版本（对齐 Android `WordlistMigration.VERSION`，rc5 = 2）：
 * rc5 词库勘误（accuse/statue/acute/abortion/... 与 cet4 680 处修正、清理 cigaret）后，
 * 已有 rc3 数据的浏览器在启动时后台重建内置词库（保留旧词 ID/进度，按词形映射更新）。
 */
const BUILTIN_DATA_VERSION = 2;
const BUILTIN_DATA_VERSION_KEY = 'worddrill-web-builtin-data-version';

function getBuiltinDataVersion(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(BUILTIN_DATA_VERSION_KEY);
    const n = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function markBuiltinDataVersion(version: number = BUILTIN_DATA_VERSION): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BUILTIN_DATA_VERSION_KEY, String(version));
    }
  } catch {
    /* 隐私模式写不进去：下次启动会再检查/重建，结果幂等 */
  }
}

/** 判断示例是否损坏（中英反转/双语皆中文/缺失），用于重建内置词库时用新数据替换旧例句。 */
function isBrokenExample(raw: string): boolean {
  const parts = raw.split('||');
  if (parts.length !== 2) return false;
  const en = parts[0]!.trim();
  const zh = parts[1]!.trim();
  if (en.length === 0 || zh.length === 0) return true;
  if (en === zh) return true;
  const enHasCjk = /[\u4e00-\u9fff]/.test(en);
  const zhLatinCount = (zh.match(/[a-zA-Z]/g) ?? []).length;
  return enHasCjk && zhLatinCount >= 8;
}

const BUILTIN_BOOKS = [
  { id: 1, name: '高中 3500 词', startId: 1 },
  { id: 2, name: '大学英语四级', startId: 10001 },
] as const;

type BuiltinBookDef = (typeof BUILTIN_BOOKS)[number];

function createInitialState(): AppState {
  return {
    ...emptyDataTables(),
    ready: false,
    booting: true,
    bootPhase: '正在启动…',
    bootProgress: 0,
    error: null,
    settings: loadSettings(),
    selectedMode: 'EN_ZH',
    libraryQuery: '',
    notice: null,
    snapshotCount: 0,
    snapshotLastAt: 0,
    renames: {},
  };
}

let state: AppState = createInitialState();

const listeners = new Set<() => void>();
let noticeSeq = 0;
let mutationSeq = 0;
let initPromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();

let nextBookId = CUSTOM_BOOK_ID_START;
let nextWordId = CUSTOM_WORD_ID_START;
let nextEventId = 1;

/** initApp 加载的资产缓存（`getAssets()` 可同步读取）。 */
let loadedAssets: LoadedAssets | null = null;
/** 测试注入的资产（`__setAssetsForTests`），优先级高于 fetch。 */
let testAssets: LoadedAssets | null = null;

/** 标记“已完成首次 seed”：供 index.html 首屏预加载脚本判断是否需要预取词表；失败/缺失时不会预取。 */
function markSeededFlag(seeded: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (seeded) localStorage.setItem('worddrill-web-seeded', '1');
    else localStorage.removeItem('worddrill-web-seeded');
  } catch {
    /* 隐私模式/禁用存储时忽略 */
  }
}

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch (error) {
      try {
        console.error('[worddrill] store listener failed:', error);
      } catch {
        /* ignore */
      }
    }
  }
}

function makeNotice(message: string): Notice {
  noticeSeq += 1;
  return { id: noticeSeq, message };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '未知错误';
  return String(error ?? '未知错误');
}

function boot(phase: string, progress: number): void {
  state = {
    ...state,
    booting: true,
    bootPhase: phase,
    bootProgress: Math.max(0, Math.min(100, Math.round(progress))),
  };
  emit();
}

function compareBooks(a: BookRow, b: BookRow): number {
  if (a.builtin !== b.builtin) return a.builtin ? -1 : 1;
  return a.id - b.id;
}

/* ------------------------------------------------------------------ */
/* 表变更应用 / 差异计算                                                 */
/* ------------------------------------------------------------------ */

function applyRowOps<T, K extends string | number>(
  rows: readonly T[],
  bucket: { puts?: T[]; deletes?: K[] } | undefined,
  keyOf: (row: T) => K,
): T[] {
  if (!bucket || ((bucket.puts?.length ?? 0) === 0 && (bucket.deletes?.length ?? 0) === 0)) {
    return rows as T[];
  }
  const deleteSet = bucket.deletes && bucket.deletes.length > 0 ? new Set<K>(bucket.deletes) : null;
  const putMap = new Map<K, T>();
  for (const row of bucket.puts ?? []) putMap.set(keyOf(row), row);

  const out: T[] = [];
  const seen = new Set<K>();
  for (const row of rows) {
    const key = keyOf(row);
    if (deleteSet?.has(key)) continue;
    const put = putMap.get(key);
    if (put !== undefined) {
      out.push(put);
      seen.add(key);
    } else {
      out.push(row);
    }
  }
  for (const [key, put] of putMap) {
    if (!seen.has(key)) out.push(put);
  }
  return out;
}

function applyTables(base: DataTables, ops: TableOps): DataTables {
  return {
    books: applyRowOps(base.books, ops.books, (row) => row.id),
    words: applyRowOps(base.words, ops.words, (row) => row.id),
    mistakes: applyRowOps(base.mistakes, ops.mistakes, (row) => row.wordId),
    practiceLog: applyRowOps(base.practiceLog, ops.practiceLog, (row) => row.wordId),
    daily: applyRowOps(base.daily, ops.daily, (row) => row.date),
    review: applyRowOps(base.review, ops.review, (row) => row.wordId),
    practiceEvents: applyRowOps(base.practiceEvents, ops.practiceEvents, (row) => row.id),
    achievements: applyRowOps(base.achievements, ops.achievements, (row) => row.key),
  };
}

function shallowEqualRows(a: object, b: object): boolean {
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra);
  const kb = Object.keys(rb);
  if (ka.length !== kb.length) return false;
  for (const key of ka) if (ra[key] !== rb[key]) return false;
  return true;
}

function diffRows<T extends object, K extends string | number>(
  oldRows: readonly T[],
  newRows: readonly T[],
  keyOf: (row: T) => K,
): { puts?: T[]; deletes?: K[] } | undefined {
  const oldMap = new Map<K, T>();
  for (const row of oldRows) {
    const key = keyOf(row);
    if (!oldMap.has(key)) oldMap.set(key, row);
  }
  const newMap = new Map<K, T>();
  for (const row of newRows) {
    const key = keyOf(row);
    if (!newMap.has(key)) newMap.set(key, row);
  }
  const puts: T[] = [];
  for (const [key, row] of newMap) {
    const prev = oldMap.get(key);
    if (!prev || !shallowEqualRows(prev, row)) puts.push(row);
  }
  const deletes: K[] = [];
  for (const key of oldMap.keys()) if (!newMap.has(key)) deletes.push(key);
  if (puts.length === 0 && deletes.length === 0) return undefined;
  const bucket: { puts?: T[]; deletes?: K[] } = {};
  if (puts.length > 0) bucket.puts = puts;
  if (deletes.length > 0) bucket.deletes = deletes;
  return bucket;
}

function diffTables(oldTables: DataTables, newTables: DataTables): TableOps {
  const ops: TableOps = {};
  const books = diffRows(oldTables.books, newTables.books, (row) => row.id);
  if (books) ops.books = books;
  const words = diffRows(oldTables.words, newTables.words, (row) => row.id);
  if (words) ops.words = words;
  const mistakes = diffRows(oldTables.mistakes, newTables.mistakes, (row) => row.wordId);
  if (mistakes) ops.mistakes = mistakes;
  const practiceLog = diffRows(oldTables.practiceLog, newTables.practiceLog, (row) => row.wordId);
  if (practiceLog) ops.practiceLog = practiceLog;
  const daily = diffRows(oldTables.daily, newTables.daily, (row) => row.date);
  if (daily) ops.daily = daily;
  const review = diffRows(oldTables.review, newTables.review, (row) => row.wordId);
  if (review) ops.review = review;
  const events = diffRows(oldTables.practiceEvents, newTables.practiceEvents, (row) => row.id);
  if (events) ops.practiceEvents = events;
  const achievements = diffRows(oldTables.achievements, newTables.achievements, (row) => row.key);
  if (achievements) ops.achievements = achievements;
  return ops;
}

/* ------------------------------------------------------------------ */
/* 持久化队列                                                           */
/* ------------------------------------------------------------------ */

/** 将写入追加到串行队列；返回本次写入的 promise（失败会 reject，但队列继续）。 */
function enqueueWrite(ops: TableOps): Promise<void> {
  const storage = getStorage();
  const run = writeChain.then(() => storage.writeOps(ops));
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** 等待当前所有排队写入完成（吞掉之前的写入错误）。 */
async function waitForWrites(): Promise<void> {
  await writeChain;
}

/**
 * 提交一组表变更：先同步应用内存并通知订阅者，再串行持久化。
 * 失败时 setNotice；若期间没有更新的变更，则回滚到操作前状态。
 */
async function commit(ops: TableOps): Promise<boolean> {
  const before = state;
  const seq = ++mutationSeq;
  const nextTables = applyTables(state, ops);
  state = { ...state, ...nextTables };
  emit();
  try {
    await enqueueWrite(ops);
    return true;
  } catch (error) {
    const notice = makeNotice(`本地保存失败：${errorMessage(error)}`);
    if (mutationSeq === seq) {
      state = { ...before, notice };
    } else {
      state = { ...state, notice };
    }
    emit();
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* 订阅接口                                                             */
/* ------------------------------------------------------------------ */

/** 当前状态快照（引用稳定；仅在状态变化时替换）。 */
export function getAppState(): AppState {
  return state;
}

/** 订阅状态变化；返回取消订阅函数。 */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook：`useSyncExternalStore(subscribe, getAppState)`。 */
export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getAppState, getAppState);
}

/* ------------------------------------------------------------------ */
/* 通知 / 导航 UI 状态                                                   */
/* ------------------------------------------------------------------ */

export function setNotice(message: string): void {
  const text = String(message ?? '').trim();
  if (text.length === 0) return;
  state = { ...state, notice: makeNotice(text) };
  emit();
}

export function clearNotice(): void {
  if (state.notice === null) return;
  state = { ...state, notice: null };
  emit();
}

export function selectBook(bookId: number): void {
  const id = Number(bookId);
  if (!Number.isFinite(id)) return;
  const target = Math.round(id);
  if (!state.books.some((b) => b.id === target)) return;
  if (state.settings.selectedBookId === target) return;
  updateSettings({ selectedBookId: target });
}

export function selectMode(mode: PracticeMode): void {
  if (mode === state.selectedMode) return;
  state = { ...state, selectedMode: mode };
  emit();
}

export function setLibraryQuery(query: string): void {
  const next = String(query ?? '');
  if (next === state.libraryQuery) return;
  state = { ...state, libraryQuery: next };
  emit();
}

/** 智能解析候选地址（从当前设置拆分）。 */
export function smartParseUrls(): string[] {
  return parseSmartParseUrls(state.settings.smartParseUrl);
}

/* ------------------------------------------------------------------ */
/* 设置                                                                 */
/* ------------------------------------------------------------------ */

function settingsEqual(a: SettingsSnapshot, b: SettingsSnapshot): boolean {
  const keys = Object.keys(SETTINGS_DEFAULTS) as (keyof SettingsSnapshot)[];
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

/**
 * 更新设置（局部 patch）：校验枚举、clamp 数值、selectedBookId 必须存在；
 * 同步写入 state + localStorage，并应用主题属性。
 */
export function updateSettings(patch: Partial<SettingsSnapshot>): void {
  if (!patch || typeof patch !== 'object') return;
  const merged: Record<string, unknown> = { ...state.settings, ...patch };
  if (Object.prototype.hasOwnProperty.call(patch, 'selectedBookId')) {
    const requested = Number(patch.selectedBookId);
    if (
      Number.isFinite(requested) &&
      state.books.some((b) => b.id === Math.round(requested))
    ) {
      merged.selectedBookId = Math.round(requested);
    } else {
      merged.selectedBookId = state.settings.selectedBookId;
    }
  }
  const next = sanitizeSettings(merged, state.settings);
  // 仅当可同步偏好实际发生变化时推进 settingsUpdatedAt（设备本地项不参与 LWW 合并）。
  if (
    !Object.prototype.hasOwnProperty.call(patch, 'settingsUpdatedAt') &&
    SYNCABLE_SETTING_KEYS.some((key) => {
      const a = next[key];
      const b = state.settings[key];
      if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) !== JSON.stringify(b);
      return a !== b;
    })
  ) {
    next.settingsUpdatedAt = Math.max(Date.now(), (state.settings.settingsUpdatedAt || 0) + 1);
  }
  if (settingsEqual(next, state.settings)) return;

  const saved = saveSettings(next);
  const themeChanged = next.themeMode !== state.settings.themeMode || next.colorPalette !== state.settings.colorPalette;
  state = {
    ...state,
    settings: next,
    notice: saved ? state.notice : makeNotice('保存设置失败：浏览器本地存储不可用，刷新后设置可能丢失'),
  };
  if (themeChanged) applyThemeSettings(next.themeMode, next.colorPalette);
  emit();
}

/**
 * 应用来自云端的可同步设置（保留本机设备级设置，如语音/提醒/选中词库/自动备份）。
 * `updatedAt` 为合并后的 `settingsUpdatedAt`；>0 时原样写入，避免“拉取后立刻被本地 dirty 重推”。
 */
export function applySyncedSettings(
  patch: Partial<SettingsSnapshot> | Record<string, unknown>,
  updatedAt = 0,
): void {
  const syncablePatch: Partial<SettingsSnapshot> = {};
  const src = patch as Record<string, unknown>;
  for (const key of SYNCABLE_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(src, key)) {
      (syncablePatch as Record<string, unknown>)[key] = src[key];
    }
  }
  const ts = updatedAt > 0 ? Math.max(0, Math.round(updatedAt)) : Math.max(Date.now(), (state.settings.settingsUpdatedAt || 0) + 1);
  updateSettings({ ...syncablePatch, settingsUpdatedAt: ts });
}

/** 与 `updateSettings` 等价（root 约定的别名）。 */
export function setSettings(patch: Partial<SettingsSnapshot>): void {
  updateSettings(patch);
}

export function setThemeMode(mode: ThemeMode): void {
  updateSettings({ themeMode: mode });
}

export function setColorPalette(preset: ColorSchemePreset): void {
  updateSettings({ colorPalette: preset });
}

export function setAccent(accent: Accent): void {
  updateSettings({ accent });
}

export function setDailyGoal(goal: number): void {
  updateSettings({ dailyGoal: goal });
}

export function setSpeechRate(rate: number): void {
  updateSettings({ speechRate: rate });
}

export function setKnownBehavior(b: KnownBehavior): void {
  updateSettings({ knownBehavior: b });
}

/**
 * 切换「错题永远存在错题本」（对齐 Android rc6+ `keepMistakesPermanently`）。
 * - 开启：连对 2 次 / 自评「认识」/ 直接掌握均保留错题（`setKnown` 标记已掌握仍会移出）；
 *   每日学习包只抽「待巩固」错题（streak < 2），错题本仍显示全部；
 * - 关闭：恢复默认自动移出规则；已有错题不立即清理，下次答对达到 2 次时移出。
 */
export function setKeepMistakesPermanently(v: boolean): void {
  updateSettings({ keepMistakesPermanently: v === true });
}

export function setAppMode(mode: 'STANDARD' | 'NEXT'): void {
  updateSettings({ appMode: mode });
}

export function setNextSelectedBook(book: 'gaokao_3500' | 'cet4'): void {
  updateSettings({ nextSelectedBook: book });
}

export function setNextFlashMastery(mastery: 'LEVEL_UP' | 'MASTERED'): void {
  updateSettings({ nextFlashMastery: mastery });
}

export function setNextSkipMastered(skip: boolean): void {
  updateSettings({ nextSkipMastered: skip === true });
}

export function setNextMeaningCefrLevels(
  levels: Array<'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'>,
): void {
  const clean = Array.from(new Set(levels)).sort();
  updateSettings({ nextMeaningCefrLevels: clean });
}

export function setNextOnboardingDone(done: boolean): void {
  updateSettings({ nextOnboardingDone: done === true });
}

export function setNextEnglishUi(enabled: boolean): void {
  updateSettings({ nextEnglishUi: enabled === true });
}

export function setNextResponseTimerEnabled(enabled: boolean): void {
  updateSettings({ nextResponseTimerEnabled: enabled === true });
}

export function setNextSessionSize(size: number): void {
  updateSettings({ nextSessionSize: size });
}

export function setQuotas(newQuota: number, reviewQuota: number, mistakeQuota: number): void {
  updateSettings({ newQuota, reviewQuota, mistakeQuota });
}

export function setExam(name: string, examDate: number): void {
  updateSettings({ examName: name, examDate });
}

export function setReminder(enabled: boolean, hour?: number): void {
  const patch: Partial<SettingsSnapshot> = { reminderEnabled: enabled === true };
  if (hour !== undefined) patch.reminderHour = hour;
  updateSettings(patch);
}

export function setSmartParseUrl(url: string): void {
  updateSettings({ smartParseUrl: url });
}

export function setSelfRatingEnabled(v: boolean): void {
  updateSettings({ selfRatingEnabled: v === true });
}

export function setVaryDistractors(v: boolean): void {
  updateSettings({ varyDistractors: v === true });
}

export function setRevealOptionMeanings(v: boolean): void {
  updateSettings({ revealOptionMeanings: v === true });
}

export function setTtsEnabled(v: boolean): void {
  updateSettings({ ttsEnabled: v === true });
}

export function setAutoBackupEnabled(v: boolean): void {
  updateSettings({ autoBackupEnabled: v === true });
}

/* ------------------------------------------------------------------ */
/* 词条操作                                                             */
/* ------------------------------------------------------------------ */

export async function toggleStar(wordId: number): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  await setStar(wordId, !word.starred);
}

export async function setStar(wordId: number, starred: boolean): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  const flag = starred === true;
  if (word.starred === flag) return;
  await commit({ words: { puts: [{ ...word, starred: flag }] } });
}

export async function setBlocked(wordId: number, blocked: boolean): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  const flag = blocked === true;
  if (word.blocked === flag) return;
  await commit({ words: { puts: [{ ...word, blocked: flag }] } });
}

export async function unblockAll(bookId: number): Promise<void> {
  const changed: Word[] = [];
  for (const w of state.words) {
    if (w.bookId === bookId && w.blocked) changed.push({ ...w, blocked: false });
  }
  if (changed.length === 0) return;
  await commit({ words: { puts: changed } });
}

/** 直接标记已掌握/恢复练习（不保存撤销快照；闪卡「太简单」用 `setKnownWithSnapshot`）。 */
export async function setKnown(wordId: number, known: boolean): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  const flag = known === true;
  if (flag) {
    // Android：known=1 时同时删除 review 与 mistakes（标记已掌握属于明确操作，不受错题永久保留影响）。
    const ops: TableOps = {
      words: { puts: [{ ...word, known: true }] },
      review: { deletes: [wordId] },
      mistakes: { deletes: [wordId] },
    };
    await commit(ops);
    return;
  }
  if (!word.known) return;
  await commit({ words: { puts: [{ ...word, known: false }] } });
}

export async function setNote(wordId: number, note: string): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  const value = String(note ?? '').trim();
  if (word.note === value) return;
  await commit({ words: { puts: [{ ...word, note: value }] } });
}

export async function setExample(wordId: number, en: string, zh: string): Promise<void> {
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return;
  const enText = String(en ?? '');
  const zhText = String(zh ?? '');
  const value = enText.trim().length === 0 ? '' : `${enText}${EXAMPLE_SEP}${zhText}`;
  if (word.example === value) return;
  await commit({ words: { puts: [{ ...word, example: value }] } });
}

/* ------------------------------------------------------------------ */
/* 词库管理                                                             */
/* ------------------------------------------------------------------ */

function allocateBookId(): number {
  const used = new Set<number>(state.books.map((b) => b.id));
  let id = Math.max(nextBookId, CUSTOM_BOOK_ID_START);
  while (used.has(id)) id += 1;
  nextBookId = id + 1;
  return id;
}

function allocateWordId(used: Set<number>): number {
  let id = Math.max(nextWordId, CUSTOM_WORD_ID_START);
  while (used.has(id)) id += 1;
  used.add(id);
  nextWordId = id + 1;
  return id;
}

export async function addBook(name: string): Promise<number> {
  const trimmed = String(name ?? '').trim();
  const id = allocateBookId();
  const row: BookRow = { id, name: trimmed, builtin: false, createdAt: Date.now() };
  const ok = await commit({
    books: { puts: [row] },
    meta: { puts: [{ key: META_NEXT_BOOK_ID, value: nextBookId }] },
  });
  if (!ok) throw new Error('保存词库失败，已恢复原数据');
  return id;
}

export async function renameBook(bookId: number, name: string): Promise<void> {
  const book = state.books.find((b) => b.id === bookId);
  if (!book || book.builtin) return;
  const trimmed = String(name ?? '').trim().slice(0, 40);
  if (!trimmed) throw new Error('词库名称不能为空');
  if (trimmed === book.name) return;
  const updated: BookRow = { ...book, name: trimmed };
  const ok = await commit({ books: { puts: [updated] } });
  if (!ok) throw new Error('重命名词库失败，已恢复原数据');
}

export async function deleteBook(bookId: number): Promise<void> {
  const book = state.books.find((b) => b.id === bookId);
  if (!book || book.builtin) return;

  const removedWordIds = new Set<number>();
  for (const w of state.words) if (w.bookId === bookId) removedWordIds.add(w.id);

  const ops: TableOps = { books: { deletes: [bookId] } };
  if (removedWordIds.size > 0) ops.words = { deletes: Array.from(removedWordIds) };
  const mistakeDeletes: number[] = [];
  for (const m of state.mistakes) if (removedWordIds.has(m.wordId)) mistakeDeletes.push(m.wordId);
  if (mistakeDeletes.length > 0) ops.mistakes = { deletes: mistakeDeletes };
  const reviewDeletes: number[] = [];
  for (const r of state.review) if (removedWordIds.has(r.wordId)) reviewDeletes.push(r.wordId);
  if (reviewDeletes.length > 0) ops.review = { deletes: reviewDeletes };
  const logDeletes: number[] = [];
  for (const p of state.practiceLog) if (removedWordIds.has(p.wordId)) logDeletes.push(p.wordId);
  if (logDeletes.length > 0) ops.practiceLog = { deletes: logDeletes };
  const eventDeletes: number[] = [];
  for (const e of state.practiceEvents) if (removedWordIds.has(e.wordId)) eventDeletes.push(e.id);
  if (eventDeletes.length > 0) ops.practiceEvents = { deletes: eventDeletes };

  if (state.settings.selectedBookId === bookId) {
    const fallback = state.books
      .filter((b) => b.id !== bookId)
      .slice()
      .sort(compareBooks)[0];
    const nextSettings: SettingsSnapshot = {
      ...state.settings,
      selectedBookId: fallback ? fallback.id : -1,
    };
    state = { ...state, settings: nextSettings };
    saveSettings(nextSettings);
  }
  await commit(ops);
}

/**
 * 导入词条（对应 Android `WordBookRepository.importEntries`）：
 * - 目标词库为空 → 新建自建词库（名称空则「自组词汇库」）；
 * - 按 lower(word) 去重，新词 ord 顺延；尽量从已有词库同名词富化 example/phonetic/phrases；
 * - `pos` 使用 `Pos.normalize`；空条目返回 `{bookId: bookId ?? -1, added: 0, skipped: 0}`。
 */
export async function importEntries(
  bookId: number | null,
  newBookName: string | null,
  entries: VocabEntry[],
): Promise<ImportResult> {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return { bookId: bookId ?? -1, added: 0, skipped: 0 };

  const now = Date.now();
  let targetId: number;
  let newBook: BookRow | null = null;
  if (bookId !== null && bookId !== undefined && bookId > 0) {
    if (!state.books.some((b) => b.id === bookId)) throw new Error('目标词库不存在');
    targetId = bookId;
  } else {
    targetId = allocateBookId();
    const rawName = String(newBookName ?? '').trim();
    newBook = {
      id: targetId,
      name: rawName.length > 0 ? rawName : '自组词汇库',
      builtin: false,
      createdAt: now,
    };
  }

  const usedWordIds = new Set<number>();
  for (const w of state.words) usedWordIds.add(w.id);

  const existingKeys = new Set<string>();
  let maxOrd = 0;
  for (const w of state.words) {
    if (w.bookId !== targetId) continue;
    existingKeys.add(w.word.toLowerCase());
    if (w.ord > maxOrd) maxOrd = w.ord;
  }

  // 富化：扫描全词库（按当前数组顺序，首次出现优先；满足任一字段非空才入表）
  const enrichment = new Map<string, readonly [string, string, string, string]>();
  for (const w of state.words) {
    const key = w.word.toLowerCase();
    if (enrichment.has(key)) continue;
    if (w.phoneticUs !== '' || w.phoneticUk !== '' || w.example !== '') {
      enrichment.set(key, [w.phoneticUs, w.phoneticUk, w.phrases, w.example]);
    }
  }

  const addedRows: Word[] = [];
  let added = 0;
  let skipped = 0;
  let ord = maxOrd;
  for (const rawEntry of list) {
    const entry = (rawEntry ?? {}) as Partial<VocabEntry>;
    const wordText = typeof entry.word === 'string' ? entry.word : '';
    const dupKey = wordText.toLowerCase();
    if (existingKeys.has(dupKey)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(dupKey);
    const extra = enrichment.get(wordText.trim().toLowerCase());
    ord += 1;
    const id = allocateWordId(usedWordIds);
    addedRows.push({
      id,
      bookId: targetId,
      ord,
      word: wordText,
      pos: Pos.normalize(typeof entry.pos === 'string' ? entry.pos : ''),
      meaning: typeof entry.meaning === 'string' ? entry.meaning : '',
      starred: false,
      blocked: false,
      known: false,
      example: extra ? extra[3] : '',
      phoneticUs: extra ? extra[0] : '',
      phoneticUk: extra ? extra[1] : '',
      phrases: extra ? extra[2] : '',
      note: '',
      createdAt: now,
    });
    added += 1;
  }

  const ops: TableOps = {};
  if (newBook) ops.books = { puts: [newBook] };
  if (addedRows.length > 0) ops.words = { puts: addedRows };
  ops.meta = {
    puts: [
      { key: META_NEXT_BOOK_ID, value: nextBookId },
      { key: META_NEXT_WORD_ID, value: nextWordId },
    ],
  };
  const ok = await commit(ops);
  if (!ok) throw new Error('保存导入结果失败，已恢复原数据');
  return { bookId: targetId, added, skipped };
}

/**
 * 按最新内置词表重建两个内置词库（对齐 Android `WordlistMigration.rebuild`）。
 *
 * - 按 `normalizeRenameKey` 精确匹配旧词，未命中再按 `WordRenames.canonical` 改名映射匹配；
 * - 行 ID 复用：匹配到的旧行保留原 `_id`（词形/释义/ord 等原地更新），因此
 *   mistakes / review / practice_log / practice_event 的进度自然保留在原 ID 上；
 * - 新增词从自建词编号段（`nextWordId`，从 200001 起）分配 ID（对应 Android 自增新行）；
 * - 未匹配的旧词（stale）连同其 mistakes / review / practice_log / practice_event 一并删除；
 * - 保留旧行的 starred / blocked / known / note / createdAt；example 旧值非空则保留，
 *   音标/短语优先新词表；
 * - 自建词库及其进度不受影响；返回 Android 风格总结文案。
 */
export async function redeployBuiltinBooks(): Promise<string> {
  // 优先读取 assets 模块缓存：测试通过 assets.__setAssetsForTests 注入新词表时立即生效
  let assets = getAssets() ?? loadedAssets ?? testAssets;
  if (!assets) {
    // 二次启动默认不加载 1.8 MB 词表；重建内置词库时再按需拉取
    try {
      assets = await loadAssets();
      loadedAssets = assets;
    } catch (error) {
      return `重建内置词库失败：${errorMessage(error)}`;
    }
  }
  const now = Date.now();
  const renames = state.renames;

  const defs: { name: string; raw: LoadedAssets['words3500'] }[] = [
    { name: BUILTIN_BOOKS[0].name, raw: assets.words3500 },
    { name: BUILTIN_BOOKS[1].name, raw: assets.wordsCet4 },
  ];

  const rebuiltBookIds = new Set<number>();
  /** 旧内置词 id → 更新后的行（保留原 id）；被删除的旧词不在其中。 */
  const updatedById = new Map<number, Word>();
  const removedWordIds = new Set<number>();
  const appendedWords: Word[] = [];
  const usedWordIds = new Set<number>();
  for (const w of state.words) usedWordIds.add(w.id);

  let reused = 0;
  let renamed = 0;
  let inserted = 0;
  let removed = 0;

  for (const def of defs) {
    const book = state.books.find((b) => b.name === def.name);
    if (!book) continue;
    rebuiltBookIds.add(book.id);

    const oldRows = state.words.filter((w) => w.bookId === book.id);

    // 精确匹配桶：fold 键 → 旧行队列（保持旧表顺序）
    const buckets = new Map<string, Word[]>();
    for (const row of oldRows) {
      const key = normalizeRenameKey(row.word);
      const list = buckets.get(key);
      if (list) list.push(row);
      else buckets.set(key, [row]);
    }
    // 改名反向映射：新词 fold 键 → 旧词 fold 键（后写覆盖先写，与 Android 一致）
    const reverse = new Map<string, string>();
    for (const row of oldRows) {
      const oldKey = normalizeRenameKey(row.word);
      const newKey = normalizeRenameKey(canonicalWord(renames, row.word));
      if (newKey !== oldKey) reverse.set(newKey, oldKey);
    }

    const claimed = new Set<number>();
    const claim = (key: string | undefined): Word | null => {
      if (!key) return null;
      const list = buckets.get(key);
      if (!list) return null;
      while (list.length > 0) {
        const row = list.shift()!;
        if (claimed.has(row.id)) continue;
        claimed.add(row.id);
        return row;
      }
      return null;
    };

    const entries = rawAssetsToEntries(def.raw);
    let ord = 0;
    for (const entry of entries) {
      ord += 1;
      const key = normalizeRenameKey(entry.word);
      const exact = claim(key);
      const renamedRow = exact === null ? claim(reverse.get(key)) : null;
      const source = exact ?? renamedRow;

      if (source) {
        // 复用旧行 ID，原地更新（进度表无需迁移）
        if (exact) reused += 1;
        else renamed += 1;
        updatedById.set(source.id, {
          ...source,
          bookId: book.id,
          ord,
          word: entry.word,
          pos: entry.pos,
          meaning: entry.meaning,
          // 旧例句损坏（中英反转/双语皆中文/缺失）时用新词表例句替换（对齐 Android WordlistMigration v2）。
          example: source.example !== '' && !isBrokenExample(source.example) ? source.example : entry.ex,
          phoneticUs: entry.us !== '' ? entry.us : source.phoneticUs,
          phoneticUk: entry.uk !== '' ? entry.uk : source.phoneticUk,
          phrases: entry.ph !== '' ? entry.ph : source.phrases,
          // starred / blocked / known / note / createdAt 保留 source 原值
        });
      } else {
        // 新增词：从自建词编号段分配（对应 Android autoincrement 新行）
        inserted += 1;
        const id = allocateWordId(usedWordIds);
        appendedWords.push({
          id,
          bookId: book.id,
          ord,
          word: entry.word,
          pos: entry.pos,
          meaning: entry.meaning,
          starred: false,
          blocked: false,
          known: false,
          example: entry.ex,
          phoneticUs: entry.us,
          phoneticUk: entry.uk,
          phrases: entry.ph,
          note: '',
          createdAt: now,
        });
      }
    }

    for (const row of oldRows) {
      if (!claimed.has(row.id)) {
        removed += 1;
        removedWordIds.add(row.id);
      }
    }
  }

  if (rebuiltBookIds.size === 0) {
    return '内置词库已重建：沿用 0 条、改名 0 条、新增 0 条、删除 0 条';
  }

  const nextWords: Word[] = [];
  for (const w of state.words) {
    if (removedWordIds.has(w.id)) continue;
    const updated = updatedById.get(w.id);
    nextWords.push(updated ?? w);
  }
  nextWords.push(...appendedWords);

  const newMistakes = state.mistakes.filter((m) => !removedWordIds.has(m.wordId));
  const newReview = state.review.filter((r) => !removedWordIds.has(r.wordId));
  const newLogs = state.practiceLog.filter((p) => !removedWordIds.has(p.wordId));
  const newEvents = state.practiceEvents.filter((e) => !removedWordIds.has(e.wordId));

  const nextTables: DataTables = {
    books: state.books,
    words: nextWords,
    mistakes: newMistakes,
    practiceLog: newLogs,
    daily: state.daily,
    review: newReview,
    practiceEvents: newEvents,
    achievements: state.achievements,
  };
  const ops = diffTables(state, nextTables);
  ops.meta = {
    puts: [
      { key: META_NEXT_WORD_ID, value: nextWordId },
      { key: META_NEXT_EVENT_ID, value: nextEventId },
    ],
  };
  const ok = await commit(ops);
  if (!ok) return '重建内置词库失败：本地保存失败，数据已恢复';
  markBuiltinDataVersion(BUILTIN_DATA_VERSION);
  return `内置词库已重建：沿用 ${reused} 条、改名 ${renamed} 条、新增 ${inserted} 条、删除 ${removed} 条`;
}

/**
 * 内置词库数据版本迁移（rc3 → rc5）：仅当本地记录的词库数据版本低于当前版本时重建。
 * 返回重建总结；无需迁移或失败时返回 null（失败不更新版本号，下次启动重试）。
 */
export async function migrateBuiltinDataIfNeeded(): Promise<string | null> {
  if (getBuiltinDataVersion() >= BUILTIN_DATA_VERSION) return null;
  const summary = await redeployBuiltinBooks();
  return summary.startsWith('内置词库已重建') ? summary : null;
}

/* ------------------------------------------------------------------ */
/* 答题 / 进度 / 撤销                                                    */
/* ------------------------------------------------------------------ */

function captureSnapshotRows(wordId: number, day: string): {
  wasKnown: boolean;
  review: ReviewRow | null;
  mistake: MistakeRow | null;
  practiceLog: PracticeLogRow | null;
  daily: DailyRow | null;
} {
  const word = state.words.find((w) => w.id === wordId);
  const reviewRow = state.review.find((r) => r.wordId === wordId) ?? null;
  const mistakeRow = state.mistakes.find((m) => m.wordId === wordId) ?? null;
  const logRow = state.practiceLog.find((p) => p.wordId === wordId) ?? null;
  const dailyRow = state.daily.find((d) => d.date === day) ?? null;
  return {
    wasKnown: word?.known ?? false,
    review: reviewRow ? { ...reviewRow } : null,
    mistake: mistakeRow ? { ...mistakeRow } : null,
    practiceLog: logRow ? { ...logRow } : null,
    daily: dailyRow ? { ...dailyRow } : null,
  };
}

/**
 * 记录一次作答（1:1 对齐 `ReviewRepository.recordAnswer`，v2.0.0-rc3）。
 *
 * - 负 ID（特殊题型未匹配词库的合成 ID）只累加今日 daily 并返回 null；
 * - `markDirectMastered && correct`：直接 known=1，删除 review；默认同时删除错题，开启「错题永远存在错题本」时保留错题；
 * - 未掌握词答对：错题 streak+1，达到 2 次清除错题（开启「错题永远存在错题本」时保留并继续累计）；
 *   答错：错题 wrong+1、streak=0、mode=当前模式；
 * - 已掌握词（答题前 known=1）只记 practice_log / daily / event，不碰错题与复习；
 * - 未掌握且非 direct master：按 KNOW/FORGOT 计算 review（dueAt 用当前 ease，ease 用更新后值）；
 * - 始终写 practice_log / daily（+1/-1 与 correct 累加）/ practice_event，并清理 90 天前事件。
 */
export async function answerWord(
  wordId: number,
  mode: PracticeMode,
  correct: boolean,
  elapsedMs: number,
  markDirectMastered: boolean,
): Promise<WordProgressSnapshot | null> {
  const now = Date.now();
  const day = todayKey(now);
  const safeCorrect = correct === true;
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, Math.trunc(elapsedMs)) : 0;
  const word = wordId > 0 ? state.words.find((w) => w.id === wordId) : undefined;

  // 合成负 ID 或词条已被删除：仅记录今日答题量
  if (wordId <= 0 || !word) {
    const existing = state.daily.find((d) => d.date === day);
    const row: DailyRow = {
      date: day,
      answered: (existing?.answered ?? 0) + 1,
      correct: (existing?.correct ?? 0) + (safeCorrect ? 1 : 0),
    };
    await commit({ daily: { puts: [row] } });
    return null;
  }

  const base = captureSnapshotRows(wordId, day);
  const mistakeRow = state.mistakes.find((m) => m.wordId === wordId) ?? null;
  const logRow = state.practiceLog.find((p) => p.wordId === wordId) ?? null;
  const reviewRow = state.review.find((r) => r.wordId === wordId) ?? null;
  const dailyRow = state.daily.find((d) => d.date === day) ?? null;

  const snapshot: WordProgressSnapshot = {
    wordId,
    wasKnown: base.wasKnown,
    review: base.review,
    mistake: base.mistake,
    practiceLog: base.practiceLog,
    daily: base.daily,
    dailyDate: day,
    eventId: null,
  };

  const directMaster = safeCorrect && markDirectMastered === true;
  const ops: TableOps = {};

  let newWord: Word | null = null;
  let reviewDelete = false;
  let reviewPut: ReviewRow | null = null;
  let mistakeDelete = false;
  let mistakePut: MistakeRow | null = null;

  if (directMaster) {
    newWord = { ...word, known: true };
    reviewDelete = true;
    mistakeDelete = !state.settings.keepMistakesPermanently;
  } else if (!snapshot.wasKnown) {
    if (safeCorrect) {
      if (mistakeRow) {
        const nextStreak = mistakeRow.streak + 1;
        if (nextStreak >= MISTAKE_STREAK_TO_CLEAR && !state.settings.keepMistakesPermanently) mistakeDelete = true;
        else mistakePut = { ...mistakeRow, streak: nextStreak };
      }
    } else {
      mistakePut = {
        wordId,
        mode,
        wrong: (mistakeRow?.wrong ?? 0) + 1,
        lastAt: now,
        streak: 0,
      };
    }
  }

  const logPut: PracticeLogRow = {
    wordId,
    times: (logRow?.times ?? 0) + 1,
    lastAt: now,
  };
  const dailyPut: DailyRow = {
    date: day,
    answered: (dailyRow?.answered ?? 0) + 1,
    correct: (dailyRow?.correct ?? 0) + (safeCorrect ? 1 : 0),
  };

  if (!snapshot.wasKnown && !directMaster) {
    const currentLevel = reviewRow?.level ?? 0;
    const currentLapses = reviewRow?.lapses ?? 0;
    const currentEase = reviewRow ? reviewRow.ease : ReviewScheduler.DEFAULT_EASE;
    const rating: ReviewRating = safeCorrect ? 'KNOW' : 'FORGOT';
    reviewPut = {
      wordId,
      level: ReviewScheduler.nextLevel(currentLevel, rating),
      // 与 Kotlin 一致：dueAt 使用「当前 ease」计算，ease 字段写入更新后的值
      dueAt: ReviewScheduler.nextDueAt(currentLevel, rating, now, currentEase),
      lastAt: now,
      lapses: safeCorrect ? currentLapses : currentLapses + 1,
      ease: ReviewScheduler.nextEase(currentEase, rating),
    };
  }

  const eventId = nextEventId;
  nextEventId = eventId + 1;
  const event: PracticeEventRow = {
    id: eventId,
    wordId,
    mode,
    correct: safeCorrect,
    elapsedMs: safeElapsed,
    at: now,
  };
  const cutoff = now - EVENT_KEEP_MS;
  const expiredEventIds: number[] = [];
  for (const e of state.practiceEvents) if (e.at < cutoff) expiredEventIds.push(e.id);

  if (newWord) ops.words = { puts: [newWord] };
  if (reviewDelete) ops.review = { deletes: [wordId] };
  else if (reviewPut) ops.review = { puts: [reviewPut] };
  if (mistakeDelete) ops.mistakes = { deletes: [wordId] };
  else if (mistakePut) ops.mistakes = { puts: [mistakePut] };
  ops.practiceLog = { puts: [logPut] };
  ops.daily = { puts: [dailyPut] };
  ops.practiceEvents = { puts: [event] };
  if (expiredEventIds.length > 0) ops.practiceEvents.deletes = expiredEventIds;
  ops.meta = { puts: [{ key: META_NEXT_EVENT_ID, value: nextEventId }] };

  await commit(ops);
  return { ...snapshot, eventId };
}

/**
 * 标记已掌握并保存操作前快照（供闪卡撤销；对齐 `ReviewRepository.setKnownWithSnapshot`）。
 * 不写 practice_log / daily / practice_event；`known=true` 时删除 review 与 mistakes
 * （闪卡「太简单」属于明确操作，不受错题永久保留影响）。
 */
export async function setKnownWithSnapshot(
  wordId: number,
  known: boolean,
): Promise<WordProgressSnapshot | null> {
  if (wordId <= 0) return null;
  const word = state.words.find((w) => w.id === wordId);
  if (!word) return null;
  const now = Date.now();
  const day = todayKey(now);
  const base = captureSnapshotRows(wordId, day);
  const snapshot: WordProgressSnapshot = {
    wordId,
    wasKnown: base.wasKnown,
    review: base.review,
    mistake: base.mistake,
    practiceLog: base.practiceLog,
    daily: base.daily,
    dailyDate: day,
    eventId: null,
  };
  const ops: TableOps = { words: { puts: [{ ...word, known: known === true }] } };
  if (known === true) {
    ops.review = { deletes: [wordId] };
    ops.mistakes = { deletes: [wordId] };
  }
  await commit(ops);
  return snapshot;
}

/**
 * 精确回滚一次答题/标记掌握（对齐 `ReviewRepository.restoreSnapshot`）：
 * 恢复 words.known、review、mistakes、practice_log、daily 对应行 / 删除，并删除对应 practice_event。
 */
export async function restoreSnapshot(snapshot: WordProgressSnapshot): Promise<void> {
  if (!snapshot || snapshot.wordId <= 0) return;
  const wordId = snapshot.wordId;
  const word = state.words.find((w) => w.id === wordId);

  const ops: TableOps = {};
  if (word) ops.words = { puts: [{ ...word, known: snapshot.wasKnown === true }] };
  ops.review = snapshot.review
    ? { puts: [{ ...snapshot.review, wordId }] }
    : { deletes: [wordId] };
  ops.mistakes = snapshot.mistake
    ? { puts: [{ ...snapshot.mistake, wordId }] }
    : { deletes: [wordId] };
  ops.practiceLog = snapshot.practiceLog
    ? { puts: [{ ...snapshot.practiceLog, wordId }] }
    : { deletes: [wordId] };
  ops.daily = snapshot.daily
    ? {
        puts: [
          {
            date: snapshot.daily.date,
            answered: snapshot.daily.answered,
            correct: snapshot.daily.correct,
          },
        ],
      }
    : { deletes: [snapshot.dailyDate] };
  if (snapshot.eventId !== null && snapshot.eventId !== undefined) {
    ops.practiceEvents = { deletes: [snapshot.eventId] };
  }
  await commit(ops);
}

/**
 * 三档自评（对齐 `ReviewRepository.rateWord`）：不增加 daily/practice_log/event；
 * 已掌握词直接忽略；FORGOT 记错题（mode=SELF_RATING, wrong+1, streak=0）；
 * KNOW 增加错题 streak 并在达到 2 时清除（开启「错题永远存在错题本」时保留）；FUZZY 不动错题。
 */
export async function rateWord(wordId: number, rating: ReviewRating): Promise<void> {
  if (wordId <= 0) return;
  if (rating !== 'KNOW' && rating !== 'FUZZY' && rating !== 'FORGOT') return;
  const word = state.words.find((w) => w.id === wordId);
  if (!word || word.known) return;

  const now = Date.now();
  const reviewRow = state.review.find((r) => r.wordId === wordId) ?? null;
  const mistakeRow = state.mistakes.find((m) => m.wordId === wordId) ?? null;
  const currentLevel = reviewRow?.level ?? 0;
  const currentLapses = reviewRow?.lapses ?? 0;
  const currentEase = reviewRow ? reviewRow.ease : ReviewScheduler.DEFAULT_EASE;

  const nextReview: ReviewRow = {
    wordId,
    level: ReviewScheduler.nextLevel(currentLevel, rating),
    dueAt: ReviewScheduler.nextDueAt(currentLevel, rating, now, currentEase),
    lastAt: now,
    lapses: rating === 'FORGOT' ? currentLapses + 1 : currentLapses,
    ease: ReviewScheduler.nextEase(currentEase, rating),
  };
  const ops: TableOps = { review: { puts: [nextReview] } };

  if (ReviewScheduler.addsToMistakes(rating)) {
    ops.mistakes = {
      puts: [
        {
          wordId,
          mode: RATING_MODE,
          wrong: (mistakeRow?.wrong ?? 0) + 1,
          lastAt: now,
          streak: 0,
        },
      ],
    };
  } else if (rating === 'KNOW' && mistakeRow) {
    const nextStreak = mistakeRow.streak + 1;
    if (nextStreak >= MISTAKE_STREAK_TO_CLEAR && !state.settings.keepMistakesPermanently) {
      ops.mistakes = { deletes: [wordId] };
    } else ops.mistakes = { puts: [{ ...mistakeRow, streak: nextStreak }] };
  }
  await commit(ops);
}

export async function removeMistake(wordId: number): Promise<MistakeRow | null> {
  const prev = state.mistakes.find((m) => m.wordId === wordId) ?? null;
  if (!prev) return null;
  await commit({ mistakes: { deletes: [wordId] } });
  return { ...prev };
}

/** 恢复已移出的错题（对齐 Android rc6 `ReviewRepository.restoreMistake`）。 */
export async function restoreMistake(row: MistakeRow): Promise<void> {
  await commit({ mistakes: { puts: [{ ...row }] } });
}

export async function clearMistakes(bookId: number | null): Promise<void> {
  let ids: number[];
  if (bookId === null || bookId === undefined) {
    ids = state.mistakes.map((m) => m.wordId);
  } else {
    const bookWordIds = new Set<number>();
    for (const w of state.words) if (w.bookId === bookId) bookWordIds.add(w.id);
    ids = state.mistakes.filter((m) => bookWordIds.has(m.wordId)).map((m) => m.wordId);
  }
  if (ids.length === 0) return;
  await commit({ mistakes: { deletes: ids } });
}

export async function clearPracticeLog(): Promise<void> {
  const ids = state.practiceLog.map((p) => p.wordId);
  if (ids.length === 0) return;
  await commit({ practiceLog: { deletes: ids } });
}

/**
 * 检查并解锁成就（对齐 `StatsRepository.checkAchievements`）：
 * 只插入尚未解锁的成就并返回新解锁列表（按定义顺序）；无新解锁时不写库、不通知。
 */
export async function checkAchievements(): Promise<AchievementDef[]> {
  const now = Date.now();
  const snapshot = achievementSnapshot(state, now);
  const known = new Set<string>();
  for (const a of state.achievements) known.add(a.key);
  const fresh = Achievements.reached(snapshot).filter((def) => !known.has(def.key));
  if (fresh.length === 0) return [];
  const rows = fresh.map((def) => ({ key: def.key, unlockedAt: now }));
  const ok = await commit({ achievements: { puts: rows } });
  return ok ? fresh : [];
}

/* ------------------------------------------------------------------ */
/* 备份 / 自动快照                                                      */
/* ------------------------------------------------------------------ */

/** 导出备份 JSON（等待排队写入完成，再基于当前内存真相序列化；供下载）。 */
export async function exportBackup(): Promise<string> {
  await waitForWrites();
  return exportBackupJson(state, Date.now(), state.settings);
}

/**
 * 备份/恢复携带的设置在提交成功后应用（F-06/F-17）：
 * - 校验 selectedBookId 是否存在于导入后的词库；不存在则回退当前选择或首个词库；
 * - 写入 state + localStorage，并立即应用主题。
 */
function applyImportedSettings(restored: SettingsSnapshot | null, books: readonly BookRow[]): void {
  const sorted = books.slice().sort(compareBooks);
  let base: SettingsSnapshot;
  if (restored) {
    base = restored;
  } else {
    base = state.settings;
  }
  let selectedId = base.selectedBookId;
  if (!sorted.some((b) => b.id === selectedId)) {
    selectedId = sorted.some((b) => b.id === state.settings.selectedBookId)
      ? state.settings.selectedBookId
      : (sorted[0]?.id ?? -1);
  }
  const nextSettings: SettingsSnapshot = {
    ...base,
    selectedBookId: selectedId,
    settingsUpdatedAt:
      base.settingsUpdatedAt > 0 ? base.settingsUpdatedAt : state.settings.settingsUpdatedAt,
  };
  state = { ...state, settings: nextSettings };
  saveSettings(nextSettings);
  applyThemeSettings(nextSettings.themeMode, nextSettings.colorPalette);
  emit();
}

/** 合并导入备份（保留现有数据，按文本合并）；返回 Android 总结文案。失败抛中文错误。 */
export async function importBackup(text: string): Promise<string> {
  await waitForWrites();
  const prevBookId = nextBookId;
  const prevWordId = nextWordId;
  const prevEventId = nextEventId;
  let result: BackupApplyResult;
  try {
    result = importBackupJson(state, text, state.renames, {
      now: Date.now(),
      nextBookId,
      nextWordId,
      nextEventId,
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
  const ops = diffTables(state, result.tables);
  ops.meta = {
    puts: [
      { key: META_NEXT_BOOK_ID, value: result.nextBookId },
      { key: META_NEXT_WORD_ID, value: result.nextWordId },
      { key: META_NEXT_EVENT_ID, value: result.nextEventId },
    ],
  };
  const ok = await commit(ops);
  if (!ok) {
    nextBookId = prevBookId;
    nextWordId = prevWordId;
    nextEventId = prevEventId;
    throw new Error('本地保存失败，已恢复原数据');
  }
  nextBookId = result.nextBookId;
  nextWordId = result.nextWordId;
  nextEventId = result.nextEventId;
  if (result.settings) applyImportedSettings(result.settings, result.tables.books);
  return result.summary;
}

/** 覆盖恢复备份（清空进度/自建词库后导入）；返回 Android 总结文案。失败抛中文错误。 */
export async function replaceFromBackup(text: string): Promise<string> {
  await waitForWrites();
  const prevBookId = nextBookId;
  const prevWordId = nextWordId;
  const prevEventId = nextEventId;
  const result = replaceFromBackupJson(state, text, state.renames, {
    now: Date.now(),
    nextBookId,
    nextWordId,
    nextEventId,
  });

  const ops = diffTables(state, result.tables);
  ops.meta = {
    puts: [
      { key: META_NEXT_BOOK_ID, value: result.nextBookId },
      { key: META_NEXT_WORD_ID, value: result.nextWordId },
      { key: META_NEXT_EVENT_ID, value: result.nextEventId },
    ],
  };
  const ok = await commit(ops);
  if (!ok) {
    nextBookId = prevBookId;
    nextWordId = prevWordId;
    nextEventId = prevEventId;
    throw new Error('本地保存失败，已恢复原数据');
  }
  nextBookId = result.nextBookId;
  nextWordId = result.nextWordId;
  nextEventId = result.nextEventId;
  // 恢复备份携带的设置；无设置（v2 备份）时校正当前选中词库（自建词库可能已被覆盖删除）。
  applyImportedSettings(result.settings, result.tables.books);
  return result.summary;
}

/**
 * 云同步：用合并后的完整快照整包替换本机数据（保留本机 practiceEvents），并应用合并后的可同步设置。
 * - 不应用快照里未合并的本地设备级设置；
 * - 提交失败时抛出中文错误，由同步管理器转为错误提示。
 */
export async function applyCloudSnapshot(
  text: string,
  settings: Record<string, unknown> | null,
  settingsUpdatedAt = 0,
): Promise<void> {
  await waitForWrites();
  const prevBookId = nextBookId;
  const prevWordId = nextWordId;
  const prevEventId = nextEventId;
  const result = replaceFromBackupJson(state, text, state.renames, {
    now: Date.now(),
    nextBookId,
    nextWordId,
    nextEventId,
    preservePracticeEvents: true,
  });

  const ops = diffTables(state, result.tables);
  ops.meta = {
    puts: [
      { key: META_NEXT_BOOK_ID, value: result.nextBookId },
      { key: META_NEXT_WORD_ID, value: result.nextWordId },
      { key: META_NEXT_EVENT_ID, value: result.nextEventId },
    ],
  };
  const ok = await commit(ops);
  if (!ok) {
    nextBookId = prevBookId;
    nextWordId = prevWordId;
    nextEventId = prevEventId;
    throw new Error('本地保存失败，已恢复原数据');
  }
  nextBookId = result.nextBookId;
  nextWordId = result.nextWordId;
  nextEventId = result.nextEventId;
  if (settings && typeof settings === 'object') {
    applySyncedSettings(settings, settingsUpdatedAt);
  }
}

function normalizeAutoBackup(value: unknown): AutoBackupMeta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { lastAt: 0, items: [] };
  const record = value as Record<string, unknown>;
  const lastAt =
    typeof record.lastAt === 'number' && Number.isFinite(record.lastAt) ? record.lastAt : 0;
  const rawItems = Array.isArray(record.items) ? record.items : [];
  const items: AutoBackupItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.at === 'number' &&
      Number.isFinite(item.at) &&
      typeof item.json === 'string' &&
      item.json.length > 0
    ) {
      items.push({ at: item.at, json: item.json });
    }
  }
  items.sort((a, b) => a.at - b.at);
  return { lastAt, items };
}

function snapshotMetaFrom(meta: AutoBackupMeta): { snapshotCount: number; snapshotLastAt: number } {
  const last = meta.items.length > 0 ? meta.items[meta.items.length - 1]! : null;
  return { snapshotCount: meta.items.length, snapshotLastAt: last ? last.at : 0 };
}

function clampKeepCount(keep: number): number {
  const n = Number.isFinite(keep) ? Math.trunc(keep) : 3;
  return Math.min(BACKUP_RANGE.maxKeep, Math.max(BACKUP_RANGE.minKeep, n));
}

function appendAutoBackupItem(
  prev: AutoBackupMeta,
  json: string,
  now: number,
  keepCount: number,
): AutoBackupMeta {
  const keep = clampKeepCount(keepCount);
  const items = [...prev.items, { at: now, json }];
  const trimmed = items.length > keep ? items.slice(items.length - keep) : items;
  return { lastAt: Math.max(prev.lastAt, now), items: trimmed };
}

async function readAutoBackup(): Promise<AutoBackupMeta> {
  try {
    return normalizeAutoBackup(await getStorage().getMeta(META_AUTO_BACKUP));
  } catch {
    return { lastAt: 0, items: [] };
  }
}

function applySnapshotState(meta: AutoBackupMeta): void {
  state = { ...state, ...snapshotMetaFrom(meta) };
  emit();
}

/** 立即保存一份自动备份快照（meta `auto_backup`），按 backupKeepCount 保留最新。 */
export async function takeSnapshotNow(): Promise<boolean> {
  try {
    await waitForWrites();
    const now = Date.now();
    const json = exportBackupJson(state, now, state.settings);
    const prev = await readAutoBackup();
    const next = appendAutoBackupItem(prev, json, now, state.settings.backupKeepCount);
    await enqueueWrite({ meta: { puts: [{ key: META_AUTO_BACKUP, value: next }] } });
    applySnapshotState(next);
    return true;
  } catch (error) {
    setNotice(`保存本地快照失败：${errorMessage(error)}`);
    return false;
  }
}

/**
 * 用最新一份有效快照覆盖恢复当前数据。返回恢复总结；没有可用快照返回 null。
 * 快照保留在 meta 中（与 Android 文件快照一致，覆盖恢复不删除快照）。
 */
export async function restoreLatestSnapshot(): Promise<string | null> {
  try {
    await waitForWrites();
    const meta = await readAutoBackup();
    const items = meta.items.slice().sort((a, b) => a.at - b.at);
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i]!;
      if (!isValidBackupJson(item.json)) continue;
      return await replaceFromBackup(item.json);
    }
    return null;
  } catch (error) {
    setNotice(`恢复快照失败：${errorMessage(error)}`);
    return null;
  }
}

/** 清除全部自动备份快照（不影响当前数据）；`lastAt` 归零使下次启动可重新自动备份。 */
export async function clearSnapshots(): Promise<void> {
  try {
    await waitForWrites();
    const empty: AutoBackupMeta = { lastAt: 0, items: [] };
    await enqueueWrite({ meta: { puts: [{ key: META_AUTO_BACKUP, value: empty }] } });
    applySnapshotState(empty);
  } catch (error) {
    setNotice(`清除快照失败：${errorMessage(error)}`);
  }
}

/** 重新从 meta 读取快照数量/时间并同步到 state。 */
export async function refreshSnapshotMeta(): Promise<void> {
  try {
    const meta = await readAutoBackup();
    const info = snapshotMetaFrom(meta);
    if (state.snapshotCount !== info.snapshotCount || state.snapshotLastAt !== info.snapshotLastAt) {
      state = { ...state, ...info };
      emit();
    }
  } catch (error) {
    setNotice(`读取快照信息失败：${errorMessage(error)}`);
  }
}

/* ------------------------------------------------------------------ */
/* 启动初始化                                                           */
/* ------------------------------------------------------------------ */

function computeNextBookId(books: readonly BookRow[], stored: number): number {
  let out = Math.max(CUSTOM_BOOK_ID_START, Number.isFinite(stored) ? Math.trunc(stored) : 0);
  for (const b of books) if (b.id >= CUSTOM_BOOK_ID_START && b.id + 1 > out) out = b.id + 1;
  return out;
}

function computeNextWordId(words: readonly Word[], stored: number): number {
  let out = Math.max(CUSTOM_WORD_ID_START, Number.isFinite(stored) ? Math.trunc(stored) : 0);
  for (const w of words) if (w.id >= CUSTOM_WORD_ID_START && w.id + 1 > out) out = w.id + 1;
  return out;
}

function computeNextEventId(events: readonly PracticeEventRow[], stored: number): number {
  let out = Math.max(1, Number.isFinite(stored) ? Math.trunc(stored) : 0);
  for (const e of events) if (e.id + 1 > out) out = e.id + 1;
  return out;
}

function metaNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return fallback;
}

async function doInit(): Promise<void> {
  const settings = loadSettings();
  applyThemeSettings(settings.themeMode, settings.colorPalette);
  state = {
    ...state,
    settings,
    error: null,
    ready: false,
    booting: true,
    notice: null,
    bootPhase: '读取设置…',
    bootProgress: 5,
  };
  emit();

  boot('打开本地数据库…', 15);
  const storage = getStorage();
  await storage.open();
  const autoFallback = isMemoryFallback();

  boot('读取本地学习数据…', 24);
  const tables = await storage.loadTables();
  const now = Date.now();

  // 读取 meta（自动备份 + 计数器）
  let rawAuto: unknown = undefined;
  let rawNextBook: unknown = undefined;
  let rawNextWord: unknown = undefined;
  let rawNextEvent: unknown = undefined;
  try {
    [rawAuto, rawNextBook, rawNextWord, rawNextEvent] = await Promise.all([
      storage.getMeta(META_AUTO_BACKUP),
      storage.getMeta(META_NEXT_BOOK_ID),
      storage.getMeta(META_NEXT_WORD_ID),
      storage.getMeta(META_NEXT_EVENT_ID),
    ]);
  } catch (error) {
    // 元数据读取失败不阻断启动（使用安全默认值）
    rawAuto = undefined;
    rawNextBook = undefined;
    rawNextWord = undefined;
    rawNextEvent = undefined;
    boot('元数据读取受限，使用默认值…', 32);
    void error;
  }

  // ---- 内置词库 ----
  // 二次启动（两本都已 seed）：不读任何词表 JSON，只取 1KB 词形映射。
  // 首次启动（生产环境）：只等待 book1 高中 3500（约 776KB），book2 四级词表在 ready 后后台加载写入，
  // 避免弱网下首屏必须串行等待两本词表（约 1.7MB）。测试注入完整资产时仍一次性 seed 两本。
  const assets = getAssets() ?? loadedAssets ?? testAssets;
  const needsSeedFor = (def: BuiltinBookDef): boolean => {
    const hasBook = tables.books.some((b) => b.id === def.id);
    const existingCount = tables.words.filter((w) => w.bookId === def.id).length;
    return !hasBook || existingCount === 0;
  };
  const needSeed1 = needsSeedFor(BUILTIN_BOOKS[0]!);
  const needSeed2 = needsSeedFor(BUILTIN_BOOKS[1]!);
  const rawByBook = new Map<number, LoadedAssets['words3500']>();
  let renames: RenameMap;
  let deferBook2 = false;

  if (assets) {
    // 测试注入 / 已加载完整资产：行为与旧版一致，一次 seed 两本
    if (needSeed1 || needSeed2) {
      boot('加载内置词库数据…', 34);
      markSeededFlag(false);
    } else {
      boot('检查内置词库…', 34);
      markSeededFlag(true);
    }
    renames = assets.renames;
    if (needSeed1) rawByBook.set(1, assets.words3500);
    if (needSeed2) rawByBook.set(2, assets.wordsCet4);
  } else if (needSeed1 || needSeed2) {
    boot('加载内置词库数据…', 34);
    renames = await loadRenames();
    if (needSeed1) rawByBook.set(1, await loadBookWords(1));
    deferBook2 = needSeed2;
    markSeededFlag(false);
  } else {
    boot('检查内置词库…', 34);
    renames = await loadRenames();
    markSeededFlag(true);
  }
  state = { ...state, renames };
  emit();

  // ---- 内置词库 seed 规划 ----

  const seedBooks: BookRow[] = [];
  const seedWords: Word[] = [];
  const seedPlan: { def: BuiltinBookDef; wordsToAdd: number }[] = [];
  for (const def of BUILTIN_BOOKS) {
    if (def.id === 2 && deferBook2) continue;
    const hasBook = tables.books.some((b) => b.id === def.id);
    const existingCount = tables.words.filter((w) => w.bookId === def.id).length;
    const raw = rawByBook.get(def.id) ?? [];
    const wordsToAdd = existingCount === 0 ? raw.length : 0;
    seedPlan.push({ def, wordsToAdd });
    if (!hasBook) {
      seedBooks.push({ id: def.id, name: def.name, builtin: true, createdAt: now });
    }
    if (wordsToAdd > 0) {
      seedWords.push(
        ...rawWordsToWordRows(raw, {
          bookId: def.id,
          startId: def.startId,
          createdAt: now,
          ordStart: 1,
        }),
      );
    }
  }

  if (seedWords.length > 0) {
    const first = seedPlan[0]!;
    const second = seedPlan[1]!;
    boot(
      `写入内置词库：${first.def.name}（${first.wordsToAdd > 0 ? first.wordsToAdd : '已存在'} 词）…`,
      first.wordsToAdd > 0 ? 38 : 52,
    );
    if (second && second.wordsToAdd > 0) {
      boot(`写入内置词库：${second.def.name}（${second.wordsToAdd} 词）…`, 62);
    }
    // 一次事务批量写入 8k+ 行（books + words 同事务）
    try {
      await storage.writeOps({
        ...(seedBooks.length > 0 ? { books: { puts: seedBooks } } : {}),
        words: { puts: seedWords },
      });
    } catch (error) {
      throw new Error(`写入内置词库失败：${errorMessage(error)}`);
    }
  } else {
    boot('检查内置词库…', 50);
  }

  const mergedBooks = seedBooks.length > 0 ? [...tables.books, ...seedBooks] : tables.books;
  const mergedWords = seedWords.length > 0 ? [...tables.words, ...seedWords] : tables.words;

  // ---- 计数器 ----
  nextBookId = computeNextBookId(mergedBooks, metaNumber(rawNextBook, 0));
  nextWordId = computeNextWordId(mergedWords, metaNumber(rawNextWord, 0));
  nextEventId = computeNextEventId(tables.practiceEvents, metaNumber(rawNextEvent, 0));
  void nextBookId;
  void nextWordId;
  void nextEventId;

  // ---- 自动备份检查 ----
  let autoMeta = normalizeAutoBackup(rawAuto);
  let autoSnapshotWritten = false;
  let bootNotice: string | null = null;

  const intervalMs = Math.max(0, settings.backupIntervalHours) * 60 * 60 * 1000;
  const shouldAutoSnapshot =
    settings.autoBackupEnabled && intervalMs > 0 && now - autoMeta.lastAt >= intervalMs;

  boot(shouldAutoSnapshot ? '保存自动备份快照…' : '校验自动备份…', 82);
  const currentTables: DataTables = {
    books: mergedBooks,
    words: mergedWords,
    mistakes: tables.mistakes,
    practiceLog: tables.practiceLog,
    daily: tables.daily,
    review: tables.review,
    practiceEvents: tables.practiceEvents,
    achievements: tables.achievements,
  };
  let mergedAutoMeta = autoMeta;
  if (shouldAutoSnapshot) {
    try {
      const json = exportBackupJson(currentTables, now, settings);
      mergedAutoMeta = appendAutoBackupItem(autoMeta, json, now, settings.backupKeepCount);
      autoSnapshotWritten = true;
    } catch (error) {
      bootNotice = `自动备份失败：${errorMessage(error)}`;
    }
  }

  // ---- 持久化 meta（计数器 + 自动快照）----
  try {
    const puts: MetaRow[] = [
      { key: META_NEXT_BOOK_ID, value: nextBookId },
      { key: META_NEXT_WORD_ID, value: nextWordId },
      { key: META_NEXT_EVENT_ID, value: nextEventId },
    ];
    if (autoSnapshotWritten) puts.push({ key: META_AUTO_BACKUP, value: mergedAutoMeta });
    await storage.writeOps({ meta: { puts } });
    autoMeta = mergedAutoMeta;
  } catch (error) {
    // meta 写入失败不阻断：回退自动快照（未落盘），仅提示
    bootNotice = `保存本地元数据失败：${errorMessage(error)}`;
    autoMeta = normalizeAutoBackup(rawAuto);
  }

  // ---- 选中词库校正 ----
  const booksSorted = mergedBooks.slice().sort(compareBooks);
  let selectedId = state.settings.selectedBookId;
  if (!booksSorted.some((b) => b.id === selectedId)) {
    selectedId = booksSorted.length > 0 ? booksSorted[0]!.id : -1;
    if (selectedId !== state.settings.selectedBookId) {
      const nextSettings: SettingsSnapshot = { ...state.settings, selectedBookId: selectedId };
      state = { ...state, settings: nextSettings };
      saveSettings(nextSettings);
    }
  }

  if (bootNotice) {
    const parts = [bootNotice];
    if (autoFallback) parts.push('浏览器本地数据库不可用，本次学习数据仅保存在当前页面内存中，刷新后会丢失');
    bootNotice = parts.join('；');
  } else if (autoFallback) {
    bootNotice = '浏览器本地数据库不可用，本次学习数据仅保存在当前页面内存中，刷新后会丢失';
  }

  boot('准备就绪…', 96);
  const snapshotInfo = snapshotMetaFrom(autoMeta);
  state = {
    ...state,
    books: mergedBooks,
    words: mergedWords,
    mistakes: tables.mistakes,
    practiceLog: tables.practiceLog,
    daily: tables.daily,
    review: tables.review,
    practiceEvents: tables.practiceEvents,
    achievements: tables.achievements,
    renames,
    ...snapshotInfo,
    ready: true,
    booting: false,
    bootPhase: '完成',
    bootProgress: 100,
    error: null,
    notice: bootNotice ? makeNotice(bootNotice) : null,
  };
  markSeededFlag(true);
  const seededNow = seedWords.length > 0;
  // 测试注入资产或本次刚 seed：数据即当前版本；否则检查是否需后台重建（rc3 → rc5 词库勘误）。
  if (seededNow || testAssets !== null) markBuiltinDataVersion(BUILTIN_DATA_VERSION);
  const hasBuiltinRows = mergedWords.some((w) => BUILTIN_BOOKS.some((b) => b.id === w.bookId));
  const needsBuiltinMigration =
    !seededNow &&
    !deferBook2 &&
    testAssets === null &&
    hasBuiltinRows &&
    getBuiltinDataVersion() < BUILTIN_DATA_VERSION;
  emit();

  // 已有 rc3 内置数据升级到 rc5：后台按词形映射重建（保留旧词 ID 与进度；失败下次启动重试）。
  if (needsBuiltinMigration) {
    void (async () => {
      const summary = await migrateBuiltinDataIfNeeded();
      if (summary) setNotice(`内置词库已更新：${summary}`);
    })();
  }

  // 首访：四级词表在后台加载并 seed（不阻塞首屏；弱网失败自动重试，联网后也会再试）。
  if (deferBook2) {
    const trySeedBook2 = async (attempt: number): Promise<void> => {
      try {
        const def = BUILTIN_BOOKS[1]!;
        const raw = await loadBookWords(2);
        if (state.words.some((w) => w.bookId === def.id)) return;
        const ts = Date.now();
        const hasBook = state.books.some((b) => b.id === def.id);
        const newBooks: BookRow[] = hasBook ? [] : [{ id: def.id, name: def.name, builtin: true, createdAt: ts }];
        const newWords = rawWordsToWordRows(raw, { bookId: def.id, startId: def.startId, createdAt: ts, ordStart: 1 });
        const mergedBooksBg = newBooks.length ? [...state.books, ...newBooks] : state.books;
        const mergedWordsBg = [...state.words, ...newWords];
        nextBookId = computeNextBookId(mergedBooksBg, nextBookId);
        nextWordId = computeNextWordId(mergedWordsBg, nextWordId);
        state = { ...state, books: mergedBooksBg, words: mergedWordsBg };
        emit();
        try {
          await enqueueWrite({
            ...(newBooks.length ? { books: { puts: newBooks } } : {}),
            words: { puts: newWords },
            meta: {
              puts: [
                { key: META_NEXT_WORD_ID, value: nextWordId },
                { key: META_NEXT_BOOK_ID, value: nextBookId },
              ],
            },
          });
        } catch {
          /* 写入失败：下次启动检测到 book2 为空会重试 */
        }
      } catch {
        if (attempt < 2 && typeof window !== 'undefined') {
          window.setTimeout(() => {
            void trySeedBook2(attempt + 1);
          }, 2000 * (attempt + 1));
        } else if (typeof window !== 'undefined') {
          // 多次失败（例如弱网/离线）：联网后再试一次；仍失败则下次启动继续。
          window.addEventListener(
            'online',
            () => {
              void trySeedBook2(0);
            },
            { once: true },
          );
        }
      }
    };
    void trySeedBook2(0);
  }
}

/**
 * 启动应用（幂等；失败后允许重试）：
 * 读取设置 → 加载静态资产 → 打开 IDB → 首次/缺失时批量 seed 内置词库 → 恢复 meta/快照
 * → 自动备份检查 → 校正选中词库 → ready。失败时写入 `state.error`（不 reject，供 BootSplash 重试）。
 */
export function initApp(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = doInit().catch((error) => {
    const message = errorMessage(error);
    state = {
      ...state,
      booting: false,
      ready: false,
      error: message,
      bootPhase: '启动失败',
      notice: makeNotice(`启动失败：${message}`),
    };
    emit();
    // 允许 UI「重新加载」再次调用 initApp()
    initPromise = null;
  });
  return initPromise;
}

/* ------------------------------------------------------------------ */
/* 测试辅助（仅测试使用）                                                */
/* ------------------------------------------------------------------ */

/** 注入/清除静态资产（绕过 fetch）；仅测试使用。 */
export function __setAssetsForTests(assets: LoadedAssets | null): void {
  testAssets = assets;
  loadedAssets = assets;
  // 同步 assets 模块缓存，保证 getAssets()/redeploy 与 store 内部一致
  setAssetsCacheForTests(assets);
}

/** 重置 store 到初始未启动状态并清空计数器/写队列；仅测试使用（不重置数据库/本地存储）。 */
export function __resetStoreForTests(): void {
  initPromise = null;
  loadedAssets = testAssets;
  writeChain = Promise.resolve();
  mutationSeq = 0;
  noticeSeq = 0;
  nextBookId = CUSTOM_BOOK_ID_START;
  nextWordId = CUSTOM_WORD_ID_START;
  nextEventId = 1;
  state = createInitialState();
  emit();
}

/** store 写入 meta 的键名（供调试/测试读取）。 */
export const STORE_META_KEYS = {
  NEXT_BOOK_ID: META_NEXT_BOOK_ID,
  NEXT_WORD_ID: META_NEXT_WORD_ID,
  NEXT_EVENT_ID: META_NEXT_EVENT_ID,
  AUTO_BACKUP: META_AUTO_BACKUP,
  nextBookId: META_NEXT_BOOK_ID,
  nextWordId: META_NEXT_WORD_ID,
  nextEventId: META_NEXT_EVENT_ID,
  autoBackup: META_AUTO_BACKUP,
} as const;

/**
 * 测试用：同步注入表数据与设置 patch（不写库；通常用于为后续动作准备完整内存状态）。
 * 仅测试使用。
 */
export function __setStoreForTests(
  tables: Partial<DataTables>,
  settingsPatch?: Partial<SettingsSnapshot>,
): void {
  const nextSettings = settingsPatch
    ? sanitizeSettings({ ...state.settings, ...settingsPatch }, state.settings)
    : state.settings;
  state = {
    ...state,
    ...(tables.books !== undefined ? { books: tables.books } : {}),
    ...(tables.words !== undefined ? { words: tables.words } : {}),
    ...(tables.mistakes !== undefined ? { mistakes: tables.mistakes } : {}),
    ...(tables.practiceLog !== undefined ? { practiceLog: tables.practiceLog } : {}),
    ...(tables.daily !== undefined ? { daily: tables.daily } : {}),
    ...(tables.review !== undefined ? { review: tables.review } : {}),
    ...(tables.practiceEvents !== undefined ? { practiceEvents: tables.practiceEvents } : {}),
    ...(tables.achievements !== undefined ? { achievements: tables.achievements } : {}),
    settings: nextSettings,
    ready: true,
    booting: false,
    bootPhase: '完成',
    bootProgress: 100,
    error: null,
  };
  nextBookId = computeNextBookId(state.books, nextBookId);
  nextWordId = computeNextWordId(state.words, nextWordId);
  nextEventId = computeNextEventId(state.practiceEvents, nextEventId);
  emit();
}

/** 直接注入小规模状态用于纯动作单测；仅测试使用。 */
export function __setStateForTests(
  patch: Partial<AppState>,
  counters?: { nextBookId?: number; nextWordId?: number; nextEventId?: number },
): void {
  state = { ...state, ...patch };
  nextBookId =
    counters?.nextBookId ?? computeNextBookId(state.books, nextBookId);
  nextWordId =
    counters?.nextWordId ?? computeNextWordId(state.words, nextWordId);
  nextEventId =
    counters?.nextEventId ?? computeNextEventId(state.practiceEvents, nextEventId);
  emit();
}

/** 等待所有排队写入完成；仅测试使用。 */
export async function __flushWritesForTests(): Promise<void> {
  await waitForWrites();
}
