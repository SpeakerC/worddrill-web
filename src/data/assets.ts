/**
 * 静态数据资产加载与词库修订映射（`public/data/*`）。
 *
 * - `loadAssets()` 幂等且有缓存：首次从 `/data/*` 拉取并解析，之后直接复用；
 *   `initApp()` 启动时已加载一次，Session / Mine 等页面再次调用不会重复请求。
 * - 词组辨析 / 熟词僻义使用领域层解析器（`SpecialPracticeLoader`）产出对象。
 * - `word_renames.json` 用于备份导入与内置词库重建时的旧词 → 新词归一（对齐
 *   Android `WordRenames.kt` 的 canonical / normalizeKey 语义）。
 */

import {
  NextCatalog,
  SpecialPracticeLoader,
  type CollocationEntry,
  type CompactNextLexicon,
  type NextBookId,
  type NextLexiconMeta,
  type PhraseGroup,
  type RareMeaningEntry,
  type Word,
} from '../domain';

/** 资源基路径：跟随 Vite `base`（`./`），保证 GitHub Pages 子路径部署可用。 */
export const ASSET_BASE_PATH = `${import.meta.env.BASE_URL}data`.replace(/\/{2,}/g, '/');
export const RAW_WORD_FILES = {
  words3500: 'words3500.json',
  wordsCet4: 'words_cet4.json',
} as const;

/** 原始词表条目（JSON 字段名与内置词库文件一致）。 */
export interface RawWord {
  w: string;
  pos?: string;
  m: string;
  us?: string;
  uk?: string;
  ex?: string;
  ph?: string;
}

/** 内置词库重建使用的中间条目（已 trim 词头）。 */
export interface RawWordEntry {
  word: string;
  pos: string;
  meaning: string;
  us: string;
  uk: string;
  ex: string;
  ph: string;
}

/** 全部静态资产（store 启动时载入内存）。 */
export interface LoadedAssets {
  words3500: RawWord[];
  wordsCet4: RawWord[];
  phraseGroups: PhraseGroup[];
  rareMeanings: RareMeaningEntry[];
  renames: Record<string, string>;
  aboutText: string;
  privacyMd: string;
  licenseMd: string;
}

/** 文档类资产（Mine 页轻量读取）。 */
export interface LoadedDocs {
  aboutText: string;
  privacyMd: string;
  licenseMd: string;
}

export type DocName = 'about' | 'privacy' | 'license';
const DOC_FILE: Record<DocName, string> = {
  about: 'about.txt',
  privacy: 'privacy.md',
  license: 'license.md',
};

/* ------------------------------------------------------------------ */
/* 加载                                                                 */
/* ------------------------------------------------------------------ */

let cachedAssets: LoadedAssets | null = null;
let assetsPromise: Promise<LoadedAssets> | null = null;
let cachedDocs: LoadedDocs | null = null;
let docsPromise: Promise<LoadedDocs> | null = null;
let cachedWords: LoadedWords | null = null;
let wordsPromise: Promise<LoadedWords> | null = null;
const cachedBookWords: Partial<Record<1 | 2, RawWord[]>> = {};
const bookWordPromises: Partial<Record<1 | 2, Promise<RawWord[]>>> = {};
let cachedRenames: RenameMap | null = null;
let renamesPromise: Promise<RenameMap> | null = null;
let cachedSpecial: SpecialPracticeData | null = null;
let specialPromise: Promise<SpecialPracticeData> | null = null;
let cachedCollocations: CollocationEntry[] | null = null;
let collocationsPromise: Promise<CollocationEntry[]> | null = null;
let cachedNextMeta: NextLexiconMeta | null = null;
let nextMetaPromise: Promise<NextLexiconMeta> | null = null;
const cachedNextCatalogs: Partial<Record<NextBookId, NextCatalog>> = {};
const nextCatalogPromises: Partial<Record<NextBookId, Promise<NextCatalog>>> = {};

