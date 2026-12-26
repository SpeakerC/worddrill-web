/**
 * 形近易混词引擎（1:1 移植 Android `Confuse.kt`）。
 *
 * 评分公式、排序、歧义排除、Pool 索引与回退逻辑均保持 Kotlin 语义；
 * 仅做两处不改变结果的性能优化：
 *  1) `Pool.Entry` 预计算 `validWord/validEntry/chars/bigrams`；
 *  2) `hasConfusablePartner` 在找到首个合法伙伴时提前返回（Kotlin 内部会先全排再取 1）。
 * 8.5k 词库下 `nearValidEntries` 仍走「首字母 + 末两字母」索引，避免 O(n²) 全表两两比较。
 */

import type { Word } from './models';
import { shuffled } from './models';

export const CONFUSE_MODES = ['EN_ZH', 'ZH_EN'] as const;
export type ConfuseMode = (typeof CONFUSE_MODES)[number];

/** 与 Kotlin `Confuse.Mode` 对齐：`Confuse.Mode.EN_ZH` 或直接传 `'EN_ZH'`。 */
export const ConfuseMode = {
  EN_ZH: 'EN_ZH',
  ZH_EN: 'ZH_EN',
} as const;

const IPA = /[ˈˌəɔɪʊʃʒθðŋæɑɜːɒʌɚɝ]/;
const BAD_CHARS = /[*\[\]{}<>\\|+=^%$#@!?;:",`~]/;
const WORD = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9'’.\-/&\s]*$/;
const POS_PREFIX =
  /^(?:modal(?:\s+v)?|interj|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)\.?(?:\s*[&/]\s*(?:modal(?:\s+v)?|interj|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)\.?)*\s*/i;
const PAREN = /[（(][^）)]{0,80}[）)]/g;
const PUNCT = /[，。；、：,.!?;:()（）\[\]“”"'…·\s]/g;
const STOP = /[的地得了个些等或与和及]/g;
const SUFFIX = /^(?:s|es|ed|ing|er|est|ly|tion|sion|ation|ition|ment|ness|ity|ive|al|ous|ic|ist|ism|ize|ise|y)$/;
const POS_UNIT_RE =
  /(?:interj|modal(?:\s+v)?|adj|adv|prep|conj|pron|art|num|int|aux|vt|vi|ad|a|n|v)(?![a-z])/g;

/** 归一化单词：小写、去 `*`、重音符号统一为 `'`、折叠空白。 */
export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/ˈ/g, "'")
    .replace(/ˌ/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** 去掉词性前缀、括号注释、标点、停用汉字后的「释义核心」。 */
export function coreGloss(meaning: string): string {
  return meaning
    .replace(POS_PREFIX, '')
    .replace(PAREN, '')
    .replace(PUNCT, '')
    .replace(STOP, '')
    .trim();
}

const POS_ALIASES: Readonly<Record<string, string>> = {
  modal: 'modal',
  vt: 'v',
  vi: 'v',
  adv: 'ad',
  adj: 'ad',
  a: 'ad',
  interj: 'int',
};

/** 从词性字符串提取归一化词性单元集合（`vt`/`vi` -> `v`，`adj`/`adv` -> `ad`）。 */
export function posUnits(pos: string): Set<string> {
  const out = new Set<string>();
  const text = pos.toLowerCase();
  POS_UNIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = POS_UNIT_RE.exec(text)) !== null) {
    const value = match[0];
    if (value.startsWith('modal')) out.add('modal');
    else out.add(POS_ALIASES[value] ?? value);
    if (match[0].length === 0) POS_UNIT_RE.lastIndex += 1;
  }
  return out;
}

/** 词性匹配分：都空 0.5；任一空 0.35；有交集 1.0；否则 0.0。 */
export function posMatch(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0.5;
  if (a.size === 0 || b.size === 0) return 0.35;
  for (const item of a) if (b.has(item)) return 1.0;
  return 0.0;
}

/** Damerau–Levenshtein 距离（带相邻换位，Kotlin 实现为 OSA 变体）。 */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const s = a;
  const t = b;
  const rows = s.length + 1;
  const cols = t.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i <= s.length; i++) dp[i]![0] = i;
  for (let j = 0; j <= t.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        best = Math.min(best, dp[i - 2]![j - 2]! + 1);
      }
      dp[i]![j] = best;
    }
  }
  return dp[s.length]![t.length]!;
}

