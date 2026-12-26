/**
 * 出题引擎（1:1 移植 Android `QuizEngine.kt`）。
 *
 * 12 种题型全部由 `makeItem` 生成；`FLASHCARD` 的「不 requeue」属于会话层
 * （`PracticeQueue` / `PracticeSession`），不在引擎内。`MIXED` 对同一个词始终
 * 选到同一种题型（由 `word.id` 的 Java Long.hashCode xor-fold 决定，不使用随机数）。
 */

import {
  createSeededRandom,
  exampleEn,
  exampleZh,
  makeQuizItem,
  meaningWithPos,
  shuffled,
  shuffleInPlace,
  type PracticeMode,
  type QuizItem,
  type RandomFn,
  type Word,
} from './models';
import {
  Confuse,
  Pool,
  areConfusable,
  isAmbiguous,
  pickConfusablePartners,
  pickDistractors,
  type ConfuseMode,
} from './confusable';
import { TextDistance } from './text';
import { WordForms } from './wordForms';

// 架构契约要求 quizEngine.ts 也导出 RandomFn / createSeededRandom（与 models.ts 同一绑定）。
export { createSeededRandom };
export type { RandomFn, QuizItem };

export interface ExampleBlank {
  line: string;
  token: string;
}

export const OPTION_COUNT = 4;
export const BLANK = '____';
export const FAST_ANSWER_MS = 3000;

/** MIXED 可选题型（含 TTS 题型与例句填词）。 */
export const MIXED_MODES: readonly PracticeMode[] = [
  'EN_ZH',
  'ZH_EN',
  'ZH_EN_SPELL',
  'LISTEN_SPELL',
  'LISTEN_ZH',
  'EX_SPELL',
];
/** 关闭 TTS 时的 MIXED 可选题型。 */
export const MIXED_MODES_NO_TTS: readonly PracticeMode[] = [
  'EN_ZH',
  'ZH_EN',
  'ZH_EN_SPELL',
  'EX_SPELL',
];
/** 关闭富题型（allowRichModes=false）时的 MIXED 可选题型。 */
export const BASIC_MIXED_MODES: readonly PracticeMode[] = MIXED_MODES.filter(
  (m) => m !== 'EX_SPELL',
);
/** 关闭富题型且关闭 TTS 时的 MIXED 可选题型。 */
export const BASIC_MIXED_MODES_NO_TTS: readonly PracticeMode[] = MIXED_MODES_NO_TTS.filter(
  (m) => m !== 'EX_SPELL',
);

/**
 * Java/Kotlin `Long.hashCode()`：`(int)(id ^ (id >>> 32))`。
 * 用 BigInt 复现 64 位语义，因此负数合成 ID 也与 Android 完全一致。
 */
export function longHashCode(id: number): number {
  const value = BigInt(Math.trunc(id));
  const low = BigInt.asUintN(32, value);
  const high = BigInt.asUintN(32, value >> 32n);
  return Number(BigInt.asIntN(32, low ^ high));
}

function floorMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface OptionPick {
  value: string;
  meaning: string;
  word: Word;
}

/** 在例句中把目标词（含屈折后缀）挖空为 `____`；不匹配/过短返回 null。 */
export function blankExample(sentence: string, word: string): ExampleBlank | null {
  const base = word.trim().toLowerCase();
  if (base.length < 3 || sentence.trim().length === 0) return null;
  const regex = new RegExp(`\\b${escapeRegExp(base)}[a-z]*\\b`, 'i');
  const match = regex.exec(sentence);
  if (!match || match.index === undefined) return null;
  const token = match[0];
  const line = `${sentence.slice(0, match.index)}${BLANK}${sentence.slice(match.index + token.length)}`;
  return { line, token };
}

