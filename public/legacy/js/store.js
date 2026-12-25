/**
 * 纯状态层：只操作内存里的数据结构，不碰文件、网络、浏览器 API。
 * Node 的单元测试和浏览器里的应用共用这一份代码。
 *
 * 数据结构对应 Android 版的 SQLite 表 books / words / mistakes / practice_log。
 * 索引规则也一致：words.ord 是入库顺序（稳定），对外返回的 index 是
 * 「当前可见索引」——屏蔽词不占号，其余单词从 1 连续编号。
 */

import {
  dayKey, recentDayKeys, upcomingDayKeys, streak,
  DEFAULT_EASE, nextEase, ratingNextLevel, nextDueAtForRating, normalizeRating,
} from './review.js';
import { reachedAchievements, achievementValue, ACHIEVEMENTS, emptyAchievementSnapshot } from './achievements.js';
import { pickConfusablePartners, areConfusable, normalizeWord as normalizeConfusableWord } from './confuse.js';
import { matchesPosFilter, normalizePos, normalizeMeaning } from './pos.js';

/** 错题连续答对几次才移出错题本。 */
export const MISTAKE_CLEAR_STREAK = 2;

/** 复习等级分档：报告页的「掌握度」用这几档。 */
export const MASTERY_TIERS = [
  { key: 'new', label: '新词', hint: '还没开始记' },
  { key: 'learning', label: '学习中', hint: '1 – 2 级' },
  { key: 'familiar', label: '较熟', hint: '3 – 4 级' },
  { key: 'mastered', label: '已掌握', hint: '5 级及以上' },
];

export function emptyDb() {
  return {
    version: 2,
    seedVersion: 0,
    // 内置词表内容版本：老数据（没有这个字段 = 0）在启动时自动迁移一次
    wordlistVersion: 0,
    nextBookId: 1,
    nextWordId: 1,
    books: [],
    words: [],
    mistakes: [],
    practiceLog: [],
    review: [],
    daily: [],
    // 每次答题的流水：题型、对错、用时。只用于最近 30 天的分题型统计。
    answerLog: [],
    // 已解锁的成就：{ key, unlockedAt }，解锁后不重复计入。
    achievements: [],
  };
}

function maxId(list) {
  return list.reduce((max, item) => Math.max(max, item.id || 0), 0);
}