/** 是否同族词（短词是长词前缀 + 短后缀/屈折后缀，且长度不同）。 */
export function sameFamily(a: string, b: string): boolean {
  if (a.length === b.length) return false;
  const short = a.length < b.length ? a : b;
  const long = a.length < b.length ? b : a;
  if (short.length < 4 || !long.startsWith(short)) return false;
  const suffix = long.slice(short.length);
  return suffix.length <= 3 || SUFFIX.test(suffix);
}

function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i += 1;
  return i;
}

function commonSuffix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i += 1;
  return i;
}

function firstLetterSame(a: string, b: string): number {
  return a.length > 0 && b.length > 0 && a[0]!.toLowerCase() === b[0]!.toLowerCase() ? 1 : 0;
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0.0;
  let overlap = 0;
  for (const item of a) if (b.has(item)) overlap += 1;
  return overlap / (a.size + b.size - overlap);
}

function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0.0;
  let overlap = 0;
  for (const item of a) if (b.has(item)) overlap += 1;
  return (2.0 * overlap) / (a.size + b.size);
}

/** 校验原始单词文本（非空、无首尾空白、合法字符、非音标/乱码）。 */
export function isValidWord(text: string): boolean {
  if (text.length === 0 || text !== text.trim()) return false;
  if (!WORD.test(text)) return false;
  if (IPA.test(text)) return false;
  if (BAD_CHARS.test(text)) return false;
  return true;
}

export class PoolEntry {
  readonly word: Word;
  readonly norm: string;
  readonly core: string;
  readonly pos: Set<string>;
  readonly chars: Set<string>;
  readonly bigrams: Set<string>;
  readonly validWord: boolean;
  readonly validEntry: boolean;

  constructor(word: Word, norm: string, core: string, pos: Set<string>) {
    this.word = word;
    this.norm = norm;
    this.core = core;
    this.pos = pos;
    const chars = new Set<string>();
    for (let i = 0; i < core.length; i++) {
      const ch = core[i]!;
      if (!/\s/.test(ch)) chars.add(ch);
    }
    this.chars = chars;
    const bigrams = new Set<string>();
    for (let i = 0; i < core.length - 1; i++) {
      bigrams.add(core.slice(i, i + 2));
    }
    this.bigrams = bigrams;
    this.validWord = isValidWord(word.word);
    this.validEntry = this.validWord && core.length > 0;
  }
}

/** 合法条目：单词通过校验且释义核心非空。 */
export function isValidEntry(entry: PoolEntry): boolean {
  return entry.validEntry;
}

/**
 * 词库索引池。构造一次即可反复给 `pickDistractors` / `pickConfusablePartners` /
 * `hasConfusablePartner` 使用；大词库下避免每次重复归一化与重建索引。
 */
export class Pool {
  static Entry = PoolEntry;
  readonly entries: PoolEntry[];
  private readonly byId: Map<number, PoolEntry> = new Map();
  private readonly byNorm: Map<string, PoolEntry> = new Map();
  private readonly byFirstChar: Map<string, PoolEntry[]> = new Map();
  private readonly byTail2: Map<string, PoolEntry[]> = new Map();

  constructor(words: readonly Word[]) {
    this.entries = words.map(
      (w) => new PoolEntry(w, normalizeWord(w.word), coreGloss(w.meaning), posUnits(w.pos)),
    );
    for (const entry of this.entries) {
      // Kotlin associateBy：后出现的同 key 覆盖先出现的。
      this.byId.set(entry.word.id, entry);
      this.byNorm.set(entry.norm, entry);
      if (entry.norm.length > 0 && entry.validEntry) {
        const first = entry.norm[0]!;
        const list = this.byFirstChar.get(first);
        if (list) list.push(entry);
        else this.byFirstChar.set(first, [entry]);
        if (entry.norm.length >= 3) {
          const tail = entry.norm.slice(-2);
          const tailList = this.byTail2.get(tail);
          if (tailList) tailList.push(entry);
          else this.byTail2.set(tail, [entry]);
        }
      }
    }
  }

