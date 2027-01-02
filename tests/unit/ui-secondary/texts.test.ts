import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ABOUT_FALLBACK,
  HELP_BODY,
  IMPORT_PROMPT_TEXT,
  WEB_ABOUT_ROWS,
  compactDateStamp,
  compactMinuteStamp,
  daysUntilExam,
  examDateFromDays,
  formatDateTime,
  formatSpeechRate,
  parseAboutText,
  palettePreview,
  safePercent,
  splitSmartParseUrls,
  startOfLocalDay,
} from '../../../src/pages/secondary/texts';
import { COLOR_PRESETS } from '../../../src/domain';

const ROOT = resolve(__dirname, '../../..');
const HANDOFF_STRINGS = resolve(
  ROOT,
  'handoff/WordDrill-v2.0.0-rc3-WebHandoff/source/app/src/main/res/values/strings.xml',
);

function decodeAndroidString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

describe('ImportPage · AI prompt fidelity', () => {
  it('IMPORT_PROMPT_TEXT 与 Android strings.xml 的 import_prompt_text 逐字一致', () => {
    const xml = readFileSync(HANDOFF_STRINGS, 'utf8');
    const m = /<string name="import_prompt_text">([\s\S]*?)<\/string>/.exec(xml);
    expect(m).toBeTruthy();
    const android = decodeAndroidString(m![1]!);
    expect(IMPORT_PROMPT_TEXT).toBe(android);
    // 除 XML 转义（&amp; → &）与换行转义（\n → 真实换行）外，不再有任何差异。
    expect(IMPORT_PROMPT_TEXT.replace(/\n/g, '\\n')).toBe(m![1]!.trim().replace(/&amp;/g, '&'));
  });

  it('prompt 包含三字段格式、分隔行、词性与「在此粘贴单词」', () => {
    expect(IMPORT_PROMPT_TEXT).toContain('英文 | 词性 | 汉语');
    expect(IMPORT_PROMPT_TEXT).toContain('--- | --- | ---');
    expect(IMPORT_PROMPT_TEXT).toContain('competence | n. | 能力；胜任');
    expect(IMPORT_PROMPT_TEXT).toContain('多个词性用 & 连接');
    expect(IMPORT_PROMPT_TEXT).toContain('（在此粘贴单词）');
  });
});

describe('MinePage · help text', () => {
  it('覆盖 14 种题型、SM-2 间隔、快捷键与 Web 适配说明', () => {
    for (const mode of [
      '闪卡快刷',
      '易混词辨析',
      '词组辨析',
      '固定搭配',
      '词组快刷',
      '熟词僻义',
      '英译汉',
      '汉译英',
      '单词默写',
      '听音拼写',
      '听音选义',
      '例句填词',
      '词形变化',
      '混合题型',
    ]) {
      expect(HELP_BODY).toContain(mode);
    }
    expect(HELP_BODY).toContain('1、2、4、7、15、30、60 天');
    expect(HELP_BODY).toContain('Space');
    expect(HELP_BODY).toContain('Ctrl / ⌘ + Z');
    expect(HELP_BODY).toContain('Web Speech API');
    expect(HELP_BODY).toContain('浏览器通知');
    expect(HELP_BODY).toContain('PWA');
    expect(HELP_BODY).toContain('JSON 备份');
    expect(HELP_BODY).toContain('访问旧版');
    expect(HELP_BODY).toContain('web-3.0');
    expect(HELP_BODY).not.toContain('离线语音包下载');
  });
});

