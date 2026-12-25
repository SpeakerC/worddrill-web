/**
 * 词组辨析 & 熟词僻义内置题库加载与出题（1:1 移植 Android `SpecialPracticeLoader.kt`）。
 *
 * Web 端 domain 层为纯函数：输入 JSON 字符串（由 data 层 fetch `/data/*.json` 后传入），
 * 不直接访问文件系统或网络。词组/僻义题与当前词库解耦；若 `wordsByNorm` 中存在同名词，
 * 则复用该词的正 ID（联动星标/笔记/进度），否则使用负数合成 ID：
 *  - 词组辨析：`-(idx + 1)`（idx 为本次生成题目的下标，从 0 起）；
 *  - 熟词僻义：`-(10000 + idx)`。
 * 负数合成 ID 不写错题/复习/练习记录（由会话/数据层按负 ID 处理，仅累计 daily）。
 */

import {
  EXAMPLE_SEP,
  createRareMeaningEntry,
  createWord,
  makeQuizItem,
  shuffled,
  type PhraseEntry,
  type PhraseGroup,
  type QuizItem,
  type RandomFn,
  type RareMeaningEntry,
  type Word,
} from './models';
import { normalizeWord } from './confusable';
import { QuizEngine } from './quizEngine';

export type { PhraseEntry, PhraseGroup, RareMeaningEntry };

/** `wordsByNorm` 允许 Map 或普通对象（key 建议用 `normalizeWord(word)` / `normalizeWordsMap` 生成）。 */
export type WordsByNorm = ReadonlyMap<string, Word> | Readonly<Record<string, Word | undefined>>;

/**
 * 把词库列表构造成 `wordsByNorm`：key 为 `Confuse.normalizeWord(word.word)`。
 * 同名（归一化后相同）后出现的覆盖先出现的（与 Kotlin `associateBy` 一致）。
 */
export function normalizeWordsMap(words: Iterable<Word>): Map<string, Word> {
  const map = new Map<string, Word>();
  for (const w of words) map.set(normalizeWord(w.word), w);
  return map;
}

