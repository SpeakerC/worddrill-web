/** 出题逻辑，与 Android 版 QuizEngine 一致。纯函数，浏览器与 Node 共用。 */

import { pickDistractors, pickConfusablePartners } from './confuse.js';
import { questionFor } from './wordforms.js';

export const OPTION_COUNT = 4;
export const FAST_ANSWER_MS = 3000;

export const MODES = {
  quick: { label: '快速浏览', desc: '看英文自评会/不会，再揭晓中文' },
  flashcard: { label: '闪卡快刷', desc: '点卡翻面看释义例句，左滑忘 / 右滑过' },
  confusable: { label: '易混词辨析', desc: '专练形近易混词，答错弹出双词对比' },
  en_zh: { label: '英译汉', desc: '看英文，从四个中文释义中选' },
  zh_en: { label: '汉译英', desc: '看中文，从四个英文单词中选' },
  spell: { label: '单词默写', desc: '看中文，自己拼写英文' },
  listen: { label: '听音拼写', desc: '听发音，自己拼出英文单词', needsTts: true },
  listen_zh: { label: '听音选义', desc: '听发音，从四个中文释义中选', needsTts: true },
  ex_spell: { label: '例句填词', desc: '看中文句意，填出例句里挖掉的单词' },
  form: { label: '词形变化', desc: '填过去式，或常见名词的复数' },
  mixed: { label: '混合题型', desc: '多种题型混着来，同一个词每次都是同一题' },
};

/** 会自动读词的练习方式。 */
export const HEARING_MODES = new Set(['en_zh', 'listen', 'listen_zh', 'quick', 'flashcard']);

/** 题型是否需要朗读（关闭朗读后这些题型不出）。 */
export const TTS_MODES = new Set(['listen', 'listen_zh']);

/** 混合题型的候选（与 Android QuizEngine.MIXED_MODES 一致）。 */
export const MIXED_MODES = ['en_zh', 'zh_en', 'spell', 'listen', 'listen_zh', 'ex_spell'];
export const MIXED_MODES_NO_TTS = ['en_zh', 'zh_en', 'spell', 'ex_spell'];

export function normalize(input) {
  return String(input == null ? '' : input)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function isCorrect(input, answer) {
  const value = normalize(input);
  return value.length > 0 && value === normalize(answer);
}

/** 除主答案外还接受其他写法（例句填词：原形和变形都算对）。 */
export function isAcceptable(input, answer, accept = []) {
  if (isCorrect(input, answer)) return true;
  return (Array.isArray(accept) ? accept : []).some((item) => isCorrect(input, item));
}

export function isFast(elapsedMs, correct) {
  const ms = Number(elapsedMs) || 0;
  return Boolean(correct) && ms > 0 && ms <= FAST_ANSWER_MS;
}

/** 拼写提示：每个单词（空格/连字符分隔）首字母 + 下划线，空格显示为 /。 */
export function hint(answer) {
  const text = String(answer);
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (i > 0) out += ' ';
    const ch = text[i];
    const isWordStart = i === 0 || text[i - 1] === ' ' || text[i - 1] === '-';
    if (ch === ' ') out += '/';
    else if (ch === '-') out += '-';
    else if (isWordStart) out += ch;
    else out += '_';
  }
  return out;
}

/** 取词条例句：兼容拆好的 exampleEn/exampleZh 与 Android 的 ex="英文||中文"。 */
export function exampleOf(word) {
  if (!word) return { en: '', zh: '' };
  if (word.exampleEn || word.exampleZh) {
    return { en: String(word.exampleEn || '').trim(), zh: String(word.exampleZh || '').trim() };
  }
  const raw = String(word.ex || '').trim();
  const at = raw.indexOf('||');
  return at < 0
    ? { en: raw, zh: '' }
    : { en: raw.slice(0, at).trim(), zh: raw.slice(at + 2).trim() };
}

const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 把例句里第一次出现的目标词（含 abandoned / leaves 这类变形）换成 ____。
 * 太短的词不挖（a / an 满篇都是）；没命中返回 null。
 */
