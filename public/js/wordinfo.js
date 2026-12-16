/**
 * 词条附加信息：音标、搭配、例句。
 * 同时兼容 Android 的 us / uk / ph / ex 字段和 Web 的 phoneticUs / phoneticUk / phrases 字段。
 */

function pick(object) {
  return object && typeof object === 'object' ? object : {};
}

/** 词条是否有美式/英式音标。 */
export function phoneticsOf(word) {
  const w = pick(word);
  return {
    us: String(w.phoneticUs ?? w.us ?? '').trim(),
    uk: String(w.phoneticUk ?? w.uk ?? '').trim(),
  };
}

/** 按口音取音标；该口音缺失时回退到另一种。 */
export function phoneticFor(word, accent = 'US') {
  const pair = phoneticsOf(word);
  return String(accent).toUpperCase() === 'UK' ? (pair.uk || pair.us) : (pair.us || pair.uk);
}

/**
 * 搭配：Android 存成「英文=中文」，Web 也沿用同一格式。
 * @returns {{en: string, zh: string}}
 */
export function phraseOf(word) {
  const w = pick(word);
  const raw = String(w.phrases ?? w.ph ?? '').trim();
  if (!raw) return { en: '', zh: '' };
  const at = raw.indexOf('=');
  if (at < 0) return { en: raw, zh: '' };
  return { en: raw.slice(0, at).trim(), zh: raw.slice(at + 1).trim() };
}

export function accentLabel(accent) {
  return String(accent).toUpperCase() === 'UK' ? '英式' : '美式';
}

/** 口音归一：US / UK。 */
export function normalizeAccent(accent) {
  return String(accent).toUpperCase() === 'UK' ? 'UK' : 'US';
}