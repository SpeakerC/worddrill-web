import { describe, expect, it } from 'vitest';
import { Pos, TextDistance } from './text';

describe('Pos', () => {
  it('normalizes common part-of-speech spellings', () => {
    expect(Pos.normalize('a./ad.')).toBe('adj.&adv.');
    expect(Pos.normalize('n.')).toBe('n.');
    expect(Pos.normalize('v. & n.')).toBe('v.&n.');
    expect(Pos.normalize('vt./vi.')).toBe('vt.&vi.');
    expect(Pos.normalize('modal v')).toBe('modal v.');
    expect(Pos.normalize('modal v.')).toBe('modal v.');
    expect(Pos.normalize('Modal V.')).toBe('modal v.');
    expect(Pos.normalize('interj.')).toBe('int.');
    expect(Pos.normalize('interjection')).toBe('int.');
    expect(Pos.normalize('a')).toBe('adj.');
    expect(Pos.normalize('ad')).toBe('adv.');
    expect(Pos.normalize('n./n.')).toBe('n.');
    expect(Pos.normalize('  ')).toBe('');
    // Unrecognized text is returned trimmed as-is.
    expect(Pos.normalize(' 动词短语 ')).toBe('动词短语');
    expect(Pos.normalize('phr.')).toBe('phr.');
  });

  it('normalizes a./ad./vnum. inside meanings only at boundaries', () => {
    expect(Pos.normalizeMeaning('a. 苹果')).toBe('adj. 苹果');
    expect(Pos.normalizeMeaning('ad. 快地')).toBe('adv. 快地');
    expect(Pos.normalizeMeaning('vnum. 数字')).toBe('num. 数字');
    expect(Pos.normalizeMeaning('n. 苹果；a. 红的；ad. 快地；vnum. 数字')).toBe(
      'n. 苹果；adj. 红的；adv. 快地；num. 数字',
    );
    // Boundaries are start-of-string or whitespace/comma/semicolon/slash, matching Kotlin.
    expect(Pos.normalizeMeaning('同a. 不替换')).toBe('同a. 不替换');
    expect(Pos.normalizeMeaning('x/ad. y')).toBe('x/adv. y');
    expect(Pos.normalizeMeaning('x,a. y')).toBe('x,adj. y');
  });

  it('extracts normalized units', () => {
    expect([...Pos.units('vt.&n.')].sort()).toEqual(['n', 'vt']);
    expect([...Pos.units('a./ad.')].sort()).toEqual(['adj', 'adv']);
    expect([...Pos.units('modal v.')]).toEqual(['modal v']);
    expect([...Pos.units('interj.')]).toEqual(['int']);
    expect([...Pos.units('v. / n.')].sort()).toEqual(['n', 'v']);
    expect([...Pos.units('动词短语')]).toEqual(['动词短语']);
    expect(Pos.units('').size).toBe(0);
    expect(Pos.units('  ').size).toBe(0);
  });

  it('matches filters with verb umbrella and unknown filters', () => {
    expect(Pos.matchesFilter('vt.', 'v')).toBe(true);
    expect(Pos.matchesFilter('vi.&vt.', 'v')).toBe(true);
    expect(Pos.matchesFilter('v.', 'v')).toBe(true);
    expect(Pos.matchesFilter('n.', 'v')).toBe(false);
    expect(Pos.matchesFilter('adj.', 'a')).toBe(true);
    expect(Pos.matchesFilter('adj.&adv.', 'ad')).toBe(true);
    expect(Pos.matchesFilter('n.', 'n')).toBe(true);
    expect(Pos.matchesFilter('n.', '')).toBe(true);
    expect(Pos.matchesFilter('n.', '   ')).toBe(true);
    expect(Pos.matchesFilter('n.', 'unknown')).toBe(false);
    expect(Pos.matchesFilter('modal v.', 'modal')).toBe(true);
    // "vt" filter target is not umbrella-matched by plain v.
    expect(Pos.matchesFilter('v.', 'vt')).toBe(false);
  });
});

describe('TextDistance', () => {
  it('computes Levenshtein edit distance', () => {
    expect(TextDistance.editDistance('same', 'same')).toBe(0);
    expect(TextDistance.editDistance('', 'abc')).toBe(3);
    expect(TextDistance.editDistance('abc', '')).toBe(3);
    expect(TextDistance.editDistance('', '')).toBe(0);
    expect(TextDistance.editDistance('kitten', 'sitting')).toBe(3);
    expect(TextDistance.editDistance('flaw', 'lawn')).toBe(2);
    expect(TextDistance.editDistance('ab', 'ba')).toBe(2);
    expect(TextDistance.editDistance('receive', 'recieve')).toBe(2);
  });

  it('checks similar length with tolerance', () => {
    expect(TextDistance.similarLength('ab', 'abcd')).toBe(true);
    expect(TextDistance.similarLength('ab', 'abcde')).toBe(false);
    expect(TextDistance.similarLength('ab', 'abcde', 3)).toBe(true);
    expect(TextDistance.similarLength('ab', 'ab', 0)).toBe(true);
  });
});
