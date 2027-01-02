/**
 * 次级页面共享文案与纯工具：
 * - AI 导入提示词（与 Android `R.string.import_prompt_text` 逐字一致）
 * - Web 重构版使用帮助
 * - `about.txt` 解析（移植 Android `AboutConfig.parse`）与静态文档读取
 * - 考试日期 / 时间 / 文件名 / 配色预览等纯函数
 */

import {
  COLOR_PRESETS,
  type ColorSchemePreset,
  type KnownBehavior,
} from '../../domain';
import { loadDocs } from '../../data/assets';

/* -------------------------------------------------------------------------- */
/* AI 导入提示词（逐字对齐 Android strings.xml import_prompt_text）              */
/* -------------------------------------------------------------------------- */

export const IMPORT_PROMPT_TEXT = `请把下面的词汇整理成纯文本清单。只输出文本行，不要使用排版格式，也不要加代码块标记。

输出格式：每行一个词条，用竖线 | 分隔三个字段，顺序固定为「英文 | 词性 | 汉语」。竖线是格式的一部分，每行都必须保留。

第一行写：英文 | 词性 | 汉语
第二行写：--- | --- | ---
之后每行一个词条，例如：competence | n. | 能力；胜任

要求：
1. 只输出这些文本行，不要解释、标题或前后缀；
2. 词性用缩写加句点，如 n. v. vt. vi. adj. adv. prep. conj. pron. num. int. art. modal v.，多个词性用 & 连接；
3. 释义用中文，多个义项用「；」分隔，不加编号、例句和音标；
4. 词组与短语保留原样，词性可留空；
5. 按原文顺序排列，不合并、不漏词。

词汇如下：
（在此粘贴单词）`;

/** 导入页格式提示（对应 Android import_columns_hint / import_phrase_tip 等）。 */
export const IMPORT_FORMAT_HINTS = [
  '每行一个词条，用竖线 | 分隔三个字段：英文 | 词性 | 汉语；序号列与 Markdown 表格均可识别。',
  '词性用缩写加句点（n. / v. / adj. …），多个词性用 & 连接；词组与短语词性可留空。',
  '文件支持 .md / .markdown / .txt，自动识别 UTF-8 与 GBK 编码。',
  '解析按英文去重（保留首次出现），保存时还会跳过目标词库中已有的同名单词。',
];

/**
 * 旧版（web-3.0）入口：旧版静态资源打包在 `public/legacy/`，与新站同源部署。
 * 相对路径保证 GitHub Pages 项目子路径 / 自定义域名下都能正确解析。
 */
export const LEGACY_APP_URL = './legacy/';

/* -------------------------------------------------------------------------- */
/* 使用帮助（Web 重构版）                                                      */
/* -------------------------------------------------------------------------- */