describe('About parsing (Android AboutConfig.kt parity)', () => {
  it('解析 public/data/about.txt', () => {
    const text = readFileSync(resolve(ROOT, 'public/data/about.txt'), 'utf8');
    const info = parseAboutText(text);
    expect(info.name).toBe('单词练习');
    expect(info.version).toBe('2.2.6');
    expect(info.developer).toBe('zlt mtc');
    expect(info.summary).toContain('看单词、记释义、练拼写、听发音');
    expect(info.rows.map((r) => r.label)).toEqual(['架构', '词库', '数据', '旧版']);
    expect(info.rows[0]!.value).toBe('React + TypeScript + Vite（Web / PWA 重构版）');
    expect(info.rows[3]!.value).toContain('/legacy/');
    expect(info.note).toContain('仅供学习交流使用');
  });

  it('空文本仅回退名称与版本（对齐 AboutConfig.parse），其余字段为空', () => {
    const info = parseAboutText('', ABOUT_FALLBACK);
    expect(info.name).toBe(ABOUT_FALLBACK.name);
    expect(info.version).toBe(ABOUT_FALLBACK.version);
    expect(info.summary).toBe('');
    expect(info.rows).toEqual([]);
    expect(info.note).toBe('');
  });

  it('支持多行缩进、冒号与全角分隔符', () => {
    const info = parseAboutText(
      ['名称：测试应用', '版本: 9.9', '简介：第一行', '  第二行', '信息 = 架构 | Web', '信息 = 纯文本行', '备注：仅供测试'].join('\n'),
    );
    expect(info.name).toBe('测试应用');
    expect(info.version).toBe('9.9');
    expect(info.summary).toBe('第一行\n第二行');
    expect(info.rows).toEqual([
      { label: '架构', value: 'Web' },
      { label: '', value: '纯文本行' },
    ]);
    expect(info.note).toBe('仅供测试');
  });

  it('Web 关于信息行包含版本 / 技术 / 语音 / 提醒 / 数据 / 旧版', () => {
    expect(WEB_ABOUT_ROWS.map((r) => r.label)).toEqual(['版本', '技术', '语音', '提醒', '数据', '旧版']);
    const labels = WEB_ABOUT_ROWS.map((r) => r.value).join('\n');
    expect(labels).toContain('React 19 + TypeScript');
    expect(labels).toContain('Web Speech API');
    expect(labels).toContain('IndexedDB');
    expect(labels).toContain('web-3.0');
  });
});

describe('考试倒计时日期计算', () => {
  it('examDateFromDays 落在本地零点，daysUntilExam 往返一致', () => {
    const now = new Date(2026, 11, 25, 23, 45, 12, 345).getTime();
    const ms = examDateFromDays(30, now);
    const d = new Date(ms);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(d.getSeconds()).toBe(0);
    expect(d.getMilliseconds()).toBe(0);
    expect(daysUntilExam(ms, now)).toBe(30);
    expect(ms).toBe(startOfLocalDay(now) + 30 * 86_400_000);
  });

  it('当天考试为 0 天，已过考试为负', () => {
    const now = new Date(2026, 11, 25, 9, 0, 0).getTime();
    expect(daysUntilExam(examDateFromDays(0, now), now)).toBe(0);
    expect(daysUntilExam(examDateFromDays(-2, now), now)).toBe(-2);
  });
});

describe('格式化与文件名工具', () => {
  it('formatSpeechRate 对齐 Android Float.toString', () => {
    expect(formatSpeechRate(0.75)).toBe('0.75');
    expect(formatSpeechRate(1)).toBe('1.0');
    expect(formatSpeechRate(1.25)).toBe('1.25');
  });

  it('日期时间格式为本地 yyyy-MM-dd HH:mm，0 视为暂无', () => {
    const ms = new Date(2026, 0, 5, 8, 7, 0).getTime();
    expect(formatDateTime(ms)).toBe('2026-01-05 08:07');
    expect(formatDateTime(0)).toBe('暂无');
  });

  it('备份与分享文件名时间戳', () => {
    const ms = new Date(2026, 11, 25, 23, 5, 0).getTime();
    expect(compactDateStamp(ms)).toBe('20261225');
    expect(compactMinuteStamp(ms)).toBe('20261225-2305');
  });

  it('safePercent 避免除零与 NaN', () => {
    expect(safePercent(1, 3)).toBe(33);
    expect(safePercent(0, 0)).toBe(0);
    expect(safePercent(Number.NaN, 5)).toBe(0);
    expect(safePercent(3, 3)).toBe(100);
  });
});

describe('配色预览与解析地址', () => {
  it('5 套配色在明暗模式均有预览色值', () => {
    for (const preset of COLOR_PRESETS) {
      for (const dark of [false, true]) {
        const p = palettePreview(preset, dark);
        for (const key of ['brand', 'soft', 'heroBg', 'heroDeep'] as const) {
          expect(p[key]).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it('splitSmartParseUrls 支持中英文逗号、分号与换行', () => {
    expect(splitSmartParseUrls('https://a.test/x, https://b.test/y；https://c.test/z\n https://d.test/w ')).toEqual([
      'https://a.test/x',
      'https://b.test/y',
      'https://c.test/z',
      'https://d.test/w',
    ]);
    expect(splitSmartParseUrls('  ,  ')).toEqual([]);
  });
});
