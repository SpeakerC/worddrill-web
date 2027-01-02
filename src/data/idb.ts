/**
 * 轻量 IndexedDB 封装（数据库名 `worddrill_web`）。
 *
 * 设计目标（对齐 Android `WordDb` 的 8 张表 + `meta`）：
 * - store 名称保持 Android 表名：books / words / mistakes / practice_log / daily /
 *   review / practice_event / achievements，另有 meta；
 * - 业务层在内存持有全量表的镜像（`DataTables`），本模块负责：启动时全量读取、
 *   按变更集原子写入、批量 seed、替换恢复；
 * - 若运行环境没有 IndexedDB（SSR、隐私模式、Node 测试）或打开失败，自动降级为
 *   内存实现（同一 API），由 store 提示用户；测试可通过 `__setMemoryMode(true)`
 *   强制内存模式，或用 fake-indexeddb 验证真实 IDB 路径。
 */

import type {
  AchievementRow,
  BookRow,
  DailyRow,
  MetaRow,
  MistakeRow,
  NextAttempt,
  NextFavoriteRow,
  NextProgress,
  PhraseProgressRow,
  PracticeEventRow,
  PracticeLogRow,
  ReviewRow,
  Word,
} from '../domain';
import { emptyDataTables, type DataTables, type StorageBackend } from './types';

export const DB_NAME = 'worddrill_web';
export const DB_VERSION = 2;