export const HELP_BODY = `一、学习包
按当日配额组合「到期复习」「错题」「未练习的新词」，一次开始。配额在「我的 → 每日学习包题量」中调整。

首页「范围」里还可设置出题顺序：随机 / 词库序 / 字母 A→Z；字母序下可按 A–Z 首字母筛选（显示各字母可用词数，已刷完的字母会变淡）。「练习模式」右侧「编辑精选」可自定义首页精选网格的展示模式与顺序（至少保留 1 个，可恢复默认）。快速筛选组卷同样支持随机 / 词库序 / 字母序。

二、复习等级（SM-2 变体）
每次答对升一级，间隔依次为 1、2、4、7、15、30、60 天；答错归零，次日重来。等级达到 5 级视为掌握。开启「答完题后自评」后，可按认识 / 模糊 / 忘了调整排期。

错题默认在连续答对 2 次（或自评「认识」累计 2 次）后自动移出错题本；若希望错题一直留在错题本中，可在「我的 → 学习设置 → 错题永远存在错题本」开启（开启后，除人为删除外，错题不会离开错题本：连对、自评「认识」与直接掌握都会保留错题；「标记已掌握 / 太简单」属于明确操作仍会移出；仅「移出 / 清空」可删除）。开启时每日学习包只抽待巩固错题（连对不足 2 次），错题本仍显示全部；关闭后恢复自动移出规则，已有错题不立即清理，下一次答对达到 2 次时移出。

三、14 种题型
1. 闪卡快刷：点卡翻面看释义例句，左滑忘 / 右滑过；本轮不重练，可连续撤销。
2. 易混词辨析：专练形近易混词，答错弹出双词对比。
3. 词组辨析：同根易混短语 4 选 1，答后展开全组对比（使用独立题库，答错不污染母词记录）。
4. 固定搭配：高频动词/形容词/介词/名词搭配 4 选 1，支持按分类与状态筛选。
5. 词组快刷：闪卡式快刷固定搭配与词组，支持按分类/范围/状态筛选。
6. 熟词僻义：结合例句专考熟词的不常见释义。
7. 英译汉：看英文，从四个中文释义中选。
8. 汉译英：看中文，从四个英文单词中选。
9. 单词默写：看中文，自己拼写英文。
10. 听音拼写：听发音，自己拼出英文单词。
11. 听音选义：听发音，从四个中文释义中选。
12. 例句填词：看中文句意，把例句里挖掉的词填上。
13. 词形变化：填过去式，或常见名词的复数。
14. 混合题型：多种题型混着来，同一个词固定对应同一题型。
「会 / 记得」处理方式可在「我的 → 学习设置」中选择：进复习（默认）、仅闪卡「记得」标已掌握、所有模式答对直接标已掌握。

四、练习操作与快捷键
闪卡：Space 或点击翻面，← 忘了，→ 记得，Ctrl / ⌘ + Z 撤销上一张（本次练习内不限步数）。
选择题：按 1–4 或 A–D 选择，Enter 提交 / 下一题；拼写题：Enter 提交，答错可看首字母提示；Esc 返回。
网页端不使用长按：词卡上直接点星标按钮收藏，词详情内可屏蔽或恢复单词。
答题页点扬声器可重听；汉译英 / 易混词辨析 / 例句填词等模式在作答前不会朗读或显示音标，答后才会出现发音与音标，避免透题。练习结束自动结算，可重练本轮错题（词组辨析/熟词僻义为独立题库，不提供按错题重练）。练习中按 Esc 或返回会先二次确认，避免误触退出。

五、语音与提醒（Web 版）
发音由浏览器 Web Speech API 提供，推荐 Chrome / Edge，并在系统语音设置中安装英文语音；可在「我的 → 语音与提醒」切换美式 / 英式、调整语速并测试诊断。首次自动播放可能被浏览器策略拦截，点扬声器即可播放。
每日复习提醒使用浏览器通知：需授权通知权限，并保持本页面或已安装的 PWA 处于打开状态才会检查与提醒（浏览器关闭后无法像 Android 定时任务一样触发）。提醒时间可选 8 / 12 / 18 / 20 / 21 / 22 点。

六、数据与备份（Web 版）
默认所有数据保存在本机浏览器 IndexedDB，不收集、不上传个人信息。可在「我的 → 数据与备份」导出 JSON 备份（与 Android worddrill-backup 格式互通，v3 备份额外包含成就、练习事件与设置）、导入合并、覆盖恢复或从自动快照恢复；清除浏览器站点数据会丢失进度，建议定期导出。
「云同步」为可选功能（默认关闭）：在「我的 → 数据与备份 → 云同步」创建新同步空间或输入 Android/Web 的同步码绑定后，学习进度与跨端设置会通过无账号同步码在您自己的设备间同步（服务为 wdsync.mteacase.dpdns.org，云端保留当前与上一版快照）；可关闭自动云同步、立即同步、以云端覆盖本地、以本地覆盖云端、回滚上一版或解除绑定。同步码即访问凭证，请勿分享；隐私细节见隐私政策 3.7。
「自动备份与快照」会在本机保留最近若干份快照，误操作时可从最近快照恢复。
新版（2.0 重构版）使用独立的数据结构，不会读取或覆盖旧版记录；旧版（web-3.0）记录仍保留在同一浏览器的原站点下，可随时从「我的 → 更多 → 访问旧版」或首页提示条进入旧版继续使用（需使用同一浏览器、同一网址访问；换浏览器或换域名后旧数据不会跟随）。

七、安装到桌面（PWA）
在 Chrome / Edge 等浏览器中可通过「安装到桌面」或浏览器菜单「安装应用 / 添加到主屏幕」安装；安装后支持离线打开。iOS Safari 请使用「分享 → 添加到主屏幕」。

八、与 Android 版的差异
Web 重构版不提供 APK 检查更新、独立离线语音包与桌面小组件，分别以 PWA 安装、Web Speech API 与浏览器通知替代；其余算法、文案与数据格式保持一致。`;

/* -------------------------------------------------------------------------- */
/* 关于 / 文档                                                                  */
/* -------------------------------------------------------------------------- */

export interface AboutRow {
  label: string;
  value: string;
}

