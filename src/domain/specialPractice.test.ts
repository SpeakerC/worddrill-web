import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EXAMPLE_SEP,
  createSeededRandom,
  createWord,
  type Word,
} from './models';
import {
  SpecialPracticeLoader,
  buildPhraseQuizItems,
  buildRareMeaningQuizItems,
  meaningTokens,
  normalizeWordsMap,
  parsePhraseGroups,
  parseRareMeanings,
  rareWithPos,
} from './specialPractice';
import { BLANK } from './quizEngine';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(HERE, '../../public/data');

function readData(name: string): string {
  return readFileSync(resolve(DATA_DIR, name), 'utf8');
}

const phraseWords: Word = createWord({
  id: 42,
  bookId: 1,
  ord: 1,
  word: 'turn',
  pos: 'v.',
  meaning: '转动',
});

const addressWord: Word = createWord({
  id: 77,
  bookId: 1,
  ord: 2,
  word: 'address',
  pos: 'n.',
  meaning: '地址',
  starred: true,
});

describe('SpecialPracticeLoader · phrase_groups.json', () => {
  it('phraseGroups asset is complete (>=60 groups, unique heads, 4 valid items each)', () => {
    const raw = readData('phrase_groups.json');
    const groups = parsePhraseGroups(raw);
    expect(groups.length).toBeGreaterThanOrEqual(60);
    expect(groups).toHaveLength(60);
    expect(new Set(groups.map((g) => g.head)).size).toBe(groups.length);
    for (const g of groups) {
      expect(g.head.trim()).toBe(g.head);
      expect(g.head.length).toBeGreaterThan(0);
      expect(g.items).toHaveLength(4);
      expect(new Set(g.items.map((it) => it.en)).size).toBe(4);
      for (const it of g.items) {
        expect(typeof it.en).toBe('string');
        expect(it.en.length).toBeGreaterThan(0);
        expect(it.exEn).toContain(BLANK);
        expect(it.zh.trim().length).toBeGreaterThan(0);
        expect(it.exZh.trim().length).toBeGreaterThan(0);
        // All fields are trimmed during parsing.
        expect(it.en).toBe(it.en.trim());
        expect(it.zh).toBe(it.zh.trim());
        expect(it.exEn).toBe(it.exEn.trim());
        expect(it.exZh).toBe(it.exZh.trim());
      }
    }
    // Stable, deterministic parse.
    expect(parsePhraseGroups(raw)).toEqual(groups);
    expect(groups[0]).toEqual({
      head: 'turn',
      items: [
        {
          en: 'turn down',
          zh: '拒绝；调小',
          exEn: 'She ____ the invitation politely.',
          exZh: '她礼貌地拒绝了邀请。',
        },
        {
          en: 'turn up',
          zh: '出现；调大',
          exEn: 'He finally ____ half an hour late.',
          exZh: '他最终迟到了半小时才出现。',
        },
        {
          en: 'turn out',
          zh: '结果是；证明是',
          exEn: 'The plan ____ to be a great success.',
          exZh: '这个计划结果非常成功。',
        },
        {
          en: 'turn over',
          zh: '移交；翻阅',
          exEn: 'He will ____ the key to the new manager.',
          exZh: '他将把钥匙移交给新经理。',
        },
      ],
    });
  });

  it('buildPhraseQuizItems builds 30 valid family quizzes (Kotlin test)', () => {
    const groups = parsePhraseGroups(readData('phrase_groups.json'));
    const wordsByNorm = new Map<string, Word>([['turn', phraseWords]]);
    const items = buildPhraseQuizItems(groups, 30, wordsByNorm, createSeededRandom(123));
    expect(items).toHaveLength(30);
    for (const item of items) {
      expect(item.mode).toBe('PHRASE_DISTINCTION');
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      expect(item.options[item.correctOption]).toBe(item.answer);
      expect(item.phraseGroup).not.toBeNull();
      expect(item.phraseAnswer).not.toBeNull();
      expect(item.longPrompt).toBe(true);
      expect(item.spell).toBe(false);
      expect(item.optionMeanings).toHaveLength(4);
      expect(item.prompt).toBe(`${item.phraseAnswer!.exZh}\n${item.phraseAnswer!.exEn}`);
      const groupEns = item.phraseGroup!.items.map((it) => it.en);
      for (const opt of item.options) expect(groupEns).toContain(opt);
      if (item.phraseGroup!.head === 'turn') {
        expect(item.word.id).toBe(42);
        expect(item.word).toBe(phraseWords);
      }
    }
    // With 30 picks from 240 pairs, at least one synthetic word must appear.
    expect(items.some((it) => it.word.id < 0)).toBe(true);
    // Deterministic given the same seed.
    expect(buildPhraseQuizItems(groups, 30, wordsByNorm, createSeededRandom(123))).toEqual(items);
  });

  it('builds every (group, answer) pair; reuses matched positive IDs and assigns synthetic IDs', () => {
    const groups = parsePhraseGroups(readData('phrase_groups.json'));
    const wordsByNorm = new Map<string, Word>([['turn', phraseWords]]);
    const items = buildPhraseQuizItems(groups, 240, wordsByNorm, createSeededRandom(9));
    expect(items).toHaveLength(240);
    let matched = 0;
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]!;
      const answer = item.phraseAnswer!;
      const group = item.phraseGroup!;
      expect(answer).toBeDefined();
      expect(item.prompt).toBe(`${answer.exZh}\n${answer.exEn}`);
      expect(item.answer).toBe(answer.en);
      expect(item.options[item.correctOption]).toBe(answer.en);
      expect(item.optionMeanings).toEqual(item.options.map((opt) => group.items.find((it) => it.en === opt)!.zh));
      if (group.head === 'turn') {
        matched += 1;
        expect(item.word).toBe(phraseWords);
        expect(item.word.id).toBe(42);
      } else {
        expect(item.word.id).toBe(-(idx + 1));
        expect(item.word.bookId).toBe(-1);
        expect(item.word.ord).toBe(idx + 1);
        expect(item.word.word).toBe(answer.en);
        expect(item.word.pos).toBe('phr.');
        expect(item.word.meaning).toBe(answer.zh);
        expect(item.word.starred).toBe(false);
        expect(item.word.blocked).toBe(false);
        expect(item.word.known).toBe(false);
        expect(item.word.example).toBe(
          `${answer.exEn.split(BLANK).join(answer.en)}${EXAMPLE_SEP}${answer.exZh}`,
        );
        expect(item.word.example).not.toContain(BLANK);
      }
    }
    expect(matched).toBe(4);
    // Plain-object wordsByNorm is accepted too.
    const itemsObj = buildPhraseQuizItems(groups, 240, { turn: phraseWords }, createSeededRandom(9));
    expect(itemsObj).toEqual(items);
  });

  it('matches heads case-insensitively and via normalizeWordsMap keys', () => {
    const sample: Word = createWord({ id: 5, bookId: 1, ord: 1, word: 'Turn', pos: 'v.', meaning: '转动' });
    const map = normalizeWordsMap([sample]);
    expect(map.get('turn')).toBe(sample);
    const groups = [
      {
        head: 'TURN',
        items: [
          { en: 'a', zh: '甲', exEn: '____ x', exZh: '甲句' },
          { en: 'b', zh: '乙', exEn: '____ x', exZh: '乙句' },
          { en: 'c', zh: '丙', exEn: '____ x', exZh: '丙句' },
          { en: 'd', zh: '丁', exEn: '____ x', exZh: '丁句' },
        ],
      },
    ];
    const items = buildPhraseQuizItems(groups, 10, map, createSeededRandom(1));
    expect(items).toHaveLength(4);
    for (const it of items) expect(it.word).toBe(sample);
  });

  it('parsePhraseGroups filters invalid groups/items and handles missing arrays', () => {
    const json = JSON.stringify([
      {
        head: ' ok ',
        items: [
          { en: ' a ', zh: ' 甲 ', exEn: ' ____ ', exZh: ' 甲句 ' },
          { en: ' b ', zh: ' 乙 ', exEn: ' ____ ', exZh: ' 乙句 ' },
          { en: ' c ', zh: ' 丙 ', exEn: ' ____ ', exZh: ' 丙句 ' },
          { en: ' d ', zh: ' 丁 ', exEn: ' ____ ', exZh: ' 丁句 ' },
        ],
      },
      { head: '', items: [1, 2, 3, 4].map((n) => ({ en: `e${n}`, zh: 'z', exEn: '____', exZh: 'z' })) },
      { head: 'short', items: [1, 2, 3].map((n) => ({ en: `e${n}`, zh: 'z', exEn: '____', exZh: 'z' })) },
      { head: 'missing-items' },
      { head: 'five', items: [1, 2, 3, 4, 5].map((n) => ({ en: `f${n}`, zh: 'z', exEn: '____', exZh: 'z' })) },
    ]);
    const groups = parsePhraseGroups(json);
    expect(groups.map((g) => g.head)).toEqual(['ok', 'five']);
    expect(groups[0]!.items).toEqual([
      { en: 'a', zh: '甲', exEn: '____', exZh: '甲句' },
      { en: 'b', zh: '乙', exEn: '____', exZh: '乙句' },
      { en: 'c', zh: '丙', exEn: '____', exZh: '丙句' },
      { en: 'd', zh: '丁', exEn: '____', exZh: '丁句' },
    ]);
    expect(groups[0]!.items).toHaveLength(4);
    expect(groups[1]!.items).toHaveLength(5);
    expect(() => parsePhraseGroups('not json')).toThrow(SyntaxError);
    expect(() => parsePhraseGroups('{}')).toThrow(TypeError);
    expect(parsePhraseGroups('[]')).toEqual([]);
  });

  it('returns empty list for zero/negative counts or empty groups', () => {
    const groups = parsePhraseGroups(readData('phrase_groups.json'));
    expect(buildPhraseQuizItems([], 10, new Map())).toEqual([]);
    expect(buildPhraseQuizItems(groups, 0, new Map())).toEqual([]);
    expect(buildPhraseQuizItems(groups, -5, new Map())).toEqual([]);
  });
});

