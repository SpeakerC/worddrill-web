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
      '| **`vocab`** | `释义` |\r\n' +
      '| `**nested**` | x |\r\n' +
      '| plain | 普通 |\r\n' +
      'not a table row\r\n';
    const parsed = VocabMarkdownParser.parse(md);
    expect(parsed).toEqual([
      { word: 'vocab', pos: '', meaning: '释义' },
      // rc5：isValidWord 要求含英文字母，清理后仍带 ** 的 `**nested**` 仍含字母，保留；
      // 纯中文/符号词头会被拒绝（见下方用例）。
      { word: '**nested**', pos: '', meaning: 'x' },
      { word: 'plain', pos: '', meaning: '普通' },
    ]);
  });

  it('rc5：表头识别支持 单词/词汇/word + 释义/翻译/meaning；纯中文词头被拒绝', () => {
    const md = [
      '| 单词 | 释义 |',
      '| --- | --- |',
      '| apple | 苹果 |',
      '| 香蕉 | 香蕉 |',
      '| word | meaning |',
      '| --- | --- |',
      '| book | 书 |',
    ].join('\n');
    expect(VocabMarkdownParser.parse(md)).toEqual([
      { word: 'apple', pos: '', meaning: '苹果' },
      { word: 'book', pos: '', meaning: '书' },
    ]);
  });

  it('returns empty list for empty or table-less input', () => {
    expect(VocabMarkdownParser.parse('')).toEqual([]);
    expect(VocabMarkdownParser.parse('no pipes here')).toEqual([]);
    expect(VocabMarkdownParser.parse('|')).toEqual([]);
    expect(VocabMarkdownParser.parse('| | | |')).toEqual([]);
  });
});