export function blankExample(sentence, word) {
  const base = String(word || '').trim();
  const text = String(sentence || '');
  if (base.length < 3 || !text.trim()) return null;
  const match = new RegExp(`\\b${escapeRe(base)}[a-z]*\\b`, 'i').exec(text);
  if (!match) return null;
  return {
    line: `${text.slice(0, match.index)}____${text.slice(match.index + match[0].length)}`,
    token: match[0],
  };
}

export function shuffled(list, rng = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function meaningOf(word) {
  const meaning = word.meaning ?? word.m ?? '';
  return word.pos ? `${word.pos} ${meaning}` : meaning;
}

/** 混合题型：同一个词的题型固定（Android 用 word.id 取模）。 */
export function pickMixed(word, ttsEnabled = true, allowRich = true) {
  let modes = [...(ttsEnabled ? MIXED_MODES : MIXED_MODES_NO_TTS)];
  if (!allowRich) modes = modes.filter((mode) => mode !== 'ex_spell');
  if (blankExample(exampleOf(word).en, word.word ?? word.w) == null) {
    modes = modes.filter((mode) => mode !== 'ex_spell');
  }
  if (!modes.length) return 'en_zh';
  const id = Number(word && word.id);
  const seed = Number.isFinite(id) && id > 0
    ? Math.trunc(id)
    : [...String((word && (word.word ?? word.w)) || '')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return modes[Math.abs(seed) % modes.length];
}

/** 公共元信息：练习页反馈、词卡背面和详情都会用到。 */
function metaOf(word) {
  const example = exampleOf(word);
  return {
    pos: String(word.pos || ''),
    exampleEn: example.en,
    exampleZh: example.zh,
    phoneticUs: String(word.phoneticUs ?? word.us ?? ''),
    phoneticUk: String(word.phoneticUk ?? word.uk ?? ''),
    phrases: String(word.phrases ?? word.ph ?? ''),
    note: String(word.note || ''),
  };
}

function baseItem(word, mode, extra = {}) {
  const text = word.word ?? word.w;
  return {
    wordId: word.id,
    word: text,
    meaning: meaningOf(word),
    starred: Boolean(word.starred),
    mode,
    options: [],
    correctOption: -1,
    optionMeanings: [],
    optionWords: [],
    spell: false,
    listen: false,
    quick: false,
    flashcard: false,
    hint: '',
    accept: [],
    longPrompt: false,
    confusablePartner: null,
    ...metaOf(word),
    ...extra,
  };
}

export function makeItem(word, allWords, mode, rng = Math.random, options = {}) {
  const text = word.word ?? word.w;
  if (mode === 'quick') {
    // 快速浏览只考「认不认识」：题面英文，揭晓中文，不生成干扰项。
    return baseItem(word, 'quick', {
      prompt: text,
      answer: meaningOf(word),
      quick: true,
    });
  }
  if (mode === 'mixed') {
    const actual = pickMixed(word, options.ttsEnabled !== false, options.allowRich !== false);
    return makeItem(word, allWords, actual, rng, options);
  }
  if (mode === 'flashcard') {
    const partner = pickConfusablePartners(word, allWords, 1)[0] || null;
    return baseItem(word, 'flashcard', {
      prompt: text,
      answer: meaningOf(word),
      flashcard: true,
      confusablePartner: partner || null,
    });
  }
  if (mode === 'confusable') {
    const picks = [];
    const seen = new Set();
    const addPick = (candidate) => {
      if (!candidate) return;
      const value = String(candidate.word ?? candidate.w ?? '');
      const key = value.toLowerCase();
      if (!value || seen.has(key)) return;
      seen.add(key);
      picks.push(candidate);
    };
    addPick(word);
    pickConfusablePartners(word, allWords, OPTION_COUNT - 1).forEach(addPick);
    if (picks.length < OPTION_COUNT) {
      pickDistractors(word, allWords, 'zh_en', {
        rng,
        count: OPTION_COUNT - 1,
        vary: Boolean(options.vary),
      }).forEach(addPick);
    }
    if (picks.length < OPTION_COUNT) {
      shuffled(allWords, rng).forEach((candidate) => {
        if (picks.length < OPTION_COUNT) addPick(candidate);
      });
    }
    const usable = picks.filter((candidate) => String(candidate.word ?? candidate.w ?? '').trim());
    const ordered = shuffled(usable, rng);
    const optionValues = ordered.map((candidate) => String(candidate.word ?? candidate.w ?? ''));
    const partner = ordered.find((candidate) => candidate.id !== word.id && candidate !== word) || null;
    return baseItem(word, 'confusable', {
      prompt: meaningOf(word),
      answer: text,
      options: optionValues,
      correctOption: optionValues.indexOf(text),
      optionMeanings: ordered.map((candidate) => meaningOf(candidate)),
      optionWords: ordered,
      confusablePartner: partner || pickConfusablePartners(word, allWords, 1)[0] || null,
    });
  }
  if (mode === 'form') {
    const form = questionFor(word);
    if (!form) {
      return makeItem(word, allWords, 'spell', rng, options);
    }
    return baseItem(word, 'form', {
      prompt: `「${text}」的${form.label}`,
      answer: form.answer,
      spell: true,
      hint: hint(form.answer),
    });
  }
  if (mode === 'ex_spell') {
    const example = exampleOf(word);
    const blank = blankExample(example.en, text);
    if (!blank) return makeItem(word, allWords, 'en_zh', rng, options);
    return baseItem(word, 'ex_spell', {
      prompt: `${example.zh || '把这句话补完整'}\n${blank.line}`,
      answer: blank.token,
      accept: [text],
      spell: true,
      longPrompt: true,
      hint: hint(blank.token),
    });
  }
  if (mode === 'spell' || mode === 'listen') {
    const listen = mode === 'listen';
    return baseItem(word, mode, {
      prompt: listen ? '点这里再听一遍' : meaningOf(word),
      answer: text,
      spell: true,
      listen,
      hint: hint(text),
    });
  }
  if (mode === 'listen_zh') {
    const correct = meaningOf(word);
    const distant = pickDistractors(word, allWords, 'en_zh', {
      rng,
      count: OPTION_COUNT - 1,
      vary: Boolean(options.vary),
    });
    const pairs = [
      { value: correct, meaning: correct, word },
      ...distant.map((entry) => ({ value: meaningOf(entry), meaning: meaningOf(entry), word: entry })),
    ];
    const seen = new Set();
    const unique = [];
    for (const pair of pairs) {
      if (seen.has(pair.value)) continue;
      seen.add(pair.value);
      unique.push(pair);
    }
    const ordered = shuffled(unique, rng);
    const optionValues = ordered.map((pair) => pair.value);
    return baseItem(word, 'listen_zh', {
      prompt: '点这里再听一遍',
      answer: correct,
      options: optionValues,
      correctOption: optionValues.indexOf(correct),
      optionMeanings: ordered.map(() => ''),
      optionWords: ordered.map((pair) => pair.word),
      listen: true,
    });
  }

  // en_zh / zh_en
  const correct = mode === 'en_zh' ? meaningOf(word) : text;
  const distractors = pickDistractors(word, allWords, mode, {
    rng,
    count: OPTION_COUNT - 1,
    vary: Boolean(options.vary),
  });
  const pairs = [
    { value: correct, meaning: meaningOf(word), word },
    ...distractors.map((entry) => ({
      value: mode === 'en_zh' ? meaningOf(entry) : String(entry.word ?? entry.w),
      meaning: meaningOf(entry),
      word: entry,
    })),
  ];
  // 释义/词形重复的候选只留第一条，保证四个选项互不重复
  const seen = new Set();
  const unique = [];
  for (const pair of pairs) {
    if (seen.has(pair.value)) continue;
    seen.add(pair.value);
    unique.push(pair);
  }
  const ordered = shuffled(unique, rng);
  const optionValues = ordered.map((pair) => pair.value);
  return baseItem(word, mode, {
    prompt: mode === 'en_zh' ? text : meaningOf(word),
    answer: correct,
    options: optionValues,
    correctOption: optionValues.indexOf(correct),
    // 汉译英答对后可展示其余选项的中文，英译汉的选项本身就是释义
    optionMeanings: ordered.map((pair) => (mode === 'zh_en' ? pair.meaning : '')),
    optionWords: ordered.map((pair) => pair.word),
  });
}

export function buildItems(words, allWords, count, mode, rng = Math.random, options = {}) {
  if (!Array.isArray(words) || words.length === 0 || count <= 0) return [];
  let eligible = words;
  if (mode === 'ex_spell') {
    eligible = words.filter((word) => blankExample(exampleOf(word).en, word.word ?? word.w));
  } else if (mode === 'form') {
    eligible = words.filter((word) => questionFor(word));
  }
  if (!eligible.length) return [];
  const seen = new Set();
  const picked = [];
  for (const word of shuffled(eligible, rng)) {
    if (seen.has(word.id)) continue;
    seen.add(word.id);
    picked.push(word);
    if (picked.length >= count) break;
  }
  // 干扰项只从本题涉及的词库里取：新练习 = 当前词库；跨库复习 = 涉及的几本
  const bookIds = new Set(picked.map((word) => word.bookId).filter((id) => id != null));
  const pool = Array.isArray(allWords)
    ? (bookIds.size ? allWords.filter((w) => bookIds.has(w.bookId)) : allWords)
    : [];
  return picked.map((word) => makeItem(word, pool, mode, rng, options));
}

/* ---------- 拼写诊断（Android QuizEngine.diagnose） ---------- */

export function editDistance(a, b) {
  const s = String(a);
  const t = String(b);
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let previous = Array.from({ length: t.length + 1 }, (_, i) => i);
  let current = new Array(t.length + 1);
  for (let i = 1; i <= s.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  return previous[t.length];
}

function confusionHint(target, given) {
  const has = (word, token) => word.includes(token);
  if (has(target, 'ie') && has(given, 'ei') && !has(target, 'ei')) return 'ie 和 ei 记混了';
  if (has(target, 'ei') && has(given, 'ie') && !has(target, 'ie')) return 'ei 和 ie 记混了';
  if (has(target, 'tion') && has(given, 'sion')) return '是 -tion 不是 -sion';
  if (has(target, 'sion') && has(given, 'tion')) return '是 -sion 不是 -tion';
  if (has(target, 'ph') && has(given, 'f') && !has(given, 'ph')) return 'ph 发 /f/ 音，别写成 f';
  for (let i = 0; i < target.length - 1; i += 1) {
    const ch = target[i];
    if (ch === target[i + 1] && 'lseotpnr'.includes(ch)) {
      if (!has(given, ch + ch)) return `${ch} 要双写`;
    }
  }
  return null;
}

/** 拼错时给一两条可操作的提示；不需要提示时返回 null。 */
export function diagnose(input, answer) {
  const given = normalize(input);
  const target = normalize(answer);
  if (!given || given === target) return null;
  const hints = [];
  if (given.replace(/ /g, '') === target.replace(/ /g, '')) hints.push('空格位置不对');
  const distance = editDistance(given, target);
  if (distance === 1) hints.push('只差 1 个字母');
  else if (distance <= 3) hints.push(`差 ${distance} 个字母`);
  else hints.push(`和正确答案差 ${distance} 个字母`);
  if (target.startsWith(given)) hints.push(`后面还差 ${target.length - given.length} 个字母`);
  else if (given.startsWith(target)) hints.push(`多写了 ${given.length - target.length} 个字母`);
  else if (target === `${given}e` || target === `${given}d`) hints.push('结尾少了一个字母');
  const conf = confusionHint(target, given);
  if (conf) hints.push(conf);
  return hints.slice(0, 2).join('；');
}