describe('SpecialPracticeLoader · rare_meanings.json', () => {
  it('rareMeanings asset is complete (207 unique entries, trimmed, rareWithPos computed)', () => {
    const entries = parseRareMeanings(readData('rare_meanings.json'));
    expect(entries).toHaveLength(207);
    expect(entries.length).toBeGreaterThanOrEqual(150);
    expect(new Set(entries.map((e) => e.word.toLowerCase())).size).toBe(entries.length);
    for (const e of entries) {
      expect(e.word).toBe(e.word.trim());
      expect(e.common).toBe(e.common.trim());
      expect(e.rarePos).toBe(e.rarePos.trim());
      expect(e.rareZh).toBe(e.rareZh.trim());
      expect(e.exEn).toBe(e.exEn.trim());
      expect(e.exZh).toBe(e.exZh.trim());
      expect(e.word.length).toBeGreaterThan(0);
      expect(e.rareZh.length).toBeGreaterThan(0);
      expect(e.rareWithPos).toBe(rareWithPos(e));
      expect(e.rareWithPos).toBe(e.rarePos ? `${e.rarePos} ${e.rareZh}` : e.rareZh);
    }
    expect(entries[0]).toEqual({
      word: 'address',
      common: 'n. 地址',
      rarePos: 'v.',
      rareZh: '演讲；处理，解决',
      exEn: 'The mayor will address the issue at the forum.',
      exZh: '市长将在论坛上解决这一问题。',
      rareWithPos: 'v. 演讲；处理，解决',
    });
  });

  it('buildRareMeaningQuizItems builds 40 valid quizzes and excludes overlapping meanings (Kotlin test)', () => {
    const entries = parseRareMeanings(readData('rare_meanings.json'));
    const wordsByNorm: Record<string, Word> = { address: addressWord };
    const items = buildRareMeaningQuizItems(entries, 40, wordsByNorm, createSeededRandom(456));
    expect(items).toHaveLength(40);
    for (const item of items) {
      expect(item.mode).toBe('RARE_MEANING');
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      expect(item.options[item.correctOption]).toBe(item.answer);
      expect(item.rareEntry).not.toBeNull();
      expect(item.longPrompt).toBe(true);
      const entry = item.rareEntry!;
      expect(item.answer).toBe(entry.rareWithPos);
      expect(item.prompt).toBe(`${entry.word}\n${entry.exEn}`);
      expect(item.optionMeanings).toEqual([]);
      expect(item.optionWords).toEqual([]);
      expect(item.options).not.toContain(entry.common);
      assertRareDistractorTokens(item.options, entry);
      if (entry.word.toLowerCase() === 'address') {
        expect(item.word.id).toBe(77);
        expect(item.word).toBe(addressWord);
        expect(item.word.starred).toBe(true);
      } else {
        expect(item.word.id).toBeLessThan(0);
      }
    }
    // Deterministic given the same seed.
    expect(buildRareMeaningQuizItems(entries, 40, wordsByNorm, createSeededRandom(456))).toEqual(items);
  });

  it('reuses positive IDs for matched words; synthetic IDs are -(10000 + idx)', () => {
    const entries = parseRareMeanings(readData('rare_meanings.json'));
    const wordsByNorm = new Map<string, Word>([['address', addressWord]]);
    const items = buildRareMeaningQuizItems(entries, 207, wordsByNorm, createSeededRandom(11));
    expect(items).toHaveLength(207);
    expect(new Set(items.map((it) => it.rareEntry)).size).toBe(207);
    expect(new Set(items.map((it) => it.rareEntry!.word.toLowerCase())).size).toBe(207);
    let matched = 0;
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]!;
      const entry = item.rareEntry!;
      assertRareDistractorTokens(item.options, entry);
      if (entry.word.toLowerCase() === 'address') {
        matched += 1;
        expect(item.word).toBe(addressWord);
        expect(item.word.id).toBe(77);
      } else {
        expect(item.word.id).toBe(-(10000 + idx));
        expect(item.word.bookId).toBe(-1);
        expect(item.word.ord).toBe(idx + 1);
        expect(item.word.word).toBe(entry.word);
        expect(item.word.pos).toBe(entry.rarePos);
        expect(item.word.meaning).toBe(entry.rareZh);
        expect(item.word.starred).toBe(false);
        expect(item.word.example).toBe(`${entry.exEn}${EXAMPLE_SEP}${entry.exZh}`);
      }
      if (item.word.id < 0) {
        expect(item.word.id).toBeLessThanOrEqual(-10000);
      }
    }
    expect(matched).toBe(1);
  });

  it('rare distractor filtering uses common tokens and answer tokens', () => {
    const entries = parseRareMeanings(
      JSON.stringify([
        { w: 'address', common: 'n. 地址', rarePos: 'v.', rareZh: '演讲；处理', exEn: 'A.', exZh: '甲' },
        { w: 'speech', common: 'n. 演讲', rarePos: 'n.', rareZh: '演说；讲话', exEn: 'B.', exZh: '乙' },
        { w: 'deal', common: 'n. 交易', rarePos: 'v.', rareZh: '处理；经营', exEn: 'C.', exZh: '丙' },
        { w: 'locate', common: 'n. 位置', rarePos: 'v.', rareZh: '地址；安置', exEn: 'D.', exZh: '丁' },
        { w: 'fine', common: 'adj. 好的', rarePos: 'v.', rareZh: '罚款；罚金', exEn: 'E.', exZh: '戊' },
        { w: 'novel', common: 'n. 小说', rarePos: 'adj.', rareZh: '新奇的；新颖的', exEn: 'F.', exZh: '己' },
      ]),
    );
    expect(entries).toHaveLength(6);
    const items = buildRareMeaningQuizItems(entries, 6, {}, createSeededRandom(3));
    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      assertRareDistractorTokens(item.options, item.rareEntry!);
    }
    const addressItem = items.find((it) => it.rareEntry!.word === 'address')!;
    // "处理" overlaps answer tokens and "地址" overlaps common tokens -> excluded.
    expect(addressItem.options).not.toContain('v. 处理；经营');
    expect(addressItem.options).not.toContain('v. 地址；安置');
    // The allowed distractors are exactly speech, fine, novel.
    expect(new Set(addressItem.options)).toEqual(
      new Set(['v. 演讲；处理', 'n. 演说；讲话', 'v. 罚款；罚金', 'adj. 新奇的；新颖的']),
    );
    expect(addressItem.options[addressItem.correctOption]).toBe('v. 演讲；处理');
  });

  it('meaningTokens strips POS/parens and splits Chinese punctuation', () => {
    expect([...meaningTokens('n. 地址')]).toEqual(['地址']);
    expect([...meaningTokens('演讲；处理，解决')].sort()).toEqual(['处理', '演讲', '解决']);
    expect([...meaningTokens('adj./v. 新奇的；新颖的')].sort()).toEqual(['新奇的', '新颖的']);
    expect([...meaningTokens('（票、房间）')].sort()).toEqual(['房间', '票']);
    expect([...meaningTokens('预订（票、房间）')].sort()).toEqual(['房间', '票', '预订']);
    // Latin letters are stripped entirely before splitting.
    expect(meaningTokens('a, b；c d').size).toBe(0);
    expect([...meaningTokens('n. 地址；v. 演讲')].sort()).toEqual(['地址', '演讲'].sort());
    expect(meaningTokens('').size).toBe(0);
    expect(meaningTokens('   ').size).toBe(0);
    expect(meaningTokens('abc. def').size).toBe(0);
    // Digits are not stripped by the Latin/punctuation regex.
    expect([...meaningTokens('abc. 123')]).toEqual(['123']);
  });

  it('parseRareMeanings filters missing fields and defaults rarePos', () => {
    const json = JSON.stringify([
      { w: ' address ', common: ' n. 地址 ', rarePos: ' v. ', rareZh: ' 演讲 ', exEn: ' A ', exZh: ' 甲 ' },
      { w: 'book', common: 'n. 书', rareZh: '预订', exEn: 'B', exZh: '乙' },
      { w: '', common: 'x', rareZh: 'y', exEn: 'C', exZh: '丙' },
      { w: 'empty', common: 'x', rareZh: '   ', exEn: 'D', exZh: '丁' },
      { w: 'nullpos', common: 'x', rarePos: null, rareZh: 'rare', exEn: 'E', exZh: '戊' },
    ]);
    const entries = parseRareMeanings(json);
    expect(entries.map((e) => e.word)).toEqual(['address', 'book', 'nullpos']);
    expect(entries[0]).toEqual({
      word: 'address',
      common: 'n. 地址',
      rarePos: 'v.',
      rareZh: '演讲',
      exEn: 'A',
      exZh: '甲',
      rareWithPos: 'v. 演讲',
    });
    expect(entries[1]!.rarePos).toBe('');
    expect(entries[1]!.rareWithPos).toBe('预订');
    expect(entries[2]!.rarePos).toBe('');
    expect(entries[2]!.rareWithPos).toBe('rare');
    expect(() => parseRareMeanings('nope')).toThrow(SyntaxError);
    expect(() => parseRareMeanings('"str"')).toThrow(TypeError);
    expect(parseRareMeanings('[]')).toEqual([]);
  });

  it('rareWithPos and normalizeWordsMap helpers', () => {
    expect(rareWithPos({ rarePos: 'v.', rareZh: '演讲' })).toBe('v. 演讲');
    expect(rareWithPos({ rarePos: '', rareZh: '演讲' })).toBe('演讲');
    expect(rareWithPos({ rarePos: '   ', rareZh: '演讲' })).toBe('演讲');
    expect(rareWithPos({ rarePos: ' v. ', rareZh: '演讲' })).toBe('v. 演讲');

    const a = createWord({ id: 1, bookId: 1, ord: 1, word: 'Turn', pos: 'v.', meaning: '转' });
    const b = createWord({ id: 2, bookId: 1, ord: 2, word: 'turn', pos: 'v.', meaning: '转动' });
    const c = createWord({ id: 3, bookId: 1, ord: 3, word: 'abandon*', pos: 'v.', meaning: '放弃' });
    const map = normalizeWordsMap([a, b, c]);
    expect([...map.keys()].sort()).toEqual(['abandon', 'turn']);
    // Later duplicate normalized keys overwrite earlier ones (associateBy semantics).
    expect(map.get('turn')).toBe(b);
    expect(map.get('abandon')).toBe(c);
    expect(normalizeWordsMap([]).size).toBe(0);
  });

  it('returns empty list for zero/negative counts or empty entries', () => {
    const entries = parseRareMeanings(readData('rare_meanings.json'));
    expect(buildRareMeaningQuizItems([], 10, new Map())).toEqual([]);
    expect(buildRareMeaningQuizItems(entries, 0, new Map())).toEqual([]);
    expect(buildRareMeaningQuizItems(entries, -3, new Map())).toEqual([]);
  });

  it('SpecialPracticeLoader namespace exposes the same functions', () => {
    expect(SpecialPracticeLoader.parsePhraseGroups).toBe(parsePhraseGroups);
    expect(SpecialPracticeLoader.parseRareMeanings).toBe(parseRareMeanings);
    expect(SpecialPracticeLoader.buildPhraseQuizItems).toBe(buildPhraseQuizItems);
    expect(SpecialPracticeLoader.buildRareMeaningQuizItems).toBe(buildRareMeaningQuizItems);
    expect(SpecialPracticeLoader.rareWithPos).toBe(rareWithPos);
    expect(SpecialPracticeLoader.meaningTokens).toBe(meaningTokens);
  });
});

/** For every non-answer option: tokens must not overlap common tokens or answer tokens. */
function assertRareDistractorTokens(
  options: string[],
  entry: { common: string; rareZh: string; rareWithPos: string },
): void {
  const commonTokens = meaningTokens(entry.common);
  const answerTokens = meaningTokens(entry.rareZh);
  for (const opt of options) {
    if (opt === entry.rareWithPos) continue;
    const tokens = meaningTokens(opt);
    for (const t of tokens) {
      expect(commonTokens.has(t)).toBe(false);
      expect(answerTokens.has(t)).toBe(false);
    }
  }
}
