/**
 * 备份导出 / 导入 / 覆盖恢复（对齐 Android `BackupRepository.kt` v2.0.0-rc3）。
 *
 * 互通格式固定 `format: "worddrill-backup"`, `version: 2`（交接文档 §4.3）。
 * 纯函数部分（`exportBackupJson` / `importBackupJson` / `replaceFromBackupJson` 等）
 * 不改入参、不访问 IDB，便于单测与复用；store 在其上做原子持久化与状态通知。
 *
 * 合并语义严格照抄 Android：
 * - 自定义词库按 `name` 复用或新建；词按 `lower(word)` 去重，新词 ord 顺延；
 * - 书内单词的 `star/block/known/note` 逐项合并；数组 `starred/mistakes/review/practice/known/blocked/notes`
 *   通过 `WordRenames.canonical` 归一后按 `lower(word)` 跨全部词库合并；
 * - `mistakes` 取 max(wrong)/max(lastAt)，streak 归零、mode 用导入值（INSERT OR REPLACE 语义）；
 * - `daily` 取 max(answered)/max(correct)；`review` 仅在缺失时插入（ease 默认 2.5）；
 * - `practice` 取 max(times)/max(lastAt)；`known` 会删除对应 review/mistakes；
 * - `replace` 先清空 5 张进度表、重置内置词 flags、删除自建词库（含其词），保留内置词库与成就表，再执行导入。
 */

import { Pos, type Word } from '../domain';
import { canonicalWord, type RenameMap } from './assets';
import type { DataTables } from './types';

export const BACKUP_FORMAT = 'worddrill-backup';
export const BACKUP_VERSION = 2;
export const CUSTOM_BOOK_ID_START = 20001;
export const CUSTOM_WORD_ID_START = 200001;

/* ------------------------------------------------------------------ */
/* JSON 结构                                                            */
/* ------------------------------------------------------------------ */

export interface BackupWord {
  w: string;
  pos: string;
  m: string;
  star: boolean;
  block: boolean;
  ex: string;
  us: string;
  uk: string;
  ph: string;
  known: boolean;
  note?: string;
}

export interface BackupBook {
  name: string;
  words: BackupWord[];
}

export interface BackupMistake {
  w: string;
  wrong: number;
  mode: string;
  lastAt: number;
}

export interface BackupDaily {
  d: string;
  a: number;
  c: number;
}

export interface BackupReview {
  w: string;
  level: number;
  dueAt: number;
  lastAt: number;
  lapses: number;
}

export interface BackupPractice {
  w: string;
  times: number;
  lastAt: number;
}

export interface BackupNote {
  w: string;
  note: string;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  books: BackupBook[];
  mistakes: BackupMistake[];
  starred: string[];
  known: string[];
  blocked: string[];
  daily: BackupDaily[];
  review: BackupReview[];
  practice: BackupPractice[];
  notes: BackupNote[];
}

/* ------------------------------------------------------------------ */
/* 安全读取工具（模仿 org.json opt* 的宽松语义）                          */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function num(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function int(value: unknown, fallback: number): number {
  return Math.trunc(num(value, fallback));
}

function bool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
  }
  return fallback;
}

function arrayString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/* ------------------------------------------------------------------ */
/* 导出                                                                 */
/* ------------------------------------------------------------------ */

