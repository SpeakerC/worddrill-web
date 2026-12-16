/**
 * 词性解析与筛选，规则与 Android 版 Pos 一致。
 * 词性写作「n.」「v.&n.」「vt.&vi.」等，导入时统一成「小写缩写 + 点」。
 */

const MODAL_V = /^modal\s*v\.?$/i;
const SPACES = /\s+/g;

const UNITS = {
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

function keyOf(part) {
  return String(part || '').trim().toLowerCase().replace(/\.$/, '').replace(SPACES, ' ').trim();
}

/** 把原始词性统一：a.→adj.、ad.→adv.、interj.→int.，用 & 连接。识别不了则原样返回。 */
export function normalizePos(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (MODAL_V.test(text)) return 'modal v.';

  const parts = text.split(/[&/,]/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return text;

  const out = [];
  let recognized = false;
  for (const part of parts) {
    const unit = UNITS[keyOf(part)];
    if (unit == null) {
      out.push(part);
      continue;
    }
    recognized = true;
    const label = `${unit}.`;
    if (!out.includes(label)) out.push(label);
  }
  if (!recognized) return text;
  return out.join('&');
}

/** 少数词条把词性写在释义里，这里也一并统一。 */
export function normalizeMeaning(meaning) {
  return String(meaning || '')
    .replace(/(^|[\s,，;；/])a\./g, '$1adj.')
    .replace(/(^|[\s,，;；/])ad\./g, '$1adv.')
    .replace(/\bvnum\./gi, 'num.');
}

/** 一条词性里包含的所有单位：vt/vi 归为 v 系列，adj/adv 归为 ad。 */
export function posUnits(raw) {
  const text = String(raw || '').trim();
  if (!text) return new Set();
  const out = new Set();
  for (const part of text.split(/[&/,]/)) {
    const unitKey = keyOf(part);
    if (!unitKey) continue;
    out.add(UNITS[unitKey] || unitKey);
  }
  return out;
}

/**
 * 词性是否符合筛选条件。
 * 空条件全部通过；筛选 v 时 vt/vi 也算动词。
 */
export function matchesPosFilter(raw, filter) {
  if (!filter) return true;
  const target = UNITS[keyOf(filter)];
  if (!target) return false;
  const set = posUnits(raw);
  if (target === 'v') return set.has('v') || set.has('vt') || set.has('vi');
  return set.has(target);
}