/** 内置词表（首次 seed / 词库重建时才需要；已完成 seed 的二次启动不拉取）。 */
export interface LoadedWords {
  words3500: RawWord[];
  wordsCet4: RawWord[];
}

/** 词组辨析 / 熟词僻义题库（仅进入对应模式时按需拉取）。 */
export interface SpecialPracticeData {
  phraseGroups: PhraseGroup[];
  rareMeanings: RareMeaningEntry[];
}

/* ---- 首次访问后把已加载的数据交给 SW 缓存，配合 SW 安装阶段不重复下载大 JSON ---- */
const postedCacheUrls = new Set<string>();
let swControllerChangeBound = false;

/**
 * 旧版 web-3.0（或旧版本）SW 控制页面时升级到新 SW：数据消息可能发给了旧 worker（无 message 处理）。
 * 新 SW 通过 clients.claim() 接管后触发 controllerchange，此时把已加载的数据 URL 重新交给新 SW。
 */
function bindSwControllerChange(): void {
  if (swControllerChangeBound) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  swControllerChangeBound = true;
  try {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const worker = navigator.serviceWorker.controller;
      const urls = Array.from(postedCacheUrls);
      if (!worker || urls.length === 0) return;
      try {
        worker.postMessage({ type: 'WD_CACHE_URLS', urls });
      } catch {
        /* ignore */
      }
    });
  } catch {
    /* ignore */
  }
}

function cacheUrlInServiceWorker(path: string): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const url = assetUrl(path);
  if (postedCacheUrls.has(url)) return;
  postedCacheUrls.add(url);
  bindSwControllerChange();
  const sw = navigator.serviceWorker;
  const sent = new Set<ServiceWorker>();
  const send = (worker: ServiceWorker | null | undefined) => {
    if (!worker || sent.has(worker)) return;
    sent.add(worker);
    try {
      worker.postMessage({ type: 'WD_CACHE_URLS', urls: [url] });
    } catch {
      /* SW 消息失败不影响在线使用 */
    }
  };
  // 旧版 SW 升级到新版时，controller 可能短暂仍是旧 worker（没有 message 处理器）；
  // 因此同时发给 controller 与 ready 后的 active worker，保证数据进入新版缓存。
  if (sw.controller) send(sw.controller);
  void sw.ready
    .then((reg) => {
      send(reg.active);
    })
    .catch(() => {
      /* ignore */
    });
}

function assetUrl(path: string): string {
  return `${ASSET_BASE_PATH}/${path}`;
}

async function fetchText(path: string): Promise<string> {
  const url = assetUrl(path);
  let response: Response | null = null;
  let lastError: unknown = null;
  // 弱网/旧 SW 被新 SW 替换时，在途请求可能被中断：对网络错误做 3 次短退避重试。
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      // credentials: 'omit' + 默认 cache 模式，与 index.html 中
      // `<link rel="preload" as="fetch" crossorigin="anonymous">` 完全匹配，首次访问的预取结果会被直接复用。
      // 注意：若改成 cache:'no-cache' 会绕过 preload 缓存导致词表被下载两次（实测 50KB/s 下多花 ~15s）。
      // 单次请求 40s 超时：弱网/网络卡死时避免启动页或后台加载无限等待（超时后进入重试/错误提示）。
      response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(40_000) });
      if (response.ok) {
        // 首次访问：SW 激活后把该资源写入离线缓存（通常直接命中 HTTP 缓存，不产生额外下载）
        cacheUrlInServiceWorker(path);
        return await response.text();
      }
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status < 500) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  if (response && !response.ok) {
    throw new Error(`加载 ${path} 失败：HTTP ${response.status}`);
  }
  const detail = lastError instanceof Error && lastError.message ? `（${lastError.message}）` : '';
  throw new Error(`加载 ${path} 失败：无法访问本地数据文件，请检查网络或刷新重试${detail}`);
}

async function fetchJson(path: string): Promise<unknown> {
  const text = await fetchText(path);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`解析 ${path} 失败：${error instanceof Error ? error.message : '不是合法 JSON'}`);
  }
}

