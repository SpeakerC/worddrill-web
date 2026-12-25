import { describe, expect, it } from 'vitest';
import { createSeededRandom, createWord, type Word } from './models';
import {
  Confuse,
  ConfuseMode,
  Pool,
  PoolEntry,
  areConfusable,
  coreGloss,
  damerauLevenshtein,
  findConfusables,
  glossScore,
  hasConfusablePartner,
  isAmbiguous,
  isConfusableEntries,
  isValidEntry,
  isValidWord,
  normalizeWord,
  orthoScore,
  pickConfusablePartners,
  pickDistractors,
  posMatch,
  posUnits,
  sameFamily,
} from './confusable';

const w = (
  id: number,
  word: string,
  pos: string,
  meaning: string,
  ord = id,
  extra: Partial<Word> = {},
): Word =>
  createWord({ id, bookId: 1, ord, word, pos, meaning, ...extra });

describe('Confuse normalizers & metrics', () => {
  it('normalizeWord lowercases, strips *, unifies stress marks and spaces', () => {
    expect(normalizeWord('  *Abandon*  ')).toBe('abandon');
    expect(normalizeWord('adˈapt')).toBe("ad'apt");
    expect(normalizeWord('adˌapt')).toBe("ad'apt");
    expect(normalizeWord('  well   known ')).toBe('well known');
    expect(normalizeWord('WELL-KNOWN')).toBe('well-known');
    expect(normalizeWord('')).toBe('');
  });

  it('coreGloss strips POS prefix, parens, punctuation and stop chars', () => {
    expect(coreGloss('v. 适应；改编')).toBe('适应改编');
    // 地 is in the STOP set, so 地址 -> 址 (same as Kotlin).
    expect(coreGloss('n. (正式) 地址')).toBe('址');
    expect(coreGloss('n. 地址')).toBe('址');
    expect(coreGloss('adj. 好的，优秀的')).toBe('好优秀');
    expect(coreGloss('vt./vi. 放弃；遗弃')).toBe('放弃遗弃');
    expect(coreGloss('modal v. 能够')).toBe('能够');
    expect(coreGloss('n. 苹果')).toBe('苹果');
    expect(coreGloss('苹果（水果）')).toBe('苹果');
    expect(coreGloss('n. 的')).toBe('');
    expect(coreGloss('(only parens)')).toBe('');
  });

  it('posUnits extracts and normalizes POS units', () => {
    expect([...posUnits('v./n.')].sort()).toEqual(['n', 'v']);
    expect([...posUnits('vt.&vi.')]).toEqual(['v']);
    expect([...posUnits('vt./vi.')]).toEqual(['v']);
    expect([...posUnits('adj./adv.')]).toEqual(['ad']);
    expect([...posUnits('modal v.')]).toEqual(['modal']);
    expect([...posUnits('interj.')]).toEqual(['int']);
    expect([...posUnits('n.')]).toEqual(['n']);
    expect([...posUnits('prep.&conj.')].sort()).toEqual(['conj', 'prep']);
    expect(posUnits('').size).toBe(0);
    expect(posUnits('phr.').size).toBe(0);
    // modal v & v are distinct units (v is not matched inside "modal v" because of the regex order).
    expect([...posUnits('modal v., v.')].sort()).toEqual(['modal', 'v']);
  });

  it('posMatch scores empty/overlap/disjoint sets', () => {
    expect(posMatch(new Set(), new Set())).toBe(0.5);
    expect(posMatch(new Set(['v']), new Set())).toBe(0.35);
    expect(posMatch(new Set(), new Set(['n']))).toBe(0.35);
    expect(posMatch(new Set(['v']), new Set(['v', 'n']))).toBe(1.0);
    expect(posMatch(new Set(['v']), new Set(['n']))).toBe(0.0);
  });

  it('damerauLevenshtein is the OSA variant used by Kotlin', () => {
    expect(damerauLevenshtein('same', 'same')).toBe(0);
    expect(damerauLevenshtein('ab', 'ba')).toBe(1);
    expect(damerauLevenshtein('ac', 'ca')).toBe(1);
    expect(damerauLevenshtein('adapt', 'adopt')).toBe(1);
    expect(damerauLevenshtein('affect', 'effect')).toBe(1);
    expect(damerauLevenshtein('kitten', 'sitting')).toBe(3);
    expect(damerauLevenshtein('', 'abc')).toBe(3);
    expect(damerauLevenshtein('abc', '')).toBe(3);
    // OSA classic: CA -> ABC is 3 (true DL would be 2).
    expect(damerauLevenshtein('ca', 'abc')).toBe(3);
  });

  it('sameFamily only accepts prefix + short/inflectional suffix', () => {
    expect(sameFamily('adapt', 'adaptation')).toBe(true);
    expect(sameFamily('adapt', 'adapted')).toBe(true);
    expect(sameFamily('adapt', 'adapting')).toBe(true);
    expect(sameFamily('adapt', 'adapts')).toBe(true);
    expect(sameFamily('adapt', 'adaptation')).toBe(true);
    expect(sameFamily('play', 'played')).toBe(true);
    expect(sameFamily('care', 'careful')).toBe(true);
    expect(sameFamily('adapt', 'adaptations')).toBe(false);
    expect(sameFamily('adapt', 'adopt')).toBe(false);
    expect(sameFamily('act', 'action')).toBe(false);
    expect(sameFamily('happy', 'happily')).toBe(false);
    expect(sameFamily('adapt', 'adapt')).toBe(false);
  });

  it('isValidWord validates raw word text strictly', () => {
    expect(isValidWord('adapt')).toBe(true);
    expect(isValidWord('A')).toBe(true);
    expect(isValidWord('pick up')).toBe(true);
    expect(isValidWord("don't")).toBe(true);
    expect(isValidWord('well-known')).toBe(true);
    expect(isValidWord('a1')).toBe(true);
    expect(isValidWord('a.b')).toBe(true);
    expect(isValidWord('a/b')).toBe(true);
    expect(isValidWord('a&b')).toBe(true);
    expect(isValidWord('')).toBe(false);
    expect(isValidWord(' pick')).toBe(false);
    expect(isValidWord('pick ')).toBe(false);
    expect(isValidWord('1a')).toBe(false);
    expect(isValidWord('adapt*')).toBe(false);
    expect(isValidWord('ˈædæpt')).toBe(false);
    expect(isValidWord('适应')).toBe(false);
    expect(isValidWord('a|b')).toBe(false);
    expect(isValidWord('a_b')).toBe(false);
    expect(isValidWord('a,b')).toBe(false);
    expect(isValidWord('a+b')).toBe(false);
  });
});

