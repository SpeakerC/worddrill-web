/**
 * WordDrill Next · 词库索引与智能出题器（1:1 移植 Android `domain/next/NextCatalog.kt` v2.2.6）。
 *
 * 包含：
 * - 紧凑数组格式 `wd-next-v2` 解析（与 `scripts/build-next-data.mjs` 对应）；
 * - `findWord`：支持所有格剥离、屈折词形还原、英美拼写变体双向查找；
 * - 7 种题型的干扰项加权挑选（同词不同义项优先、词形匹配、编辑距离、语义重合度、CEFR 接近度、词频带接近度）。
 */

import { shuffled, type RandomFn } from '../models';
import {
  hasEnglishDefinition,
  parseNextCefrLevel,
  type NextBookId,
  type NextCefrLevel,
  type NextExample,
  type NextPhrase,
  type NextQuestion,
  type NextSense,
  type NextWord,
} from './nextModels';

const ENGLISH_RE = /[a-z]+/g;
const NON_CHINESE_RE = /[^\u3400-\u9fff]/g;
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'with', 'into', 'as', 'or', 'and', 'is', 'be',
  'someone', 'something',
]);
const CLOZE_STOP_WORDS = new Set([
  ...STOP_WORDS,
  'person', 'thing', 'people', 'things', 'make', 'made', 'use', 'used', 'using', 'way', 'ways',
  'do', 'does', 'did', 'done', 'being', 'having', 'have', 'has', 'had', 'can', 'will', 'would',
  'could', 'should', 'may', 'might', 'must', 'that', 'this', 'these', 'those', 'which', 'who',
  'whom', 'whose', 'what', 'when', 'where', 'why', 'how', 'from', 'by', 'at', 'it', 'its', 'they',
  'them', 'their', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'we', 'us', 'our', 'not', 'no',
  'very', 'more', 'most', 'less', 'also', 'just', 'only', 'even',
]);
const FAMILY_SUFFIXES = new Set(['able', 'ible', 'ment', 'ness', 'tion', 'sion', 'ally', 'less']);

const TOKEN_ALIASES: Record<string, string> = {
  an: 'a', cannot: 'can', were: 'be', us: 'we', towards: 'toward', toothed: 'tooth',
  flavor: 'flavour', flavour: 'flavor', judgment: 'judgement', judgement: 'judgment',
  theater: 'theatre', theatre: 'theater', centimeter: 'centimetre', centimeters: 'centimetres',
  centimetre: 'centimeter', centimetres: 'centimeters', disc: 'disk', disk: 'disc',
  math: 'maths', maths: 'math', color: 'colour', colour: 'color', honor: 'honour', honour: 'honor',
  favor: 'favour', favour: 'favor', labor: 'labour', labour: 'labor', humor: 'humour', humour: 'humor',
  neighbor: 'neighbour', neighbour: 'neighbor', center: 'centre', centre: 'center',
  meter: 'metre', metre: 'meter', liter: 'litre', litre: 'liter', gray: 'grey', grey: 'gray',
  defense: 'defence', defence: 'defense', offense: 'offence', offence: 'offense',
  license: 'licence', licence: 'license', practice: 'practise', practise: 'practice',
  catalog: 'catalogue', catalogue: 'catalog', dialog: 'dialogue', dialogue: 'dialog',
  program: 'programme', programme: 'program', traveler: 'traveller', traveller: 'traveler',
  traveling: 'travelling', travelling: 'traveling', traveled: 'travelled', travelled: 'traveled',
  organize: 'organise', organise: 'organize', realize: 'realise', realise: 'realize',
  recognize: 'recognise', recognise: 'recognize', analyze: 'analyse', analyse: 'analyze',
};

function spellingVariants(token: string): string[] {
  const out: string[] = [];
  const alias = TOKEN_ALIASES[token];
  if (alias) out.push(alias);
  if (token.length >= 5) {
    if (token.endsWith('ize')) out.push(`${token.slice(0, -3)}ise`);
    if (token.endsWith('ise')) out.push(`${token.slice(0, -3)}ize`);
    if (token.endsWith('ized')) out.push(`${token.slice(0, -4)}ised`);
    if (token.endsWith('ised')) out.push(`${token.slice(0, -4)}ized`);
    if (token.endsWith('izing')) out.push(`${token.slice(0, -5)}ising`);
    if (token.endsWith('ising')) out.push(`${token.slice(0, -5)}izing`);
    if (token.endsWith('izes')) out.push(`${token.slice(0, -4)}ises`);
    if (token.endsWith('ises')) out.push(`${token.slice(0, -4)}izes`);
    if (token.endsWith('yze')) out.push(`${token.slice(0, -3)}yse`);
    if (token.endsWith('yse')) out.push(`${token.slice(0, -3)}yze`);
    if (token.endsWith('our')) out.push(`${token.slice(0, -3)}or`);
    if (token.endsWith('ours')) out.push(`${token.slice(0, -4)}ors`);
    if (token.endsWith('or')) out.push(`${token.slice(0, -2)}our`);
    if (token.endsWith('ors')) out.push(`${token.slice(0, -3)}ours`);
    if (token.endsWith('er')) out.push(`${token.slice(0, -2)}re`);
    if (token.endsWith('ers')) out.push(`${token.slice(0, -3)}res`);
    if (token.endsWith('re')) out.push(`${token.slice(0, -2)}er`);
    if (token.endsWith('res')) out.push(`${token.slice(0, -3)}ers`);
  }
  return out;
}