function parseRawWords(value: unknown, path: string): RawWord[] {
  if (!Array.isArray(value)) throw new Error(`解析 ${path} 失败：应为词条数组`);
  return value as RawWord[];
}

function parseRenames(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, rawTarget] of Object.entries(value as Record<string, unknown>)) {
      if (typeof rawTarget !== 'string') continue;
      const target = rawTarget.trim();
      if (target.length === 0) continue;
      out[key] = target;
    }
  }
  return out;
}

/**
 * 按词库加载内置词表：首次启动优先只拉当前词库（book1 高中 3500 词，约 776 KB），
 * 四级词表（book2）在应用就绪后后台加载，避免弱网下首屏等待 1.8 MB。
 */
export function loadBookWords(bookId: 1 | 2): Promise<RawWord[]> {
  const cached = cachedBookWords[bookId];
  if (cached) return Promise.resolve(cached);
  const existing = bookWordPromises[bookId];
  if (existing) return existing;
  const file = bookId === 1 ? RAW_WORD_FILES.words3500 : RAW_WORD_FILES.wordsCet4;
  const promise = fetchJson(file)
    .then((raw) => {
      const words = parseRawWords(raw, file);
      cachedBookWords[bookId] = words;
      return words;
    })
    .catch((error) => {
      delete bookWordPromises[bookId];
      throw error;
    });
  bookWordPromises[bookId] = promise;
  return promise;
}

/** 加载两本内置词表（词库重建 / 测试 / 需要完整资产时用，约 1.8 MB 原始 JSON）。 */
export function loadWordAssets(): Promise<LoadedWords> {
  if (cachedWords) return Promise.resolve(cachedWords);
  if (wordsPromise) return wordsPromise;
  wordsPromise = Promise.all([loadBookWords(1), loadBookWords(2)])
    .then(([raw3500, rawCet4]) => {
      const loaded: LoadedWords = {
        words3500: parseRawWords(raw3500, RAW_WORD_FILES.words3500),
        wordsCet4: parseRawWords(rawCet4, RAW_WORD_FILES.wordsCet4),
      };
      cachedWords = loaded;
      return loaded;
    })
    .catch((error) => {
      wordsPromise = null;
      throw error;
    });
  return wordsPromise;
}

/** 仅加载词形修订映射（1 KB；备份导入/重建需要）。 */
export function loadRenames(): Promise<RenameMap> {
  if (cachedRenames) return Promise.resolve(cachedRenames);
  if (renamesPromise) return renamesPromise;
  renamesPromise = fetchJson('word_renames.json')
    .then((raw) => {
      const renames = parseRenames(raw);
      cachedRenames = renames;
      return renames;
    })
    .catch((error) => {
      renamesPromise = null;
      throw error;
    });
  return renamesPromise;
}

/** 仅加载词组辨析 / 熟词僻义题库（约 78 KB 原始 JSON）。 */
export function loadSpecialPracticeData(): Promise<SpecialPracticeData> {
  if (cachedSpecial) return Promise.resolve(cachedSpecial);
  if (specialPromise) return specialPromise;
  specialPromise = Promise.all([fetchJson('phrase_groups.json'), fetchJson('rare_meanings.json')])
    .then(([rawPhrase, rawRare]) => {
      let phraseGroups: PhraseGroup[];
      try {
        phraseGroups = SpecialPracticeLoader.parsePhraseGroups(JSON.stringify(rawPhrase));
      } catch (error) {
        throw new Error(`解析 phrase_groups.json 失败：${error instanceof Error ? error.message : '格式错误'}`);
      }
      let rareMeanings: RareMeaningEntry[];
      try {
        rareMeanings = SpecialPracticeLoader.parseRareMeanings(JSON.stringify(rawRare));
      } catch (error) {
        throw new Error(`解析 rare_meanings.json 失败：${error instanceof Error ? error.message : '格式错误'}`);
      }
      const loaded: SpecialPracticeData = { phraseGroups, rareMeanings };
      cachedSpecial = loaded;
      return loaded;
    })
    .catch((error) => {
      specialPromise = null;
      throw error;
    });
  return specialPromise;
}