describe('Pool indexing', () => {
  const adapt = w(1, 'adapt', 'v.', '适应；改编');
  const adopt = w(2, 'adopt', 'v.', '收养；采纳');
  const adaptation = w(3, 'adaptation', 'n.', '适应；改编本');
  const adjust = w(4, 'adjust', 'v.', '适应');
  const apple = w(5, 'apple', 'n.', '苹果');
  const zebra = w(6, 'zebra', 'n.', '斑马');

  it('entryOf resolves by id then normalized text', () => {
    const pool = new Pool([adapt, adopt, apple]);
    expect(pool.entryOf(adapt)).toBe(pool.entries[0]);
    expect(pool.entryOf({ ...adapt, id: 999 })).toBe(pool.entries[0]);
    expect(pool.entryOf({ ...adapt, id: 999, word: '  *ADAPT* ' })).toBe(pool.entries[0]);
    expect(pool.entryOf(w(12345, 'unknown', 'n.', '未知'))).toBeNull();
    expect(pool.entries).toHaveLength(3);
  });

  it('small pools scan all valid entries in input order', () => {
    const pool = new Pool([adapt, adopt, adaptation, adjust, apple, zebra, w(7, 'bad*word', 'n.', '坏词'), w(8, 'empty', 'n.', '')]);
    const target = pool.entryOf(adapt)!;
    expect(pool.nearValidEntries(target).map((e) => e.word.word)).toEqual([
      'adopt',
      'adaptation',
      'adjust',
      'apple',
      'zebra',
    ]);
  });

  it('large pools use first-char + tail-2 indexes, preserving order', () => {
    const target = w(1, 'adapt', 'v.', '适应；改编');
    const adopt2 = w(2, 'adopt', 'v.', '收养；采纳');
    const adept = w(3, 'adept', 'adj.', '熟练的');
    const expt = w(4, 'expt', 'n.', '实验');
    const dup = w(5, 'adapt', 'v.', '同形重复');
    const invalid1 = w(6, 'a|b', 'n.', '非法字符');
    const invalid2 = w(7, 'apple', 'n.', '');
    const fillers: Word[] = [];
    for (let i = 0; i < 160; i++) fillers.push(w(100 + i, `aw${i}`, 'n.', '填充'));
    const words = [target, adopt2, adept, expt, dup, invalid1, invalid2, ...fillers];
    expect(words.length).toBeGreaterThan(160);
    const pool = new Pool(words);
    const near = pool.nearValidEntries(pool.entryOf(target)!);
    const names = near.map((e) => e.word.word);
    // Same first char 'a' group (input order) then tail-2 'pt' group not already seen.
    expect(names.slice(0, 2)).toEqual(['adopt', 'adept']);
    expect(names.at(-1)).toBe('expt');
    expect(names).not.toContain('adapt');
    expect(names).not.toContain('a|b');
    expect(names).not.toContain('apple');
    // adopt/adept appear once (tail-2 dedup).
    expect(names.filter((n) => n === 'adopt')).toHaveLength(1);
    expect(names.filter((n) => n === 'adept')).toHaveLength(1);
    // Fillers count 160 + adopt + adept + expt = 163.
    expect(near).toHaveLength(163);
  });
});