export const STORE_NAMES = [
  'books',
  'words',
  'mistakes',
  'practice_log',
  'daily',
  'review',
  'practice_event',
  'achievements',
  'meta',
  'phrase_progress',
  'next_progress',
  'next_favorites',
  'next_attempts',
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

const STORE_KEY_PATH: Record<StoreName, string> = {
  books: 'id',
  words: 'id',
  mistakes: 'wordId',
  practice_log: 'wordId',
  daily: 'date',
  review: 'wordId',
  practice_event: 'id',
  achievements: 'key',
  meta: 'key',
  phrase_progress: 'phraseKey',
  next_progress: 'senseId',
  next_favorites: 'wordId',
  next_attempts: 'id',
};

/** 内存表键（camelCase）→ IndexedDB store 名（snake_case）。 */
export type TableKey =
  | 'books'
  | 'words'
  | 'mistakes'
  | 'practiceLog'
  | 'daily'
  | 'review'
  | 'practiceEvents'
  | 'achievements'
  | 'meta'
  | 'phraseProgress'
  | 'nextProgress'
  | 'nextFavorites'
  | 'nextAttempts';

export const TABLE_TO_STORE: Record<TableKey, StoreName> = {
  books: 'books',
  words: 'words',
  mistakes: 'mistakes',
  practiceLog: 'practice_log',
  daily: 'daily',
  review: 'review',
  practiceEvents: 'practice_event',
  achievements: 'achievements',
  meta: 'meta',
  phraseProgress: 'phrase_progress',
  nextProgress: 'next_progress',
  nextFavorites: 'next_favorites',
  nextAttempts: 'next_attempts',
};

export const TABLE_KEYS: TableKey[] = [
  'books',
  'words',
  'mistakes',
  'practiceLog',
  'daily',
  'review',
  'practiceEvents',
  'achievements',
  'meta',
  'phraseProgress',
  'nextProgress',
  'nextFavorites',
  'nextAttempts',
];

/** 单表变更集：先删除后写入（同一 key 写入优先）。 */
export interface TableBucket<T, K = number | string> {
  puts?: T[];
  deletes?: K[];
}

/** 一次原子写入涉及的所有表。 */
export interface TableOps {
  books?: TableBucket<BookRow, number>;
  words?: TableBucket<Word, number>;
  mistakes?: TableBucket<MistakeRow, number>;
  practiceLog?: TableBucket<PracticeLogRow, number>;
  daily?: TableBucket<DailyRow, string>;
  review?: TableBucket<ReviewRow, number>;
  practiceEvents?: TableBucket<PracticeEventRow, number>;
  achievements?: TableBucket<AchievementRow, string>;
  meta?: TableBucket<MetaRow, string>;
  phraseProgress?: TableBucket<PhraseProgressRow, string>;
  nextProgress?: TableBucket<NextProgress, string>;
  nextFavorites?: TableBucket<NextFavoriteRow, string>;
  nextAttempts?: TableBucket<NextAttempt, string>;
}

/** 存储适配器接口（IndexedDB 或内存；测试可替换）。 */
export interface DataStorage {
  readonly backend: StorageBackend;
  open(): Promise<void>;
  loadTables(): Promise<DataTables>;
  loadStoreRows<T>(storeName: StoreName): Promise<T[]>;
  clearStore(storeName: StoreName): Promise<void>;
  writeOps(ops: TableOps): Promise<void>;
  getMeta(key: string): Promise<unknown>;
  putMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
  close(): void;
}

/* ------------------------------------------------------------------ */
/* 内存实现                                                             */
/* ------------------------------------------------------------------ */

type MemoryStore = Map<string | number, unknown>;
const memory = new Map<StoreName, MemoryStore>();

function resetMemory(): void {
  memory.clear();
  for (const store of STORE_NAMES) memory.set(store, new Map());
}
resetMemory();

function cloneRow<T extends object>(row: T): T {
  return { ...row };
}

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  try {
    if (typeof structuredClone === 'function') return structuredClone(value);
  } catch {
    /* fall through to JSON */
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function memoryStoreFor(key: TableKey): MemoryStore {
  const store = memory.get(TABLE_TO_STORE[key]);
  if (!store) {
    const created: MemoryStore = new Map();
    memory.set(TABLE_TO_STORE[key], created);
    return created;
  }
  return store;
}

function memoryWriteOps(ops: TableOps): void {
  for (const key of TABLE_KEYS) {
    const bucket = ops[key] as TableBucket<unknown, unknown> | undefined;
    if (!bucket) continue;
    const store = memoryStoreFor(key);
    const keyPath = STORE_KEY_PATH[TABLE_TO_STORE[key]];
    for (const del of bucket.deletes ?? []) store.delete(del as string | number);
    for (const row of bucket.puts ?? []) {
      const value = cloneRow(row as Record<string, unknown>);
      const rowKey = value[keyPath] as string | number;
      store.set(rowKey, cloneValue(value));
    }
  }
}

function memoryLoadTables(): DataTables {
  const tables = emptyDataTables();
  const read = <T>(key: TableKey): T[] =>
    Array.from(memoryStoreFor(key).values()).map((row) => cloneRow(row as T & object));
  tables.books = read<BookRow>('books');
  tables.words = read<Word>('words');
  tables.mistakes = read<MistakeRow>('mistakes');
  tables.practiceLog = read<PracticeLogRow>('practiceLog');
  tables.daily = read<DailyRow>('daily');
  tables.review = read<ReviewRow>('review');
  tables.practiceEvents = read<PracticeEventRow>('practiceEvents');
  tables.achievements = read<AchievementRow>('achievements');
  return tables;
}

/* ------------------------------------------------------------------ */
/* IndexedDB 实现                                                       */
/* ------------------------------------------------------------------ */

let db: IDBDatabase | null = null;
let dbOpenPromise: Promise<IDBDatabase> | null = null;
let openPromise: Promise<void> | null = null;
let forceMemory = false;
let autoFallback = false;
let backend: StorageBackend = 'indexeddb';

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function toDbError(error: unknown): Error {
  if (error instanceof Error) {
    const message = error.message || '未知错误';
    return message.startsWith('IndexedDB') ? error : new Error(`IndexedDB 操作失败：${message}`);
  }
  return new Error(`IndexedDB 操作失败：${String(error)}`);
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(toDbError(error));
      return;
    }
    request.onupgradeneeded = () => {
      try {
        const database = request.result;
        for (const store of STORE_NAMES) {
          if (!database.objectStoreNames.contains(store)) {
            database.createObjectStore(store, { keyPath: STORE_KEY_PATH[store] });
          }
        }
      } catch (error) {
        reject(toDbError(error));
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toDbError(request.error ?? new Error('无法打开数据库')));
    request.onblocked = () => reject(new Error('IndexedDB 被其他页面占用，请关闭其他 WordDrill 标签页后重试'));
  });
}

function requireDb(): IDBDatabase {
  if (!db) throw new Error('IndexedDB 尚未打开');
  return db;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toDbError(request.error ?? new Error('请求失败')));
  });
}

async function openInternal(): Promise<void> {
  if (forceMemory || !hasIndexedDb()) {
    autoFallback = !forceMemory && !hasIndexedDb();
    backend = 'memory';
    resetMemory();
    return;
  }
  try {
    db = await openIdb();
    backend = 'indexeddb';
    autoFallback = false;
  } catch (error) {
    // 打开失败（隐私模式限制/配额/版本冲突等）→ 内存降级，保证应用仍可用
    db = null;
    dbOpenPromise = null;
    backend = 'memory';
    autoFallback = true;
    resetMemory();
    try {
      console.warn('[worddrill] IndexedDB 不可用，已切换为内存模式：', error);
    } catch {
      /* ignore */
    }
  }
}