/** 仅加载固定搭配题库（`public/data/collocations.json`，按需拉取）。 */
export function loadCollocations(): Promise<CollocationEntry[]> {
  if (cachedCollocations) return Promise.resolve(cachedCollocations);
  if (collocationsPromise) return collocationsPromise;
  collocationsPromise = fetchJson('collocations.json')
    .then((raw) => {
      const list = SpecialPracticeLoader.parseCollocations(JSON.stringify(raw));
      cachedCollocations = list;
      return list;
    })
    .catch((error) => {
      collocationsPromise = null;
      throw error;
    });
  return collocationsPromise;
}

/** 加载 Next 全局词典元数据（CEFR 计数等，仅 < 1 KB）。 */
export function loadNextMeta(): Promise<NextLexiconMeta> {
  if (cachedNextMeta) return Promise.resolve(cachedNextMeta);
  if (nextMetaPromise) return nextMetaPromise;
  nextMetaPromise = fetchJson('next/meta.json')
    .then((raw) => {
      const meta = raw as NextLexiconMeta;
      cachedNextMeta = meta;
      return meta;
    })
    .catch((error) => {
      nextMetaPromise = null;
      throw error;
    });
  return nextMetaPromise;
}

/** 按需加载并解析指定 Next 词库（`gaokao_3500` 或 `cet4`）。 */
export function loadNextCatalog(bookId: NextBookId): Promise<NextCatalog> {
  const cached = cachedNextCatalogs[bookId];
  if (cached) return Promise.resolve(cached);
  const inflight = nextCatalogPromises[bookId];
  if (inflight) return inflight;
  const promise = fetchJson(`next/${bookId}.json`)
    .then((raw) => {
      const catalog = NextCatalog.parseCompact(bookId, raw as CompactNextLexicon);
      cachedNextCatalogs[bookId] = catalog;
      return catalog;
    })
    .catch((error) => {
      delete nextCatalogPromises[bookId];
      throw error;
    });
  nextCatalogPromises[bookId] = promise;
  return promise;
}

/** 同步获取已缓存的 Next 词库（未加载返回 null）。 */
export function getCachedNextCatalog(bookId: NextBookId): NextCatalog | null {
  return cachedNextCatalogs[bookId] ?? null;
}

/**
 * 加载全部静态资产（幂等、带缓存；失败后允许重试）。
 * 保留给词库重建 / 测试与需要一次性取得全部资产的调用方；启动流程按需使用各粒度 loader。
 */
export function loadAssets(): Promise<LoadedAssets> {
  if (cachedAssets) return Promise.resolve(cachedAssets);
  if (assetsPromise) return assetsPromise;
  assetsPromise = (async () => {
    const [words, special, renames, docs] = await Promise.all([
      loadWordAssets(),
      loadSpecialPracticeData(),
      loadRenames(),
      loadDocs(),
    ]);
    const loaded: LoadedAssets = {
      words3500: words.words3500,
      wordsCet4: words.wordsCet4,
      phraseGroups: special.phraseGroups,
      rareMeanings: special.rareMeanings,
      renames,
      aboutText: docs.aboutText,
      privacyMd: docs.privacyMd,
      licenseMd: docs.licenseMd,
    };
    cachedAssets = loaded;
    return loaded;
  })().catch((error) => {
    assetsPromise = null;
    throw error;
  });
  return assetsPromise;
}

/** 同步读取已加载的资产（`initApp()` 完成后非空）。 */
export function getAssets(): LoadedAssets | null {
  return cachedAssets;
}

/** 仅词组辨析 / 熟词僻义数据（Session 构建特殊题型用；已加载时零开销）。 */
export async function getSpecialPracticeData(): Promise<{
  phraseGroups: PhraseGroup[];
  rareMeanings: RareMeaningEntry[];
}> {
  if (cachedAssets) return { phraseGroups: cachedAssets.phraseGroups, rareMeanings: cachedAssets.rareMeanings };
  return loadSpecialPracticeData();
}