describe('scores & ambiguity', () => {
  const adapt = w(1, 'adapt', 'v.', '适应；改编');
  const adopt = w(2, 'adopt', 'v.', '收养；采纳');
  const adaptation = w(3, 'adaptation', 'n.', '适应；改编本');
  const empty = w(9, '', 'n.', '');
  const pool = new Pool([adapt, adopt, adaptation, empty]);
  const a = pool.entryOf(adapt)!;
  const b = pool.entryOf(adopt)!;
  const c = pool.entryOf(adaptation)!;
  const e = new PoolEntry(empty, normalizeWord(empty.word), coreGloss(empty.meaning), posUnits(empty.pos));

  it('orthoScore follows the exact weighted formula', () => {
    expect(orthoScore(a, a)).toBe(1.0);
    expect(orthoScore(a, e)).toBe(0.0);
    // adapt vs adopt: edit 0.55*0.8, prefix 0.2*0.5, suffix 0.1*(2/3), length 0.15,
    // pos 0.15*1, family 0 -> 0.906666...
    expect(orthoScore(a, b)).toBeCloseTo(0.9066666666666667, 10);
    // adapt vs adaptation: edit 0.55*0.5, prefix 0.2*1, suffix 0, length 0.15*0.5,
    // pos 0.15*0, family 0.15*1 -> 0.7
    expect(orthoScore(a, c)).toBeCloseTo(0.7, 10);
  });

  it('glossScore follows 0.7*Jaccard + 0.3*Dice', () => {
    expect(glossScore(a, a)).toBe(1.0);
    expect(glossScore(a, e)).toBe(0.0);
    // 适应改编 vs 适应改编本: chars 4/5 overlap 4 -> 0.8; bigrams 3/4 overlap 3 -> 6/7.
    const expected = 0.7 * 0.8 + 0.3 * (6 / 7);
    expect(glossScore(a, c)).toBeCloseTo(expected, 10);
    // adopt core 收养采纳 vs adapt core 适应改编: no shared chars/bigrams -> 0
    expect(glossScore(a, b)).toBe(0);
  });

  it('isAmbiguous catches identical, containment, shared chars and high gloss', () => {
    expect(isAmbiguous(a, e)).toBe(false);
    expect(isAmbiguous(e, a)).toBe(false);
    expect(isAmbiguous(a, c)).toBe(true); // containment
    expect(isAmbiguous(c, a)).toBe(true);
    expect(isAmbiguous(a, b)).toBe(false);
    // Shared >= 2 chars and shorter side <= 8 chars.
    const x = new PoolEntry(w(20, 'x', 'n.', '放弃；遗弃'), 'x', '放弃遗弃', new Set(['n']));
    const y = new PoolEntry(w(21, 'y', 'n.', '抛弃；遗弃'), 'y', '抛弃遗弃', new Set(['n']));
    expect(isAmbiguous(x, y)).toBe(true);
    expect(glossScore(x, y)).toBeLessThan(0.6);
    // Identical core.
    const z = new PoolEntry(w(22, 'z', 'n.', '苹果'), 'z', '苹果', new Set(['n']));
    const z2 = new PoolEntry(w(23, 'z2', 'n.', '苹果'), 'z2', '苹果', new Set(['n']));
    expect(isAmbiguous(z, z2)).toBe(true);
  });

  it('isValidEntry combines valid word and non-empty core', () => {
    expect(isValidEntry(a)).toBe(true);
    expect(isValidEntry(e)).toBe(false);
    const badWord = new PoolEntry(w(24, 'bad*word', 'n.', '坏词'), 'badword', '坏词', new Set(['n']));
    expect(isValidEntry(badWord)).toBe(false);
  });
});

