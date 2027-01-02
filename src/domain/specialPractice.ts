/**
 * 词组辨析 & 熟词僻义内置题库加载与出题（1:1 移植 Android `SpecialPracticeLoader.kt`）。
 *
 * Web 端 domain 层为纯函数：输入 JSON 字符串（由 data 层 fetch `/data/*.json` 后传入），
 * 不直接访问文件系统或网络。词组/僻义题与当前词库解耦，**始终使用负数合成 ID**（审计 F-03）：
 *  - 词组辨析：`-(1000 + groupIdx * 10 + itemIdx)`（按题库位置稳定）；
 *  - 熟词僻义：`-(10000 + entryIdx)`。
 * 这样答错短语/僻义不会污染母词（同名词）的错题/复习/星标记录，也不会因同组共用 word.id 发生去重冲突。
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
  type PhraseFilterCounts,
  type PhraseProgressRow,
  type PhraseScope,
  type PhraseStatusFilter,
  type CollocationCategory,
  type CollocationEntry,
  COLLOCATION_CATEGORIES,
  collocationCategoryFromCode,
  isPhraseActiveMistake,
  type QuizItem,
  type RandomFn,
  type RareMeaningEntry,
  type Word,
} from './models';
import { normalizeWord } from './confusable';
import { QuizEngine } from './quizEngine';

export type { PhraseEntry, PhraseGroup, RareMeaningEntry, CollocationEntry };

export const KIND_COLLOCATION = 'collocation';
export const KIND_PHRASE_GROUP = 'phrase_group';

const SLUG_SEPARATOR = /[^a-z0-9]+/g;

export function phraseGroupKey(en: string): string {
  return (
    'phr_' +
    en
      .trim()
      .toLowerCase()
      .replace(SLUG_SEPARATOR, '_')
      .replace(/^_+|_+$/g, '')
  );
}

/** 解析 `collocations.json`：校验字段、分类与 ≥3 个不重复干扰项。 */
export function parseCollocations(json: string): CollocationEntry[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new TypeError('parseCollocations: expected a JSON array');
  }
  const seenIds = new Set<string>();
  const out: CollocationEntry[] = [];
  for (const raw of parsed) {
    if (raw === null || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const id = trimField(obj.id);
    const catRaw = trimField(obj.cat) || trimField(obj.category);
    const category = collocationCategoryFromCode(catRaw);
    const en = trimField(obj.en);
    const zh = trimField(obj.zh);
    const blank = trimField(obj.blank);
    const exEn = trimField(obj.exEn);
    const exZh = trimField(obj.exZh);
    const tip = trimField(obj.tip);
    const rawDistractors = Array.isArray(obj.distractors) ? obj.distractors : [];
    const distractors = rawDistractors.map((d) => trimField(d)).filter((d) => d.length > 0);
    const alts = new Set<string>();
    for (const d of distractors) {
      if (d.toLowerCase() !== blank.toLowerCase()) alts.add(d.toLowerCase());
    }
    if (
      id &&
      !seenIds.has(id) &&
      en &&
      zh &&
      blank &&
      exEn.includes(QuizEngine.BLANK) &&
      category !== 'ALL' &&
      alts.size >= QuizEngine.OPTION_COUNT - 1
    ) {
      seenIds.add(id);
      out.push({ id, category, en, zh, blank, distractors, exEn, exZh, tip });
    }
  }
  return out;
}

interface PhraseCandidate {
  key: string;
  entry: PhraseEntry;
  group: PhraseGroup | null;
  collocation: CollocationEntry | null;
  groupIdx: number;
  itemIdx: number;
}

function phraseCandidates(
  collocations: readonly CollocationEntry[],
  groups: readonly PhraseGroup[],
  scope: PhraseScope,
  category: CollocationCategory,
): PhraseCandidate[] {
  const out: PhraseCandidate[] = [];
  const seen = new Set<string>();
  if (scope !== 'PHRASE_GROUP') {
    collocations.forEach((c, idx) => {
      if (category !== 'ALL' && c.category !== category) return;
      if (seen.has(c.id)) return;
      seen.add(c.id);
      out.push({
        key: c.id,
        entry: { en: c.en, zh: c.zh, exEn: c.exEn, exZh: c.exZh },
        group: null,
        collocation: c,
        groupIdx: 0,
        itemIdx: idx,
      });
    });
  }
  if (scope !== 'COLLOCATION' && (scope === 'PHRASE_GROUP' || category === 'ALL')) {
    groups.forEach((group, gIdx) => {
      group.items.forEach((entry, iIdx) => {
        const key = phraseGroupKey(entry.en);
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ key, entry, group, collocation: null, groupIdx: gIdx, itemIdx: iIdx });
      });
    });
  }
  return out;
}