function lookupCandidates(token: string): string[] {
  const out = new Set<string>(spellingVariants(token));
  const len = token.length;
  if (len >= 4 && token.endsWith('ly')) {
    if (len > 6 && token.endsWith('ically')) out.add(token.slice(0, -4));
    if (len > 4 && token.endsWith('ily')) out.add(`${token.slice(0, -3)}y`);
    if (len > 4 && token.endsWith('bly')) out.add(`${token.slice(0, -1)}e`);
    if (len > 4 && token.endsWith('lly')) out.add(token.slice(0, -2));
    out.add(token.slice(0, -2));
    out.add(`${token.slice(0, -2)}e`);
    out.add(`${token.slice(0, -1)}e`);
    for (const stem of Array.from(out)) {
      for (const v of spellingVariants(stem)) out.add(v);
    }
  }
  if (len > 3) {
    if (token.endsWith('ies') && len > 4) out.add(`${token.slice(0, -3)}y`);
    if (token.endsWith('es')) {
      out.add(token.slice(0, -2));
      out.add(token.slice(0, -1));
    }
    if (token.endsWith('s') && !token.endsWith('ss')) out.add(token.slice(0, -1));
    if (token.endsWith('ied') && len > 4) out.add(`${token.slice(0, -3)}y`);
    if (token.endsWith('ed') && len > 4) {
      out.add(token.slice(0, -2));
      out.add(token.slice(0, -1));
      if (len > 5 && token[len - 3] === token[len - 4]) out.add(token.slice(0, -3));
    }
    if (token.endsWith('ing') && len > 5) {
      out.add(token.slice(0, -3));
      out.add(`${token.slice(0, -3)}e`);
      if (len > 6 && token[len - 4] === token[len - 5]) out.add(token.slice(0, -4));
    }
    if (token.endsWith('er') && len > 4) {
      out.add(token.slice(0, -2));
      out.add(token.slice(0, -1));
    }
    if (token.endsWith('est') && len > 5) {
      out.add(token.slice(0, -3));
      out.add(token.slice(0, -2));
    }
  }
  for (const stem of Array.from(out)) {
    for (const v of spellingVariants(stem)) out.add(v);
  }
  return Array.from(out);
}

function sameFamily(a: string, b: string): boolean {
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return (
    short.length >= 4 &&
    long.startsWith(short) &&
    (long.length - short.length <= 3 || FAMILY_SUFFIXES.has(long.slice(short.length)))
  );
}

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

