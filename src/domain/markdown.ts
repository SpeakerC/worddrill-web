/**
 * 词汇 Markdown 表格解析（1:1 移植 Android `VocabMarkdownParser.kt`）。
 *
 * 支持 `| 序号 | 英文 | 词性 | 汉语 |`、`| 英文 | 汉语 |`、`| 英文 | 词性 | 汉语 |`
 * 以及无表头表格；自动跳过表头行、分隔行、全空行；单元格清理 `**`/反引号；
 * 按 `word.toLowerCase()` 去重（保留首次出现）；要求单词含字母、释义非空。
 */

import type { VocabEntry } from './models';

export type { VocabEntry };

const SEPARATOR = /^:?-{2,}:?$/;
const NUMERIC = /^\d+[.、]?$/;

function removeSurrounding(text: string, delimiter: string): string {
  if (
    text.startsWith(delimiter) &&
    text.endsWith(delimiter) &&
    text.length >= delimiter.length * 2
  ) {
    return text.slice(delimiter.length, text.length - delimiter.length);
  }
  return text;
}

function clean(cell: string): string {
  let out = cell.trim();
  out = removeSurrounding(out, '**');
  out = removeSurrounding(out, '`');
  return out.trim();
}

function isHeader(cells: readonly string[]): boolean {
  const joined = cells.join('').toLowerCase();
  const hasWordCol =
    joined.includes('英文') || joined.includes('单词') || joined.includes('词汇') || joined.includes('word');
  const hasMeaningCol =
    joined.includes('汉语') ||
    joined.includes('中文') ||
    joined.includes('释义') ||
    joined.includes('翻译') ||
    joined.includes('meaning');
  return hasWordCol && hasMeaningCol;
}

function isValidWord(word: string): boolean {
  return word.trim().length > 0 && /[a-zA-Z]/.test(word) && !word.includes('|');
}

export const VocabMarkdownParser = {
  /** 解析 Markdown 表格为词条列表（保持出现顺序、按小写英文去重）。 */
  parse(markdown: string): VocabEntry[] {
    const out = new Map<string, VocabEntry>();
    for (const rawLine of markdown.split(/\r\n|\r|\n/)) {
      const line = rawLine.trim();
      if (!line.includes('|')) continue;
      const trimmed = line.replace(/^\|+/, '').replace(/\|+$/, '');
      const cells = trimmed.split('|').map(clean);
      if (cells.length === 0) continue;
      if (cells.every((c) => c.length === 0)) continue;
      if (cells.every((c) => SEPARATOR.test(c))) continue;
      if (isHeader(cells)) continue;

      const first = cells[0] ?? '';
      const body = NUMERIC.test(first) ? cells.slice(1) : cells;
      let word: string;
      let pos: string;
      let meaning: string;
      if (body.length >= 3) {
        word = body[0]!;
        pos = body[1]!;
        meaning = body[2]!;
      } else if (body.length === 2) {
        word = body[0]!;
        pos = '';
        meaning = body[1]!;
      } else {
        continue;
      }
      if (!isValidWord(word) || meaning.trim().length === 0) continue;
      const key = word.toLowerCase();
      if (out.has(key)) continue;
      out.set(key, { word, pos, meaning });
    }
    return [...out.values()];
  },
};

export default VocabMarkdownParser;
