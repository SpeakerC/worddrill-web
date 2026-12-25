/**
 * 词形变化题（对应 Android `WordForms`）：动词过去式 / 名词复数。
 * 规则与不规则表 1:1 移植。
 */

import type { Word } from './models';

export interface FormQuestion {
  label: string;
  answer: string;
}

export const IRREGULAR_PAST: Readonly<Record<string, string>> = {
  be: 'was',
  bear: 'bore',
  beat: 'beat',
  become: 'became',
  begin: 'began',
  bite: 'bit',
  blow: 'blew',
  break: 'broke',
  bring: 'brought',
  build: 'built',
  burn: 'burnt',
  buy: 'bought',
  catch: 'caught',
  choose: 'chose',
  come: 'came',
  cost: 'cost',
  cut: 'cut',
  deal: 'dealt',
  dig: 'dug',
  do: 'did',
  draw: 'drew',
  drink: 'drank',
  drive: 'drove',
  eat: 'ate',
  fall: 'fell',
  feed: 'fed',
  feel: 'felt',
  fight: 'fought',
  find: 'found',
  fly: 'flew',
  forget: 'forgot',
  forgive: 'forgave',
  freeze: 'froze',
  get: 'got',
  give: 'gave',
  go: 'went',
  grow: 'grew',
  hang: 'hung',
  have: 'had',
  hear: 'heard',
  hide: 'hid',
  hit: 'hit',
  hold: 'held',
  hurt: 'hurt',
  keep: 'kept',
  know: 'knew',
  lay: 'laid',
  lead: 'led',
  learn: 'learnt',
  leave: 'left',
  lend: 'lent',
  let: 'let',
  lie: 'lay',
  light: 'lit',
  lose: 'lost',
  make: 'made',
  mean: 'meant',
  meet: 'met',
  pay: 'paid',
  put: 'put',
  read: 'read',
  ride: 'rode',
  ring: 'rang',
  rise: 'rose',
  run: 'ran',
  say: 'said',
  see: 'saw',
  seek: 'sought',
  sell: 'sold',
  send: 'sent',
  set: 'set',
  shake: 'shook',
  shine: 'shone',
  shoot: 'shot',
  show: 'showed',
  shut: 'shut',
  sing: 'sang',
  sink: 'sank',
  sit: 'sat',
  sleep: 'slept',
  speak: 'spoke',
  spend: 'spent',
  split: 'split',
  spread: 'spread',
  stand: 'stood',
  steal: 'stole',
  stick: 'stuck',
  strike: 'struck',
  swim: 'swam',
  take: 'took',
  teach: 'taught',
  tear: 'tore',
  tell: 'told',
  think: 'thought',
  throw: 'threw',
  understand: 'understood',
  wake: 'woke',
  wear: 'wore',
  win: 'won',
  write: 'wrote',
};

export const IRREGULAR_PLURAL: Readonly<Record<string, string>> = {
  child: 'children',
  man: 'men',
  woman: 'women',
  foot: 'feet',
  tooth: 'teeth',
  mouse: 'mice',
  goose: 'geese',
  person: 'people',
  knife: 'knives',
  leaf: 'leaves',
  life: 'lives',
  wife: 'wives',
  half: 'halves',
  shelf: 'shelves',
  wolf: 'wolves',
  potato: 'potatoes',
  tomato: 'tomatoes',
  hero: 'heroes',
};

const VOWELS = 'aeiou';

function isVowel(ch: string): boolean {
  return ch.length === 1 && VOWELS.includes(ch);
}

function isLetter(ch: string): boolean {
  return /\p{L}/u.test(ch);
}

function allLetters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (!isLetter(value[i]!)) return false;
  }
  return true;
}

function isDoubling(word: string): boolean {
  if (word.length < 3) return false;
  const last = word[word.length - 1]!;
  const middle = word[word.length - 2]!;
  const first = word[word.length - 3]!;
  if ('wxy'.includes(last)) return false;
  if (isVowel(last) || !isVowel(middle) || isVowel(first)) return false;
  return vowelGroups(word) === 1;
}

function vowelGroups(word: string): number {
  let groups = 0;
  let previous = false;
  for (let i = 0; i < word.length; i++) {
    const vowel = isVowel(word[i]!);
    if (vowel && !previous) groups += 1;
    previous = vowel;
  }
  return groups;
}

export const WordForms = {
  IRREGULAR_PAST,
  IRREGULAR_PLURAL,

  /**
   * 为单词生成词形题：词性以 `v` 开头 -> 过去式；以 `n` 开头 -> 不规则复数；
   * 其他情况（含规则复数名词）返回 null。
   */
  questionFor(word: Word): FormQuestion | null {
    const base = word.word.trim().toLowerCase();
    if (base.length === 0 || !allLetters(base)) return null;
    const pos = word.pos.trim().toLowerCase();
    if (pos.startsWith('v')) {
      const past = WordForms.pastForm(base);
      return past === null ? null : { label: '过去式', answer: past };
    }
    if (pos.startsWith('n')) {
      const plural = IRREGULAR_PLURAL[base];
      return plural === undefined ? null : { label: '复数', answer: plural };
    }
    return null;
  },

  /**
   * 规则/不规则过去式。先查不规则表；长度 < 3 返回 null；
   * 以 e 结尾 +d；辅音+y -> ied；重读闭音节单辅音结尾双写 +ed；其余 +ed。
   */
  pastForm(base: string): string | null {
    if (base.length === 0 || !allLetters(base)) return null;
    const irregular = IRREGULAR_PAST[base];
    if (irregular !== undefined) return irregular;
    if (base.length < 3) return null;
    if (base.endsWith('e')) return `${base}d`;
    if (base.endsWith('y') && !isVowel(base[base.length - 2]!)) {
      return `${base.slice(0, -1)}ied`;
    }
    if (isDoubling(base)) return `${base}${base[base.length - 1]}ed`;
    return `${base}ed`;
  },
};

export default WordForms;