function spellingScore(a: string, b: string, rows: [number[], number[], number[]]): number {
  let older = rows[0];
  let prev = rows[1];
  let row = rows[2];
  for (let j = 0; j <= a.length; j++) prev[j] = j;
  for (let i = 1; i <= b.length; i++) {
    row[0] = i;
    for (let j = 1; j <= a.length; j++) {
      const cost = b[i - 1] === a[j - 1] ? 0 : 1;
      let val = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && b[i - 1] === a[j - 2] && b[i - 2] === a[j - 1]) {
        val = Math.min(val, older[j - 2]! + 1);
      }
      row[j] = val;
    }
    const reuse = older;
    older = prev;
    prev = row;
    row = reuse;
  }
  const width = Math.max(a.length, b.length) || 1;
  return (
    0.55 * (1 - prev[a.length]! / width) +
    0.05 * Math.min(4, commonPrefixLen(a, b)) +
    (0.1 * Math.min(3, commonSuffixLen(a, b))) / 3 +
    0.15 * (1 - Math.abs(a.length - b.length) / width)
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeLower(text: string, stop: Set<string>): Set<string> {
  const out = new Set<string>();
  const matches = text.match(ENGLISH_RE);
  if (!matches) return out;
  for (const m of matches) {
    if (!stop.has(m)) out.add(m);
  }
  return out;
}

type ChoiceStyle = 'DEFINITION_CHOICE' | 'WORD_CHOICE' | 'CLOZE_CHOICE';
type FormShape = 'BASE' | 'ING' | 'ED' | 'ES_S' | 'IER' | 'IEST' | 'OTHER';

interface MeaningEntry {
  sense: NextSense;
  level: NextCefrLevel | null;
  head: string;
  definition: string;
  tokens: Set<string>;
  clozeTokens: Set<string>;
  chinese: string;
}

interface PhraseEntry {
  word: NextWord;
  phrase: NextPhrase;
  def: string;
  defLower: string;
  chinese: string;
  tokens: Set<string>;
}

function formShape(lemma: string, surface: string): FormShape {
  const base = lemma.trim().toLowerCase();
  const form = surface.trim().toLowerCase();
  if (form === base) return 'BASE';
  if (form.endsWith('ing') && !base.endsWith('ing')) return 'ING';
  if (form.endsWith('ed') && !base.endsWith('ed')) return 'ED';
  if (form.endsWith('est') && !base.endsWith('est')) return 'IEST';
  if (form.endsWith('er') && !base.endsWith('er')) return 'IER';
  if (form.endsWith('s') && !base.endsWith('s')) return 'ES_S';
  return 'OTHER';
}

function isSentenceStart(sentence: string, startIndex: number): boolean {
  const before = sentence.slice(0, startIndex).trimEnd();
  if (!before) return true;
  const stripped = before.replace(/["“‘'(\[]+$/g, '');
  if (!stripped) return true;
  const last = stripped[stripped.length - 1];
  return last === '.' || last === '!' || last === '?';
}

function matchCasing(text: string, sentenceStart: boolean): string {
  if (!text) return text;
  if (text.toLowerCase() === 'i') return 'I';
  const lower = text.toLowerCase();
  return sentenceStart ? lower[0]!.toUpperCase() + lower.slice(1) : lower;
}

function weightedPick<T extends { weight: number }>(pool: T[], random: RandomFn): T {
  let total = 0;
  for (const item of pool) total += item.weight;
  let draw = random() * total;
  for (const item of pool) {
    draw -= item.weight;
    if (draw < 0) return item;
  }
  return pool[pool.length - 1]!;
}

/** 紧凑JSON行结构（由 `scripts/build-next-data.mjs` 生成）。 */
export interface CompactNextLexicon {
  format: 'wd-next-v2';
  bookId: NextBookId;
  words: Array<
    [
      string, // orig_word_id
      string, // lemma_id
      string, // word
      string, // phonetic_us
      string, // phonetic_uk
      string[], // forms
      string, // cefr_level
      number, // frequency_band
      Array<[string, string, string, string | null, string, number, string, Array<[string, string]>]>, // senses
      Array<[string, string, string, string, string, string]>, // phrases
    ]
  >;
}

export class NextCatalog {
  readonly bookId: NextBookId;
  readonly words: NextWord[];
  readonly senses: NextSense[];
  readonly orderedSenses: NextSense[];
  readonly sensesById: Map<string, NextSense>;
  readonly wordsById: Map<string, NextWord>;

  private readonly byHeadword: Map<string, NextWord>;
  private readonly byForm: Map<string, NextWord | null>;
  private readonly meanings: MeaningEntry[];
  private readonly meaningsById: Map<string, MeaningEntry>;
  private readonly meaningsByDef: Map<string, MeaningEntry[]>;
  private _phraseEntries: PhraseEntry[] | null = null;
  private _phraseById: Map<string, PhraseEntry> | null = null;
  private _phraseByDef: Map<string, PhraseEntry[]> | null = null;

  constructor(bookId: NextBookId, words: NextWord[]) {
    this.bookId = bookId;
    this.words = words;
    this.wordsById = new Map();
    this.senses = [];
    this.sensesById = new Map();
    this.byHeadword = new Map();
    const formCandidates = new Map<string, NextWord[]>();

    for (const w of words) {
      this.wordsById.set(w.id, w);
      this.byHeadword.set(w.word.toLowerCase(), w);
      for (const f of w.forms) {
        const key = f.toLowerCase();
        const arr = formCandidates.get(key);
        if (arr) {
          if (!arr.some((x) => x.id === w.id)) arr.push(w);
        } else {
          formCandidates.set(key, [w]);
        }
      }
      for (const s of w.senses) {
        this.senses.push(s);
        this.sensesById.set(s.id, s);
      }
    }

    this.byForm = new Map();
    for (const [key, list] of formCandidates.entries()) {
      this.byForm.set(key, list.length === 1 ? list[0]! : null);
    }

    // 义项按「每个词的第 1 条义项 → 第 2 条义项 → ...」交错排序（对齐 Android orderedSenses）
    const indexed: Array<{ index: number; sense: NextSense }> = [];
    for (const w of words) {
      w.senses.forEach((sense, index) => indexed.push({ index, sense }));
    }
    indexed.sort((a, b) => a.index - b.index);
    this.orderedSenses = indexed.map((item) => item.sense);

    this.meanings = [];
    this.meaningsById = new Map();
    this.meaningsByDef = new Map();
    for (const sense of this.senses) {
      if (!hasEnglishDefinition(sense)) continue;
      const def = sense.definitionEn!.toLowerCase();
      const entry: MeaningEntry = {
        sense,
        level: parseNextCefrLevel(this.wordsById.get(sense.wordId)?.cefrLevel),
        head: sense.word.toLowerCase(),
        definition: def,
        tokens: tokenizeLower(def, STOP_WORDS),
        clozeTokens: tokenizeLower(def, CLOZE_STOP_WORDS),
        chinese: sense.definitionZh.replace(NON_CHINESE_RE, ''),
      };
      this.meanings.push(entry);
      this.meaningsById.set(sense.id, entry);
      const list = this.meaningsByDef.get(def);
      if (list) list.push(entry);
      else this.meaningsByDef.set(def, [entry]);
    }
  }

  private ensurePhrases(): {
    entries: PhraseEntry[];
    byId: Map<string, PhraseEntry>;
    byDef: Map<string, PhraseEntry[]>;
  } {
    if (!this._phraseEntries) {
      const entries: PhraseEntry[] = [];
      const byId = new Map<string, PhraseEntry>();
      const byDef = new Map<string, PhraseEntry[]>();
      for (const w of this.words) {
        if (w.senses.length === 0) continue;
        for (const p of w.phrases) {
          const def = p.definitionEn.trim();
          if (!def) continue;
          const defLower = def.toLowerCase();
          const pe: PhraseEntry = {
            word: w,
            phrase: p,
            def,
            defLower,
            chinese: p.definitionZh.replace(NON_CHINESE_RE, ''),
            tokens: tokenizeLower(defLower, STOP_WORDS),
          };
          entries.push(pe);
          byId.set(p.id, pe);
          const list = byDef.get(defLower);
          if (list) list.push(pe);
          else byDef.set(defLower, [pe]);
        }
      }
      this._phraseEntries = entries;
      this._phraseById = byId;
      this._phraseByDef = byDef;
    }
    return {
      entries: this._phraseEntries,
      byId: this._phraseById!,
      byDef: this._phraseByDef!,
    };
  }

  get definablePhrases(): Array<{ word: NextWord; phrase: NextPhrase }> {
    return this.ensurePhrases().entries.map((e) => ({ word: e.word, phrase: e.phrase }));
  }

  private lookupExact(key: string): NextWord | null {
    return this.byHeadword.get(key) ?? this.byForm.get(key) ?? null;
  }

  findWord(token: string): NextWord | null {
    const raw = token.trim().toLowerCase();
    if (!raw) return null;
    const exact = this.lookupExact(raw);
    if (exact) return exact;

    let base = raw;
    if (raw.endsWith("'s") || raw.endsWith('’s')) base = raw.slice(0, -2);
    else if (raw.endsWith("s'") || raw.endsWith('s’')) base = raw.slice(0, -1);
    if (!base) return null;
    if (base !== raw) {
      const baseHit = this.lookupExact(base);
      if (baseHit) return baseHit;
    }
    for (const candidate of lookupCandidates(base)) {
      const hit = this.lookupExact(candidate);
      if (hit) return hit;
    }
    return null;
  }

  search(query: string): NextWord[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.words;
    return this.words.filter(
      (w) => w.word.toLowerCase().includes(q) || w.forms.some((f) => f.toLowerCase().includes(q)),
    );
  }

  choicePhrase(question: NextQuestion, choice: string): { word: NextWord; phrase: NextPhrase } | null {
    if (!question.id.startsWith('phrase:')) return null;
    const { byId, byDef } = this.ensurePhrases();
    const correct = question.options[question.answerIndex];
    const entry =
      choice === correct
        ? byId.get(question.id.slice('phrase:'.length))
        : (() => {
            const list = byDef.get(choice.trim().toLowerCase());
            return list && list.length === 1 ? list[0] : undefined;
          })();
    return entry ? { word: entry.word, phrase: entry.phrase } : null;
  }

  choiceSense(question: NextQuestion, choice: string): NextSense | null {
    if (question.id.startsWith('phrase:')) {
      return this.choicePhrase(question, choice)?.word.senses[0] ?? null;
    }
    const correct = question.options[question.answerIndex] ?? '';
    if (question.id.startsWith('listen_word:')) {
      if (choice === correct) return this.sensesById.get(question.senseId) ?? null;
      return this.byHeadword.get(choice.toLowerCase())?.senses[0] ?? null;
    }
    if (question.id.startsWith('cloze_choice:')) {
      if (choice.toLowerCase() === correct.toLowerCase()) {
        return this.sensesById.get(question.senseId) ?? null;
      }
      const answerPos = this.sensesById.get(question.senseId)?.partOfSpeech ?? '';
      const word = this.findWord(choice);
      if (!word) return null;
      return (
        word.senses.find(
          (s) => answerPos && s.partOfSpeech.toLowerCase() === answerPos.toLowerCase(),
        ) ??
        word.senses[0] ??
        null
      );
    }
    if (choice === correct) return this.sensesById.get(question.senseId) ?? null;
    const list = this.meaningsByDef.get(choice.toLowerCase());
    return list && list.length === 1 ? list[0]!.sense : null;
  }

  choiceTranslation(question: NextQuestion, choice: string): string | null {
    if (question.id.startsWith('phrase:')) {
      const zh = this.choicePhrase(question, choice)?.phrase.definitionZh;
      return zh && zh.length > 0 ? zh : null;
    }
    const sense = this.choiceSense(question, choice);
    if (!sense) return null;
    if (question.id.startsWith('listen_word:') || question.id.startsWith('cloze_choice:')) {
      return sense.definitionZh;
    }
    return sense.definitionZh.length > 0 ? sense.definitionZh : null;
  }

  private overlap(a: MeaningEntry, b: MeaningEntry): number {
    let common = 0;
    for (const t of a.tokens) if (b.tokens.has(t)) common++;
    const denom = Math.max(1, a.tokens.size + b.tokens.size - common);
    return common / denom;
  }

  private clozeOverlap(a: MeaningEntry, b: MeaningEntry): number {
    if (a.clozeTokens.size === 0 || b.clozeTokens.size === 0) return 0;
    let common = 0;
    for (const t of a.clozeTokens) if (b.clozeTokens.has(t)) common++;
    const denom = Math.max(1, a.clozeTokens.size + b.clozeTokens.size - common);
    return common / denom;
  }

  private conflicts(
    a: MeaningEntry,
    b: MeaningEntry,
    allowedHead: string | null,
    similarity: number = this.overlap(a, b),
  ): boolean {
    const headConflict =
      a.head === b.head ? a.head !== allowedHead : sameFamily(a.head, b.head);
    return (
      headConflict ||
      a.sense.id === b.sense.id ||
      a.definition === b.definition ||
      similarity >= 0.6 ||
      (a.chinese.length > 0 &&
        b.chinese.length > 0 &&
        (a.chinese.includes(b.chinese) || b.chinese.includes(a.chinese)))
    );
  }

  private clozeHasMatchingForm(word: NextWord, targetShape: FormShape, pos: string): boolean {
    if (targetShape === 'BASE') return true;
    const singleForms = word.forms.filter((f) => !f.includes(' '));
    if (targetShape === 'OTHER') {
      if (pos.toLowerCase().startsWith('v')) {
        return singleForms.some((f) => {
          const s = formShape(word.word, f);
          return s === 'ED' || s === 'OTHER';
        });
      }
      return singleForms.some((f) => formShape(word.word, f) === 'OTHER');
    }
    return singleForms.some((f) => formShape(word.word, f) === targetShape);
  }

  private clozeSurfaceForm(word: NextWord, targetShape: FormShape, pos: string): string {
    if (targetShape === 'BASE') return word.word;
    const singleForms = word.forms.filter((f) => !f.includes(' '));
    if (targetShape === 'OTHER') {
      const picked = pos.toLowerCase().startsWith('v')
        ? singleForms.find((f) => formShape(word.word, f) === 'OTHER') ??
          singleForms.find((f) => formShape(word.word, f) === 'ED')
        : singleForms.find((f) => formShape(word.word, f) === 'OTHER');
      return picked ?? word.word;
    }
    return singleForms.find((f) => formShape(word.word, f) === targetShape) ?? word.word;
  }

  private distractorWeight(
    answer: MeaningEntry,
    item: MeaningEntry,
    style: ChoiceStyle,
    overlap: number,
    spelling: number,
    targetShape: FormShape,
  ): number {
    const pos = answer.sense.partOfSpeech;
    const samePos =
      pos.length > 0 && pos.toLowerCase() === item.sense.partOfSpeech.toLowerCase();
    const proximity =
      answer.level && item.level
        ? 1 / (1 + Math.abs(this.cefrOrdinal(answer.level) - this.cefrOrdinal(item.level)))
        : 0;
    const semantic = Math.max(0, 1 - Math.abs(overlap - 0.3) / 0.3);

    if (style === 'DEFINITION_CHOICE') {
      const aLen = answer.definition.length;
      const bLen = item.definition.length;
      const lengthRatio = Math.min(aLen, bLen) / Math.max(1, Math.max(aLen, bLen));
      const sameHeadBonus = answer.head === item.head ? 12 : 0;
      const score =
        sameHeadBonus +
        (samePos ? 5 : 0) +
        2 * semantic +
        2 * lengthRatio +
        proximity +
        0.4 * spelling;
      return (score + 0.5) * (score + 0.5);
    }

    if (style === 'WORD_CHOICE') {
      const score = (samePos ? 3 : 0) + 5 * spelling + proximity + 0.5 * semantic;
      return (score + 0.5) * (score + 0.5);
    }

    const candWord = this.wordsById.get(item.sense.wordId);
    const ansWord = this.wordsById.get(answer.sense.wordId);
    const formBonus =
      targetShape === 'BASE' || !candWord
        ? 0
        : targetShape === 'OTHER'
          ? this.clozeHasMatchingForm(candWord, targetShape, pos)
            ? 3
            : 0
          : this.clozeHasMatchingForm(candWord, targetShape, pos)
            ? 6
            : 0;
    const cOverlap = this.clozeOverlap(answer, item);
    const clozeSemantic = Math.max(0, 1 - Math.abs(cOverlap - 0.35) / 0.35);
    const cp = commonPrefixLen(answer.head, item.head);
    const prefixBonus = cp >= 3 ? 3.5 : cp === 2 ? 2.0 : 0;
    const maxLen = Math.max(1, Math.max(answer.head.length, item.head.length));
    const lengthClose = Math.max(0, 1 - Math.abs(answer.head.length - item.head.length) / maxLen);
    const freqProximity =
      ansWord && candWord && ansWord.frequencyBand > 0 && candWord.frequencyBand > 0
        ? 1 / (1 + Math.abs(ansWord.frequencyBand - candWord.frequencyBand))
        : 0;
    const clozeScore =
      formBonus +
      (samePos ? 6 : 0) +
      5.5 * spelling +
      prefixBonus +
      4.0 * clozeSemantic +
      1.5 * lengthClose +
      2.0 * proximity +
      freqProximity;
    const s = clozeScore + 0.5;
    return s * s * s;
  }

  private cefrOrdinal(level: NextCefrLevel): number {
    switch (level) {
      case 'A1': return 0;
      case 'A2': return 1;
      case 'B1': return 2;
      case 'B2': return 3;
      case 'C1': return 4;
      case 'C2': return 5;
    }
  }

  private distractors(
    answer: MeaningEntry,
    style: ChoiceStyle,
    random: RandomFn,
    allowSameHead: boolean,
    targetShape: FormShape = 'BASE',
  ): MeaningEntry[] {
    const eligible: MeaningEntry[] = [];
    const topK = style === 'CLOZE_CHOICE' ? 8 : 12;
    const top: Array<{ item: MeaningEntry; weight: number }> = [];
    let minWeight = Infinity;
    let minIdx = -1;

    const head = answer.head;
    const allowedHead = allowSameHead ? head : null;
    const rows: [number[], number[], number[]] = [
      new Array(head.length + 1).fill(0),
      new Array(head.length + 1).fill(0),
      new Array(head.length + 1).fill(0),
    ];
    let lastHead = '';
    let spelling = 0;

    for (const item of this.meanings) {
      const ov = this.overlap(answer, item);
      if (this.conflicts(answer, item, allowedHead, ov)) continue;
      eligible.push(item);
      if (lastHead !== item.head) {
        lastHead = item.head;
        spelling =
          Math.abs(head.length - lastHead.length) > 4 ? 0 : spellingScore(head, lastHead, rows);
      }
      const weight = this.distractorWeight(answer, item, style, ov, spelling, targetShape);
      if (top.length < topK) {
        top.push({ item, weight });
        if (weight < minWeight) {
          minWeight = weight;
          minIdx = top.length - 1;
        }
      } else if (weight > minWeight) {
        top[minIdx] = { item, weight };
        minWeight = top[0]!.weight;
        minIdx = 0;
        for (let k = 1; k < top.length; k++) {
          if (top[k]!.weight < minWeight) {
            minWeight = top[k]!.weight;
            minIdx = k;
          }
        }
      }
    }

    const chosen: MeaningEntry[] = [];
    const isAvailable = (cand: MeaningEntry): boolean =>
      chosen.every((picked) => !this.conflicts(picked, cand, allowedHead));

    let pool: Array<{ item: MeaningEntry; weight: number }>;
    if (style === 'CLOZE_CHOICE') {
      const pos = answer.sense.partOfSpeech;
      const requiresShape = targetShape !== 'BASE' && targetShape !== 'OTHER';
      const shapeMatches = requiresShape
        ? top.filter((c) => {
            const cw = this.wordsById.get(c.item.sense.wordId);
            return cw ? this.clozeHasMatchingForm(cw, targetShape, pos) : false;
          })
        : top;
      const posAndShapeMatches = pos
        ? shapeMatches.filter(
            (c) => c.item.sense.partOfSpeech.toLowerCase() === pos.toLowerCase(),
          )
        : [];
      const uniqueWords = (arr: typeof top): number =>
        new Set(arr.map((x) => x.item.sense.wordId)).size;
      if (uniqueWords(posAndShapeMatches) >= 3) {
        pool = posAndShapeMatches.slice();
      } else if (uniqueWords(shapeMatches) >= 3) {
        pool = shapeMatches.slice();
      } else {
        const posOnly = pos
          ? top.filter((c) => c.item.sense.partOfSpeech.toLowerCase() === pos.toLowerCase())
          : [];
        pool = uniqueWords(posOnly) >= 3 ? posOnly.slice() : top.slice();
      }
    } else {
      pool = top.slice();
    }

    while (chosen.length < 3 && pool.length > 0) {
      const pick = weightedPick(pool, random);
      chosen.push(pick.item);
      pool = pool.filter((c) => isAvailable(c.item));
    }

    if (chosen.length < 3) {
      for (const item of shuffled(eligible, random)) {
        if (isAvailable(item)) chosen.push(item);
        if (chosen.length === 3) break;
      }
    }
    return chosen;
  }

  private definitionOptions(
    sense: NextSense,
    random: RandomFn,
    allowSameHead: boolean,
  ): string[] | null {
    if (!hasEnglishDefinition(sense)) return null;
    const answer = this.meaningsById.get(sense.id);
    if (!answer) return null;
    const wrong = this.distractors(answer, 'DEFINITION_CHOICE', random, allowSameHead);
    if (wrong.length !== 3) return null;
    return shuffled([...wrong.map((w) => w.sense.definitionEn!), sense.definitionEn!], random);
  }

  private findExampleMatch(
    word: NextWord,
    sense: NextSense,
  ): { example: NextExample; text: string; start: number } | null {
    const variants = [word.word, ...word.forms]
      .filter((v) => v.length > 0)
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
      .join('|');
    if (!variants) return null;
    const re = new RegExp(`(?<![A-Za-z0-9_])(?:${variants})(?![A-Za-z0-9_])`, 'i');
    for (const example of sense.examples) {
      const match = re.exec(example.en);
      if (match && match.index !== undefined) {
        return { example, text: match[0], start: match.index };
      }
    }
    return null;
  }

  generateListenMeaningQuestion(
    sense: NextSense,
    random: RandomFn = Math.random,
  ): NextQuestion | null {
    const word = this.wordsById.get(sense.wordId);
    if (!word) return null;
    const options = this.definitionOptions(sense, random, false);
    if (!options) return null;
    const correct = sense.definitionEn!;
    return {
      id: `listen_meaning:${sense.id}`,
      senseId: sense.id,
      prompt: word.word,
      target: word.word,
      options,
      answerIndex: options.indexOf(correct),
      explanation: sense.definitionZh,
      promptTranslation: sense.examples[0]?.zh ?? sense.definitionZh,
    };
  }

  generateListenWordQuestion(
    sense: NextSense,
    random: RandomFn = Math.random,
  ): NextQuestion | null {
    if (!hasEnglishDefinition(sense)) return null;
    const answer = this.meaningsById.get(sense.id);
    const word = this.wordsById.get(sense.wordId);
    if (!answer || !word) return null;
    const wrongEntries = this.distractors(answer, 'WORD_CHOICE', random, false);
    const wrongWords: string[] = [];
    for (const e of wrongEntries) {
      const w = this.wordsById.get(e.sense.wordId)?.word;
      if (!w) return null;
      wrongWords.push(w);
    }
    const options = shuffled([...wrongWords, word.word], random);
    if (new Set(options.map((o) => o.toLowerCase())).size !== 4) return null;
    return {
      id: `listen_word:${sense.id}`,
      senseId: sense.id,
      prompt: sense.definitionEn!,
      target: word.word,
      options,
      answerIndex: options.indexOf(word.word),
      explanation: sense.definitionZh,
      promptTranslation: sense.definitionZh,
    };
  }

  generateMeaningQuestion(
    sense: NextSense,
    random: RandomFn = Math.random,
  ): NextQuestion | null {
    const word = this.wordsById.get(sense.wordId);
    if (!word || !hasEnglishDefinition(sense)) return null;
    const match = this.findExampleMatch(word, sense);
    const options = this.definitionOptions(sense, random, match !== null);
    if (!options) return null;
    const correct = sense.definitionEn!;
    return {
      id: `meaning:${sense.id}`,
      senseId: sense.id,
      prompt: match ? match.example.en : word.word,
      target: match ? match.text : word.word,
      options,
      answerIndex: options.indexOf(correct),
      explanation: sense.definitionZh,
      promptTranslation: match ? match.example.zh : sense.definitionZh,
    };
  }

  generateClozeChoiceQuestion(
    sense: NextSense,
    random: RandomFn = Math.random,
  ): NextQuestion | null {
    if (!hasEnglishDefinition(sense)) return null;
    const answer = this.meaningsById.get(sense.id);
    const word = this.wordsById.get(sense.wordId);
    if (!answer || !word) return null;
    const match = this.findExampleMatch(word, sense);
    if (!match) return null;
    const surface = match.text;
    const targetShape = formShape(word.word, surface);
    const sentenceStart = isSentenceStart(match.example.en, match.start);
    const wrongEntries = this.distractors(answer, 'CLOZE_CHOICE', random, false, targetShape);
    const wrongWords: string[] = [];
    for (const cand of wrongEntries) {
      const cw = this.wordsById.get(cand.sense.wordId);
      if (!cw) return null;
      wrongWords.push(
        matchCasing(this.clozeSurfaceForm(cw, targetShape, sense.partOfSpeech), sentenceStart),
      );
    }
    if (wrongWords.length !== 3) return null;
    const correct = matchCasing(surface, sentenceStart);
    const options = shuffled([...wrongWords, correct], random);
    if (new Set(options.map((o) => o.toLowerCase())).size !== 4) return null;
    return {
      id: `cloze_choice:${sense.id}`,
      senseId: sense.id,
      prompt: match.example.en,
      target: surface,
      options,
      answerIndex: options.indexOf(correct),
      explanation: sense.definitionZh,
      promptTranslation: match.example.zh,
    };
  }

  generateClozeSpellQuestion(sense: NextSense): NextQuestion | null {
    const word = this.wordsById.get(sense.wordId);
    if (!word) return null;
    const match = this.findExampleMatch(word, sense);
    if (!match) return null;
    return {
      id: `cloze_spell:${sense.id}`,
      senseId: sense.id,
      prompt: match.example.en,
      target: match.text,
      options: [match.text],
      answerIndex: 0,
      explanation: sense.definitionZh,
      promptTranslation: match.example.zh,
    };
  }

  generatePhraseQuestion(
    word: NextWord,
    phrase: NextPhrase,
    random: RandomFn = Math.random,
  ): NextQuestion | null {
    const firstSense = word.senses[0];
    if (!firstSense) return null;
    const { entries, byId } = this.ensurePhrases();
    const def = phrase.definitionEn.trim();
    if (!def) return null;
    const answer: PhraseEntry = byId.get(phrase.id) ?? {
      word,
      phrase,
      def,
      defLower: def.toLowerCase(),
      chinese: phrase.definitionZh.replace(NON_CHINESE_RE, ''),
      tokens: tokenizeLower(def.toLowerCase(), STOP_WORDS),
    };
    const topK = 12;
    const top: Array<{ entry: PhraseEntry; weight: number }> = [];
    let minWeight = Infinity;
    let minIdx = -1;
    let eligibleCount = 0;

    for (const other of entries) {
      if (
        other.word.id === word.id ||
        other.phrase.id === phrase.id ||
        other.defLower === answer.defLower
      ) {
        continue;
      }
      if (
        answer.chinese &&
        other.chinese &&
        (answer.chinese.includes(other.chinese) || other.chinese.includes(answer.chinese))
      ) {
        continue;
      }
      eligibleCount++;
      const lenRatio =
        Math.min(answer.def.length, other.def.length) /
        Math.max(1, Math.max(answer.def.length, other.def.length));
      let common = 0;
      for (const t of answer.tokens) if (other.tokens.has(t)) common++;
      const overlap =
        common / Math.max(1, answer.tokens.size + other.tokens.size - common);
      const semantic = Math.max(0, 1 - Math.abs(overlap - 0.25) / 0.25);
      const sameCefr = word.cefrLevel && other.word.cefrLevel === word.cefrLevel ? 1 : 0;
      const score = 2.5 * lenRatio + 1.5 * semantic + sameCefr;
      const weight = (score + 0.5) * (score + 0.5);
      if (top.length < topK) {
        top.push({ entry: other, weight });
        if (weight < minWeight) {
          minWeight = weight;
          minIdx = top.length - 1;
        }
      } else if (weight > minWeight) {
        top[minIdx] = { entry: other, weight };
        minWeight = top[0]!.weight;
        minIdx = 0;
        for (let k = 1; k < top.length; k++) {
          if (top[k]!.weight < minWeight) {
            minWeight = top[k]!.weight;
            minIdx = k;
          }
        }
      }
    }

    if (eligibleCount < 3) return null;
    let pool = top.slice();
    const chosen: string[] = [];
    const chosenLower = new Set<string>([answer.defLower]);
    while (chosen.length < 3 && pool.length > 0) {
      const pick = weightedPick(pool, random);
      pool = pool.filter((x) => x !== pick);
      if (!chosenLower.has(pick.entry.defLower)) {
        chosenLower.add(pick.entry.defLower);
        chosen.push(pick.entry.def);
      }
    }
    if (chosen.length < 3) {
      for (const other of shuffled(entries, random)) {
        if (other.word.id === word.id || other.phrase.id === phrase.id) continue;
        if (
          answer.chinese &&
          other.chinese &&
          (answer.chinese.includes(other.chinese) || other.chinese.includes(answer.chinese))
        ) {
          continue;
        }
        if (!chosenLower.has(other.defLower)) {
          chosenLower.add(other.defLower);
          chosen.push(other.def);
        }
        if (chosen.length === 3) break;
      }
    }
    if (chosen.length !== 3) return null;
    const options = shuffled([...chosen, answer.def], random);
    return {
      id: `phrase:${phrase.id}`,
      senseId: firstSense.id,
      prompt: phrase.exampleEn.trim() || phrase.en,
      target: phrase.en,
      options,
      answerIndex: options.indexOf(answer.def),
      explanation: phrase.definitionZh,
      promptTranslation: phrase.exampleZh.trim() || phrase.definitionZh,
    };
  }

  static parseCompact(bookId: NextBookId, raw: CompactNextLexicon): NextCatalog {
    const words: NextWord[] = raw.words.map((row) => {
      const [id, lemmaId, word, phoneticUs, phoneticUk, forms, cefrLevel, frequencyBand, sensesRaw, phrasesRaw] = row;
      const senses: NextSense[] = sensesRaw.map((s) => {
        const [sid, pos, senseType, defEn, defZh, notDef, usageNote, exPairs] = s;
        return {
          id: sid,
          wordId: id,
          word,
          partOfSpeech: pos,
          senseType,
          definitionEn: defEn,
          definitionZh: defZh,
          notDefinableInEn: notDef === 1,
          usageNote,
          examples: exPairs.map(([en, zh], idx) => ({ id: `${sid}_ex${idx + 1}`, en, zh })),
        };
      });
      const phrases: NextPhrase[] = phrasesRaw.map(([pid, en, defEn, defZh, exEn, exZh]) => ({
        id: pid,
        en,
        definitionEn: defEn,
        definitionZh: defZh,
        exampleEn: exEn,
        exampleZh: exZh,
      }));
      return {
        id,
        lemmaId,
        word,
        phoneticUs,
        phoneticUk,
        senses,
        phrases,
        forms,
        cefrLevel,
        frequencyBand,
      };
    });
    return new NextCatalog(bookId, words);
  }
}
