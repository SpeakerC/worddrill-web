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
  SpecialPracticeLoader,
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

function assetUrl(path: string): string {
  return `${ASSET_BASE_PATH}/${path}`;
}

async function fetchText(path: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(assetUrl(path), { cache: 'no-cache' });
  } catch (error) {
    const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
    throw new Error(`加载 ${path} 失败：无法访问本地数据文件，请检查网络或刷新重试${detail}`);
  }
  if (!response.ok) {
    throw new Error(`加载 ${path} 失败：HTTP ${response.status}`);
  }
  return response.text();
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
 * 加载全部静态资产（幂等、带缓存；失败后允许重试）。
 * 词表 / 词组 / 熟词僻义 / 修订映射 / 关于与协议文本并行拉取。
 */
export function loadAssets(): Promise<LoadedAssets> {
  if (cachedAssets) return Promise.resolve(cachedAssets);
  if (assetsPromise) return assetsPromise;
  assetsPromise = (async () => {
    const [raw3500, rawCet4, rawPhrase, rawRare, rawRenames, aboutText, privacyMd, licenseMd] =
      await Promise.all([
        fetchJson(RAW_WORD_FILES.words3500),
        fetchJson(RAW_WORD_FILES.wordsCet4),
        fetchJson('phrase_groups.json'),
        fetchJson('rare_meanings.json'),
        fetchJson('word_renames.json'),
        fetchText(DOC_FILE.about),
        fetchText(DOC_FILE.privacy),
        fetchText(DOC_FILE.license),
      ]);
    const words3500 = parseRawWords(raw3500, RAW_WORD_FILES.words3500);
    const wordsCet4 = parseRawWords(rawCet4, RAW_WORD_FILES.wordsCet4);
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
    const renames = parseRenames(rawRenames);
    const loaded: LoadedAssets = {
      words3500,
      wordsCet4,
      phraseGroups,
      rareMeanings,
      renames,
      aboutText,
      privacyMd,
      licenseMd,
    };
    cachedAssets = loaded;
    cachedDocs = { aboutText, privacyMd, licenseMd };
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
  const assets = await loadAssets();
  return { phraseGroups: assets.phraseGroups, rareMeanings: assets.rareMeanings };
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
  if (assets) {
    cachedDocs = {
      aboutText: assets.aboutText,
      privacyMd: assets.privacyMd,
      licenseMd: assets.licenseMd,
    };
  } else {
    cachedDocs = null;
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