/** 构造备份载荷（不序列化）；`exportedAt` 使用 `now`。仅导出自建词库的 `books` 段。 */
export function exportBackupPayload(tables: DataTables, now: number = Date.now()): BackupPayload {
  const wordById = new Map<number, Word>();
  for (const w of tables.words) if (!wordById.has(w.id)) wordById.set(w.id, w);

  const wordsByBook = new Map<number, Word[]>();
  for (const w of tables.words) {
    const list = wordsByBook.get(w.bookId);
    if (list) list.push(w);
    else wordsByBook.set(w.bookId, [w]);
  }

  const customBooks = tables.books
    .filter((b) => !b.builtin)
    .slice()
    .sort((a, b) => a.id - b.id);

  const books: BackupBook[] = customBooks.map((book) => {
    const list = (wordsByBook.get(book.id) ?? [])
      .slice()
      .sort((a, b) => a.ord - b.ord || a.id - b.id);
    return {
      name: book.name,
      words: list.map((w) => {
        const item: BackupWord = {
          w: w.word,
          pos: w.pos,
          m: w.meaning,
          star: w.starred,
          block: w.blocked,
          ex: w.example,
          us: w.phoneticUs,
          uk: w.phoneticUk,
          ph: w.phrases,
          known: w.known,
        };
        if (w.note !== '') item.note = w.note;
        return item;
      }),
    };
  });

  const mistakes: BackupMistake[] = [];
  for (const m of tables.mistakes) {
    const w = wordById.get(m.wordId);
    if (!w) continue;
    mistakes.push({ w: w.word, wrong: m.wrong, mode: m.mode, lastAt: m.lastAt });
  }

  const starred: string[] = [];
  const known: string[] = [];
  const blocked: string[] = [];
  const notes: BackupNote[] = [];
  for (const w of tables.words) {
    if (w.starred) starred.push(w.word);
    if (w.known) known.push(w.word);
    if (w.blocked) blocked.push(w.word);
    if (w.note !== '') notes.push({ w: w.word, note: w.note });
  }

  const daily: BackupDaily[] = tables.daily
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((d) => ({ d: d.date, a: d.answered, c: d.correct }));

  const review: BackupReview[] = [];
  for (const r of tables.review) {
    const w = wordById.get(r.wordId);
    if (!w) continue;
    review.push({ w: w.word, level: r.level, dueAt: r.dueAt, lastAt: r.lastAt, lapses: r.lapses });
  }

  const practice: BackupPractice[] = [];
  for (const p of tables.practiceLog) {
    const w = wordById.get(p.wordId);
    if (!w) continue;
    practice.push({ w: w.word, times: p.times, lastAt: p.lastAt });
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    books,
    mistakes,
    starred,
    known,
    blocked,
    daily,
    review,
    practice,
    notes,
  };
}

/** 导出为 JSON 字符串（compact，与 Android `JSONObject.toString()` 对齐）。 */
export function exportBackupJson(tables: DataTables, now: number = Date.now()): string {
  return JSON.stringify(exportBackupPayload(tables, now));
}

/* ------------------------------------------------------------------ */
/* 解析与校验                                                            */
/* ------------------------------------------------------------------ */

/** 解析并校验备份 JSON；格式不符抛出中文错误（不修改任何状态）。 */
export function parseBackupPayload(text: string): BackupPayload {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new Error('备份文件不是合法的 JSON');
  }
  if (!isRecord(root)) throw new Error('不是 WordDrill 的备份文件');
  if (root.format !== BACKUP_FORMAT) throw new Error('不是 WordDrill 的备份文件');
  return root as unknown as BackupPayload;
}