describe('pickDistractors (ported ConfuseTest + ordering/fallback)', () => {
  const adapt = w(1, 'adapt', 'v.', '适应；改编');
  const adopt = w(2, 'adopt', 'v.', '收养；采纳');
  const adaptation = w(3, 'adaptation', 'n.', '适应；改编本');
  const adjust = w(4, 'adjust', 'v.', '适应');
  const apple = w(5, 'apple', 'n.', '苹果');
  const zebra = w(6, 'zebra', 'n.', '斑马');

  it('prefers orthographically similar and excludes ambiguous (Kotlin test)', () => {
    const pool = new Confuse.Pool([adapt, adopt, adaptation, adjust, apple, zebra]);
    const picked = Confuse.pickDistractors(adapt, pool, Confuse.Mode.EN_ZH, 3, createSeededRandom(42), false);
    const names = picked.map((x) => x.word);
    expect(names).toContain('adopt');
    expect(names).not.toContain('adaptation');
    expect(names).not.toContain('adjust');
    expect(names).toHaveLength(3);
    // All picks safe: not ambiguous, not same family as target, unique option keys.
    const target = pool.entryOf(adapt)!;
    for (const pick of picked) {
      const entry = pool.entryOf(pick)!;
      expect(isAmbiguous(target, entry)).toBe(false);
      expect(sameFamily(target.norm, entry.norm)).toBe(false);
    }
    expect(new Set(picked.map((x) => coreGloss(x.meaning))).size).toBe(3);
  });

  it('ZH_EN excludes same-family forms and returns unique word options', () => {
    const pool = new Confuse.Pool([adapt, adopt, adaptation, adjust, apple, zebra]);
    const picked = Confuse.pickDistractors(adapt, pool, ConfuseMode.ZH_EN, 3, createSeededRandom(7), false);
    const names = picked.map((x) => x.word);
    expect(names).toContain('adopt');
    expect(names).not.toContain('adaptation');
    expect(names).not.toContain('adjust');
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(3);
  });

  it('EN_ZH dedupes near-identical glosses via take()', () => {
    const target = w(1, 'zebra', 'n.', '斑马');
    const pool = new Pool([
      target,
      w(2, 'apple', 'n.', '苹果'),
      w(3, 'mango', 'n.', '苹果'),
      w(5, 'tiger', 'n.', '老虎'),
      w(6, 'book', 'n.', '书'),
      w(7, 'cat', 'n.', '猫'),
    ]);
    const picked = pickDistractors(target, pool, 'EN_ZH', 3, createSeededRandom(1), false);
    // No ortho candidates (all < 0.4). Fallback order: apple, mango, tiger (len diff 0),
    // then book (diff 1), cat (diff 2). mango shares core "苹果" with apple -> skipped.
    expect(picked.map((x) => x.word)).toEqual(['apple', 'tiger', 'book']);
    expect(new Set(picked.map((x) => coreGloss(x.meaning))).size).toBe(3);
  });

  it('EN_ZH fallback prefers same POS, same first letter, then closest length', () => {
    const target = w(1, 'zebra', 'n.', '斑马');
    const pool = new Pool([
      target,
      w(2, 'run', 'v.', '跑'),
      w(3, 'apple', 'n.', '苹果'),
      w(4, 'zinc', 'n.', '锌'),
      w(5, 'tiger', 'n.', '老虎'),
      w(6, 'book', 'n.', '书'),
      w(7, 'cat', 'n.', '猫'),
    ]);
    const picked = pickDistractors(target, pool, 'EN_ZH', 3, createSeededRandom(1), false);
    // zinc: same pos + same first letter wins; apple/tiger: same pos, length diff 0;
    // run has mismatched POS and is never chosen.
    expect(picked.map((x) => x.word)).toEqual(['zinc', 'apple', 'tiger']);
  });

  it('EN_ZH excludes ambiguous synonyms entirely', () => {
    const target = w(1, 'abandon', 'v.', '放弃；遗弃');
    const pool = new Pool([
      target,
      w(2, 'quit', 'v.', '放弃'),
      w(3, 'forsake', 'v.', '放弃；遗弃'),
      w(4, 'leave', 'v.', '离开'),
      w(5, 'forget', 'v.', '忘记'),
    ]);
    const picked = pickDistractors(target, pool, 'EN_ZH', 3, createSeededRandom(1), false);
    const names = picked.map((x) => x.word);
    expect(names).not.toContain('quit');
    expect(names).not.toContain('forsake');
    expect(names).toContain('leave');
    expect(names).toContain('forget');
    expect(picked).toHaveLength(2);
  });

  it('vary=true shuffles ortho candidates deterministically without changing safety', () => {
    const target = w(1, 'adapt', 'v.', '适应；改编');
    const pool = new Pool([
      target,
      w(2, 'adopt', 'v.', '收养；采纳'),
      w(3, 'adept', 'adj.', '熟练的'),
      w(4, 'adult', 'n.', '成年人'),
      w(5, 'apple', 'n.', '苹果'),
      w(6, 'zebra', 'n.', '斑马'),
    ]);
    const fixed = pickDistractors(target, pool, 'EN_ZH', 2, createSeededRandom(1), false);
    expect(fixed.map((x) => x.word)).toEqual(['adopt', 'adept']);

    const a = pickDistractors(target, pool, 'EN_ZH', 2, createSeededRandom(9), true);
    const b = pickDistractors(target, pool, 'EN_ZH', 2, createSeededRandom(9), true);
    expect(a.map((x) => x.word)).toEqual(b.map((x) => x.word));
    expect(a).toHaveLength(2);
    for (const pick of a) {
      expect(['adopt', 'adept', 'adult']).toContain(pick.word);
    }

    let differed = false;
    for (let seed = 1; seed <= 60; seed++) {
      const picked = pickDistractors(target, pool, 'EN_ZH', 2, createSeededRandom(seed), true);
      const names = picked.map((x) => x.word);
      expect(names).toHaveLength(2);
      expect(new Set(names).size).toBe(2);
      for (const n of names) expect(['adopt', 'adept', 'adult']).toContain(n);
      if (names[0] !== 'adopt' || names[1] !== 'adept') differed = true;
    }
    expect(differed).toBe(true);
  });

  it('handles degenerate inputs', () => {
    const pool = new Pool([adapt, adopt, apple]);
    expect(pickDistractors(adapt, pool, 'EN_ZH', 0)).toEqual([]);
    expect(pickDistractors(adapt, pool, 'EN_ZH', -2)).toEqual([]);
    expect(pickDistractors(w(99, 'absent', 'adj.', '缺席的'), pool, 'EN_ZH', 3)).toEqual([]);
    // Entry exists in pool with empty meaning -> invalid target entry -> [].
    const withInvalid = new Pool([adapt, adopt, w(98, 'empty', 'n.', '')]);
    expect(pickDistractors(w(98, 'empty', 'n.', ''), withInvalid, 'EN_ZH', 3)).toEqual([]);
    expect(pickDistractors(adapt, new Pool([]), 'EN_ZH', 3)).toEqual([]);
    const all = pickDistractors(adapt, pool, 'EN_ZH', 10, createSeededRandom(1), false);
    expect(all.map((x) => x.word)).toEqual(['adopt', 'apple']);
    // Single-word pool -> no distractors.
    expect(pickDistractors(adapt, new Pool([adapt]), 'EN_ZH', 3)).toEqual([]);
  });
});

