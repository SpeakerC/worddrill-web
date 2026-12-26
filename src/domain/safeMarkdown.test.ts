import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { markdownToPlainText, parseMarkdown, parseMarkdownInline, sanitizeMarkdownUrl } from './safeMarkdown';

const ROOT = resolve(__dirname, '../..');

describe('safeMarkdown（审计 F-11：安全渲染隐私政策 / 开源许可）', () => {
  it('parses headings, paragraphs, lists, code blocks, tables, bold, inline code and links', () => {
    const src = [
      '# 标题',
      '',
      '第一段 **加粗** 与 `code`，中文',
      '软换行。',
      '',
      '- 项目一',
      '- 项目二 [链接](https://example.com/a)',
      '',
      '1. 有序一',
      '2. 有序二',
      '',
      '| 列 A | 列 B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '```',
      'const x = 1;',
      '```',
      '',
      '---',
    ].join('\n');
    const blocks = parseMarkdown(src);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'table',
      'code',
      'hr',
    ]);
    const heading = blocks[0]!;
    expect(heading.type === 'heading' && heading.level).toBe(1);
    const para = blocks[1]!;
    expect(para.type === 'paragraph' && para.inlines).toEqual([
      { type: 'text', text: '第一段 ' },
      { type: 'strong', children: [{ type: 'text', text: '加粗' }] },
      { type: 'text', text: ' 与 ' },
      { type: 'code', text: 'code' },
      { type: 'text', text: '，中文软换行。' },
    ]);
    const list = blocks[2]!;
    expect(list.type === 'list' && list.ordered).toBe(false);
    expect(list.type === 'list' && list.items).toHaveLength(2);
    expect(blocks[3]!.type === 'list' && blocks[3]!.ordered).toBe(true);
    const table = blocks[4]!;
    expect(table.type === 'table' && table.header).toHaveLength(2);
    expect(table.type === 'table' && table.rows).toEqual([
      [[{ type: 'text', text: '1' }], [{ type: 'text', text: '2' }]],
    ]);
    expect(blocks[5]).toEqual({ type: 'code', text: 'const x = 1;' });
    expect(blocks[6]).toEqual({ type: 'hr' });
  });

  it('never emits raw HTML nodes and only allows http/https/mailto links', () => {
    // 原始 HTML 只作为文本节点，不会被当作标签执行
    const html = parseMarkdownInline('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(html.every((n) => n.type === 'text')).toBe(true);
    expect(html.map((n) => (n.type === 'text' ? n.text : '')).join('')).toContain('<script>');

    // 危险协议退化为纯文本，不生成 link 节点
    const js = parseMarkdownInline('[点我](javascript:alert(1))');
    expect(js.some((n) => n.type === 'link')).toBe(false);
    expect(js.map((n) => (n.type === 'text' ? n.text : '')).join('')).toContain('javascript:alert(1)');
    const data = parseMarkdownInline('[x](data:text/html,<script>alert(1)</script>)');
    expect(data.some((n) => n.type === 'link')).toBe(false);

    expect(sanitizeMarkdownUrl('https://example.com')).toBe('https://example.com');
    expect(sanitizeMarkdownUrl('http://example.com')).toBe('http://example.com');
    expect(sanitizeMarkdownUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(sanitizeMarkdownUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeMarkdownUrl('data:text/html,x')).toBeNull();

    // 安全链接、自动链接、裸 URL 均解析为 link；尾部中文标点保留为文本
    const links = parseMarkdownInline('见 <https://a.example/x> 与 https://b.example/y。');
    const hrefs = links.filter((n) => n.type === 'link').map((n) => (n.type === 'link' ? n.href : ''));
    expect(hrefs).toEqual(['https://a.example/x', 'https://b.example/y']);
    expect(links[links.length - 1]).toEqual({ type: 'text', text: '。' });
  });

  it('plain text conversion strips markdown syntax', () => {
    const text = markdownToPlainText('# 标题\n\n正文 **加粗** [链接](https://a.example)\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(text).toContain('标题');
    expect(text).toContain('正文 加粗 链接');
    expect(text).toContain('A | B');
    expect(text).not.toContain('**');
    expect(text).not.toContain('|---');
  });

  it('renders the shipped privacy/license docs as structured markdown (no raw syntax leaking)', () => {
    for (const name of ['privacy.md', 'license.md']) {
      const md = readFileSync(resolve(ROOT, 'public/data', name), 'utf8');
      const blocks = parseMarkdown(md);
      expect(blocks.some((b) => b.type === 'heading')).toBe(true);
      expect(blocks.some((b) => b.type === 'paragraph')).toBe(true);
      const plain = markdownToPlainText(md);
      expect(plain).not.toContain('##');
      expect(plain).not.toContain('**');
      expect(plain).not.toContain('|---');
      expect(plain).not.toMatch(/\]\(https?:/);
    }
    const privacy = markdownToPlainText(readFileSync(resolve(ROOT, 'public/data/privacy.md'), 'utf8'));
    expect(privacy).toContain('WordDrill Web');
    expect(privacy).not.toContain('Android 平台');
    expect(privacy).toContain('AI 生成双语例句');
    expect(privacy).toContain('worddrill-web');
    const license = markdownToPlainText(readFileSync(resolve(ROOT, 'public/data/license.md'), 'utf8'));
    expect(license).toContain('3846');
    expect(license).toContain('4542');
    expect(license).toContain('Manrope');
    expect(license).toContain('SIL Open Font License 1.1');
    expect(license).toContain('React');
    expect(license).not.toContain('Jetpack Compose');
    expect(license).not.toContain('Kotlin 标准库');
  });
});