function lookupWord(wordsByNorm: WordsByNorm, raw: string): Word | undefined {
  const normalized = normalizeWord(raw);
  const lower = raw.trim().toLowerCase();
  const keys = normalized === lower ? [normalized] : [normalized, lower];
  if (wordsByNorm instanceof Map) {
    for (const key of keys) {
      const hit = wordsByNorm.get(key);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  const record = wordsByNorm as Readonly<Record<string, Word | undefined>>;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const hit = record[key];
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/** `rarePos` 非空时为 `rarePos + ' ' + rareZh`，否则即 `rareZh`。 */
export function rareWithPos(entry: Pick<RareMeaningEntry, 'rarePos' | 'rareZh'>): string {
  const pos = (entry.rarePos ?? '').trim();
  return pos ? `${pos} ${entry.rareZh}` : entry.rareZh;
}

function entryRareWithPos(entry: RareMeaningEntry): string {
  return entry.rareWithPos ?? rareWithPos(entry);
}

function trimField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : String(value).trim();
}

/**
 * 解析 `phrase_groups.json`：只保留 head 非空且 items ≥ 4 的组；
 * 组内条目字段 en/zh/exEn/exZh 全部 trim。
 */
export function parsePhraseGroups(json: string): PhraseGroup[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new TypeError('parsePhraseGroups: expected a JSON array');
  }
  const groups: PhraseGroup[] = [];
  for (const rawGroup of parsed) {
    if (rawGroup === null || typeof rawGroup !== 'object') continue;
    const obj = rawGroup as Record<string, unknown>;
    const head = trimField(obj.head);
    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    const items: PhraseEntry[] = [];
    for (const rawItem of rawItems) {
      if (rawItem === null || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      items.push({
        en: trimField(item.en),
        zh: trimField(item.zh),
        exEn: trimField(item.exEn),
        exZh: trimField(item.exZh),
      });
    }
    if (head.length > 0 && items.length >= 4) {
      groups.push({ head, items });
    }
  }
  return groups;
}

/**
 * 解析 `rare_meanings.json`：字段 w/common/rarePos(可选)/rareZh/exEn/exZh 全部 trim；
 * 只保留 w 与 rareZh 均非空的条目；自动计算 `rareWithPos`。
 */
export function parseRareMeanings(json: string): RareMeaningEntry[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new TypeError('parseRareMeanings: expected a JSON array');
  }
  const out: RareMeaningEntry[] = [];
  for (const rawEntry of parsed) {
    if (rawEntry === null || typeof rawEntry !== 'object') continue;
    const obj = rawEntry as Record<string, unknown>;
    const word = trimField(obj.w);
    const common = trimField(obj.common);
    const rarePos = trimField(obj.rarePos);
    const rareZh = trimField(obj.rareZh);
    const exEn = trimField(obj.exEn);
    const exZh = trimField(obj.exZh);
    if (word.length > 0 && rareZh.length > 0) {
      out.push(createRareMeaningEntry({ word, common, rarePos, rareZh, exEn, exZh }));
    }
  }
  return out;
}

/**
 * 切分中文释义 token：去掉英文/词性/括号/点号，按 `；;，,、空格` 切分并去空。
 * 用于僻义干扰项过滤（排除与 common 释义、正确答案释义重叠的释义）。
 */
export function meaningTokens(raw: string): Set<string> {
  return new Set(
    raw
      .replace(/[a-zA-Z.（）()\[\]\/]+/g, ' ')
      .split(/[；;，,、 ]/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0),
  );
}

/**
 * 构建词组辨析题：
 * 随机抽 count 个 (group, answer) 对；每题选项 = 正确答案 + 同组其余 3 条（打乱），
 * 题干 = `exZh\nexEn`（保留挖空），答后通过 `phraseGroup` 展示整组对比。
 * 若当前词库存在 head 同名词（`wordsByNorm`），复用其 Word（含正 ID/星标等）；
 * 否则使用合成 Word：id=-(idx+1)、bookId=-1、ord=idx+1、pos='phr.'、meaning=zh，
 * example 为 `exEn 填回答案 || exZh`。
 */
export function buildPhraseQuizItems(
  groups: readonly PhraseGroup[],
  count: number,
  wordsByNorm: WordsByNorm,
  random: RandomFn = Math.random,
): QuizItem[] {
  if (groups.length === 0 || count <= 0) return [];
  const allPairs: Array<{ group: PhraseGroup; entry: PhraseEntry }> = [];
  for (const group of groups) {
    for (const entry of group.items) allPairs.push({ group, entry });
  }
  const picked = shuffled(allPairs, random).slice(0, count);
  return picked.map((pair, idx) => {
    const { group, entry: answer } = pair;
    const others = shuffled(
      group.items.filter((it) => it.en !== answer.en),
      random,
    ).slice(0, QuizEngine.OPTION_COUNT - 1);
    const optionsEntries = shuffled([answer, ...others], random);
    const matchedWord = lookupWord(wordsByNorm, group.head);
    const word: Word =
      matchedWord ??
      createWord({
        id: -(idx + 1),
        bookId: -1,
        ord: idx + 1,
        word: answer.en,
        pos: 'phr.',
        meaning: answer.zh,
        starred: false,
        example: `${answer.exEn.split(QuizEngine.BLANK).join(answer.en)}${EXAMPLE_SEP}${answer.exZh}`,
      });
    const options = optionsEntries.map((it) => it.en);
    return makeQuizItem(word, `${answer.exZh}\n${answer.exEn}`, answer.en, {
      options,
      correctOption: optionsEntries.findIndex((it) => it.en === answer.en),
      mode: 'PHRASE_DISTINCTION',
      longPrompt: true,
      optionMeanings: optionsEntries.map((it) => it.zh),
      phraseGroup: group,
      phraseAnswer: answer,
    });
  });
}

/**
 * 构建熟词僻义题：
 * 随机抽 count 条；干扰项从其它条目中筛掉「与 common 释义或正确答案释义有 token 重叠」者，
 * 再打乱、按 rareWithPos 去重、取 3 条；正确答案 + 干扰项整体打乱。
 * 若当前词库存在同名词，复用其 Word；否则合成 Word：id=-(10000+idx)、bookId=-1、
 * ord=idx+1、pos=rarePos、meaning=rareZh、example=`exEn || exZh`。
 */
export function buildRareMeaningQuizItems(
  entries: readonly RareMeaningEntry[],
  count: number,
  wordsByNorm: WordsByNorm,
  random: RandomFn = Math.random,
): QuizItem[] {
  if (entries.length === 0 || count <= 0) return [];
  const picked = shuffled(entries, random).slice(0, count);
  return picked.map((entry, idx) => {
    const commonTokens = meaningTokens(entry.common);
    const answerTokens = meaningTokens(entry.rareZh);
    const entryRare = entryRareWithPos(entry);
    const eligible = entries.filter((candidate) => {
      if (candidate.word.toLowerCase() === entry.word.toLowerCase()) return false;
      if (entryRareWithPos(candidate) === entryRare) return false;
      const candTokens = meaningTokens(candidate.rareZh);
      for (const t of candTokens) {
        if (commonTokens.has(t) || answerTokens.has(t)) return false;
      }
      return true;
    });
    const seenRare = new Set<string>();
    const distractors: string[] = [];
    for (const candidate of shuffled(eligible, random)) {
      if (distractors.length >= QuizEngine.OPTION_COUNT - 1) break;
      const value = entryRareWithPos(candidate);
      if (seenRare.has(value)) continue;
      seenRare.add(value);
      distractors.push(value);
    }
    const options = shuffled([entryRare, ...distractors], random);
    const matchedWord = lookupWord(wordsByNorm, entry.word);
    const word: Word =
      matchedWord ??
      createWord({
        id: -(10000 + idx),
        bookId: -1,
        ord: idx + 1,
        word: entry.word,
        pos: entry.rarePos,
        meaning: entry.rareZh,
        starred: false,
        example: `${entry.exEn}${EXAMPLE_SEP}${entry.exZh}`,
      });
    return makeQuizItem(word, `${entry.word}\n${entry.exEn}`, entryRare, {
      options,
      correctOption: options.indexOf(entryRare),
      mode: 'RARE_MEANING',
      longPrompt: true,
      rareEntry: entry,
    });
  });
}

export const SpecialPracticeLoader = {
  parsePhraseGroups,
  parseRareMeanings,
  buildPhraseQuizItems,
  buildRareMeaningQuizItems,
  rareWithPos,
  meaningTokens,
};

export default SpecialPracticeLoader;
