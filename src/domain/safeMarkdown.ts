/**
 * 轻量、安全的 Markdown 解析（用于隐私政策 / 开源许可等内置文档）。
 *
 * 设计目标：
 * - 只输出结构化 AST，由 React 以文本节点渲染，**不产生任何原始 HTML**，因此不存在
 *   `dangerouslySetInnerHTML` / XSS 注入面；
 * - 支持本项目文档实际用到的语法：标题（#~###）、段落、粗体、斜体、行内代码、
 *   链接（`[text](url)`、`<url>`、裸 URL）、无序/有序列表、表格、代码块、分隔线；
 * - 仅允许 http/https/mailto 链接；其它协议（javascript:、data: 等）退化为纯文本。
 */

export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'link'; href: string; children: MarkdownInline[] };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; inlines: MarkdownInline[] }
  | { type: 'paragraph'; inlines: MarkdownInline[] }
  | { type: 'list'; ordered: boolean; items: MarkdownInline[][] }
  | { type: 'code'; text: string }
  | { type: 'table'; header: MarkdownInline[][]; rows: MarkdownInline[][][] }
  | { type: 'hr' };

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

/** 只允许 http/https/mailto；其余返回 null（调用方退化为文本）。 */
export function sanitizeMarkdownUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url || !SAFE_URL.test(url)) return null;
  return url;
}

const CJK_END = /[\u3000-\u9fff\uff00-\uffef]$/;
const CJK_START = /^[\u3000-\u9fff\uff00-\uffef]/;

/** 合并软换行：中文与中文之间不插空格，其余用空格连接。 */
function joinSoftLines(lines: readonly string[]): string {
  let out = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (out.length === 0) {
      out = line;
    } else if (CJK_END.test(out) && CJK_START.test(line)) {
      out += line;
    } else {
      out += ` ${line}`;
    }
  }
  return out;
}

/** 行内解析：粗体、斜体、行内代码、链接、自动链接。 */
export function parseMarkdownInline(text: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  let buffer = '';
  let i = 0;
  const flush = (): void => {
    if (buffer.length > 0) {
      nodes.push({ type: 'text', text: buffer });
      buffer = '';
    }
  };
  while (i < text.length) {
    const rest = text.slice(i);
    const code = /^`([^`]+)`/.exec(rest);
    if (code) {
      flush();
      nodes.push({ type: 'code', text: code[1]! });
      i += code[0].length;
      continue;
    }
    const strong = /^\*\*([\s\S]+?)\*\*/.exec(rest);
    if (strong) {
      flush();
      nodes.push({ type: 'strong', children: parseMarkdownInline(strong[1]!) });
      i += strong[0].length;
      continue;
    }
    const em = /^\*([^*\s][^*]*?)\*/.exec(rest);
    if (em) {
      flush();
      nodes.push({ type: 'em', children: parseMarkdownInline(em[1]!) });
      i += em[0].length;
      continue;
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (link) {
      const href = sanitizeMarkdownUrl(link[2]!);
      if (href) {
        flush();
        nodes.push({ type: 'link', href, children: parseMarkdownInline(link[1]!) });
        i += link[0].length;
        continue;
      }
    }
    const angle = /^<(https?:\/\/[^>\s]+)>/.exec(rest);
    if (angle) {
      flush();
      nodes.push({ type: 'link', href: angle[1]!, children: [{ type: 'text', text: angle[1]! }] });
      i += angle[0].length;
      continue;
    }
    const bare = /^https?:\/\/[^\s<>()（）]+/.exec(rest);
    if (bare) {
      let url = bare[0];
      let trailing = '';
      while (/[.,;:!?。，；：！？、]$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      const href = sanitizeMarkdownUrl(url);
      if (href) {
        flush();
        nodes.push({ type: 'link', href, children: [{ type: 'text', text: url }] });
        buffer += trailing;
        i += bare[0].length;
        continue;
      }
    }
    buffer += rest[0]!;
    i += 1;
  }
  flush();
  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UL_RE = /^\s*[-*+]\s+(.*)$/;
const OL_RE = /^\s*\d+[.)]\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
const FENCE_RE = /^\s*```/;

function isTableStart(lines: readonly string[], index: number): boolean {
  const head = lines[index];
  const sep = lines[index + 1];
  return head !== undefined && sep !== undefined && head.trim().startsWith('|') && TABLE_SEP_RE.test(sep);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|+/, '')
    .replace(/\|+$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** 解析整篇 Markdown 为块级 AST。 */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }
    if (FENCE_RE.test(line)) {
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !FENCE_RE.test(lines[i]!)) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', text: codeLines.join('\n') });
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1]!.length as 1 | 2 | 3,
        inlines: parseMarkdownInline(heading[2]!.trim()),
      });
      i += 1;
      continue;
    }
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }
    if (isTableStart(lines, i)) {
      const header = splitTableRow(line).map(parseMarkdownInline);
      i += 2;
      const rows: MarkdownInline[][][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        rows.push(splitTableRow(lines[i]!).map(parseMarkdownInline));
        i += 1;
      }
      blocks.push({ type: 'table', header, rows });
      continue;
    }
    if (UL_RE.test(line) || OL_RE.test(line)) {
      const ordered = !UL_RE.test(line);
      const items: MarkdownInline[][] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const match = ordered ? OL_RE.exec(current) : UL_RE.exec(current);
        if (!match) break;
        items.push(parseMarkdownInline(match[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    // 段落：收集到空行或下一个块级语法开始
    const para: string[] = [];
    while (i < lines.length) {
      const current = lines[i]!;
      if (current.trim().length === 0) break;
      if (
        para.length > 0 &&
        (FENCE_RE.test(current) ||
          HEADING_RE.test(current) ||
          HR_RE.test(current) ||
          isTableStart(lines, i) ||
          UL_RE.test(current) ||
          OL_RE.test(current))
      ) {
        break;
      }
      para.push(current);
      i += 1;
    }
    blocks.push({ type: 'paragraph', inlines: parseMarkdownInline(joinSoftLines(para)) });
  }
  return blocks;
}

/** 提取文档纯文本（用于测试/搜索/兜底展示）。 */
export function markdownToPlainText(source: string): string {
  return parseMarkdown(source)
    .map((block) => {
      switch (block.type) {
        case 'heading':
        case 'paragraph':
          return inlinePlain(block.inlines);
        case 'list':
          return block.items.map((item) => `- ${inlinePlain(item)}`).join('\n');
        case 'code':
          return block.text;
        case 'table':
          return [block.header, ...block.rows].map((row) => row.map((cell) => inlinePlain(cell)).join(' | ')).join('\n');
        default:
          return '';
      }
    })
    .filter((part) => part.length > 0)
    .join('\n\n');
}

function inlinePlain(nodes: readonly MarkdownInline[]): string {
  return nodes.map(inlineNodePlain).join('');
}

function inlineNodePlain(node: MarkdownInline): string {
  if (node.type === 'text' || node.type === 'code') return node.text;
  return node.children.map(inlineNodePlain).join('');
}
