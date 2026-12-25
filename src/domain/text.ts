/**
 * 词性归一化 / 过滤与文本距离（对应 Android `Pos`、`TextDistance`）。
 * 纯字符串算法，1:1 移植 Kotlin 正则与映射表。
 */

/* ------------------------------------------------------------------ */
/* Pos                                                                 */
/* ------------------------------------------------------------------ */

const MODAL_V = /^modal\s*v\.?$/i;
const SPACES = /\s+/g;

const POS_UNITS: Readonly<Record<string, string>> = {
  a: 'adj',
  adj: 'adj',
  ad: 'adv',
  adv: 'adv',
  n: 'n',
  v: 'v',
  vt: 'vt',
  vi: 'vi',
  prep: 'prep',
  conj: 'conj',
  pron: 'pron',
  num: 'num',
  art: 'art',
  int: 'int',
  interj: 'int',
  interjection: 'int',
  aux: 'aux',
  modal: 'modal v',
};

function posKey(part: string): string {
  return part
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(SPACES, ' ')
    .trim();
}

export const Pos = {
  /**
   * 归一化词性字符串，例如 `"a./ad."` -> `"adj.&adv."`、
   * `"modal v."` -> `"modal v."`。无法识别任何单元时原样返回（仅 trim）。
   */
  normalize(raw: string): string {
    const text = raw.trim();
    if (text.length === 0) return '';
    if (MODAL_V.test(text)) return 'modal v.';

    const parts = text
      .split(/[&/,]/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length === 0) return text;

    const out = new Set<string>();
    let recognized = false;
    for (const part of parts) {
      const unit = POS_UNITS[posKey(part)];
      if (unit === undefined) {
        out.add(part);
      } else {
        recognized = true;
        out.add(`${unit}.`);
      }
    }
    if (!recognized) return text;
    return [...out].join('&');
  },

  /** 释义中把 `a.`/`ad.`/`vnum.` 归一成 `adj.`/`adv.`/`num.`。 */
  normalizeMeaning(meaning: string): string {
    let text = meaning;
    text = text.replace(/(^|[\s,，;；/])a\./g, (_m, p1: string) => `${p1}adj.`);
    text = text.replace(/(^|[\s,，;；/])ad\./g, (_m, p1: string) => `${p1}adv.`);
    text = text.replace(/\bvnum\./gi, 'num.');
    return text;
  },

  /** 解析出词性单元集合，如 `"vt.&n."` -> `{"vt","n"}`。 */
  units(raw: string): Set<string> {
    const text = raw.trim();
    const out = new Set<string>();
    if (text.length === 0) return out;
    for (const part of text.split(/[&/,]/)) {
      const unitKey = posKey(part);
      if (unitKey.length === 0) continue;
      out.add(POS_UNITS[unitKey] ?? unitKey);
    }
    return out;
  },

  /**
   * 某词条词性是否满足筛选条件。
   * 空 filter 恒真；无法识别的 filter 恒假；`v` 匹配 `v`/`vt`/`vi` 任一。
   */
  matchesFilter(raw: string, filter: string): boolean {
    if (filter.trim().length === 0) return true;
    const target = POS_UNITS[posKey(filter)];
    if (target === undefined) return false;
    const set = Pos.units(raw);
    if (target === 'v') {
      return set.has('v') || set.has('vt') || set.has('vi');
    }
    return set.has(target);
  },

  /** 暴露映射表，供筛选 UI 构建可选项。 */
  UNITS: POS_UNITS as Readonly<Record<string, string>>,
};

/* ------------------------------------------------------------------ */
/* TextDistance                                                        */
/* ------------------------------------------------------------------ */

export const TextDistance = {
  /** Levenshtein 编辑距离（只允许插入/删除/替换，不含相邻换位）。 */
  editDistance(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    let previous = new Array<number>(b.length + 1);
    let current = new Array<number>(b.length + 1);
    for (let j = 0; j <= b.length; j++) previous[j] = j;
    for (let i = 1; i <= a.length; i++) {
      current[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
      }
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous[b.length]!;
  },

  /** 长度是否相近（默认容差 ±2）。 */
  similarLength(a: string, b: string, tolerance = 2): boolean {
    return Math.abs(a.length - b.length) <= tolerance;
  },
};

export default { Pos, TextDistance };