export function computePhraseFilterCounts(
  collocations: readonly CollocationEntry[],
  groups: readonly PhraseGroup[],
  scope: PhraseScope = 'ALL',
  category: CollocationCategory = 'ALL',
  progressMap: ReadonlyMap<string, PhraseProgressRow> = new Map(),
  keepMistakesPermanently = false,
): PhraseFilterCounts {
  const basePool = phraseCandidates(collocations, groups, scope, 'ALL');
  const activePool = phraseCandidates(collocations, groups, scope, category);
  const byCategory: Record<CollocationCategory, number> = {
    ALL: basePool.length,
    VERB: 0,
    ADJ: 0,
    PREP: 0,
    NOUN: 0,
  };
  for (const cat of COLLOCATION_CATEGORIES) {
    if (cat === 'ALL') continue;
    byCategory[cat] = basePool.filter((c) => c.collocation?.category === cat).length;
  }
  return {
    total: activePool.length,
    mistakes: activePool.filter((c) => isPhraseActiveMistake(progressMap.get(c.key), keepMistakesPermanently)).length,
    starred: activePool.filter((c) => progressMap.get(c.key)?.starred === true).length,
    byCategory,
  };
}

export interface PhraseBuildOptions {
  statusFilter?: PhraseStatusFilter;
  progressMap?: ReadonlyMap<string, PhraseProgressRow>;
  keepMistakesPermanently?: boolean;
  onlyKeys?: ReadonlySet<string> | null;
  random?: RandomFn;
}

function collocationAlternatives(entry: CollocationEntry): string[] {
  const seen = new Set<string>([entry.blank.toLowerCase()]);
  const out: string[] = [];
  for (const d of entry.distractors) {
    const k = d.toLowerCase();
    if (!d || seen.has(k)) continue;
    seen.add(k);
    out.push(d);
  }
  return out;
}

function buildPhraseItemsInternal(
  pool: PhraseCandidate[],
  count: number,
  mode: 'PHRASE_DISTINCTION' | 'COLLOCATION' | 'PHRASE_FLASHCARD',
  options: PhraseBuildOptions,
): QuizItem[] {
  if (pool.length === 0 || count <= 0) return [];
  const random = options.random ?? Math.random;
  const statusFilter = options.statusFilter ?? 'ALL';
  const progressMap = options.progressMap ?? new Map<string, PhraseProgressRow>();
  const keepForever = options.keepMistakesPermanently ?? false;
  const onlyKeys = options.onlyKeys ?? null;

  const eligible = pool.filter((candidate) => {
    const prog = progressMap.get(candidate.key);
    if (onlyKeys && !onlyKeys.has(candidate.key)) return false;
    if (statusFilter === 'STARRED') return prog?.starred === true;
    if (statusFilter === 'MISTAKES') return isPhraseActiveMistake(prog, keepForever);
    return true;
  });
  const mixed = shuffled(eligible, random);
  const priority: PhraseCandidate[] = [];
  const rest: PhraseCandidate[] = [];
  for (const item of mixed) {
    const p = progressMap.get(item.key);
    if (!p || (p.correctCount === 0 && p.wrongCount === 0) || isPhraseActiveMistake(p, keepForever)) {
      priority.push(item);
    } else {
      rest.push(item);
    }
  }
  const flashcard = mode === 'PHRASE_FLASHCARD';
  return [...priority, ...rest].slice(0, count).map((cand, idx) => {
    const { key, entry, group, collocation, groupIdx, itemIdx } = cand;
    const blank = collocation?.blank ?? entry.en;
    const groupOptions =
      flashcard || !group
        ? []
        : shuffled(
            [
              entry,
              ...shuffled(
                group.items.filter((it) => it.en !== entry.en),
                random,
              ).slice(0, QuizEngine.OPTION_COUNT - 1),
            ],
            random,
          );
    const optionsList =
      !flashcard && collocation
        ? shuffled(
            [blank, ...shuffled(collocationAlternatives(collocation), random).slice(0, QuizEngine.OPTION_COUNT - 1)],
            random,
          )
        : groupOptions.map((it) => it.en);
    const syntheticId = collocation
      ? -(20000 + idx)
      : -(1000 + groupIdx * 10 + itemIdx);
    const word = createWord({
      id: syntheticId,
      bookId: -1,
      ord: collocation ? idx + 1 : groupIdx * 10 + itemIdx + 1,
      word: entry.en,
      pos: collocation ? collocation.category : 'phr.',
      meaning: entry.zh,
      starred: false,
      example: `${entry.exEn.split(QuizEngine.BLANK).join(blank)}${EXAMPLE_SEP}${entry.exZh}`,
    });
    return makeQuizItem(
      word,
      flashcard ? entry.en : `${entry.exZh}\n${entry.exEn}`,
      flashcard ? entry.zh : blank,
      {
        options: optionsList,
        correctOption: optionsList.indexOf(blank),
        mode,
        longPrompt: !flashcard,
        optionMeanings: groupOptions.map((it) => it.zh),
        flashcard,
        phraseGroup: group,
        phraseAnswer: group ? entry : null,
        phraseKey: key,
        phraseKind: group ? KIND_PHRASE_GROUP : KIND_COLLOCATION,
        collocation,
        phraseStarred: progressMap.get(key)?.starred === true,
      },
    );
  });
}

