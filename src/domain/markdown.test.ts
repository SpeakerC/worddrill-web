import { describe, expect, it } from 'vitest';
import { Pos } from './text';
import { VocabMarkdownParser } from './markdown';

describe('VocabMarkdownParser (ported VocabMarkdownParserTest + edge cases)', () => {
  it('parses markdown tables and Pos normalizes (Kotlin test)', () => {
    const md = [
      '| # | 英文 | 词性 | 汉语 |',
      '|---|---|---|---|',
      '| 1 | pick out | 动词短语 | 精心挑选 |',
      '| 2 | **ability** | `n.` | 能力 |',
      '| 3 | ability | n. | 重复应跳过 |',
      '| abandon | v. | 放弃 |',
    ].join('\n');
    const parsed = VocabMarkdownParser.parse(md);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({ word: 'pick out', pos: '动词短语', meaning: '精心挑选' });
    expect(parsed[1]).toEqual({ word: 'ability', pos: 'n.', meaning: '能力' });
    expect(parsed[2]).toEqual({ word: 'abandon', pos: 'v.', meaning: '放弃' });

    expect(Pos.normalize('a./ad.')).toBe('adj.&adv.');
    expect(Pos.matchesFilter('vt.', 'v')).toBe(true);
  });

  it('supports 2-column rows, optional number column, and no outer pipes', () => {
    const md = [
      '| 英文 | 中文 |',
      '| --- | --- |',
      '| apple | 苹果 |',
      '| 2 | banana | 香蕉 |',
      'pick out | 动词短语 | 精心挑选',
      'abandon | v. | 放弃',
    ].join('\n');
    const parsed = VocabMarkdownParser.parse(md);
    expect(parsed).toEqual([
      { word: 'apple', pos: '', meaning: '苹果' },
      { word: 'banana', pos: '', meaning: '香蕉' },
      { word: 'pick out', pos: '动词短语', meaning: '精心挑选' },
      { word: 'abandon', pos: 'v.', meaning: '放弃' },
    ]);
  });

  it('skips header, separator, empty and invalid rows; dedupes case-insensitively', () => {
    const md = [
      '| 英文 | 词性 | 汉语 |',
      '|:---|---:|---:|',
      '| --- | --- | --- |',
      '| Ability | n. | 能力 |',
      '| ability | n. | 重复 |',
      '| ABILITY | n. | 再重复 |',
      '| 123 | | 无字母 |',
      '| | n. | 空词 |',
      '| onlyone |',
      '| word | n. |  |',
      '| good | adj. | 好的 |',
      '| 2. | better | adj. | 更好的 |',
      '| 3、 | best | adj. | 最好的 |',
    ].join('\n');
    const parsed = VocabMarkdownParser.parse(md);
    expect(parsed).toEqual([
      { word: 'Ability', pos: 'n.', meaning: '能力' },
      { word: 'good', pos: 'adj.', meaning: '好的' },
      { word: 'better', pos: 'adj.', meaning: '更好的' },
      { word: 'best', pos: 'adj.', meaning: '最好的' },
    ]);
  });

  it('handles bold/backtick combinations, CRLF and non-table lines', () => {
    const md =
      'some notes\r\n' +
      '| 英文 | 汉语 |\r\n' +
      '| **`word`** | `释义` |\r\n' +
      '| `**nested**` | x |\r\n' +
      '| plain | 普通 |\r\n' +
      'not a table row\r\n';
    const parsed = VocabMarkdownParser.parse(md);
    expect(parsed).toEqual([
      { word: 'word', pos: '', meaning: '释义' },
      // clean() removes ** then ` (in that order), so "`**nested**`" keeps its ** markers.
      // isValidWord only requires at least one letter, so the entry is kept (Kotlin parity).
      { word: '**nested**', pos: '', meaning: 'x' },
      { word: 'plain', pos: '', meaning: '普通' },
    ]);
  });

  it('returns empty list for empty or table-less input', () => {
    expect(VocabMarkdownParser.parse('')).toEqual([]);
    expect(VocabMarkdownParser.parse('no pipes here')).toEqual([]);
    expect(VocabMarkdownParser.parse('|')).toEqual([]);
    expect(VocabMarkdownParser.parse('| | | |')).toEqual([]);
  });
});
