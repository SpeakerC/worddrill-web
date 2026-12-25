/**
 * 词形变化题：动词过去式 / 常见名词复数。
 * 规则与 Android 版 WordForms 一致，浏览器与 Node 共用。
 */

const IRREGULAR_PAST = {
  be: 'was', bear: 'bore', beat: 'beat', become: 'became',
  begin: 'began', bite: 'bit', blow: 'blew', break: 'broke',
  bring: 'brought', build: 'built', burn: 'burnt', buy: 'bought',
  catch: 'caught', choose: 'chose', come: 'came', cost: 'cost',
  cut: 'cut', deal: 'dealt', dig: 'dug', do: 'did',
  draw: 'drew', drink: 'drank', drive: 'drove', eat: 'ate',
  fall: 'fell', feed: 'fed', feel: 'felt', fight: 'fought',
  find: 'found', fly: 'flew', forget: 'forgot', forgive: 'forgave',
  freeze: 'froze', get: 'got', give: 'gave', go: 'went',
  grow: 'grew', hang: 'hung', have: 'had', hear: 'heard',
  hide: 'hid', hit: 'hit', hold: 'held', hurt: 'hurt',
  keep: 'kept', know: 'knew', lay: 'laid', lead: 'led',
  learn: 'learnt', leave: 'left', lend: 'lent', let: 'let',
  lie: 'lay', light: 'lit', lose: 'lost', make: 'made',
  mean: 'meant', meet: 'met', pay: 'paid', put: 'put',
  read: 'read', ride: 'rode', ring: 'rang', rise: 'rose',
  run: 'ran', say: 'said', see: 'saw', seek: 'sought',
  sell: 'sold', send: 'sent', set: 'set', shake: 'shook',
  shine: 'shone', shoot: 'shot', show: 'showed', shut: 'shut',
  sing: 'sang', sink: 'sank', sit: 'sat', sleep: 'slept',
  speak: 'spoke', spend: 'spent', split: 'split', spread: 'spread',
  stand: 'stood', steal: 'stole', stick: 'stuck', strike: 'struck',
  swim: 'swam', take: 'took', teach: 'taught', tear: 'tore',
  tell: 'told', think: 'thought', throw: 'threw', understand: 'understood',
  wake: 'woke', wear: 'wore', win: 'won', write: 'wrote',
};

const IRREGULAR_PLURAL = {
  child: 'children', man: 'men', woman: 'women', foot: 'feet',
  tooth: 'teeth', mouse: 'mice', goose: 'geese', person: 'people',
  knife: 'knives', leaf: 'leaves', life: 'lives', wife: 'wives',
  half: 'halves', shelf: 'shelves', wolf: 'wolves',
  potato: 'potatoes', tomato: 'tomatoes', hero: 'heroes',
};

const LETTER_ONLY = /^[a-z]+$/;

function baseOf(word) {
  const raw = word && typeof word === 'object' ? (word.word ?? word.w ?? '') : word;
  return String(raw ?? '').trim().toLowerCase();
}

function isVowel(ch) {
  return 'aeiou'.includes(ch);
}

function vowelGroups(word) {
  let groups = 0;
  let previous = false;
  for (const ch of word) {
    const vowel = isVowel(ch);
    if (vowel && !previous) groups += 1;
    previous = vowel;
  }
  return groups;
}

function isDoubling(word) {
  if (word.length < 3) return false;
  const last = word[word.length - 1];
  const middle = word[word.length - 2];
  const first = word[word.length - 3];
  if ('wxy'.includes(last)) return false;
  if (isVowel(last) || !isVowel(middle) || isVowel(first)) return false;
  return vowelGroups(word) === 1;
}

/** 规则/不规则动词的过去式；不是合法英文单词时返回 null。 */
export function pastForm(baseRaw) {
  const base = String(baseRaw ?? '').trim().toLowerCase();
  if (!base || !LETTER_ONLY.test(base)) return null;
  if (IRREGULAR_PAST[base]) return IRREGULAR_PAST[base];
  if (base.length < 3) return null;
  if (base.endsWith('e')) return `${base}d`;
  if (base.endsWith('y') && !isVowel(base[base.length - 2])) return `${base.slice(0, -1)}ied`;
  if (isDoubling(base)) return `${base}${base[base.length - 1]}ed`;
  return `${base}ed`;
}

/**
 * 给一个词条出词形题。
 * @returns {{label: string, answer: string}|null}
 */
export function questionFor(word) {
  const base = baseOf(word);
  if (!base || !LETTER_ONLY.test(base)) return null;
  const pos = String((word && word.pos) || '').trim().toLowerCase();
  if (pos.startsWith('v')) {
    const answer = pastForm(base);
    return answer ? { label: '过去式', answer } : null;
  }
  if (pos.startsWith('n')) {
    const answer = IRREGULAR_PLURAL[base];
    return answer ? { label: '复数', answer } : null;
  }
  return null;
}