export function buildCollocationQuizItems(
  entries: readonly CollocationEntry[],
  count: number,
  category: CollocationCategory = 'ALL',
  options: PhraseBuildOptions = {},
): QuizItem[] {
  const valid = entries.filter((e) => collocationAlternatives(e).length >= QuizEngine.OPTION_COUNT - 1);
  return buildPhraseItemsInternal(
    phraseCandidates(valid, [], 'COLLOCATION', category),
    count,
    'COLLOCATION',
    options,
  );
}

export function buildPhraseFlashcardItems(
  collocations: readonly CollocationEntry[],
  groups: readonly PhraseGroup[],
  count: number,
  scope: PhraseScope = 'ALL',
  category: CollocationCategory = 'ALL',
  options: PhraseBuildOptions = {},
): QuizItem[] {
  return buildPhraseItemsInternal(
    phraseCandidates(collocations, groups, scope, category),
    count,
    'PHRASE_FLASHCARD',
    options,
  );
}

/** 保留参数以兼容调用方/测试；rc5 起词组/僻义题不再复用母词 ID。 */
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
 * 始终使用合成 Word：id=-(1000 + groupIdx*10 + itemIdx)、bookId=-1、ord=groupIdx*10+itemIdx+1、
 * pos='phr.'、meaning=zh，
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
  const groupIndex = new Map<PhraseGroup, number>();
  groups.forEach((group, idx) => groupIndex.set(group, idx));
  return picked.map((pair) => {
    const { group, entry: answer } = pair;
    const others = shuffled(
      group.items.filter((it) => it.en !== answer.en),
      random,
    ).slice(0, QuizEngine.OPTION_COUNT - 1);
    const optionsEntries = shuffled([answer, ...others], random);
    const gIdx = groupIndex.get(group) ?? 0;
    const iIdx = Math.max(0, group.items.findIndex((it) => it.en === answer.en));
    const word: Word = createWord({
      id: -(1000 + gIdx * 10 + iIdx),
      bookId: -1,
      ord: gIdx * 10 + iIdx + 1,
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
 * 始终合成 Word：id=-(10000 + entryIdx)、bookId=-1、ord=entryIdx+1、pos=rarePos、meaning=rareZh、
 * example=`exEn || exZh`（避免污染同名词的错题/复习/星标）。
 */
export function buildRareMeaningQuizItems(
  entries: readonly RareMeaningEntry[],
  count: number,
  wordsByNorm: WordsByNorm,
  random: RandomFn = Math.random,
): QuizItem[] {
  if (entries.length === 0 || count <= 0) return [];
  const picked = shuffled(entries, random).slice(0, count);
  const entryIndex = new Map<RareMeaningEntry, number>();
  entries.forEach((entry, idx) => entryIndex.set(entry, idx));
  return picked.map((entry) => {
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
    const eIdx = entryIndex.get(entry) ?? 0;
    const word: Word = createWord({
      id: -(10000 + eIdx),
      bookId: -1,
      ord: eIdx + 1,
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
  parseCollocations,
  phraseGroupKey,
  computePhraseFilterCounts,
  buildPhraseQuizItems,
  buildCollocationQuizItems,
  buildPhraseFlashcardItems,
  buildRareMeaningQuizItems,
  rareWithPos,
  meaningTokens,
};

export default SpecialPracticeLoader;