async function idbLoadTables(): Promise<DataTables> {
  const database = requireDb();
  const tx = database.transaction(
    [
      'books',
      'words',
      'mistakes',
      'practice_log',
      'daily',
      'review',
      'practice_event',
      'achievements',
    ],
    'readonly',
  );
  try {
    const pBooks = requestToPromise<BookRow[]>(tx.objectStore('books').getAll() as IDBRequest<BookRow[]>);
    const pWords = requestToPromise<Word[]>(tx.objectStore('words').getAll() as IDBRequest<Word[]>);
    const pMistakes = requestToPromise<MistakeRow[]>(
      tx.objectStore('mistakes').getAll() as IDBRequest<MistakeRow[]>,
    );
    const pLogs = requestToPromise<PracticeLogRow[]>(
      tx.objectStore('practice_log').getAll() as IDBRequest<PracticeLogRow[]>,
    );
    const pDaily = requestToPromise<DailyRow[]>(tx.objectStore('daily').getAll() as IDBRequest<DailyRow[]>);
    const pReview = requestToPromise<ReviewRow[]>(tx.objectStore('review').getAll() as IDBRequest<ReviewRow[]>);
    const pEvents = requestToPromise<PracticeEventRow[]>(
      tx.objectStore('practice_event').getAll() as IDBRequest<PracticeEventRow[]>,
    );
    const pAch = requestToPromise<AchievementRow[]>(
      tx.objectStore('achievements').getAll() as IDBRequest<AchievementRow[]>,
    );
    const [books, words, mistakes, practiceLog, daily, review, practiceEvents, achievements] =
      await Promise.all([pBooks, pWords, pMistakes, pLogs, pDaily, pReview, pEvents, pAch]);
    return {
      books: books ?? [],
      words: words ?? [],
      mistakes: mistakes ?? [],
      practiceLog: practiceLog ?? [],
      daily: daily ?? [],
      review: review ?? [],
      practiceEvents: practiceEvents ?? [],
      achievements: achievements ?? [],
    };
  } catch (error) {
    throw toDbError(error);
  }
}

async function idbWriteOps(ops: TableOps): Promise<void> {
  const database = requireDb();
  const usedStores: StoreName[] = [];
  for (const key of TABLE_KEYS) {
    const bucket = ops[key] as TableBucket<unknown, unknown> | undefined;
    if (!bucket) continue;
    if ((bucket.puts?.length ?? 0) === 0 && (bucket.deletes?.length ?? 0) === 0) continue;
    const store = TABLE_TO_STORE[key];
    if (!usedStores.includes(store)) usedStores.push(store);
  }
  if (usedStores.length === 0) return;

  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = database.transaction(usedStores, 'readwrite');
    } catch (error) {
      reject(toDbError(error));
      return;
    }
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      if (error !== undefined) reject(toDbError(error));
      else resolve();
    };
    tx.oncomplete = () => finish();
    tx.onerror = () => finish(tx.error ?? new Error('写入失败'));
    tx.onabort = () => finish(tx.error ?? new Error('写入事务被中止'));
    try {
      for (const key of TABLE_KEYS) {
        const bucket = ops[key] as TableBucket<unknown, unknown> | undefined;
        if (!bucket) continue;
        const puts = bucket.puts ?? [];
        const deletes = bucket.deletes ?? [];
        if (puts.length === 0 && deletes.length === 0) continue;
        const store = tx.objectStore(TABLE_TO_STORE[key]);
        for (const del of deletes) store.delete(del as IDBValidKey);
        for (const row of puts) {
          if (key === 'meta') {
            const meta = row as MetaRow;
            store.put({ key: meta.key, value: cloneValue(meta.value) });
          } else {
            store.put(row);
          }
        }
      }
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* ignore */
      }
      finish(error);
    }
  });
}

async function idbGetMeta(key: string): Promise<unknown> {
  const database = requireDb();
  try {
    const tx = database.transaction('meta', 'readonly');
    const row = await requestToPromise<MetaRow | undefined>(
      tx.objectStore('meta').get(key) as IDBRequest<MetaRow | undefined>,
    );
    return row ? cloneValue(row.value) : undefined;
  } catch (error) {
    throw toDbError(error);
  }
}