  /** 按 word.id 查找；找不到再按归一化文本查找（与 Kotlin 一致）。 */
  entryOf(word: Word): PoolEntry | null {
    return this.byId.get(word.id) ?? this.byNorm.get(normalizeWord(word.word)) ?? null;
  }

  /**
   * 候选邻居：≤160 词时全表过滤；大词库走「首字母 + 末两字母」索引。
   * 与 Kotlin `nearValidEntries` 完全一致（保持候选顺序：先首字母组，再末两字母组）。
   */
  nearValidEntries(target: PoolEntry): PoolEntry[] {
    if (this.entries.length <= 160) {
      return this.entries.filter(
        (e) => e.word.id !== target.word.id && e.norm !== target.norm && e.validEntry,
      );
    }
    const first = target.norm.length > 0 ? target.norm[0]! : null;
    const tail = target.norm.length >= 3 ? target.norm.slice(-2) : null;
    const seen = new Set<number>();
    const out: PoolEntry[] = [];
    if (first !== null) {
      for (const e of this.byFirstChar.get(first) ?? []) {
        if (e.word.id !== target.word.id && e.norm !== target.norm && !seen.has(e.word.id)) {
          seen.add(e.word.id);
          out.push(e);
        }
      }
    }
    if (tail !== null) {
      for (const e of this.byTail2.get(tail) ?? []) {
        if (e.word.id !== target.word.id && e.norm !== target.norm && !seen.has(e.word.id)) {
          seen.add(e.word.id);
          out.push(e);
        }
      }
    }
    return out;
  }
}

/** 拼写相似分：0.55*edit + 0.2*prefix + 0.1*suffix + 0.15*length + 0.15*pos + 0.15*family。 */
export function orthoScore(a: PoolEntry, b: PoolEntry): number {
  const x = a.norm;
  const y = b.norm;
  if (x.length === 0 || y.length === 0) return 0.0;
  if (x === y) return 1.0;
  const maxLen = Math.max(x.length, y.length);
  const edit = 1.0 - damerauLevenshtein(x, y) / maxLen;
  const prefix = Math.min(commonPrefix(x, y), 4) / 4.0;
  const suffix = Math.min(commonSuffix(x, y), 3) / 3.0;
  const length = 1.0 - Math.abs(x.length - y.length) / maxLen;
  const family = sameFamily(x, y) ? 1.0 : 0.0;
  const score =
    0.55 * edit + 0.2 * prefix + 0.1 * suffix + 0.15 * length + 0.15 * posMatch(a.pos, b.pos) + 0.15 * family;
  return Math.min(1.0, Math.max(0.0, score));
}

/** 释义相似分：0.7 * 汉字 Jaccard + 0.3 * 二元组 Dice。 */
export function glossScore(a: PoolEntry, b: PoolEntry): number {
  if (a.core.length === 0 || b.core.length === 0) return 0.0;
  if (a.core === b.core) return 1.0;
  const chars = jaccard(a.chars, b.chars);
  const bigrams = dice(a.bigrams, b.bigrams);
  return Math.min(1.0, Math.max(0.0, 0.7 * chars + 0.3 * bigrams));
}

/** 释义是否歧义（同义/包含/共享 ≥2 字且短释义 ≤8 字/相似度 ≥0.6）。 */
export function isAmbiguous(a: PoolEntry, b: PoolEntry): boolean {
  if (a.core.length === 0 || b.core.length === 0) return false;
  if (a.core === b.core) return true;
  if (a.core.length >= 2 && b.core.length >= 2 && (a.core.includes(b.core) || b.core.includes(a.core))) {
    return true;
  }
  let shared = 0;
  for (const ch of a.chars) if (b.chars.has(ch)) shared += 1;
  if (shared >= 2 && Math.min(a.chars.size, b.chars.size) <= 8) return true;
  return glossScore(a, b) >= 0.6;
}

function optionKey(mode: ConfuseMode, entry: PoolEntry): string {
  return mode === 'EN_ZH' ? entry.core : entry.norm;
}

/**
 * 快速判断 OSA 距离是否为 1（单次替换 / 相邻换位 / 单次增删）。
 * 与 `damerauLevenshtein(a, b) === 1` 等价，但只需 O(n)。
 */