function normalize(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isCorrect(input: string, answer: string): boolean {
  const a = normalize(input);
  return a.length > 0 && a === normalize(answer);
}

function isAcceptable(input: string, answer: string, accept: readonly string[]): boolean {
  if (isCorrect(input, answer)) return true;
  return accept.some((alt) => isCorrect(input, alt));
}

function isFast(elapsedMs: number, correct: boolean): boolean {
  return correct && elapsedMs >= 0 && elapsedMs <= FAST_ANSWER_MS;
}

/** 拼写提示：每个词首字母保留，其余字母以下划线占位；空格记为 `/`，连字符保留。 */
function hint(answer: string): string {
  let out = '';
  for (let index = 0; index < answer.length; index++) {
    if (index > 0) out += ' ';
    const ch = answer[index]!;
    const isWordStart =
      index === 0 || answer[index - 1] === ' ' || answer[index - 1] === '-';
    if (ch === ' ') out += '/';
    else if (ch === '-') out += '-';
    else if (isWordStart) out += ch;
    else out += '_';
  }
  return out;
}

function doubleLetter(word: string): string | null {
  for (let i = 0; i < word.length - 1; i++) {
    const ch = word[i]!;
    if (ch === word[i + 1] && 'lseotpnr'.includes(ch)) return ch;
  }
  return null;
}

function confusionHint(target: string, given: string): string | null {
  const has = (word: string, token: string): boolean => word.includes(token);
  if (has(target, 'ie') && has(given, 'ei') && !has(target, 'ei')) return 'ie 和 ei 记混了';
  if (has(target, 'ei') && has(given, 'ie') && !has(target, 'ie')) return 'ei 和 ie 记混了';
  if (has(target, 'tion') && has(given, 'sion')) return '是 -tion 不是 -sion';
  if (has(target, 'sion') && has(given, 'tion')) return '是 -sion 不是 -tion';
  if (has(target, 'ph') && has(given, 'f') && !has(given, 'ph')) return 'ph 发 /f/ 音，别写成 f';
  const letter = doubleLetter(target);
  if (letter !== null && !has(given, letter + letter)) return `${letter} 要双写`;
  return null;
}

/** 拼写错误诊断：最多返回 2 条提示，以 `；` 连接；完全正确返回 null。 */
function diagnose(input: string, answer: string): string | null {
  const given = normalize(input);
  const target = normalize(answer);
  if (given.length === 0 || given === target) return null;

  const hints: string[] = [];
  if (given.replace(/ /g, '') === target.replace(/ /g, '')) {
    hints.push('空格位置不对');
  }

  const distance = TextDistance.editDistance(given, target);
  if (distance === 1) hints.push('只差 1 个字母');
  else if (distance <= 3) hints.push(`差 ${distance} 个字母`);
  else hints.push(`和正确答案差 ${distance} 个字母`);

  if (target.startsWith(given)) {
    hints.push(`后面还差 ${target.length - given.length} 个字母`);
  } else if (given.startsWith(target)) {
    hints.push(`多写了 ${given.length - target.length} 个字母`);
  } else if (target === `${given}e` || target === `${given}d`) {
    hints.push('结尾少了 1 个字母');
  }

  const conf = confusionHint(target, given);
  if (conf !== null) hints.push(conf);
  return hints.slice(0, 2).join('；');
}

/**
 * MIXED 稳定选题型：同一 `word.id` 永远选中同一题型。
 * 基于 Java `Long.hashCode()` 的 xor-fold + floorMod，与 Android 端选型一致。
 * 例句无法挖空时剔除 EX_SPELL；若剔除后为空回退 EN_ZH。
 */
function pickMixed(word: Word, ttsEnabled: boolean, allowRichModes = true): PracticeMode {
  let modes: readonly PracticeMode[];
  if (!allowRichModes) {
    modes = ttsEnabled ? BASIC_MIXED_MODES : BASIC_MIXED_MODES_NO_TTS;
  } else {
    modes = ttsEnabled ? MIXED_MODES : MIXED_MODES_NO_TTS;
  }
  if (blankExample(exampleEn(word), word.word) === null) {
    modes = modes.filter((m) => m !== 'EX_SPELL');
  }
  if (modes.length === 0) return 'EN_ZH';
  const index = floorMod(longHashCode(word.id), modes.length);
  return modes[index]!;
}

/** 按模式筛出可用词并洗牌去重取前 count 个。 */
function selectWords(
  pool: readonly Word[],
  count: number,
  mode: PracticeMode,
  random: RandomFn = Math.random,
  allowRichModes = true,
  confusePool?: Pool,
  shuffle = true,
): Word[] {
  if (pool.length === 0 || count <= 0) return [];
  const effectiveMode: PracticeMode =
    !allowRichModes && (mode === 'EX_SPELL' || mode === 'FORM') ? 'EN_ZH' : mode;
  let usable: readonly Word[];
  switch (effectiveMode) {
    case 'EX_SPELL':
      usable = pool.filter((w) => blankExample(exampleEn(w), w.word) !== null);
      break;
    case 'FORM':
      usable = pool.filter((w) => WordForms.questionFor(w) !== null);
      break;
    case 'CONFUSABLE': {
      const cp = confusePool ?? new Pool(pool);
      const pairs = pool.filter((w) => Confuse.hasConfusablePartner(w, cp));
      usable = pairs.length > 0 ? pairs : pool;
      break;
    }
    default:
      usable = pool;
  }
  const seen = new Set<number>();
  const out: Word[] = [];
  const ordered = shuffle ? shuffled(usable, random) : usable;
  for (const word of ordered) {
    if (seen.has(word.id)) continue;
    seen.add(word.id);
    out.push(word);
    if (out.length >= count) break;
  }
  return out;
}

function confusableOptionPicks(
  word: Word,
  allWords: readonly Word[],
  confusePool: Pool,
  random: RandomFn,
): OptionPick[] {
  const picks: OptionPick[] = [];
  const seen = new Set<string>();
  const add = (candidate: Word): void => {
    const value = candidate.word;
    if (value.trim().length === 0) return;
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    picks.push({ value, meaning: meaningWithPos(candidate), word: candidate });
  };
  add(word);
  for (const partner of pickConfusablePartners(word, confusePool, OPTION_COUNT - 1)) add(partner);
  if (picks.length < OPTION_COUNT) {
    for (const d of pickDistractors(word, confusePool, 'ZH_EN', OPTION_COUNT - 1, random, true)) {
      if (picks.length < OPTION_COUNT) add(d);
    }
  }
  if (picks.length < OPTION_COUNT) {
    for (const candidate of shuffled(allWords, random)) {
      if (picks.length >= OPTION_COUNT) break;
      if (candidate.id === word.id) continue;
      add(candidate);
    }
  }
  shuffleInPlace(picks, random);
  return picks;
}

function optionPicks(
  word: Word,
  allWords: readonly Word[],
  confusePool: Pool,
  mode: ConfuseMode,
  random: RandomFn,
  vary: boolean,
): OptionPick[] {
  const valueOf = (candidate: Word): string =>
    mode === 'EN_ZH' ? meaningWithPos(candidate) : candidate.word;

  const picks: OptionPick[] = [];
  const seen = new Set<string>();
  const correctEntry = confusePool.entryOf(word);
  const add = (candidate: Word): void => {
    const value = valueOf(candidate);
    if (value.trim().length === 0) return;
    if (mode === 'EN_ZH' && candidate.id !== word.id && correctEntry !== null) {
      const entry = confusePool.entryOf(candidate);
      if (entry !== null && isAmbiguous(correctEntry, entry)) return;
    }
    if (seen.has(value)) return;
    seen.add(value);
    picks.push({ value, meaning: meaningWithPos(candidate), word: candidate });
  };

  add(word);
  for (const d of pickDistractors(word, confusePool, mode, OPTION_COUNT - 1, random, vary)) add(d);
  if (picks.length < OPTION_COUNT) {
    for (const candidate of shuffled(allWords, random)) {
      if (picks.length >= OPTION_COUNT) break;
      if (candidate.id === word.id) continue;
      add(candidate);
    }
  }
  shuffleInPlace(picks, random);
  return picks;
}

/** 按指定模式为单个词构造题目（含各类回退）。 */
function makeItem(
  word: Word,
  allWords: readonly Word[],
  mode: PracticeMode,
  random: RandomFn = Math.random,
  confusePool: Pool = new Pool(allWords),
  varyDistractors = true,
): QuizItem {
  switch (mode) {
    case 'ZH_EN_SPELL':
      return makeQuizItem(word, meaningWithPos(word), word.word, {
        spell: true,
        mode,
      });

    case 'LISTEN_SPELL':
      return makeQuizItem(word, '点这里再听一遍', word.word, {
        spell: true,
        mode,
      });

    case 'FLASHCARD':
      return makeQuizItem(word, word.word, meaningWithPos(word), {
        mode,
        flashcard: true,
        confusablePartner: pickConfusablePartners(word, confusePool, 1)[0] ?? null,
      });

    case 'CONFUSABLE': {
      const correct = word.word;
      const picks = confusableOptionPicks(word, allWords, confusePool, random);
      const options = picks.map((p) => p.value);
      const words = picks.map((p) => p.word);
      const partner =
        words.find((w) => w.id !== word.id && areConfusable(word, w)) ??
        pickConfusablePartners(word, confusePool, 1)[0] ??
        null;
      return makeQuizItem(word, meaningWithPos(word), correct, {
        options,
        correctOption: options.indexOf(correct),
        mode,
        optionMeanings: picks.map((p) => p.meaning),
        optionWords: words,
        confusablePartner: partner,
      });
    }

    case 'EN_ZH': {
      const correct = meaningWithPos(word);
      const picks = optionPicks(word, allWords, confusePool, 'EN_ZH', random, varyDistractors);
      const options = picks.map((p) => p.value);
      return makeQuizItem(word, word.word, correct, {
        options,
        correctOption: options.indexOf(correct),
        mode,
        optionWords: picks.map((p) => p.word),
      });
    }

    case 'LISTEN_ZH': {
      const correct = meaningWithPos(word);
      const picks = optionPicks(word, allWords, confusePool, 'EN_ZH', random, varyDistractors);
      const options = picks.map((p) => p.value);
      return makeQuizItem(word, '点这里再听一遍', correct, {
        options,
        correctOption: options.indexOf(correct),
        mode,
        optionWords: picks.map((p) => p.word),
      });
    }

    case 'ZH_EN': {
      const correct = word.word;
      const picks = optionPicks(word, allWords, confusePool, 'ZH_EN', random, varyDistractors);
      const options = picks.map((p) => p.value);
      return makeQuizItem(word, meaningWithPos(word), correct, {
        options,
        correctOption: options.indexOf(correct),
        mode,
        optionMeanings: picks.map((p) => p.meaning),
        optionWords: picks.map((p) => p.word),
      });
    }

    case 'MIXED':
      // 与 Kotlin 一致：直接以 MIXED 调用 makeItem 时固定按 TTS 开启选型。
      return makeItem(
        word,
        allWords,
        pickMixed(word, true),
        random,
        confusePool,
        varyDistractors,
      );

    case 'EX_SPELL': {
      const blank = blankExample(exampleEn(word), word.word);
      if (blank === null) {
        return makeItem(word, allWords, 'EN_ZH', random, confusePool, varyDistractors);
      }
      const zh = exampleZh(word) || '把这句话补完整';
      return makeQuizItem(word, `${zh}\n${blank.line}`, blank.token, {
        spell: true,
        mode,
        accept: [word.word],
        longPrompt: true,
      });
    }

    case 'FORM': {
      const form = WordForms.questionFor(word);
      if (form === null) {
        return makeItem(word, allWords, 'ZH_EN_SPELL', random, confusePool, varyDistractors);
      }
      return makeQuizItem(word, `「${word.word}」的${form.label}`, form.answer, {
        spell: true,
        mode,
        accept: form.accept,
      });
    }

    case 'PHRASE_DISTINCTION':
    case 'RARE_MEANING':
      return makeItem(word, allWords, 'EN_ZH', random, confusePool, varyDistractors);

    default:
      return makeItem(word, allWords, 'EN_ZH', random, confusePool, varyDistractors);
  }
}

/**
 * 构建一批题目：先按模式筛词，再逐题调用 `makeItem`。
 * `MIXED` 时每个词的题型由 `pickMixed(word, ttsEnabled, allowRichModes)` 稳定决定。
 */
function buildItems(
  words: readonly Word[],
  allWords: readonly Word[],
  mode: PracticeMode,
  random: RandomFn = Math.random,
  ttsEnabled = true,
  allowRichModes = true,
  varyDistractors = true,
  confusePool: Pool = new Pool(allWords),
): QuizItem[] {
  if (words.length === 0) return [];
  const effectiveMode: PracticeMode =
    !allowRichModes && (mode === 'EX_SPELL' || mode === 'FORM') ? 'EN_ZH' : mode;
  return words.map((word) => {
    const itemMode: PracticeMode =
      effectiveMode === 'MIXED' ? pickMixed(word, ttsEnabled, allowRichModes) : effectiveMode;
    return makeItem(word, allWords, itemMode, random, confusePool, varyDistractors);
  });
}

/** 构建一整套练习（选择词 + 出题）。`confusePool` 只建一次以支撑 8.5k 词库。 */
function build(
  pool: readonly Word[],
  allWords: readonly Word[],
  count: number,
  mode: PracticeMode,
  random: RandomFn = Math.random,
  ttsEnabled = true,
  allowRichModes = true,
  varyDistractors = true,
): QuizItem[] {
  const selected = selectWords(pool, count, mode, random, allowRichModes);
  if (selected.length === 0) return [];
  const confusePool = new Pool(allWords);
  return buildItems(
    selected,
    allWords,
    mode,
    random,
    ttsEnabled,
    allowRichModes,
    varyDistractors,
    confusePool,
  );
}

export const QuizEngine = {
  OPTION_COUNT,
  BLANK,
  FAST_ANSWER_MS,
  MIXED_MODES,
  MIXED_MODES_NO_TTS,
  BASIC_MIXED_MODES,
  BASIC_MIXED_MODES_NO_TTS,
  build,
  selectWords,
  buildItems,
  pickMixed,
  makeItem,
  blankExample,
  isAcceptable,
  normalize,
  isCorrect,
  hint,
  isFast,
  diagnose,
  editDistance: TextDistance.editDistance,
  similarLength: TextDistance.similarLength,
};

export default QuizEngine;