export interface AboutInfo {
  name: string;
  version: string;
  developer: string;
  summary: string;
  rows: AboutRow[];
  note: string;
}

export const ABOUT_FALLBACK: AboutInfo = {
  name: '单词练习',
  version: '2.0.0-rc5',
  developer: 'zlt mtc',
  summary: '看单词、记释义、练拼写、听发音\n内置高中 3500 词与大学英语四级，支持导入自建词表',
  rows: [
    { label: '架构', value: 'React + TypeScript + Vite（Web / PWA 重构版）' },
    { label: '词库', value: '内置「高中 3500 词」（3846）「大学英语四级」（4542），支持导入 Markdown 词汇表' },
    { label: '数据', value: '新版使用独立 IndexedDB 数据，词库与进度保存在本机浏览器，不收集个人信息。' },
    { label: '旧版', value: '旧版记录保留在 /legacy/，新版不读取、不覆盖旧版数据。' },
  ],
  note: '仅供学习交流使用，请勿用于商业用途。内置词库来自开源项目，准确性不做保证。',
};

export const PRIVACY_FALLBACK = '数据保存在本机浏览器（IndexedDB），不收集、不上传个人信息。';

export const LICENSE_FALLBACK = 'WordDrill / 单词练习以 GNU General Public License v3.0 发布。';

function pairs(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#') || line.startsWith('//')) continue;
    const indented = raw.length > 0 && /\s/.test(raw[0]!);
    if (indented && out.length > 0) {
      const last = out.pop()!;
      out.push([last[0], last[1].length === 0 ? line : `${last[1]}\n${line}`]);
      continue;
    }
    let split = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '=' || ch === '：' || ch === ':') {
        split = i;
        break;
      }
    }
    if (split <= 0) continue;
    out.push([line.slice(0, split).trim(), line.slice(split + 1).trim()]);
  }
  return out;
}

function toRow(value: string): AboutRow {
  const split = value.indexOf('|');
  return split < 0 ? { label: '', value: value.trim() } : { label: value.slice(0, split).trim(), value: value.slice(split + 1).trim() };
}

/** 移植 Android `AboutConfig.parse`。 */
export function parseAboutText(text: string, fallback: AboutInfo = ABOUT_FALLBACK): AboutInfo {
  const values = new Map<string, string>();
  const rows: AboutRow[] = [];
  for (const [key, value] of pairs(text)) {
    if (key === '信息' || key === '资料' || key === '信息行') rows.push(toRow(value));
    else values.set(key, value);
  }
  const name = (values.get('名称') ?? '').trim() || fallback.name;
  const version = (values.get('版本') ?? '').trim() || fallback.version;
  const developer = (values.get('开发者') ?? '').trim();
  const summary = (values.get('简介') ?? '').trim();
  const note = (values.get('备注') ?? '').trim();
  return {
    name,
    version,
    developer,
    summary,
    rows: rows.filter((r) => r.label.length > 0 || r.value.length > 0),
    note,
  };
}

export interface MineDocs {
  aboutText: string;
  privacyMd: string;
  licenseMd: string;
}

/** 轻量读取 about / privacy / license（不触发 8k 词库 JSON 重载）。失败时回退内置文案。 */
export async function loadMineDocs(): Promise<MineDocs> {
  try {
    const docs = await loadDocs();
    return {
      aboutText: docs.aboutText ?? '',
      privacyMd: docs.privacyMd ?? '',
      licenseMd: docs.licenseMd ?? '',
    };
  } catch {
    return { aboutText: '', privacyMd: '', licenseMd: '' };
  }
}

/** Web 重构版附加的「关于」信息行。 */
export const WEB_ABOUT_ROWS: AboutRow[] = [
  { label: '版本', value: '2.0.0-rc5 · Web 重构版' },
  { label: '技术', value: 'React 19 + TypeScript + Vite + IndexedDB' },
  { label: '语音', value: 'Web Speech API（由浏览器与系统语音提供）' },
  { label: '提醒', value: '浏览器通知（需保持页面或 PWA 打开）' },
  { label: '数据', value: '全部保存在本机浏览器 IndexedDB；支持 JSON 备份导入导出与自动快照' },
  { label: '旧版', value: '保留 web-3.0 入口（我的 → 更多 → 访问旧版），旧版记录仍留在本机' },
];