describe('confusable pair detection & ranking', () => {
  const adapt = w(1, 'adapt', 'v.', '适应；改编');
  const adopt = w(2, 'adopt', 'v.', '收养；采纳');
  const affect = w(3, 'affect', 'v.', '影响');
  const effect = w(4, 'effect', 'n.', '效果；影响');
  const zebra = w(5, 'zebra', 'n.', '斑马');
  const adept = w(6, 'adept', 'adj.', '熟练的');
  const adult = w(7, 'adult', 'n.', '成年人');
  const adaptation = w(8, 'adaptation', 'n.', '适应；改编本');
  const apple = w(9, 'apple', 'n.', '苹果');

  it('detects confusable pairs including first-letter diff (Kotlin test)', () => {
    expect(areConfusable(adapt, adopt)).toBe(true);
    expect(areConfusable(affect, effect)).toBe(true);
    expect(areConfusable(adapt, zebra)).toBe(false);
    // First-letter-different DL=1 pair.
    expect(areConfusable(w(20, 'ample', 'adj.', '充足的'), w(21, 'maple', 'n.', '枫树'))).toBe(true);
    // First-letter-different DL=2 with min length 4 and common suffix >= 2 requires
    // same first char or suffix>=2; "ample" vs "apple" is DL=1.
    expect(areConfusable(w(22, 'ample', 'adj.', '充足的'), apple)).toBe(true);
    // Same family / same norm / same id are not confusable.
    expect(areConfusable(adapt, adaptation)).toBe(false);
    expect(areConfusable(adapt, { ...adapt })).toBe(false);
    expect(areConfusable(adapt, w(1, 'adopt', 'v.', '收养；采纳'))).toBe(false);
    // Short words (<3) are not confusable.
    expect(areConfusable(w(23, 'go', 'v.', '去'), w(24, 'to', 'prep.', '到'))).toBe(false);
    // Length diff > 2.
    expect(areConfusable(w(25, 'cat', 'n.', '猫'), w(26, 'castle', 'n.', '城堡'))).toBe(false);
    // DL=2, same first char, min length >= 4.
    expect(areConfusable(adapt, adult)).toBe(true);
  });

  it('findConfusables returns effect for affect (Kotlin test)', () => {
    const candidates = [adapt, adopt, affect, effect, zebra];
    const partners = findConfusables(affect, candidates);
    expect(partners.map((x) => x.word)).toEqual(['effect']);
  });

  it('findConfusables filters length diff, same norm and same family; no ambiguity filter', () => {
    const candidates = [adapt, adopt, adept, adult, adaptation, apple, adaptation];
    const partners = findConfusables(adapt, candidates);
    expect(partners.map((x) => x.word)).toEqual(['adopt', 'adept', 'adult']);
    expect(findConfusables(adapt, candidates, 2).map((x) => x.word)).toEqual(['adopt', 'adept']);
    expect(findConfusables(adapt, candidates, 0)).toEqual([]);
    expect(findConfusables(adapt, candidates, -1)).toEqual([]);
    expect(findConfusables(w(50, 'ab', 'n.', '腹'), candidates)).toEqual([]);
    expect(findConfusables(w(51, 'adapt', 'v.', '适应'), [w(51, 'adopt', 'v.', '收养')])).toEqual([]);
  });

  it('findConfusables breaks DL/ortho ties by ord ascending', () => {
    const adoptLate = w(2, 'adopt', 'v.', '收养；采纳', 9);
    const adoptEarly = w(3, 'adopt', 'v.', '收养；采纳', 2);
    const partners = findConfusables(adapt, [adoptLate, adoptEarly]);
    expect(partners.map((x) => x.ord)).toEqual([2, 9]);
  });

  it('pickConfusablePartners ranks by DL asc, ortho desc, ord asc', () => {
    const pool = new Pool([adapt, adopt, adept, adult, adaptation, apple, zebra]);
    expect(pickConfusablePartners(adapt, pool).map((x) => x.word)).toEqual(['adopt', 'adept', 'adult']);
    expect(pickConfusablePartners(adapt, pool, 1).map((x) => x.word)).toEqual(['adopt']);
    expect(pickConfusablePartners(adapt, pool, 2).map((x) => x.word)).toEqual(['adopt', 'adept']);
    expect(pickConfusablePartners(adapt, pool, 0)).toEqual([]);
    expect(pickConfusablePartners(adapt, pool, -1)).toEqual([]);
    // Target not in the pool still uses a synthetic entry.
    const external = w(77, 'adapt', 'v.', '适应；改编');
    expect(pickConfusablePartners(external, pool, 2).map((x) => x.word)).toEqual(['adopt', 'adept']);
    // Short/invalid targets yield no partners.
    expect(pickConfusablePartners(w(78, 'go', 'v.', '去'), pool)).toEqual([]);
    expect(pickConfusablePartners(w(79, 'bad*word', 'v.', '坏'), pool)).toEqual([]);
  });

  it('hasConfusablePartner agrees with partner search (including words outside the pool)', () => {
    const pool = new Pool([adapt, adopt, adept, apple, zebra]);
    expect(hasConfusablePartner(adapt, pool)).toBe(true);
    expect(hasConfusablePartner(adopt, pool)).toBe(true);
    expect(hasConfusablePartner(adept, pool)).toBe(true);
    expect(hasConfusablePartner(apple, pool)).toBe(false);
    expect(hasConfusablePartner(zebra, pool)).toBe(false);
    expect(hasConfusablePartner(w(88, 'adapt', 'v.', '适应；改编'), pool)).toBe(true);
    expect(hasConfusablePartner(w(89, 'go', 'v.', '去'), pool)).toBe(false);
    const noPairs = new Pool([apple, zebra, w(90, 'book', 'n.', '书')]);
    expect(hasConfusablePartner(apple, noPairs)).toBe(false);
  });

  it('isConfusableEntries requires valid words and rejects ambiguous glosses', () => {
    const pool = new Pool([adapt, adopt, adult, adaptation, w(91, 'adjust', 'v.', '适应')]);
    const a = pool.entryOf(adapt)!;
    const adoptEntry = pool.entryOf(adopt)!;
    const adultEntry = pool.entryOf(adult)!;
    const adaptationEntry = pool.entryOf(adaptation)!;
    const adjustEntry = pool.entries.find((e) => e.word.word === 'adjust')!;
    expect(isConfusableEntries(a, adoptEntry)).toBe(true);
    expect(isConfusableEntries(adoptEntry, a)).toBe(true);
    expect(isConfusableEntries(a, adultEntry)).toBe(true);
    expect(isConfusableEntries(a, adaptationEntry)).toBe(false);
    expect(isConfusableEntries(a, adjustEntry)).toBe(false);
    expect(isConfusableEntries(a, a)).toBe(false);
    const sameNorm = new PoolEntry(w(92, 'adapt', 'v.', '别的'), 'adapt', '别的', new Set(['v']));
    expect(isConfusableEntries(a, sameNorm)).toBe(false);
  });

  it('Confuse namespace exposes Pool and Mode for Kotlin-style calls', () => {
    expect(Confuse.Pool).toBe(Pool);
    expect(Confuse.Mode.EN_ZH).toBe('EN_ZH');
    expect(Confuse.Mode.ZH_EN).toBe('ZH_EN');
    expect(ConfuseMode.EN_ZH).toBe('EN_ZH');
    expect(Confuse.Entry).toBe(PoolEntry);
    const pool = new Confuse.Pool([adapt, adopt]);
    expect(Confuse.pickConfusablePartners(adapt, pool).map((x) => x.word)).toEqual(['adopt']);
  });
});