/**
 * 轻量读取 about / privacy / license 文本（Mine 页用）。
 * 若 `loadAssets()` 已执行则直接复用；否则只请求 3 个文本文件，不拉取词表 JSON。
 */
export function loadDocs(): Promise<LoadedDocs> {
  if (cachedDocs) return Promise.resolve(cachedDocs);
  if (docsPromise) return docsPromise;
  docsPromise = Promise.all([
    fetchText(DOC_FILE.about),
    fetchText(DOC_FILE.privacy),
    fetchText(DOC_FILE.license),
  ])
    .then(([aboutText, privacyMd, licenseMd]) => {
      const docs: LoadedDocs = { aboutText, privacyMd, licenseMd };
      cachedDocs = docs;
      return docs;
    })
    .catch((error) => {
      docsPromise = null;
      throw error;
    });
  return docsPromise;
}

/** 同步读取已缓存的文档文本（未加载返回 null）。 */
export function getDocTexts(): LoadedDocs | null {
  if (cachedDocs) return cachedDocs;
  if (cachedAssets) {
    return {
      aboutText: cachedAssets.aboutText,
      privacyMd: cachedAssets.privacyMd,
      licenseMd: cachedAssets.licenseMd,
    };
  }
  return null;
}

/** 读取单个文档文本（已缓存同步返回，否则按需拉取）。 */
export async function getDocText(name: DocName): Promise<string> {
  if (cachedDocs) return cachedDocs[DOC_FILE[name] === 'about.txt' ? 'aboutText' : DOC_FILE[name] === 'privacy.md' ? 'privacyMd' : 'licenseMd'];
  if (cachedAssets) {
    if (name === 'about') return cachedAssets.aboutText;
    if (name === 'privacy') return cachedAssets.privacyMd;
    return cachedAssets.licenseMd;
  }
  return fetchText(DOC_FILE[name]);
}

/** 测试辅助：注入/清空资产缓存。 */
export function __setAssetsForTests(assets: LoadedAssets | null): void {
  cachedAssets = assets;
  assetsPromise = assets ? Promise.resolve(assets) : null;
  docsPromise = null;
  specialPromise = null;
  renamesPromise = null;
  wordsPromise = null;
  delete bookWordPromises[1];
  delete bookWordPromises[2];
  delete cachedBookWords[1];
  delete cachedBookWords[2];
  if (assets) {
    cachedDocs = {
      aboutText: assets.aboutText,
      privacyMd: assets.privacyMd,
      licenseMd: assets.licenseMd,
    };
    cachedWords = { words3500: assets.words3500, wordsCet4: assets.wordsCet4 };
    cachedBookWords[1] = assets.words3500;
    cachedBookWords[2] = assets.wordsCet4;
    cachedRenames = assets.renames;
    cachedSpecial = { phraseGroups: assets.phraseGroups, rareMeanings: assets.rareMeanings };
  } else {
    cachedDocs = null;
    cachedWords = null;
    cachedRenames = null;
    cachedSpecial = null;
  }
}

/* ------------------------------------------------------------------ */
/* 原始词表 → 行对象                                                     */
/* ------------------------------------------------------------------ */

export interface RawWordsToWordsOptions {
  bookId: number;
  startId: number;
  createdAt: number;
  ordStart?: number;
}

/**
 * 将原始词表转换为 `words` 行（确定性 ID）。
 * 内置词库：book1 用 id 1..N；book2 用 id 10001..10000+N；ord 从 1 顺序递增。
 * 字段兜底与 Android `WordDb.seedBook` 一致（缺省空串，不做 trim）。
 */