function isDl1(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (la === lb) {
    let first = -1;
    let second = -1;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        if (first === -1) first = i;
        else if (second === -1) second = i;
        else return false;
      }
    }
    if (first === -1) return false; // equal -> distance 0
    if (second === -1) return true; // one substitution
    // one adjacent transposition
    return second === first + 1 && a[first] === b[second] && a[second] === b[first];
  }
  if (Math.abs(la - lb) !== 1) return false;
  const shorter = la < lb ? a : b;
  const longer = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let skips = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      skips += 1;
      j += 1;
      if (skips > 1) return false;
    }
  }
  return skips + (longer.length - j) <= 1;
}

/**
 * 判断 OSA 距离是否 <= 2（带阈值剪枝与公共前后缀剥离）。
 * 与 `damerauLevenshtein(a, b) <= 2` 等价。
 */
function isDlAtMost2(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return false;
  // 剥离公共前缀/后缀（对 OSA 距离安全：最优对齐可先匹配相同首尾字符）。
  let start = 0;
  while (start < la && start < lb && a[start] === b[start]) start += 1;
  let endA = la;
  let endB = lb;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  const n = x.length;
  const m = y.length;
  if (n === 0) return m <= 2;
  if (m === 0) return n <= 2;
  if (Math.abs(n - m) > 2) return false;
  // 等长且直接替换 <=2 次即可（常见情形，O(n)）。
  if (n === m) {
    let mismatches = 0;
    for (let i = 0; i < n; i++) {
      if (x[i] !== y[i]) {
        mismatches += 1;
        if (mismatches > 2) break;
      }
    }
    if (mismatches <= 2) return true;
  }
  // 长度差 2：只能是 2 次增/删（子序列检查，O(n)）。
  if (Math.abs(n - m) === 2) {
    const shorter = n < m ? x : y;
    const longer = n < m ? y : x;
    let i = 0;
    let j = 0;
    let skips = 0;
    while (i < shorter.length && j < longer.length) {
      if (longer[j] === shorter[i]) {
        i += 1;
        j += 1;
      } else {
        skips += 1;
        j += 1;
        if (skips > 2) return false;
      }
    }
    skips += longer.length - j;
    return i === shorter.length && skips === 2;
  }
  // 通用小型带状 DP，行最小值 > 2 即提前退出。
  let prev = new Uint8Array(m + 1);
  let cur = new Uint8Array(m + 1);
  let prev2 = new Uint8Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let best = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
        best = Math.min(best, prev2[j - 2]! + 1);
      }
      cur[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > 2) return false;
    const tmp = prev2;
    prev2 = prev;
    prev = cur;
    cur = tmp;
  }
  return prev[m]! <= 2;
}

/**
 * 拼写可混判定（与 Kotlin 完全等价）：
 *  - 长度均 ≥3、长度差 ≤2、非同族词；
 *  - DL==1 直接可混；
 *  - DL==2 且较短长度 ≥4，并且首字母相同或公共后缀 ≥2 也可混。
 *
 * 实现上先用 O(n) 的 isDl1 / 必要条件剪枝，仅在必要时跑小型带状 DP，
 * 避免 8.5k 词库下对每个候选做完整 DP（结果与逐对 `damerauLevenshtein` 完全一致）。
 */
function isOrthographicallyConfusable(normA: string, normB: string): boolean {
  const lenA = normA.length;
  const lenB = normB.length;
  if (lenA < 3 || lenB < 3 || Math.abs(lenA - lenB) > 2) return false;
  if (normA === normB) return false;
  if (sameFamily(normA, normB)) return false;
  if (isDl1(normA, normB)) return true;
  // Remaining case: only DL==2 can pass, which requires min length >= 4 and
  // (same first char or common suffix >= 2).
  if (Math.min(lenA, lenB) < 4) return false;
  if (normA[0] !== normB[0] && commonSuffix(normA, normB) < 2) return false;
  return isDlAtMost2(normA, normB);
}

/**
 * 选择干扰项（EN_ZH 干扰项为释义、ZH_EN 干扰项为单词）。
 *
 * 顺序与 Kotlin 完全一致：
 *  1) 拼写相近候选（长度差 ≤4、ortho ≥0.4、降序取 max(9, count*3)）；EN_ZH 先取至多 2 个，ZH_EN 取至多 count 个；
 *  2) EN_ZH 若不足，再找「释义相似度 0.2..0.5、共享 ≥2 字、最接近 0.35」的 1 个候选；
 *  3) 仍不足则按 posMatch 降序 → 首字母相同 → 长度差升序 回退填充。
 * 所有候选必须 safe：非歧义且非同族词。`vary=true` 只打乱拼写相近候选的顺序。
 */