/* ------------------------------------------------------------------ */
/* 对外单例                                                             */
/* ------------------------------------------------------------------ */

export const storage: DataStorage = {
  get backend(): StorageBackend {
    return backend;
  },

  open(): Promise<void> {
    if (backend === 'memory' && (forceMemory || autoFallback)) {
      // 强制内存或已降级时，重复 open 只需确保内存表已初始化（保留已有数据）
      if (!memory.has('books')) resetMemory();
      return Promise.resolve();
    }
    if (db) return Promise.resolve();
    if (openPromise) return openPromise;
    openPromise = openInternal().catch((error) => {
      openPromise = null;
      throw error;
    });
    return openPromise;
  },

  async loadTables(): Promise<DataTables> {
    if (backend === 'memory') return memoryLoadTables();
    return idbLoadTables();
  },

  async loadStoreRows<T>(storeName: StoreName): Promise<T[]> {
    if (backend === 'memory') {
      const store = memory.get(storeName);
      if (!store) return [];
      return Array.from(store.values()).map((row) => cloneValue(row) as T);
    }
    const database = requireDb();
    try {
      const tx = database.transaction(storeName, 'readonly');
      const rows = await requestToPromise<T[]>(
        tx.objectStore(storeName).getAll() as IDBRequest<T[]>,
      );
      return rows ?? [];
    } catch (error) {
      throw toDbError(error);
    }
  },

  async clearStore(storeName: StoreName): Promise<void> {
    if (backend === 'memory') {
      memory.get(storeName)?.clear();
      return;
    }
    const database = requireDb();
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = database.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(toDbError(tx.error ?? new Error('清空失败')));
        tx.onabort = () => reject(toDbError(tx.error ?? new Error('清空事务中止')));
      } catch (error) {
        reject(toDbError(error));
      }
    });
  },

  async writeOps(ops: TableOps): Promise<void> {
    if (backend === 'memory') {
      memoryWriteOps(ops);
      return;
    }
    await idbWriteOps(ops);
  },

  async getMeta(key: string): Promise<unknown> {
    if (backend === 'memory') {
      const row = memoryStoreFor('meta').get(key) as MetaRow | undefined;
      return row ? cloneValue(row.value) : undefined;
    }
    return idbGetMeta(key);
  },

  async putMeta(key: string, value: unknown): Promise<void> {
    await this.writeOps({ meta: { puts: [{ key, value }] } });
  },

  async deleteMeta(key: string): Promise<void> {
    await this.writeOps({ meta: { deletes: [key] } });
  },

  close(): void {
    if (db) {
      try {
        db.close();
      } catch {
        /* ignore */
      }
    }
    db = null;
    dbOpenPromise = null;
    openPromise = null;
  },
};

/** 获取全局存储单例。 */
export function getStorage(): DataStorage {
  return storage;
}

/** 当前使用的存储后端（打开后有效）。 */
export function storageBackend(): StorageBackend {
  return backend;
}

/** 是否因 IndexedDB 不可用而自动降级到了内存模式。 */
export function isMemoryFallback(): boolean {
  return autoFallback;
}

/* ------------------------------------------------------------------ */
/* 测试辅助                                                             */
/* ------------------------------------------------------------------ */

/**
 * 强制内存模式（true）或恢复自动选择（false）。必须在 `open()` 之前调用。
 * 供 Vitest 在 Node 环境（无 IndexedDB / 不想受 fake-indexeddb 影响）使用。
 */
export function __setMemoryMode(enabled: boolean): void {
  storage.close();
  forceMemory = enabled;
  autoFallback = false;
  backend = enabled ? 'memory' : 'indexeddb';
  resetMemory();
}

/**
 * 重置存储状态（测试用）：关闭连接、清空内存表；可选删除 IndexedDB 数据库。
 * 注意：`deleteDatabase` 需要在 fake-indexeddb（或浏览器）环境先加载全局 indexedDB。
 */
export async function __resetDbForTests(options: { memory?: boolean; deleteDatabase?: boolean } = {}): Promise<void> {
  storage.close();
  dbOpenPromise = null;
  openPromise = null;
  if (options.memory !== undefined) {
    forceMemory = options.memory;
    autoFallback = false;
    backend = options.memory ? 'memory' : 'indexeddb';
  }
  resetMemory();
  if (options.deleteDatabase && hasIndexedDb()) {
    await new Promise<void>((resolve) => {
      try {
        const request = indexedDB.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export { DB_NAME as INDEXED_DB_NAME, DB_VERSION as INDEXED_DB_VERSION };