/** 校验是否为可用的自动备份快照（对应 Android `AutoBackup.isValidBackup`：format 正确且 version>=1）。 */
export function isValidBackupJson(text: string): boolean {
  try {
    const root: unknown = JSON.parse(text);
    if (!isRecord(root) || root.format !== BACKUP_FORMAT) return false;
    return int(root.version, 0) >= 1;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* 合并导入                                                             */
/* ------------------------------------------------------------------ */

interface ImportCounts {
  addedBooks: number;
  addedWords: number;
  mergedStars: number;
  mergedMistakes: number;
  mergedDays: number;
  mergedReview: number;
  mergedPractice: number;
  mergedKnown: number;
  mergedBlocked: number;
}

export interface BackupApplyOptions {
  now?: number;
  nextBookId?: number;
  nextWordId?: number;
}

export interface BackupApplyResult {
  tables: DataTables;
  summary: string;
  nextBookId: number;
  nextWordId: number;
}

/** Android 导入总结文案（1:1）。 */
export function backupImportSummary(c: ImportCounts): string {
  return (
    `导入完成：新增词库 ${c.addedBooks} 个、单词 ${c.addedWords} 个；` +
    `合并星标 ${c.mergedStars} 个、错题 ${c.mergedMistakes} 条、打卡 ${c.mergedDays} 天、` +
    `复习 ${c.mergedReview} 条、练习记录 ${c.mergedPractice} 条、` +
    `已掌握 ${c.mergedKnown} 个、已屏蔽 ${c.mergedBlocked} 个`
  );
}

function cloneTables(tables: DataTables): DataTables {
  return {
    books: tables.books.map((b) => ({ ...b })),
    words: tables.words.map((w) => ({ ...w })),
    mistakes: tables.mistakes.map((m) => ({ ...m })),
    practiceLog: tables.practiceLog.map((p) => ({ ...p })),
    daily: tables.daily.map((d) => ({ ...d })),
    review: tables.review.map((r) => ({ ...r })),
    practiceEvents: tables.practiceEvents.map((e) => ({ ...e })),
    achievements: tables.achievements.map((a) => ({ ...a })),
  };
}

function finalizeCounters(
  books: { id: number }[],
  words: { id: number }[],
  nextBookId: number,
  nextWordId: number,
): { nextBookId: number; nextWordId: number } {
  let bookCounter = Math.max(nextBookId, CUSTOM_BOOK_ID_START);
  for (const b of books) if (b.id >= CUSTOM_BOOK_ID_START && b.id + 1 > bookCounter) bookCounter = b.id + 1;
  let wordCounter = Math.max(nextWordId, CUSTOM_WORD_ID_START);
  for (const w of words) if (w.id >= CUSTOM_WORD_ID_START && w.id + 1 > wordCounter) wordCounter = w.id + 1;
  return { nextBookId: bookCounter, nextWordId: wordCounter };
}

/** 在已克隆的表上执行合并导入（核心实现，供 import 与 replace 复用）。 */
function importInto(
  tables: DataTables,
  payload: BackupPayload,
  renames: RenameMap,
  opts: BackupApplyOptions,
): BackupApplyResult {
  const now = opts.now ?? Date.now();
  const counts: ImportCounts = {
    addedBooks: 0,
    addedWords: 0,
    mergedStars: 0,
    mergedMistakes: 0,
    mergedDays: 0,
    mergedReview: 0,
    mergedPractice: 0,
    mergedKnown: 0,
    mergedBlocked: 0,
  };

  let nextBookId = Math.max(opts.nextBookId ?? CUSTOM_BOOK_ID_START, CUSTOM_BOOK_ID_START);
  let nextWordId = Math.max(opts.nextWordId ?? CUSTOM_WORD_ID_START, CUSTOM_WORD_ID_START);

  const books = tables.books;
  const words = tables.words;
  const mistakes = new Map<number, { wordId: number; mode: string; wrong: number; lastAt: number; streak: number }>();
  for (const m of tables.mistakes) if (!mistakes.has(m.wordId)) mistakes.set(m.wordId, { ...m });
  const reviews = new Map<number, { wordId: number; level: number; dueAt: number; lastAt: number; lapses: number; ease: number }>();
  for (const r of tables.review) if (!reviews.has(r.wordId)) reviews.set(r.wordId, { ...r });
  const logs = new Map<number, { wordId: number; times: number; lastAt: number }>();
  for (const p of tables.practiceLog) if (!logs.has(p.wordId)) logs.set(p.wordId, { ...p });
  const daily = new Map<string, { date: string; answered: number; correct: number }>();
  for (const d of tables.daily) if (!daily.has(d.date)) daily.set(d.date, { ...d });

  const usedBookIds = new Set<number>(books.map((b) => b.id));
  const usedWordIds = new Set<number>(words.map((w) => w.id));

  const allocBookId = (): number => {
    let id = Math.max(nextBookId, CUSTOM_BOOK_ID_START);
    while (usedBookIds.has(id)) id += 1;
    usedBookIds.add(id);
    nextBookId = id + 1;
    return id;
  };
  const allocWordId = (): number => {
    let id = Math.max(nextWordId, CUSTOM_WORD_ID_START);
    while (usedWordIds.has(id)) id += 1;
    usedWordIds.add(id);
    nextWordId = id + 1;
    return id;
  };

  const bookByName = new Map<string, (typeof books)[number]>();
  for (const b of books) bookByName.set(b.name, b);

  const wordsByLower = new Map<string, Word[]>();
  for (const w of words) {
    const key = w.word.toLowerCase();
    const list = wordsByLower.get(key);
    if (list) list.push(w);
    else wordsByLower.set(key, [w]);
  }
  const firstByBookLower = new Map<number, Map<string, Word>>();
  const maxOrdByBook = new Map<number, number>();
  for (const w of words) {
    let map = firstByBookLower.get(w.bookId);
    if (!map) {
      map = new Map();
      firstByBookLower.set(w.bookId, map);
    }
    const lower = w.word.toLowerCase();
    if (!map.has(lower)) map.set(lower, w);
    const prevOrd = maxOrdByBook.get(w.bookId) ?? 0;
    if (w.ord > prevOrd) maxOrdByBook.set(w.bookId, w.ord);
  }

  const findWordIds = (key: string): number[] => {
    const list = wordsByLower.get(key.toLowerCase());
    return list ? list.map((w) => w.id) : [];
  };
  const matchingWords = (key: string): Word[] => wordsByLower.get(key.toLowerCase()) ?? [];

  /* ---- books ---- */
  for (const rawBook of arr(payload.books)) {
    if (!isRecord(rawBook)) continue;
    const rawName = str(rawBook.name);
    const name = rawName.trim().length === 0 ? '导入词库' : rawName;
    let book = bookByName.get(name);
    if (!book) {
      const created = {
        id: allocBookId(),
        name: name.trim(),
        builtin: false,
        createdAt: now,
      };
      books.push(created);
      bookByName.set(name, created);
      counts.addedBooks += 1;
      book = created;
    }
    const bookId = book.id;

    for (const rawWord of arr(rawBook.words)) {
      if (!isRecord(rawWord)) continue;
      const wordText = str(rawWord.w).trim();
      if (wordText.length === 0) continue;
      const lower = wordText.toLowerCase();
      let bookMap = firstByBookLower.get(bookId);
      if (!bookMap) {
        bookMap = new Map();
        firstByBookLower.set(bookId, bookMap);
      }
      let word = bookMap.get(lower);
      if (!word) {
        const ord = (maxOrdByBook.get(bookId) ?? 0) + 1;
        maxOrdByBook.set(bookId, ord);
        const row: Word = {
          id: allocWordId(),
          bookId,
          ord,
          word: wordText,
          pos: Pos.normalize(str(rawWord.pos)),
          meaning: str(rawWord.m),
          starred: false,
          blocked: false,
          known: false,
          example: str(rawWord.ex),
          phoneticUs: str(rawWord.us),
          phoneticUk: str(rawWord.uk),
          phrases: str(rawWord.ph),
          note: str(rawWord.note),
          createdAt: now,
        };
        words.push(row);
        bookMap.set(lower, row);
        const list = wordsByLower.get(lower);
        if (list) list.push(row);
        else wordsByLower.set(lower, [row]);
        word = row;
        counts.addedWords += 1;
      }

      // 逐项合并（与 Android 相同的计数语义：star/known 为动作计数，block/note 不计数）
      if (bool(rawWord.star, false)) {
        word.starred = true;
        counts.mergedStars += 1;
      }
      if (bool(rawWord.block, false)) {
        word.blocked = true;
      }
      if (bool(rawWord.known, false)) {
        word.known = true;
        reviews.delete(word.id);
        mistakes.delete(word.id);
        counts.mergedKnown += 1;
      }
      const note = str(rawWord.note).trim();
      if (note.length > 0 && word.note === '') {
        word.note = note;
      }
    }
  }

  /* ---- starred ---- */
  for (const value of arr(payload.starred)) {
    const key = canonicalWord(renames, arrayString(value));
    if (key.length === 0) continue;
    for (const w of matchingWords(key)) w.starred = true;
    counts.mergedStars += 1;
  }

  /* ---- mistakes ---- */
  for (const raw of arr(payload.mistakes)) {
    if (!isRecord(raw)) continue;
    const key = canonicalWord(renames, str(raw.w));
    if (key.length === 0) continue;
    const wrong = int(raw.wrong, 1);
    const mode = str(raw.mode, 'EN_ZH');
    const lastAt = int(raw.lastAt, now);
    for (const id of findWordIds(key)) {
      const current = mistakes.get(id);
      mistakes.set(id, {
        wordId: id,
        mode,
        wrong: Math.max(current?.wrong ?? 0, wrong),
        lastAt: Math.max(current?.lastAt ?? 0, lastAt),
        streak: 0,
      });
      counts.mergedMistakes += 1;
    }
  }

  /* ---- daily ---- */
  for (const raw of arr(payload.daily)) {
    if (!isRecord(raw)) continue;
    const date = str(raw.d);
    if (date.trim().length === 0) continue;
    const answered = int(raw.a, 0);
    const correct = int(raw.c, 0);
    const current = daily.get(date);
    daily.set(date, {
      date,
      answered: Math.max(current?.answered ?? 0, answered),
      correct: Math.max(current?.correct ?? 0, correct),
    });
    counts.mergedDays += 1;
  }

  /* ---- review ---- */
  for (const raw of arr(payload.review)) {
    if (!isRecord(raw)) continue;
    const key = canonicalWord(renames, str(raw.w));
    if (key.length === 0) continue;
    for (const id of findWordIds(key)) {
      if (reviews.has(id)) continue;
      reviews.set(id, {
        wordId: id,
        level: int(raw.level, 0),
        dueAt: int(raw.dueAt, now),
        lastAt: int(raw.lastAt, now),
        lapses: int(raw.lapses, 0),
        ease: 2.5,
      });
      counts.mergedReview += 1;
    }
  }

  /* ---- practice ---- */
  for (const raw of arr(payload.practice)) {
    if (!isRecord(raw)) continue;
    const key = canonicalWord(renames, str(raw.w));
    if (key.length === 0) continue;
    const times = int(raw.times, 0);
    const lastAt = int(raw.lastAt, now);
    for (const id of findWordIds(key)) {
      const current = logs.get(id);
      logs.set(id, {
        wordId: id,
        times: Math.max(current?.times ?? 0, times),
        lastAt: Math.max(current?.lastAt ?? 0, lastAt),
      });
      counts.mergedPractice += 1;
    }
  }

  /* ---- known ---- */
  for (const value of arr(payload.known)) {
    const key = canonicalWord(renames, arrayString(value));
    if (key.length === 0) continue;
    for (const w of matchingWords(key)) {
      w.known = true;
      reviews.delete(w.id);
      mistakes.delete(w.id);
    }
    counts.mergedKnown += 1;
  }

  /* ---- blocked ---- */
  for (const value of arr(payload.blocked)) {
    const key = canonicalWord(renames, arrayString(value));
    if (key.length === 0) continue;
    for (const w of matchingWords(key)) w.blocked = true;
    counts.mergedBlocked += 1;
  }

  /* ---- notes ---- */
  for (const raw of arr(payload.notes)) {
    if (!isRecord(raw)) continue;
    const key = canonicalWord(renames, str(raw.w));
    const noteText = str(raw.note).trim();
    if (key.length === 0 || noteText.length === 0) continue;
    for (const w of matchingWords(key)) {
      if (w.note === '') w.note = noteText;
    }
  }

  tables.mistakes = Array.from(mistakes.values());
  tables.review = Array.from(reviews.values());
  tables.practiceLog = Array.from(logs.values());
  tables.daily = Array.from(daily.values());

  const counters = finalizeCounters(tables.books, tables.words, nextBookId, nextWordId);
  return {
    tables,
    summary: backupImportSummary(counts),
    nextBookId: counters.nextBookId,
    nextWordId: counters.nextWordId,
  };
}

/**
 * 合并导入备份（不覆盖现有数据）：保留现有词库/进度，按文本 `w` 合并。
 * 先解析校验（失败抛出中文错误，不修改表）；实际修改发生在克隆后的表上。
 */
export function importBackupJson(
  tables: DataTables,
  text: string,
  renames: RenameMap,
  opts: BackupApplyOptions = {},
): BackupApplyResult {
  const payload = parseBackupPayload(text);
  const cloned = cloneTables(tables);
  return importInto(cloned, payload, renames, opts);
}

/** 合并导入已解析的 payload（供测试/内部复用）。 */
export function importBackupPayload(
  tables: DataTables,
  payload: BackupPayload,
  renames: RenameMap,
  opts: BackupApplyOptions = {},
): BackupApplyResult {
  if (!isRecord(payload) || payload.format !== BACKUP_FORMAT) {
    throw new Error('不是 WordDrill 的备份文件');
  }
  const cloned = cloneTables(tables);
  return importInto(cloned, payload, renames, opts);
}

/** 构造覆盖恢复前的清空表（保留内置词库/词并重置 flags/note；清空 5 张进度表；保留成就）。 */
function wipedTablesForReplace(tables: DataTables): DataTables {
  const builtinBookIds = new Set<number>();
  for (const b of tables.books) if (b.builtin) builtinBookIds.add(b.id);
  return {
    books: tables.books.filter((b) => b.builtin).map((b) => ({ ...b })),
    words: tables.words
      .filter((w) => builtinBookIds.has(w.bookId))
      .map((w) => ({ ...w, starred: false, blocked: false, known: false, note: '' })),
    mistakes: [],
    practiceLog: [],
    daily: [],
    review: [],
    practiceEvents: [],
    achievements: tables.achievements.map((a) => ({ ...a })),
  };
}

/**
 * 覆盖恢复：先按 Android 语义清空（5 张进度表、内置词 flags/note、自建词库及其词），
 * 再合并导入备份；保留内置词库、内置词条内容与成就表。
 */
export function replaceFromBackupJson(
  tables: DataTables,
  text: string,
  renames: RenameMap,
  opts: BackupApplyOptions = {},
): BackupApplyResult {
  const payload = parseBackupPayload(text);
  const wiped = wipedTablesForReplace(tables);
  return importInto(wiped, payload, renames, opts);
}

/** 覆盖恢复已解析 payload（内部/测试用）。 */
export function replaceFromBackupPayload(
  tables: DataTables,
  payload: BackupPayload,
  renames: RenameMap,
  opts: BackupApplyOptions = {},
): BackupApplyResult {
  if (!isRecord(payload) || payload.format !== BACKUP_FORMAT) {
    throw new Error('不是 WordDrill 的备份文件');
  }
  const wiped = wipedTablesForReplace(tables);
  return importInto(wiped, payload, renames, opts);
}

/* ------------------------------------------------------------------ */
/* 浏览器下载辅助                                                        */
/* ------------------------------------------------------------------ */

/**
 * 触发浏览器下载文本文件。不自动添加 BOM（CSV 由 `buildMistakesCsv` 自带）。
 * 返回是否已触发下载；SSR / 测试环境安全返回 false。
 */
export function downloadText(filename: string, content: string, mime = 'application/json'): boolean {
  try {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return false;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
    const type = mime.includes('charset') ? mime : `${mime};charset=utf-8`;
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }, 1000);
    return true;
  } catch {
    return false;
  }
}