export function pickDistractors(
  correct: Word,
  pool: Pool,
  mode: ConfuseMode,
  count = 3,
  random: () => number = Math.random,
  vary = false,
): Word[] {
  if (count <= 0) return [];
  const target = pool.entryOf(correct);
  if (!target) return [];
  if (target.norm.length === 0 || !isValidEntry(target)) return [];

  const basic = pool.entries.filter(
    (entry) =>
      entry.word.id !== correct.id && entry.norm !== target.norm && isValidEntry(entry),
  );
  if (basic.length === 0) return [];

  const correctLen = correct.word.length;
  const ortho = basic
    .filter((it) => Math.abs(it.word.word.length - correctLen) <= 4)
    .map((it) => ({ entry: it, score: orthoScore(target, it) }))
    .filter((it) => it.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(9, count * 3));

  const picked: PoolEntry[] = [];
  const taken = new Set<string>();

  const take = (entry: PoolEntry): boolean => {
    const key = optionKey(mode, entry);
    if (key.length === 0 || taken.has(key)) return false;
    if (mode === 'EN_ZH') {
      for (const prev of picked) if (glossScore(prev, entry) >= 0.7) return false;
    }
    picked.push(entry);
    taken.add(key);
    return true;
  };

  const safe = (entry: PoolEntry): boolean => {
    if (isAmbiguous(target, entry)) return false;
    if (sameFamily(target.norm, entry.norm)) return false;
    return true;
  };

  const safeOrtho = ortho.map((it) => it.entry).filter(safe);
  const orthoCandidates = vary ? shuffled(safeOrtho, random) : safeOrtho;
  const orthoTarget = mode === 'EN_ZH' ? Math.min(2, count) : count;
  for (const entry of orthoCandidates) {
    if (picked.length >= orthoTarget) break;
    take(entry);
  }

  if (mode === 'EN_ZH' && picked.length < count) {
    let best: PoolEntry | null = null;
    let bestDistance = Number.MAX_VALUE;
    for (const entry of basic) {
      if (!safe(entry)) continue;
      const score = glossScore(target, entry);
      if (score < 0.2 || score > 0.5) continue;
      let shared = 0;
      for (const ch of target.chars) {
        if (entry.chars.has(ch)) {
          shared += 1;
          if (shared >= 2) break;
        }
      }
      if (shared < 2) continue;
      const distance = Math.abs(score - 0.35);
      if (distance < bestDistance) {
        best = entry;
        bestDistance = distance;
      }
    }
    if (best) take(best);
  }

  if (picked.length < count) {
    const fallback = basic
      .filter(safe)
      .sort((a, b) => {
        const posDiff = posMatch(target.pos, b.pos) - posMatch(target.pos, a.pos);
        if (posDiff !== 0) return posDiff;
        const firstDiff = firstLetterSame(target.norm, b.norm) - firstLetterSame(target.norm, a.norm);
        if (firstDiff !== 0) return firstDiff;
        return Math.abs(a.word.word.length - correctLen) - Math.abs(b.word.word.length - correctLen);
      });
    for (const entry of fallback) {
      if (picked.length >= count) break;
      take(entry);
    }
  }

  return picked.map((it) => it.word);
}

/** 条目级形近判断（两个池条目）：非同 id/同 norm、合法词、拼写可混、且释义非歧义。 */
export function isConfusableEntries(a: PoolEntry, b: PoolEntry): boolean {
  if (a.word.id === b.word.id || a.norm === b.norm) return false;
  if (!a.validWord || !b.validWord) return false;
  if (!isOrthographicallyConfusable(a.norm, b.norm)) return false;
  return !isAmbiguous(a, b);
}

/**
 * 原始词级形近判断：合法词、不同 id、不同 norm、拼写可混。
 * 注意与 `isConfusableEntries` 不同：这里**不**做歧义排除（与 Kotlin 一致）。
 */