export const WEB_ABOUT_NOTE =
  'Web 重构版与 Android v2.0.0-rc5 的算法、词库勘误、文案和备份格式保持一致；不提供 APK 检查更新、离线语音包与桌面小组件，分别以 PWA 安装、Web Speech API 与浏览器通知替代。旧版 web-3.0 的数据与新版相互独立，旧版入口继续保留，避免升级后无法访问原有记录。';

/* -------------------------------------------------------------------------- */
/* 配色预览                                                                     */
/* -------------------------------------------------------------------------- */

export interface PalettePreview {
  brand: string;
  soft: string;
  heroBg: string;
  heroDeep: string;
}

const PALETTE_PREVIEW_LIGHT: Record<ColorSchemePreset, PalettePreview> = {
  INDIGO_MIST: { brand: '#2846a8', soft: '#f0f3fc', heroBg: '#18223c', heroDeep: '#273a6b' },
  AZURE_SKY: { brand: '#1668e3', soft: '#eef5ff', heroBg: '#0f3d99', heroDeep: '#1e7be8' },
  FOREST_JADE: { brand: '#0d8266', soft: '#ecf9f5', heroBg: '#0c4036', heroDeep: '#15735e' },
  CORAL_SUNSET: { brand: '#c74421', soft: '#fff3ee', heroBg: '#7d2418', heroDeep: '#d4522d' },
  VIOLET_AURORA: { brand: '#6644dc', soft: '#f5f2ff', heroBg: '#2d1b6e', heroDeep: '#6340d4' },
};

const PALETTE_PREVIEW_DARK: Record<ColorSchemePreset, PalettePreview> = {
  INDIGO_MIST: { brand: '#8aa4ff', soft: '#1b223b', heroBg: '#19223e', heroDeep: '#27345e' },
  AZURE_SKY: { brand: '#6ba6ff', soft: '#11213d', heroBg: '#0f306b', heroDeep: '#1b53ad' },
  FOREST_JADE: { brand: '#4cd4b0', soft: '#0f2b24', heroBg: '#0c342c', heroDeep: '#155c4e' },
  CORAL_SUNSET: { brand: '#ff8f6e', soft: '#331812', heroBg: '#5e1d15', heroDeep: '#9c3a21' },
  VIOLET_AURORA: { brand: '#a992ff', soft: '#1f173e', heroBg: '#251957', heroDeep: '#4b32a3' },
};

export function palettePreview(preset: ColorSchemePreset, dark: boolean): PalettePreview {
  return (dark ? PALETTE_PREVIEW_DARK : PALETTE_PREVIEW_LIGHT)[preset];
}

export function colorPresetList(): readonly ColorSchemePreset[] {
  return COLOR_PRESETS;
}

export const KNOWN_BEHAVIOR_OPTIONS: KnownBehavior[] = [
  'ENTER_REVIEW',
  'FLASHCARD_DIRECT_MASTER',
  'ALL_DIRECT_MASTER',
];

/* -------------------------------------------------------------------------- */
/* 时间 / 文件名 / 文本工具                                                     */
/* -------------------------------------------------------------------------- */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** `yyyy-MM-dd HH:mm`（本地时区）。 */
export function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '暂无';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** `yyyy-MM-dd`（本地时区）。 */
export function formatDateStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** `yyyyMMdd`（本地时区）。 */
export function compactDateStamp(ms: number = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
}

/** `yyyyMMdd-HHmm`（本地时区，用于分享图片文件名）。 */
export function compactMinuteStamp(ms: number = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/** 本地日历日的 00:00。 */
export function startOfLocalDay(ms: number = Date.now()): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 考试日期：本地零点 + 天数（与 Android Calendar 设置 HOUR/MIN 为 0 对齐）。 */
export function examDateFromDays(days: number, now: number = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/** 距考试还有多少天（按本机日历日计算；已过为负）。 */
export function daysUntilExam(examDate: number, now: number = Date.now()): number {
  return Math.round((startOfLocalDay(examDate) - startOfLocalDay(now)) / 86_400_000);
}

/** 语速展示：0.75 / 1.0 / 1.25（对齐 Android Float.toString）。 */
export function formatSpeechRate(rate: number): string {
  return Math.abs(rate - 1) < 0.01 ? '1.0' : String(rate);
}

/** 拆分智能解析服务地址：支持英文逗号、中文逗号、分号与换行。 */
export function splitSmartParseUrls(raw: string): string[] {
  return raw
    .split(/[,，;；\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** 百分比（四舍五入，避免 NaN）。 */
export function safePercent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/** 2 位补零，供图表刻度等使用。 */
export function two(n: number): string {
  return pad2(n);
}