export function rawWordsToWordRows(raws: readonly RawWord[], opts: RawWordsToWordsOptions): Word[] {
  const ordStart = opts.ordStart ?? 1;
  const out: Word[] = new Array(raws.length);
  for (let i = 0; i < raws.length; i += 1) {
    const raw = (raws[i] ?? {}) as Partial<RawWord>;
    out[i] = {
      id: opts.startId + i,
      bookId: opts.bookId,
      ord: ordStart + i,
      word: typeof raw.w === 'string' ? raw.w : '',
      pos: typeof raw.pos === 'string' ? raw.pos : '',
      meaning: typeof raw.m === 'string' ? raw.m : '',
      starred: false,
      blocked: false,
      known: false,
      example: typeof raw.ex === 'string' ? raw.ex : '',
      phoneticUs: typeof raw.us === 'string' ? raw.us : '',
      phoneticUk: typeof raw.uk === 'string' ? raw.uk : '',
      phrases: typeof raw.ph === 'string' ? raw.ph : '',
      note: '',
      createdAt: opts.createdAt,
    };
  }
  return out;
}

/**
 * 将原始词表转换为 rebuild 用条目（对应 Android `WordlistMigration.readAsset`：
 * `w` 做 trim，空词跳过；其余字段缺省空串）。
 */
export function rawAssetsToEntries(raws: readonly RawWord[]): RawWordEntry[] {
  const out: RawWordEntry[] = [];
  for (const raw of raws) {
    const src = (raw ?? {}) as Partial<RawWord>;
    const word = typeof src.w === 'string' ? src.w.trim() : '';
    if (word.length === 0) continue;
    out.push({
      word,
      pos: typeof src.pos === 'string' ? src.pos : '',
      meaning: typeof src.m === 'string' ? src.m : '',
      us: typeof src.us === 'string' ? src.us : '',
      uk: typeof src.uk === 'string' ? src.uk : '',
      ex: typeof src.ex === 'string' ? src.ex : '',
      ph: typeof src.ph === 'string' ? src.ph : '',
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* WordRenames（旧词 → 新词归一）                                        */
/* ------------------------------------------------------------------ */

export type RenameMap = Record<string, string>;

/** 与 Android `WordRenames.normalizeKey` 一致的折叠：小写、去 `*`、重音符号转 `'`、连字符/空白归一。 */
export function normalizeRenameKey(word: string): string {
  return word
    .trim()
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[ˈˌ]/g, "'")
    .replace(/--/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

const renameIndexCache = new WeakMap<object, Map<string, string>>();

/** 由原始 rename map 构建查找表（小写键 + 折叠键；目标值优先）。 */
export function buildRenameIndex(renames: RenameMap): Map<string, string> {
  const table = new Map<string, string>();
  if (!renames || typeof renames !== 'object') return table;
  for (const key of Object.keys(renames)) {
    const target = String(renames[key] ?? '').trim();
    if (target.length === 0) continue;
    const normalizedKey = key.trim().toLowerCase();
    table.set(normalizedKey, target);
    table.set(normalizeRenameKey(normalizedKey), target);
  }
  return table;
}

function renameIndexFor(renames: RenameMap | null | undefined): Map<string, string> {
  if (!renames || typeof renames !== 'object') return new Map();
  let index = renameIndexCache.get(renames);
  if (!index) {
    index = buildRenameIndex(renames);
    renameIndexCache.set(renames, index);
  }
  return index;
}

/**
 * 词形修订归一（对应 Android `WordRenames.canonical`）：
 * 先 trim；空词原样返回；依次查小写键、折叠键；未命中返回 trim 后的原词。
 */
export function canonicalWord(renames: RenameMap | null | undefined, word: string): string {
  const raw = String(word ?? '').trim();
  if (raw.length === 0) return raw;
  const index = renameIndexFor(renames);
  if (index.size === 0) return raw;
  const lower = raw.toLowerCase();
  const direct = index.get(lower);
  if (direct !== undefined) return direct;
  const folded = index.get(normalizeRenameKey(lower));
  if (folded !== undefined) return folded;
  return raw;
}

/** WordRenames 条数（原始表键数量）。 */
export function renameCount(renames: RenameMap | null | undefined): number {
  return renames && typeof renames === 'object' ? Object.keys(renames).length : 0;
}