export function areConfusable(a: Word, b: Word): boolean {
  if (a.id === b.id) return false;
  const normA = normalizeWord(a.word);
  const normB = normalizeWord(b.word);
  if (normA === normB || !isValidWord(a.word) || !isValidWord(b.word)) return false;
  return isOrthographicallyConfusable(normA, normB);
}

/** 是否存在至少一个形近伙伴（结果与 Kotlin 一致；找到即提前返回）。 */
export function hasConfusablePartner(word: Word, pool: Pool): boolean {
  const entry =
    pool.entryOf(word) ??
    new PoolEntry(word, normalizeWord(word.word), coreGloss(word.meaning), posUnits(word.pos));
  if (entry.norm.length < 3 || !isValidEntry(entry)) return false;
  for (const candidate of pool.nearValidEntries(entry)) {
    if (isConfusableEntries(entry, candidate)) return true;
  }
  return false;
}

/**
 * 取形近伙伴：按 DL 距离升序 → orthoScore 降序 → ord 升序 排序后取前 limit 个。
 * 排序前先通过 Pool 邻近索引 + 形近/非歧义过滤，避免大词库全表两两比较。
 */
export function pickConfusablePartners(target: Word, pool: Pool, limit = 3): Word[] {
  if (limit <= 0) return [];
  const entry =
    pool.entryOf(target) ??
    new PoolEntry(target, normalizeWord(target.word), coreGloss(target.meaning), posUnits(target.pos));
  if (entry.norm.length < 3 || !isValidEntry(entry)) return [];
  const candidates: Array<{ word: Word; dl: number; ortho: number; ord: number }> = [];
  for (const candidate of pool.nearValidEntries(entry)) {
    if (!isConfusableEntries(entry, candidate)) continue;
    candidates.push({
      word: candidate.word,
      dl: damerauLevenshtein(entry.norm, candidate.norm),
      ortho: orthoScore(entry, candidate),
      ord: candidate.word.ord,
    });
  }
  candidates.sort((a, b) => a.dl - b.dl || b.ortho - a.ortho || a.ord - b.ord);
  return candidates.slice(0, limit).map((it) => it.word);
}

/**
 * 在候选列表中找形近词：先按长度差 ≤3 与合法/可混过滤，
 * 再按 DL 升序 → orthoScore 降序 → ord 升序 取前 limit 个。
 */
export function findConfusables(target: Word, candidates: readonly Word[], limit = 3): Word[] {
  if (limit <= 0) return [];
  const targetNorm = normalizeWord(target.word);
  if (targetNorm.length < 3 || !isValidWord(target.word)) return [];
  const targetEntry = new PoolEntry(
    target,
    targetNorm,
    coreGloss(target.meaning),
    posUnits(target.pos),
  );
  const scored: Array<{ word: Word; dl: number; ortho: number; ord: number }> = [];
  for (const candidate of candidates) {
    if (candidate.id === target.id) continue;
    if (Math.abs(candidate.word.length - target.word.length) > 3) continue;
    const entry = new PoolEntry(
      candidate,
      normalizeWord(candidate.word),
      coreGloss(candidate.meaning),
      posUnits(candidate.pos),
    );
    if (entry.norm === targetNorm) continue;
    if (!isValidWord(entry.word.word)) continue;
    if (!isOrthographicallyConfusable(targetNorm, entry.norm)) continue;
    scored.push({
      word: candidate,
      dl: damerauLevenshtein(targetNorm, entry.norm),
      ortho: orthoScore(targetEntry, entry),
      ord: candidate.ord,
    });
  }
  scored.sort((a, b) => a.dl - b.dl || b.ortho - a.ortho || a.ord - b.ord);
  return scored.slice(0, limit).map((it) => it.word);
}

/** 与 Kotlin `Confuse` object 对齐的命名空间。 */
export const Confuse = {
  Mode: ConfuseMode,
  Pool,
  Entry: PoolEntry,
  normalizeWord,
  coreGloss,
  posUnits,
  posMatch,
  damerauLevenshtein,
  sameFamily,
  orthoScore,
  glossScore,
  isAmbiguous,
  isValidWord,
  isValidEntry,
  isConfusableEntries,
  pickDistractors,
  areConfusable,
  hasConfusablePartner,
  pickConfusablePartners,
  findConfusables,
};

export default Confuse;