/** 新旧词头对齐用的归一化：大小写、星号、重音撇号、双连字符、空格。 */
function normWordCase(word) {
  return String(word ?? '')
    .replace(/\*/g, '')
    .replace(/[ˈˌ]/g, "'")
    .replace(/--+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normWordKey(word) {
  return normWordCase(word).toLowerCase();
}

/** 词条里的例句：支持拆好的 exampleEn/exampleZh，也兼容 Android 的 ex="英文||中文"。 */
export function exampleFields(entry) {
  if (!entry) return { exampleEn: '', exampleZh: '' };
  if (entry.exampleEn || entry.exampleZh) {
    return {
      exampleEn: String(entry.exampleEn || '').trim(),
      exampleZh: String(entry.exampleZh || '').trim(),
    };
  }
  const raw = String(entry.ex || '').trim();
  if (!raw) return { exampleEn: '', exampleZh: '' };
  const at = raw.indexOf('||');
  return at < 0
    ? { exampleEn: raw, exampleZh: '' }
    : { exampleEn: raw.slice(0, at).trim(), exampleZh: raw.slice(at + 2).trim() };
}

/** 词条里的音标：兼容 Android 的 us / uk 与 Web 的 phoneticUs / phoneticUk。 */
export function phoneticFields(entry) {
  if (!entry) return { phoneticUs: '', phoneticUk: '' };
  return {
    phoneticUs: String(entry.phoneticUs ?? entry.us ?? '').trim(),
    phoneticUk: String(entry.phoneticUk ?? entry.uk ?? '').trim(),
  };
}

/** 词条里的固定搭配：兼容 Android 的 ph 与 Web 的 phrases，格式「英文=中文」。 */
export function phraseField(entry) {
  if (!entry) return '';
  return String(entry.phrases ?? entry.ph ?? '').trim();
}

/** 例句里是否能挖出这个单词（含 abandoned / leaves 这类变形）。 */
export function hasExampleCloze(word) {
  const base = String((word && word.word) || '').trim();
  const sentence = String((word && word.exampleEn) || '').trim();
  if (base.length < 3 || !sentence) return false;
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}[a-z]*\\b`, 'i').test(sentence);
}

/** 兼容旧备份 / 手工改过的数据：补全缺失字段与自增 id。 */
export function normalizeDb(raw) {
  const db = { ...emptyDb(), ...(raw || {}) };
  db.books = Array.isArray(db.books) ? db.books : [];
  db.words = Array.isArray(db.words) ? db.words : [];
  db.mistakes = Array.isArray(db.mistakes) ? db.mistakes : [];
  db.practiceLog = Array.isArray(db.practiceLog) ? db.practiceLog : [];
  db.review = Array.isArray(db.review) ? db.review : [];
  db.daily = Array.isArray(db.daily) ? db.daily : [];
  db.answerLog = Array.isArray(db.answerLog) ? db.answerLog : [];
  db.achievements = Array.isArray(db.achievements) ? db.achievements : [];
  if (!Number.isFinite(raw && raw.nextBookId)) db.nextBookId = maxId(db.books) + 1;
  if (!Number.isFinite(raw && raw.nextWordId)) db.nextWordId = maxId(db.words) + 1;
  if (!Number.isFinite(raw && raw.seedVersion)) db.seedVersion = 0;
  if (!Number.isFinite(raw && raw.wordlistVersion)) db.wordlistVersion = 0;
  return db;
}

export class Store {
  /**
   * @param {{db?: object, onChange?: (part: string) => void}} options
   *   onChange 在数据被修改后调用，参数是变化的部分：
   *   'books' | 'words' | 'mistakes' | 'log' | 'all'
   */
  constructor({ db, onChange } = {}) {
    this.db = db ? normalizeDb(db) : emptyDb();
    this.onChange = onChange || null;
  }

  change(part) {
    if (this.onChange) this.onChange(part);
  }

  // ---------- 初始化 ----------

  /**
   * 播种一本内置词库。只在「还没有同款内置词库」时新建，改动只影响词库本身，
   * 不碰用户已有的练习记录、错题、星标。
   * @param {Array<{w:string,pos?:string,m:string}>} entries
   * @param {{name?:string, seedId?:string}} options seedId 用来判断这本词库是否已存在
   */
  seedBuiltin(entries, { name = '高中 3500 词', seedId = '' } = {}) {
    const now = Date.now();
    const book = {
      id: this.db.nextBookId++,
      name,
      builtin: true,
      seedId: seedId || name,
      createdAt: now,
    };
    this.db.books.push(book);
    entries.forEach((entry, i) => {
      const example = exampleFields(entry);
      const phonetic = phoneticFields(entry);
      this.db.words.push({
        id: this.db.nextWordId++,
        bookId: book.id,
        ord: i + 1,
        word: entry.w,
        pos: entry.pos || '',
        meaning: entry.m,
        exampleEn: example.exampleEn,
        exampleZh: example.exampleZh,
        phoneticUs: phonetic.phoneticUs,
        phoneticUk: phonetic.phoneticUk,
        phrases: phraseField(entry),
        note: '',
        starred: false,
        blocked: false,
        learned: false,
        createdAt: now,
      });
    });
    this.change('all');
    return book;
  }

  /**
   * 下架内置词库：按 seedId 删掉这些内置词库及其单词、练习记录、错题、复习排期。
   * 只动 builtin 词库，用户自己导入的（没有 seedId）一律不碰。
   * @param {string[]} seedIds
   * @returns {string[]} 实际删掉的词库名
   */
  removeBuiltins(seedIds) {
    const targets = new Set(Array.isArray(seedIds) ? seedIds : []);
    if (!targets.size) return [];
    const removedBooks = this.db.books.filter((b) => b.builtin && targets.has(b.seedId));
    if (!removedBooks.length) return [];
    const bookIds = new Set(removedBooks.map((b) => b.id));
    const wordIds = new Set(
      this.db.words.filter((w) => bookIds.has(w.bookId)).map((w) => w.id),
    );
    this.db.books = this.db.books.filter((b) => !bookIds.has(b.id));
    this.db.words = this.db.words.filter((w) => !wordIds.has(w.id));
    this.db.mistakes = this.db.mistakes.filter((m) => !wordIds.has(m.wordId));
    this.db.practiceLog = this.db.practiceLog.filter((p) => !wordIds.has(p.wordId));
    this.db.answerLog = (this.db.answerLog || []).filter((a) => !wordIds.has(a.wordId));
    this.db.review = this.db.review.filter((r) => !wordIds.has(r.wordId));
    this.change('all');
    return removedBooks.map((b) => b.name);
  }

  /**
   * 同步内置词库：补种清单里缺失的，删掉已下架的，顺带合并早期版本留下的重名词库。
   * 已有且仍在清单里的词库完全不动，所以不会重建用户删掉的内容、也不会重复写入。
   * @param {Array<{seedId:string,name:string,entries:Array}>} builtins 当前清单
   * @param {number} version 清单版本，写进 db.seedVersion
   * @param {string[]} retired 已下架的 seedId
   * @returns {{added:string[], removed:string[], merged:string[], version:number}}
   */
  syncBuiltins(builtins, version, retired = []) {
    const removed = this.removeBuiltins(retired);
    const before = new Set(this.db.books.map((b) => b.id));
    const { added } = this.applyBuiltins(builtins, version);
    // applyBuiltins 可能顺手合并掉重复词库，把它们也算进 removed
    const alive = new Set(this.db.books.map((b) => b.id));
    const merged = [...before].filter((id) => !alive.has(id)).length;
    return { added, removed, merged, version: this.db.seedVersion };
  }

  /**
   * 已有某本内置词库？
   * 优先按 seedId 判断；同时对「早期版本种下、没有 seedId 的内置词库」按名字兜底，
   * 否则老数据会被当成"没有"，于是重复种出一模一样的一本（曾出现过两个「高中 3500 词」）。
   * 用户自建的词库 builtin 为 false，不会被算进来。
   */
  hasSeed(seedId, name = '') {
    return this.db.books.some((b) => {
      if (!b.builtin) return false;
      if (b.seedId) return b.seedId === seedId;
      return Boolean(name) && b.name === name;
    });
  }

  /**
   * 按内置词库清单补种：只补当前缺失的词库，已存在的跳过。
   * 用来让老用户在不丢数据的前提下拿到新增的内置词库。
   * @param {Array<{seedId:string,name:string,entries:Array}>} builtins
   * @param {number} version 清单版本，写进 db.seedVersion
   * @returns {{added:string[], version:number}}
   */
  applyBuiltins(builtins, version) {
    const added = [];
    for (const item of builtins) {
      if (!item || !item.seedId || !Array.isArray(item.entries) || !item.entries.length) continue;
      if (this.hasSeed(item.seedId, item.name)) {
        // 已有（可能是早期没有 seedId 的内置词库）：补上 seedId，以后就按 id 认了
        this.adoptSeed(item.seedId, item.name);
        continue;
      }
      this.seedBuiltin(item.entries, { name: item.name, seedId: item.seedId });
      added.push(item.name);
    }
    if (version !== this.db.seedVersion) {
      this.db.seedVersion = version;
      this.change('meta');
    }
    return { added, version: this.db.seedVersion };
  }

  /**
   * 给早期版本种下、没有 seedId 的内置词库补上 seedId。
   * 同名的多本（曾经因为认不出而重复种出）只认最早的一本，其余视为重复删掉，
   * 删的时候只清它自己的单词与记录，最早那本的进度不受影响。
   * @returns {string[]} 被合并掉的重复词库名
   */
  adoptSeed(seedId, name) {
    const matches = this.db.books
      .filter((b) => b.builtin && (b.seedId === seedId || (!b.seedId && b.name === name)))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id);
    if (!matches.length) return [];
    const [keep, ...dupes] = matches;
    if (!keep.seedId) {
      keep.seedId = seedId;
      this.change('books');
    }
    const removed = [];
    for (const dupe of dupes) {
      const ids = new Set(this.db.words.filter((w) => w.bookId === dupe.id).map((w) => w.id));
      this.db.books = this.db.books.filter((b) => b.id !== dupe.id);
      this.db.words = this.db.words.filter((w) => !ids.has(w.id));
      this.db.mistakes = this.db.mistakes.filter((m) => !ids.has(m.wordId));
      this.db.practiceLog = this.db.practiceLog.filter((p) => !ids.has(p.wordId));
      this.db.answerLog = (this.db.answerLog || []).filter((a) => !ids.has(a.wordId));
      this.db.review = this.db.review.filter((r) => !ids.has(r.wordId));
      removed.push(dupe.name);
    }
    if (removed.length) this.change('all');
    return removed;
  }

  /**
   * 收拾重名的内置词库（早期版本重复播种留下的，例如两个「高中 3500 词」）。
   * 每本内置词库只保留最早的一份，其余连同它的单词与记录一起删掉。
   * 不依赖清单版本，所以已经在最新版本上的用户也能被修好。
   * @returns {{merged:number}}
   */
  dedupeBuiltins() {
    // 两本内置词库算重复的条件：seedId 相同，或名字相同（早期版本没有 seedId）
    const isSame = (a, b) => (a.seedId && b.seedId ? a.seedId === b.seedId : a.name === b.name);
    const keptList = [];
    const drop = new Set();
    for (const book of [...this.db.books].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id)) {
      if (!book.builtin) continue;
      const kept = keptList.find((k) => isSame(k, book));
      if (!kept) { keptList.push(book); continue; }
      // 先出现的留下；后来的同名书若带了 seedId 而 kept 没有，就把 seedId 补给 kept
      if (!kept.seedId && book.seedId) {
        kept.seedId = book.seedId;
        this.change('books');
      }
      drop.add(book.id);
    }
    if (!drop.size) return { merged: 0 };
    const ids = new Set(this.db.words.filter((w) => drop.has(w.bookId)).map((w) => w.id));
    this.db.books = this.db.books.filter((b) => !drop.has(b.id));
    this.db.words = this.db.words.filter((w) => !ids.has(w.id));
    this.db.mistakes = this.db.mistakes.filter((m) => !ids.has(m.wordId));
    this.db.practiceLog = this.db.practiceLog.filter((p) => !ids.has(p.wordId));
    this.db.answerLog = (this.db.answerLog || []).filter((a) => !ids.has(a.wordId));
    this.db.review = this.db.review.filter((r) => !ids.has(r.wordId));
    this.change('all');
    return { merged: drop.size };
  }

  /** 整体替换（恢复备份用）。旧备份里练过但没排期的词会一起补齐。 */
  replaceDb(raw) {
    // 不能直接换 this.db 的引用：persist 绑定的是旧对象，换了之后写回的还是旧数据。
    // 原地清空再填入，外部持有的引用才能继续指向最新内容。
    const next = normalizeDb(raw);
    for (const key of Object.keys(this.db)) delete this.db[key];
    Object.assign(this.db, next);
    this.ensureReviewRecords();
    this.change('all');
    return this;
  }

  serialize() {
    return this.db;
  }

  // ---------- 词库 ----------

  visibleWords(bookId) {
    return this.db.words
      .filter((w) => w.bookId === bookId && !w.blocked)
      .sort((a, b) => a.ord - b.ord);
  }

  indexMap(bookId) {
    const map = new Map();
    this.visibleWords(bookId).forEach((w, i) => map.set(w.id, i + 1));
    return map;
  }

  books() {
    return this.db.books
      .map((book) => {
        const visible = this.visibleWords(book.id).length;
        const blocked = this.db.words.filter((w) => w.bookId === book.id && w.blocked).length;
        return { id: book.id, name: book.name, builtin: Boolean(book.builtin), wordCount: visible, blockedCount: blocked };
      })
      .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.id - b.id);
  }

  book(bookId) {
    const book = this.db.books.find((b) => b.id === bookId);
    if (!book) return null;
    const visible = this.visibleWords(bookId).length;
    const blocked = this.blockedCount(bookId);
    return { id: book.id, name: book.name, builtin: Boolean(book.builtin), wordCount: visible, blockedCount: blocked };
  }

  addBook(name) {
    const book = { id: this.db.nextBookId++, name: String(name).trim(), builtin: false, createdAt: Date.now() };
    this.db.books.push(book);
    this.change('books');
    return book;
  }

  deleteBook(bookId) {
    const book = this.db.books.find((b) => b.id === bookId);
    if (!book || book.builtin) return false;
    const ids = new Set(this.db.words.filter((w) => w.bookId === bookId).map((w) => w.id));
    this.db.books = this.db.books.filter((b) => b.id !== bookId);
    this.db.words = this.db.words.filter((w) => w.bookId !== bookId);
    this.db.mistakes = this.db.mistakes.filter((m) => !ids.has(m.wordId));
    this.db.practiceLog = this.db.practiceLog.filter((p) => !ids.has(p.wordId));
    this.db.answerLog = (this.db.answerLog || []).filter((a) => !ids.has(a.wordId));
    this.db.review = this.db.review.filter((r) => !ids.has(r.wordId));
    this.change('all');
    return true;
  }

  blockedCount(bookId) {
    return this.db.words.filter((w) => w.bookId === bookId && w.blocked).length;
  }

  stats(bookId) {
    const visible = this.visibleWords(bookId);
    const practiced = new Set(this.db.practiceLog.map((p) => p.wordId));
    const learned = visible.filter((w) => w.learned).length;
    return {
      wordCount: visible.length,
      blockedCount: this.blockedCount(bookId),
      // 「不再练习此单词」也是已经处理过的词，首页进度条要一起算
      practiced: visible.filter((w) => practiced.has(w.id) || w.learned).length,
      learned,
      // 还能抽出来练的新词：没练过、也没标成已掌握
      fresh: visible.filter((w) => !practiced.has(w.id) && !w.learned).length,
      // 有例句（例句填词只在有例句的词里抽）
      examples: visible.filter((w) => hasExampleCloze(w)).length,
      range: visible.length ? { start: 1, end: visible.length } : null,
    };
  }

  // ---------- 单词 ----------

  withIndex(word, index) {
    return {
      id: word.id,
      bookId: word.bookId,
      ord: word.ord,
      index,
      word: word.word,
      pos: word.pos,
      meaning: word.meaning,
      exampleEn: word.exampleEn || '',
      exampleZh: word.exampleZh || '',
      phoneticUs: word.phoneticUs || '',
      phoneticUk: word.phoneticUk || '',
      phrases: word.phrases || '',
      note: word.note || '',
      starred: Boolean(word.starred),
      blocked: Boolean(word.blocked),
      learned: Boolean(word.learned),
    };
  }

  words(bookId, filter = 'all', query = '') {
    const q = String(query || '').trim().toLowerCase();
    if (filter === 'blocked') {
      return this.db.words
        .filter((w) => w.bookId === bookId && w.blocked)
        .sort((a, b) => a.ord - b.ord)
        .map((w) => this.withIndex(w, null));
    }
    const index = this.indexMap(bookId);
    let list = this.visibleWords(bookId);
    if (filter === 'starred') list = list.filter((w) => w.starred);
    if (filter === 'studied') {
      const ids = this.studiedIds();
      list = list.filter((w) => ids.has(w.id));
    }
    if (q) {
      list = list.filter(
        (w) => w.word.toLowerCase().includes(q) || String(w.meaning).toLowerCase().includes(q),
      );
    }
    return list.map((w) => this.withIndex(w, index.get(w.id)));
  }

  /**
   * 错题本。
   * @param {number|null} bookId
   * @param {{sort?: 'recent'|'wrong'|'alpha', query?: string}} opts
   *   recent 最近答错（默认）· wrong 错得最多 · alpha 按字母
   */
  mistakes(bookId = null, opts = {}) {
    const { sort = 'recent', query = '' } = opts;
    const q = String(query || '').trim().toLowerCase();
    const indexCache = new Map();
    const byId = new Map(this.db.words.map((w) => [w.id, w]));
    const reviewMap = new Map(this.db.review.map((r) => [r.wordId, r]));
    const list = this.db.mistakes
      .map((m) => {
        const word = byId.get(m.wordId);
        if (!word || word.blocked) return null;
        if (bookId != null && word.bookId !== bookId) return null;
        if (!indexCache.has(word.bookId)) indexCache.set(word.bookId, this.indexMap(word.bookId));
        return {
          word: this.withIndex(word, indexCache.get(word.bookId).get(word.id)),
          wrong: m.wrong,
          streak: m.streak || 0,
          lastAt: m.lastAt,
          level: reviewMap.get(word.id) ? (reviewMap.get(word.id).level || 0) : 0,
          dueAt: reviewMap.get(word.id) ? (reviewMap.get(word.id).dueAt || 0) : 0,
          lapses: reviewMap.get(word.id) ? (reviewMap.get(word.id).lapses || 0) : 0,
        };
      })
      .filter(Boolean);

    const filtered = q
      ? list.filter(
        (item) => item.word.word.toLowerCase().includes(q)
            || String(item.word.meaning).toLowerCase().includes(q),
      )
      : list;

    if (sort === 'wrong') {
      return filtered.sort((a, b) => b.wrong - a.wrong || b.lastAt - a.lastAt);
    }
    if (sort === 'alpha') {
      return filtered.sort((a, b) => a.word.word.localeCompare(b.word.word, 'en'));
    }
    if (sort === 'due') {
      return filtered.sort((a, b) => a.dueAt - b.dueAt || b.wrong - a.wrong);
    }
    return filtered.sort((a, b) => b.lastAt - a.lastAt);
  }

  /** 从错题本里手动移出（不计入答对次数）。 */
  removeMistake(wordId) {
    const before = this.db.mistakes.length;
    this.db.mistakes = this.db.mistakes.filter((m) => m.wordId !== wordId);
    if (this.db.mistakes.length === before) return false;
    this.change('mistakes');
    return true;
  }

  allWords() {
    return this.db.words.filter((w) => !w.blocked);
  }

  wordsByIds(ids) {
    const out = [];
    const byId = new Map(this.db.words.map((w) => [w.id, w]));
    const indexCache = new Map();
    for (const id of ids) {
      const word = byId.get(id);
      if (!word || word.blocked) continue;
      if (!indexCache.has(word.bookId)) indexCache.set(word.bookId, this.indexMap(word.bookId));
      out.push(this.withIndex(word, indexCache.get(word.bookId).get(word.id)));
    }
    return out;
  }

  setStar(wordId, starred) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    word.starred = Boolean(starred);
    this.change('words');
    return true;
  }

  /** 个人笔记 / 助记：所有词库（含内置）都能写，最多 300 字。 */
  setNote(wordId, note) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    word.note = String(note == null ? '' : note).trim().slice(0, 300);
    this.change('words');
    return true;
  }

  /** 写入双语例句（词详情里主动生成时用）。 */
  setExample(wordId, en, zh = '') {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    word.exampleEn = String(en == null ? '' : en).trim();
    word.exampleZh = String(zh == null ? '' : zh).trim();
    this.change('words');
    return true;
  }

  /** 按 id 取一个带当前索引的完整词条。 */
  wordById(wordId) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return null;
    return this.withIndex(word, this.indexMap(word.bookId).get(word.id));
  }

  /** 按拼写找一个词（忽略大小写/音标星号），找不到返回 null。 */
  findWordByText(text) {
    const key = normalizeConfusableWord(text);
    if (!key) return null;
    return this.db.words.find((w) => !w.blocked && normalizeConfusableWord(w.word) === key) || null;
  }

  /**
   * 形近易混词：从同一词库（或全部词库）里找拼写最接近、且释义不重叠的词。
   * 词详情页与练习页的「易混词对比」都走这里。
   */
  confusableWords(wordId, limit = 3, sameBook = true) {
    const target = this.db.words.find((w) => w.id === wordId);
    if (!target) return [];
    const pool = this.db.words.filter((w) => !w.blocked
      && (!sameBook || w.bookId === target.bookId)
      && w.id !== target.id);
    return pickConfusablePartners(target, pool, limit).map((w) => this.withIndex(
      w,
      this.indexMap(w.bookId).get(w.id),
    ));
  }

  /** 拼错时找用户输入的、与目标词形近的词（例如 quite ↔ quiet）。 */
  confusableForInput(wordId, input) {
    const target = this.db.words.find((w) => w.id === wordId);
    if (!target) return null;
    const typed = this.findWordByText(input);
    if (!typed || typed.id === target.id || !areConfusable(target, typed)) return null;
    return this.withIndex(typed, this.indexMap(typed.bookId).get(typed.id));
  }

  setBlocked(wordId, blocked) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    word.blocked = Boolean(blocked);
    this.change('words');
    return true;
  }

  /**
   * 修改自建词库里的单词拼写、词性与释义。内置词库不允许改，避免和
   * 重新部署的官方词表冲突；学习记录按 wordId 保存，改拼写不会丢进度。
   * @returns {object} 更新后的词条（带当前索引）
   */
  updateWord(wordId, fields = {}) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) throw new Error('单词不存在');
    const book = this.db.books.find((b) => b.id === word.bookId);
    if (book && book.builtin) throw new Error('内置词库不能修改');

    const nextWord = String(fields.word == null ? word.word : fields.word).trim();
    const nextPos = String(fields.pos == null ? word.pos : fields.pos).trim();
    const nextMeaning = String(fields.meaning == null ? word.meaning : fields.meaning).trim();
    if (!nextWord || !nextMeaning) throw new Error('单词和释义不能为空');
    if (!/\p{L}/u.test(nextWord) || nextWord.includes('|')) throw new Error('单词拼写不合法');

    const key = normWordKey(nextWord);
    const duplicate = this.db.words.find(
      (w) => w.bookId === word.bookId && w.id !== word.id && normWordKey(w.word) === key,
    );
    if (duplicate) throw new Error(`词库里已经有「${duplicate.word}」了`);

    word.word = nextWord;
    word.pos = nextPos;
    word.meaning = nextMeaning;
    this.change('words');
    return this.withIndex(word, this.indexMap(word.bookId).get(word.id));
  }

  /**
   * 标记 / 取消「已掌握」。已掌握的单词不再被抽到，也不进复习计划；
   * 标记时顺手清掉它的复习排期与错题记录（首练时标记本来也没有这两项）。
   */
  setLearned(wordId, learned) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    const next = Boolean(learned);
    if (Boolean(word.learned) === next) return false;
    word.learned = next;
    if (next) {
      this.db.review = this.db.review.filter((r) => r.wordId !== wordId);
      this.db.mistakes = this.db.mistakes.filter((m) => m.wordId !== wordId);
      this.change('review');
      this.change('mistakes');
    }
    this.change('words');
    return true;
  }

  unblockAll(bookId) {
    let changed = 0;
    for (const word of this.db.words) {
      if (word.bookId === bookId && word.blocked) {
        word.blocked = false;
        changed += 1;
      }
    }
    if (changed) this.change('words');
    return changed;
  }

  // ---------- 抽题 ----------

  /**
   * 抽「新练习」的题：只抽从没练过的单词，已练过的留给「复习」。
   * 已掌握（learned）的单词任何时候都不再抽到，任何筛选条件都一样。
   */
  pickWords(bookId, {
    start = 1,
    end = Number.MAX_SAFE_INTEGER,
    count = 20,
    filter = 'all',
    requireExample = false,
    includePracticed = false,
    require = null,
  } = {}) {
    const index = this.indexMap(bookId);
    let list = this.visibleWords(bookId);
    if (requireExample) list = list.filter((w) => hasExampleCloze(w));
    if (typeof require === 'function') list = list.filter(require);
    if (filter === 'starred' || filter === 'mistakes') {
      const allowed = filter === 'mistakes'
        ? new Set(this.db.mistakes.map((m) => m.wordId))
        : null;
      list = list.filter((w) => (filter === 'starred' ? w.starred : allowed.has(w.id)));
    }
    let candidates = list
      .map((w) => this.withIndex(w, index.get(w.id)))
      .filter((w) => w.index >= start && w.index <= end && !w.learned);

    if (filter === 'all' && !includePracticed) {
      const practiced = new Set(this.db.practiceLog.map((p) => p.wordId));
      candidates = candidates.filter((w) => !practiced.has(w.id));
    }
    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    return candidates.slice(0, Math.max(0, count));
  }

  // ---------- 答题记录 ----------

  recordAnswer(wordId, mode, correct, elapsedMs = 0) {
    const now = Date.now();
    const ms = Math.max(0, Math.min(10 * 60 * 1000, Math.trunc(Number(elapsedMs) || 0)));
    const mistake = this.db.mistakes.find((m) => m.wordId === wordId);
    if (correct) {
      // 错题要连续答对 MISTAKE_CLEAR_STREAK 次才移出，答错一次就清零
      if (mistake) {
        mistake.streak = (mistake.streak || 0) + 1;
        mistake.lastAt = now;
        if (mistake.streak >= MISTAKE_CLEAR_STREAK) {
          this.db.mistakes = this.db.mistakes.filter((m) => m.wordId !== wordId);
        }
      }
    } else if (mistake) {
      mistake.wrong += 1;
      mistake.streak = 0;
      mistake.mode = mode;
      mistake.lastAt = now;
    } else {
      this.db.mistakes.push({ wordId, mode, wrong: 1, streak: 0, lastAt: now });
    }
    const log = this.db.practiceLog.find((p) => p.wordId === wordId);
    if (log) {
      log.times += 1;
      log.lastAt = now;
    } else {
      this.db.practiceLog.push({ wordId, times: 1, lastAt: now });
    }

    // 间隔重复：答对升级、答错归零，并像 Android 2.0 一样用 ease 微调间隔。
    // 手动标成已掌握的词不排期，不会因为再练一次又回到学习计划里。
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word || !word.learned) {
      const record = this.db.review.find((r) => r.wordId === wordId);
      const currentLevel = record ? (record.level || 0) : 0;
      const currentEase = record && Number(record.ease) > 0 ? Number(record.ease) : DEFAULT_EASE;
      const lapses = (record ? record.lapses : 0) + (correct ? 0 : 1);
      const rating = normalizeRating(correct ? 'know' : 'forgot');
      const level = ratingNextLevel(currentLevel, rating);
      const ease = nextEase(currentEase, rating);
      const dueAt = nextDueAtForRating(currentLevel, rating, now, currentEase);
      if (record) {
        record.level = level;
        record.dueAt = dueAt;
        record.lastAt = now;
        record.lapses = lapses;
        record.ease = ease;
      } else {
        this.db.review.push({ wordId, level, dueAt, lastAt: now, lapses, ease });
      }
    }

    // 打卡：按本地日期累加当天答题数与正确数
    const key = dayKey(new Date(now));
    const day = this.db.daily.find((d) => d.date === key);
    if (day) {
      day.answered += 1;
      day.correct += correct ? 1 : 0;
    } else {
      this.db.daily.push({ date: key, answered: 1, correct: correct ? 1 : 0 });
    }

    // 每题的流水，只保留最近 10000 条；报告用它算 30 天分题型正确率与用时。
    if (!Array.isArray(this.db.answerLog)) this.db.answerLog = [];
    this.db.answerLog.push({ at: now, wordId, mode, correct: Boolean(correct), ms });
    if (this.db.answerLog.length > 10000) {
      this.db.answerLog = this.db.answerLog.slice(-10000);
    }

    this.change('mistakes');
    this.change('log');
    this.change('review');
    this.change('daily');
    this.change('answers');
  }

  /**
   * 答完题后的三档自评：认识 / 模糊 / 忘了。
   * 与 Android ReviewRepository.rateWord 一致——在本次答题的排期上再按自评调整，
   * 忘了会记入错题，认识会累计连对，模糊则把等级至少留到 1 级。
   */
  rateWord(wordId, rating) {
    const word = this.db.words.find((w) => w.id === wordId);
    if (!word) return false;
    if (word.learned) return false;
    const key = normalizeRating(rating);
    if (!['know', 'fuzzy', 'forgot'].includes(key)) return false;
    const now = Date.now();
    const record = this.db.review.find((r) => r.wordId === wordId);
    const currentLevel = record ? (record.level || 0) : 0;
    const currentEase = record && Number(record.ease) > 0 ? Number(record.ease) : DEFAULT_EASE;
    const level = ratingNextLevel(currentLevel, key);
    const ease = nextEase(currentEase, key);
    const dueAt = nextDueAtForRating(currentLevel, key, now, currentEase);
    const lapses = (record ? (record.lapses || 0) : 0) + (key === 'forgot' ? 1 : 0);
    if (record) {
      record.level = level;
      record.dueAt = dueAt;
      record.lastAt = now;
      record.lapses = lapses;
      record.ease = ease;
    } else {
      this.db.review.push({ wordId, level, dueAt, lastAt: now, lapses, ease });
    }

    const mistake = this.db.mistakes.find((m) => m.wordId === wordId);
    if (key === 'forgot') {
      if (mistake) {
        mistake.wrong += 1;
        mistake.streak = 0;
        mistake.mode = 'self_rating';
        mistake.lastAt = now;
      } else {
        this.db.mistakes.push({ wordId, mode: 'self_rating', wrong: 1, streak: 0, lastAt: now });
      }
      this.change('mistakes');
    } else if (key === 'know' && mistake) {
      mistake.streak = (mistake.streak || 0) + 1;
      mistake.lastAt = now;
      if (mistake.streak >= MISTAKE_CLEAR_STREAK) {
        this.db.mistakes = this.db.mistakes.filter((m) => m.wordId !== wordId);
      }
      this.change('mistakes');
    }
    this.change('review');
    return { ok: true, level, dueAt, ease };
  }

  // ---------- 复习 / 统计 ----------

  /**
   * 练过（见过面）的单词：有练习记录、或已有复习排期的都算。
   * 只认练习记录，不看对错——答对过一次也算练过。
   * 首练时被手动标成「已掌握」的词没练过，但也算「已学过」，会出现在已练词汇页。
   */
  studiedIds() {
    const ids = new Set();
    for (const p of this.db.practiceLog) ids.add(p.wordId);
    for (const r of this.db.review) ids.add(r.wordId);
    for (const w of this.db.words) if (w.learned) ids.add(w.id);
    return ids;
  }

  /**
   * 老数据里可能有「练过但没有复习排期」的词，这里补齐 level 0 / dueAt 0 的记录，
   * 从此所有练过的词都进复习。返回新补的条数。
   */
  ensureReviewRecords() {
    const known = new Set(this.db.review.map((r) => r.wordId));
    // 手动标成已掌握的词不进学习计划
    const learned = new Set(this.db.words.filter((w) => w.learned).map((w) => w.id));
    const lastAt = new Map(this.db.practiceLog.map((p) => [p.wordId, p.lastAt || 0]));
    let created = 0;
    for (const wordId of this.studiedIds()) {
      if (learned.has(wordId) || known.has(wordId)) continue;
      this.db.review.push({
        wordId, level: 0, dueAt: 0, lastAt: lastAt.get(wordId) || 0, lapses: 0, ease: DEFAULT_EASE,
      });
      known.add(wordId);
      created += 1;
    }
    if (created) this.change('review');
    return created;
  }

  /**
   * 所有练过的、没被屏蔽的单词都排进复习列表（不只是错题）。
   * 只读：没有复习排期的词按 level 0 / dueAt 0 现场补上，不写库。
   * @param {'due'|'all'} scope due 只取今天该复习的，all 取全部练过的词
   */
  reviewWords(limit = 200, scope = 'due', now = Date.now()) {
    const byId = new Map(this.db.words.map((w) => [w.id, w]));
    const records = new Map(this.db.review.map((r) => [r.wordId, r]));
    const indexCache = new Map();
    const list = [];
    for (const wordId of this.studiedIds()) {
      const word = byId.get(wordId);
      if (!word || word.blocked || word.learned) continue;
      const record = records.get(wordId);
      const level = record ? (record.level || 0) : 0;
      const dueAt = record ? (record.dueAt || 0) : 0;
      if (scope === 'due' && dueAt > now) continue;
      list.push({ word, level, dueAt });
    }
    list.sort((a, b) => a.dueAt - b.dueAt || a.level - b.level);
    return list.slice(0, Math.max(0, limit)).map(({ word, level, dueAt }) => {
      if (!indexCache.has(word.bookId)) indexCache.set(word.bookId, this.indexMap(word.bookId));
      return {
        ...this.withIndex(word, indexCache.get(word.bookId).get(word.id)),
        level,
        dueAt,
        overdue: dueAt <= now,
      };
    });
  }

  /** 今天该复习的词数（含刚练完还没排上的）。 */
  reviewWordCount(scope = 'due', now = Date.now()) {
    return this.reviewWords(Number.MAX_SAFE_INTEGER, scope, now).length;
  }

  /**
   * 未来 days 天每天要复习多少词（含今天）。
   * 已经过期的统一算到今天，让「今天该复习」的数字对得上。
   */
  upcomingReview(days = 7, now = Date.now()) {
    // 从今天起往后数 days 天，不是往前
    const keys = upcomingDayKeys(days, now);
    const buckets = keys.map((date) => ({ date, count: 0, overdue: false }));
    const firstIndex = new Map(buckets.map((b, i) => [b.date, i]));
    const todayIndex = 0;
    buckets[todayIndex].overdue = true;

    for (const item of this.reviewWords(Number.MAX_SAFE_INTEGER, 'all', now)) {
      const key = dayKey(new Date(item.dueAt || 0));
      const index = firstIndex.get(key);
      // 过期的、以及超出窗口的都并入今天
      buckets[index == null ? todayIndex : index].count += 1;
    }
    return buckets;
  }

  /**
   * 「已学过」：当前词库练过的词，带复习等级与下次复习时间。
   * @param {number} bookId
   * @param {'all'|'unmastered'|'mastered'|'forgetting'} filter
   *   unmastered 还没掌握（等级 < 5）· mastered 已掌握 · forgetting 易忘（答错过或遗忘次数多）
   */
  studiedWords(bookId, filter = 'all', query = '') {
    const q = String(query || '').trim().toLowerCase();
    const records = new Map(this.db.review.map((r) => [r.wordId, r]));
    const mistakeMap = new Map(this.db.mistakes.map((m) => [m.wordId, m]));
    const logMap = new Map(this.db.practiceLog.map((p) => [p.wordId, p]));
    const index = this.indexMap(bookId);
    const byId = new Map(this.db.words.map((w) => [w.id, w]));
    const list = [];
    for (const wordId of this.studiedIds()) {
      const word = byId.get(wordId);
      if (!word || word.blocked || word.bookId !== bookId) continue;
      const learned = Boolean(word.learned);
      const record = records.get(wordId);
      const level = learned ? 5 : (record ? (record.level || 0) : 0);
      const dueAt = learned ? 0 : (record ? (record.dueAt || 0) : 0);
      const mistake = mistakeMap.get(wordId);
      const log = logMap.get(wordId);
      list.push({
        ...this.withIndex(word, index.get(word.id)),
        // 注意：withIndex 的 `word` 字段是拼写，这里不能再叫 word
        level,
        dueAt,
        lapses: record ? (record.lapses || 0) : 0,
        wrong: mistake ? mistake.wrong : 0,
        streak: mistake ? (mistake.streak || 0) : 0,
        times: log ? log.times : (learned ? 0 : 1),
        mastered: learned || level >= 5,
        // 易忘：答错过，或者复习时遗忘过 2 次以上
        forgetting: !learned && (Boolean(mistake) || (record ? (record.lapses || 0) >= 2 : false)),
      });
    }
    let out = list;
    if (filter === 'unmastered') out = out.filter((w) => !w.mastered);
    else if (filter === 'mastered') out = out.filter((w) => w.mastered);
    else if (filter === 'forgetting') out = out.filter((w) => w.forgetting);
    if (q) {
      out = out.filter(
        (w) => w.word.toLowerCase().includes(q) || String(w.meaning).toLowerCase().includes(q),
      );
    }
    // 已练词汇按 A–Z 排列，方便按首字母定位；复习到期信息仍在每行里显示。
    return out.sort(
      (a, b) => String(a.word).localeCompare(String(b.word), 'en', { sensitivity: 'base' }) || a.id - b.id,
    );
  }

  /** 已学过页面的三个筛选项各有多少词。 */
  studiedCounts(bookId) {
    const all = this.studiedWords(bookId, 'all');
    return {
      all: all.length,
      unmastered: all.filter((w) => !w.mastered).length,
      mastered: all.filter((w) => w.mastered).length,
      forgetting: all.filter((w) => w.forgetting).length,
    };
  }

  /** 复习统计：待复习量、练过的总量、今天已经复习过多少。 */
  reviewStats(now = Date.now()) {
    const due = this.reviewWords(Number.MAX_SAFE_INTEGER, 'due', now);
    const all = this.reviewWords(Number.MAX_SAFE_INTEGER, 'all', now);
    const today = dayKey(new Date(now));
    const answered = new Set(
      this.db.practiceLog
        .filter((p) => dayKey(new Date(p.lastAt || 0)) === today)
        .map((p) => p.wordId),
    );
    return {
      due: due.length,
      total: all.length,
      overdue: due.filter((item) => item.level > 0).length,
      fresh: due.filter((item) => item.level === 0).length,
      answeredToday: all.filter((item) => answered.has(item.id)).length,
    };
  }

  /**
   * 今日学习包：到期复习 + 错题巩固 + 未练新词，按配额组合。
   * 与 Android ReviewRepository.dailyPack 顺序一致，三类之间不会重复。
   * @param {number} bookId
   * @param {{new?:number, review?:number, mistake?:number}} quotas
   */
  dailyPack(bookId, quotas = {}, now = Date.now()) {
    const reviewLimit = Math.max(0, Math.trunc(Number(quotas.review) || 0));
    const mistakeLimit = Math.max(0, Math.trunc(Number(quotas.mistake) || 0));
    const newLimit = Math.max(0, Math.trunc(Number(quotas.new) || 0));
    const empty = { due: [], mistakes: [], fresh: [], wordIds: [], total: 0 };
    if (!this.db.books.some((b) => b.id === bookId)) return empty;

    const dueWords = reviewLimit > 0
      ? this.reviewWords(Number.MAX_SAFE_INTEGER, 'due', now)
        .filter((w) => w.bookId === bookId && !w.learned)
        .slice(0, reviewLimit)
      : [];
    const picked = new Set(dueWords.map((w) => w.id));

    const mistakeItems = mistakeLimit > 0
      ? this.mistakes(bookId, { sort: 'wrong' })
        .filter((item) => !item.word.learned && !picked.has(item.word.id))
        .slice(0, mistakeLimit)
      : [];
    const mistakes = mistakeItems.map((item) => item.word.id);
    mistakes.forEach((id) => picked.add(id));

    const practiced = new Set(this.db.practiceLog.map((p) => p.wordId));
    const fresh = newLimit > 0
      ? this.visibleWords(bookId)
        .filter((w) => !w.learned && !practiced.has(w.id) && !picked.has(w.id))
        .sort((a, b) => a.ord - b.ord)
        .slice(0, newLimit)
        .map((w) => w.id)
      : [];

    return {
      due: dueWords.map((w) => w.id),
      mistakes,
      fresh,
      wordIds: [...dueWords.map((w) => w.id), ...mistakes, ...fresh],
      total: dueWords.length + mistakes.length + fresh.length,
    };
  }

  /**
   * 快速筛选组卷：按来源范围、是否排除已掌握、词性、是否乱序给出单词 id。
   * 与 Android CustomQuizFilter / filterQuizWordIds 一致。
   * @param {number} bookId
   * @param {{source?:string, excludeKnown?:boolean, posFilter?:string, shuffleOrder?:boolean}} filter
   */
  filterQuizIds(bookId, filter = {}, now = Date.now()) {
    const sources = new Set(['unlearned', 'starred', 'mistakes_all', 'mistakes_7d', 'difficult', 'with_note', 'all']);
    const source = sources.has(filter.source) ? filter.source : 'unlearned';
    const excludeKnown = filter.excludeKnown !== false;
    const posFilter = String(filter.posFilter || '').trim();
    const shuffleOrder = filter.shuffleOrder !== false;

    const practiced = new Set(this.db.practiceLog.map((p) => p.wordId));
    const mistakeMap = new Map(this.db.mistakes.map((m) => [m.wordId, m]));
    const reviewMap = new Map(this.db.review.map((r) => [r.wordId, r]));
    const cutoff = now - 7 * 24 * 60 * 60 * 1000;
    const recentWrong = new Set(
      (this.db.answerLog || [])
        .filter((a) => a && !a.correct && (a.at || 0) >= cutoff)
        .map((a) => a.wordId),
    );

    let list = this.visibleWords(bookId);
    if (excludeKnown) list = list.filter((w) => !w.learned);
    list = list.filter((w) => {
      if (source === 'unlearned') return !practiced.has(w.id);
      if (source === 'starred') return Boolean(w.starred);
      if (source === 'mistakes_all') return mistakeMap.has(w.id);
      if (source === 'mistakes_7d') {
        const mistake = mistakeMap.get(w.id);
        return (mistake && (mistake.lastAt || 0) >= cutoff) || recentWrong.has(w.id);
      }
      if (source === 'difficult') {
        const mistake = mistakeMap.get(w.id);
        const review = reviewMap.get(w.id);
        return (mistake ? (mistake.wrong || 0) : 0) >= 2
          || (review ? (review.lapses || 0) : 0) >= 1
          || (review && Number(review.ease) > 0 && Number(review.ease) < 2.2);
      }
      if (source === 'with_note') return String(w.note || '').trim().length > 0;
      return true;
    });
    if (posFilter) list = list.filter((w) => matchesPosFilter(w.pos, posFilter));

    const ids = list.sort((a, b) => a.ord - b.ord).map((w) => w.id);
    if (!shuffleOrder) return ids;
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  }

  /**
   * 掌握度：按复习等级分四档——新词 0 / 学习中 1–2 / 较熟 3–4 / 已掌握 5+。
   * @param {object|null} opts `{ bookId }` 只看一本；`{ studiedOnly: true }` 只看练过的词
   */
  masteryStats(bookId = null) {
    const opts = typeof bookId === 'object' && bookId !== null ? bookId : { bookId };
    const scopeBook = opts.bookId == null ? null : opts.bookId;
    const studided = opts.studiedOnly ? this.studiedIds() : null;
    const words = this.db.words.filter(
      (w) => !w.blocked
        && (scopeBook == null || w.bookId === scopeBook)
        && (!studided || studided.has(w.id)),
    );
    const levels = new Map(this.db.review.map((r) => [r.wordId, r.level || 0]));
    const counts = { new: 0, learning: 0, familiar: 0, mastered: 0 };
    for (const word of words) {
      // 手动标成已掌握的词，报告里也按「已掌握」算
      const level = word.learned ? 5 : (levels.get(word.id) || 0);
      if (level >= 5) counts.mastered += 1;
      else if (level >= 3) counts.familiar += 1;
      else if (level >= 1) counts.learning += 1;
      else counts.new += 1;
    }
    const total = words.length;
    return {
      total,
      ...counts,
      // 兼容旧调用方
      fresh: counts.new,
      masteredPercent: total ? Math.round((counts.mastered * 100) / total) : 0,
      tiers: MASTERY_TIERS.map((tier) => ({
        ...tier,
        count: counts[tier.key],
        percent: total ? Math.round((counts[tier.key] * 100) / total) : 0,
      })),
    };
  }

  /** 错得最多的词，用于报告页的「最该复习的词」。 */
  topWrongWords(bookId = null, limit = 8) {
    return this.mistakes(bookId)
      .sort((a, b) => b.wrong - a.wrong || b.lastAt - a.lastAt)
      .slice(0, Math.max(0, limit));
  }

  /** 近 days 天每天的答题量与正确数。 */
  dailyStats(days, now = Date.now()) {
    const keys = recentDayKeys(days, now);
    const map = new Map(this.db.daily.map((d) => [d.date, d]));
    return keys.map((key) => {
      const value = map.get(key);
      return { date: key, answered: value ? value.answered : 0, correct: value ? value.correct : 0 };
    });
  }

  /**
   * 最近 days 天分题型统计：题量、正确率、平均用时（毫秒）。
   * 数据来自 answerLog（新版本才开始记）；老数据没有流水时返回空数组。
   */
  modeStats(days = 30, now = Date.now()) {
    const keys = recentDayKeys(days, now);
    const allowed = new Set(keys);
    const buckets = new Map();
    for (const item of this.db.answerLog) {
      if (!item || !item.mode) continue;
      if (!allowed.has(dayKey(new Date(item.at || 0)))) continue;
      const bucket = buckets.get(item.mode) || { mode: item.mode, total: 0, correct: 0, ms: 0, timed: 0 };
      bucket.total += 1;
      if (item.correct) bucket.correct += 1;
      if (item.ms > 0) { bucket.ms += item.ms; bucket.timed += 1; }
      buckets.set(item.mode, bucket);
    }
    return [...buckets.values()]
      .map((b) => ({
        ...b,
        accuracy: b.total ? Math.round((b.correct * 100) / b.total) : 0,
        avgMs: b.timed ? Math.round(b.ms / b.timed) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }

  /**
   * 一年打卡热力图：每天一格，5 档强度。
   * 0 没练；1–9 / 10–19 / 20–29 / 30+ 题分别为 1–4 档。
   */
  dailyHeatmap(days = 365, now = Date.now()) {
    const map = new Map(this.db.daily.map((d) => [d.date, d.answered || 0]));
    return recentDayKeys(days, now).map((date) => {
      const answered = map.get(date) || 0;
      const level = answered <= 0 ? 0 : (answered < 10 ? 1 : (answered < 20 ? 2 : (answered < 30 ? 3 : 4)));
      return { date, answered, level };
    });
  }

  /** 学习报告需要的汇总。 */
  studySummary(days = 7, goal = 30, now = Date.now()) {
    const stats = this.dailyStats(days, now);
    const studied = new Set(this.db.daily.filter((d) => d.answered > 0).map((d) => d.date));
    const totalAnswered = this.db.daily.reduce((sum, d) => sum + (d.answered || 0), 0);
    const totalCorrect = this.db.daily.reduce((sum, d) => sum + (d.correct || 0), 0);
    return {
      todayAnswered: stats.length ? stats[stats.length - 1].answered : 0,
      dailyGoal: goal,
      streak: streak(dayKey(new Date(now)), studied),
      totalAnswered,
      totalCorrect,
      dueReview: this.reviewWordCount('due', now),
      reviewTotal: this.reviewWordCount('all', now),
      days: stats,
    };
  }

  /**
   * 成就进度快照（与 Android StatsRepository.achievementSnapshot 一致）：
   * 练过的词 = practice_log 行数；掌握词 = 复习等级 >= 5；3 秒内答对 = answerLog。
   */
  achievementSnapshot(now = Date.now()) {
    const practicedWords = this.db.practiceLog.length;
    const masteredWords = this.db.review.filter((r) => (r.level || 0) >= 5).length;
    const fastCorrect = (this.db.answerLog || [])
      .filter((a) => a && a.correct && Number(a.ms) > 0 && Number(a.ms) <= 3000).length;
    const studiedDates = new Set(
      this.db.daily.filter((d) => (d.answered || 0) > 0).map((d) => d.date),
    );
    return {
      ...emptyAchievementSnapshot(),
      practicedWords,
      masteredWords,
      fastCorrect,
      streak: streak(dayKey(new Date(now)), studiedDates),
    };
  }

  /** 判定并记录新解锁的成就，只返回本次新解锁的定义。 */
  checkAchievements(now = Date.now()) {
    if (!Array.isArray(this.db.achievements)) this.db.achievements = [];
    const known = new Set(this.db.achievements.map((a) => a.key));
    const fresh = reachedAchievements(this.achievementSnapshot(now)).filter((def) => !known.has(def.key));
    if (!fresh.length) return [];
    for (const def of fresh) this.db.achievements.push({ key: def.key, unlockedAt: now });
    this.change('achievements');
    return fresh;
  }

  /** 全部成就定义 + 解锁时间；未解锁的 unlockedAt 为 0。 */
  achievementState(now = Date.now()) {
    this.checkAchievements(now);
    const unlocked = new Map((this.db.achievements || []).map((a) => [a.key, a.unlockedAt || 0]));
    const snapshot = this.achievementSnapshot(now);
    return {
      snapshot,
      items: ACHIEVEMENTS.map((def) => ({
        ...def,
        unlockedAt: unlocked.get(def.key) || 0,
        value: achievementValue(def.metric, snapshot),
        progress: def.target > 0 ? Math.min(1, achievementValue(def.metric, snapshot) / def.target) : 1,
      })),
    };
  }

  clearMistakes(bookId = null) {
    if (bookId == null) {
      this.db.mistakes = [];
    } else {
      const ids = new Set(this.db.words.filter((w) => w.bookId === bookId).map((w) => w.id));
      this.db.mistakes = this.db.mistakes.filter((m) => !ids.has(m.wordId));
    }
    this.change('mistakes');
  }

  clearPracticeLog() {
    this.db.practiceLog = [];
    this.db.answerLog = [];
    this.change('log');
    this.change('answers');
  }

  // ---------- 重建内置词库 ----------

  /**
   * 把一个旧词条的学习记录并到新词条里（v] → sort、ad. → either）。
   * 星标/屏蔽/已掌握取并集；练习记录累加；错题取最多；复习排期留更靠后的那条。
   */
  mergeWordProgress(fromId, toId) {
    if (fromId === toId) return false;
    const from = this.db.words.find((w) => w.id === fromId);
    const to = this.db.words.find((w) => w.id === toId);
    if (!from || !to) return false;

    to.starred = Boolean(to.starred || from.starred);
    to.blocked = Boolean(to.blocked || from.blocked);
    to.learned = Boolean(to.learned || from.learned);

    const fromLog = this.db.practiceLog.find((p) => p.wordId === fromId);
    if (fromLog) {
      const toLog = this.db.practiceLog.find((p) => p.wordId === toId);
      if (toLog) {
        toLog.times = (toLog.times || 0) + (fromLog.times || 0);
        toLog.lastAt = Math.max(toLog.lastAt || 0, fromLog.lastAt || 0);
        this.db.practiceLog = this.db.practiceLog.filter((p) => p !== fromLog);
      } else {
        fromLog.wordId = toId;
      }
    }

    const fromMistake = this.db.mistakes.find((m) => m.wordId === fromId);
    if (fromMistake) {
      const toMistake = this.db.mistakes.find((m) => m.wordId === toId);
      if (toMistake) {
        toMistake.wrong = (toMistake.wrong || 0) + (fromMistake.wrong || 0);
        toMistake.streak = Math.max(toMistake.streak || 0, fromMistake.streak || 0);
        toMistake.lastAt = Math.max(toMistake.lastAt || 0, fromMistake.lastAt || 0);
        toMistake.mode = toMistake.mode || fromMistake.mode;
        this.db.mistakes = this.db.mistakes.filter((m) => m !== fromMistake);
      } else {
        fromMistake.wordId = toId;
      }
    }

    const fromReview = this.db.review.find((r) => r.wordId === fromId);
    if (fromReview) {
      const toReview = this.db.review.find((r) => r.wordId === toId);
      if (toReview) {
        const better = (fromReview.level || 0) > (toReview.level || 0)
          || ((fromReview.level || 0) === (toReview.level || 0)
            && (fromReview.dueAt || 0) < (toReview.dueAt || 0));
        if (better) {
          toReview.level = fromReview.level || 0;
          toReview.dueAt = fromReview.dueAt || 0;
          toReview.lastAt = Math.max(toReview.lastAt || 0, fromReview.lastAt || 0);
          toReview.lapses = Math.max(toReview.lapses || 0, fromReview.lapses || 0);
        }
        this.db.review = this.db.review.filter((r) => r !== fromReview);
      } else {
        fromReview.wordId = toId;
      }
    }
    return true;
  }

  /**
   * 用最新的内置词表重建内置词库（设置页「重新部署默认词库」）。
   *
   * - 按词头对齐新旧词条，保留 id，所以星标/错题/练习记录/复习排期都跟着走；
   * - renames 把旧坏词头映射到新词（v] → sort），进度直接并过去；
   * - 新词表里没有的旧词连记录一起删；导入的自建词库完全不动。
   *
   * @param {Array<{seedId:string,name:string,entries:Array<{w:string,pos?:string,m:string}>}>} builtins
   * @param {Record<string,string>} renames
   */
  redeployBuiltinBooks(builtins, renames = {}, wordlistVersion = 0) {
    const specs = (Array.isArray(builtins) ? builtins : [])
      .filter((b) => b && b.seedId && Array.isArray(b.entries) && b.entries.length);
    if (!specs.length) return { books: [], added: 0, removed: 0, merged: 0, renamed: 0 };

    const now = Date.now();
    const renameByOld = new Map();
    for (const [from, to] of Object.entries(renames || {})) {
      renameByOld.set(normWordKey(from), String(to));
    }

    // 先确定要重建的书（缺了就建），不在清单里的内置书保持原样
    const plan = specs.map((spec) => {
      let book = this.db.books.find(
        (b) => b.builtin && (b.seedId === spec.seedId || (!b.seedId && b.name === spec.name)),
      );
      if (!book) {
        book = {
          id: this.db.nextBookId++,
          name: spec.name,
          builtin: true,
          seedId: spec.seedId,
          createdAt: now,
        };
        this.db.books.push(book);
      } else if (!book.seedId) {
        book.seedId = spec.seedId;
      }
      return { spec, book };
    });

    const targetBookIds = new Set(plan.map((item) => item.book.id));
    const untouched = this.db.words.filter((w) => !targetBookIds.has(w.bookId));
    const rebuilt = [];
    const removeIds = new Set();
    const stats = { books: [], added: 0, removed: 0, merged: 0, renamed: 0 };

    for (const { spec, book } of plan) {
      const existing = this.db.words.filter((w) => w.bookId === book.id);
      const before = existing.length;
      const existingIds = new Set(existing.map((w) => w.id));

      const byExact = new Map();
      const byNorm = new Map();
      for (const word of existing) {
        if (!byExact.has(word.word)) byExact.set(word.word, []);
        byExact.get(word.word).push(word);
        // 保留大小写：May（月份）和 may（情态动词）是两条不同的词
        const key = normWordCase(word.word);
        if (!byNorm.has(key)) byNorm.set(key, []);
        byNorm.get(key).push(word);
      }

      const used = new Set();
      const pending = new Map();
      for (const word of existing) {
        const targetWord = renameByOld.get(normWordKey(word.word));
        if (!targetWord) continue;
        const key = normWordKey(targetWord);
        if (!pending.has(key)) pending.set(key, []);
        pending.get(key).push(word);
      }

      const next = [];
      let added = 0;
      let renamed = 0;
      let merged = 0;

      const take = (wordText) => {
        const exact = byExact.get(wordText) || [];
        const hit = exact.find((w) => !used.has(w.id));
        if (hit) {
          used.add(hit.id);
          return hit;
        }
        const norm = byNorm.get(normWordCase(wordText)) || [];
        const normHit = norm.find((w) => !used.has(w.id));
        if (normHit) {
          used.add(normHit.id);
          return normHit;
        }
        return null;
      };

      spec.entries.forEach((entry, index) => {
        const wordText = String(entry.w || '').trim();
        if (!wordText) return;
        const example = exampleFields(entry);
        const phonetic = phoneticFields(entry);
        const phrases = phraseField(entry);
        const key = normWordKey(wordText);
        let target = take(wordText);
        const pendingList = pending.get(key) || [];

        if (!target) {
          // 没有同名词条，但旧坏词头可以改名复用（v] → sort），id 和进度都保留
          const old = pendingList.find((w) => !used.has(w.id));
          if (old) {
            used.add(old.id);
            old.word = wordText;
            target = old;
            renamed += 1;
            for (const other of pendingList) {
              if (other === old || used.has(other.id)) continue;
              this.mergeWordProgress(other.id, old.id);
              used.add(other.id);
              removeIds.add(other.id);
              merged += 1;
            }
          }
        } else {
          // 同名词条已经存在，把旧坏词头的进度并进来（ad. → either）
          for (const other of pendingList) {
            if (used.has(other.id) || other.id === target.id) continue;
            this.mergeWordProgress(other.id, target.id);
            used.add(other.id);
            removeIds.add(other.id);
            merged += 1;
          }
        }

        if (!target) {
          target = {
            id: this.db.nextWordId++,
            bookId: book.id,
            ord: index + 1,
            word: wordText,
            pos: String(entry.pos || ''),
            meaning: String(entry.m || ''),
            exampleEn: example.exampleEn,
            exampleZh: example.exampleZh,
            phoneticUs: phonetic.phoneticUs,
            phoneticUk: phonetic.phoneticUk,
            phrases,
            note: '',
            starred: false,
            blocked: false,
            learned: false,
            createdAt: now,
          };
          added += 1;
        } else if (target.word !== wordText) {
          target.word = wordText;
          if (existingIds.has(target.id)) renamed += 1;
        }

        target.ord = index + 1;
        target.pos = String(entry.pos || '');
        target.meaning = String(entry.m || '');
        target.exampleEn = example.exampleEn;
        target.exampleZh = example.exampleZh;
        target.phoneticUs = phonetic.phoneticUs;
        target.phoneticUk = phonetic.phoneticUk;
        target.phrases = phrases;
        target.note = String(target.note || '');
        target.starred = Boolean(target.starred);
        target.blocked = Boolean(target.blocked);
        target.learned = Boolean(target.learned);
        next.push(target);
      });

      const kept = next.filter((w) => existingIds.has(w.id)).length;
      const removed = Math.max(0, before - kept - merged);
      for (const word of existing) {
        if (!used.has(word.id)) removeIds.add(word.id);
      }
      stats.books.push({ name: book.name, before, after: next.length, added, removed, merged, renamed });
      stats.added += added;
      stats.removed += removed;
      stats.merged += merged;
      stats.renamed += renamed;
      rebuilt.push(...next);
    }

    this.db.words = [...untouched, ...rebuilt];
    if (removeIds.size) {
      this.db.practiceLog = this.db.practiceLog.filter((p) => !removeIds.has(p.wordId));
      this.db.answerLog = (this.db.answerLog || []).filter((a) => !removeIds.has(a.wordId));
      this.db.mistakes = this.db.mistakes.filter((m) => !removeIds.has(m.wordId));
      this.db.review = this.db.review.filter((r) => !removeIds.has(r.wordId));
    }
    if (wordlistVersion) this.db.wordlistVersion = wordlistVersion;
    this.change('all');
    return stats;
  }

  // ---------- 导入 ----------

  importEntries(bookId, newBookName, entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { bookId: bookId || -1, added: 0, skipped: 0 };
    }
    let targetId = bookId;
    if (!targetId) {
      const book = this.addBook(newBookName || '自组词汇库');
      targetId = book.id;
    }
    const existing = new Set(
      this.db.words.filter((w) => w.bookId === targetId).map((w) => w.word.toLowerCase()),
    );
    let ord = this.db.words
      .filter((w) => w.bookId === targetId)
      .reduce((max, w) => Math.max(max, w.ord), 0);
    // 与 Android 导入一致：用户没填音标/搭配/例句时，按拼写从词库已有词条里补。
    const enrichment = new Map();
    for (const w of this.db.words) {
      const key = String(w.word || '').toLowerCase();
      if (!key || enrichment.has(key)) continue;
      if (!w.phoneticUs && !w.phoneticUk && !w.exampleEn && !w.phrases) continue;
      enrichment.set(key, {
        phoneticUs: w.phoneticUs || '',
        phoneticUk: w.phoneticUk || '',
        exampleEn: w.exampleEn || '',
        exampleZh: w.exampleZh || '',
        phrases: w.phrases || '',
      });
    }
    const now = Date.now();
    let added = 0;
    let skipped = 0;
    for (const entry of entries) {
      const word = String(entry.word || '').trim();
      const meaning = normalizeMeaning(String(entry.meaning || '').trim());
      const example = exampleFields(entry);
      const phonetic = phoneticFields(entry);
      const phrases = phraseField(entry);
      if (!word || !meaning) {
        skipped += 1;
        continue;
      }
      const key = word.toLowerCase();
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      existing.add(key);
      const extra = enrichment.get(key) || {};
      ord += 1;
      this.db.words.push({
        id: this.db.nextWordId++,
        bookId: targetId,
        ord,
        word,
        pos: normalizePos(String(entry.pos || '').trim()),
        meaning,
        exampleEn: example.exampleEn || extra.exampleEn || '',
        exampleZh: example.exampleZh || extra.exampleZh || '',
        phoneticUs: phonetic.phoneticUs || extra.phoneticUs || '',
        phoneticUk: phonetic.phoneticUk || extra.phoneticUk || '',
        phrases: phrases || extra.phrases || '',
        note: '',
        starred: false,
        blocked: false,
        learned: false,
        createdAt: now,
      });
      added += 1;
    }
    this.change(added ? 'all' : 'books');
    return { bookId: targetId, added, skipped };
  }
}
