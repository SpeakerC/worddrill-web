import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import {
  createWord,
  SETTINGS_DEFAULTS,
  todayKey,
  type SettingsSnapshot,
} from '../../../src/domain';
import type { DataTables } from '../../../src/data/types';
import { __resetStoreForTests, __setStateForTests } from '../../../src/data/store';
import MinePage from '../../../src/pages/MinePage';
import MistakesPage from '../../../src/pages/MistakesPage';
import LearnedPage from '../../../src/pages/LearnedPage';
import WordListPage from '../../../src/pages/WordListPage';
import ReportPage from '../../../src/pages/ReportPage';
import AchievementsPage from '../../../src/pages/AchievementsPage';
import VocabTestPage from '../../../src/pages/VocabTestPage';
import ImportPage from '../../../src/pages/ImportPage';

const NOW = Date.now();

function seedTables(): DataTables {
  return {
    books: [
      { id: 1, name: '高中 3500 词', builtin: true, createdAt: 1 },
      { id: 2, name: '大学英语四级', builtin: true, createdAt: 1 },
      { id: 20001, name: '自建词表', builtin: false, createdAt: 1 },
    ],
    words: [
      createWord({
        id: 1,
        bookId: 1,
        ord: 1,
        word: 'abandon',
        pos: 'v.',
        meaning: '放弃；抛弃',
        example: 'He abandoned the plan.||他放弃了计划。',
        phoneticUs: 'əˈbændən',
        phoneticUk: 'əˈbændən',
        starred: true,
        note: '词根记忆',
      }),
      createWord({
        id: 2,
        bookId: 1,
        ord: 2,
        word: 'ability',
        pos: 'n.',
        meaning: '能力；才能',
        phoneticUs: 'əˈbɪləti',
        phoneticUk: 'əˈbɪləti',
      }),
      createWord({ id: 3, bookId: 1, ord: 3, word: 'absent', pos: 'adj.', meaning: '缺席的', blocked: true }),
      createWord({ id: 10001, bookId: 2, ord: 1, word: 'academic', pos: 'adj.', meaning: '学术的' }),
    ],
    mistakes: [{ wordId: 1, mode: 'EN_ZH', wrong: 2, lastAt: NOW, streak: 1 }],
    practiceLog: [
      { wordId: 1, times: 3, lastAt: NOW },
      { wordId: 2, times: 1, lastAt: NOW - 1000 },
    ],
    daily: [{ date: todayKey(), answered: 5, correct: 4 }],
    review: [
      { wordId: 1, level: 3, dueAt: NOW - 1000, lastAt: NOW - 86_400_000, lapses: 1, ease: 2.5 },
      { wordId: 2, level: 5, dueAt: NOW + 86_400_000, lastAt: NOW, lapses: 0, ease: 2.5 },
    ],
    practiceEvents: [{ id: 1, wordId: 1, mode: 'EN_ZH', correct: true, elapsedMs: 1200, at: NOW - 1000 }],
    achievements: [{ key: 'first_word', unlockedAt: NOW - 1000 }],
  };
}

function renderPage(node: ReactNode, route = '/review'): string {
  return renderToString(createElement(MemoryRouter, { initialEntries: [route] }, node));
}

function mountState(tables: DataTables, settings: Partial<SettingsSnapshot> = {}) {
  __setStateForTests({
    ...tables,
    ready: true,
    booting: false,
    bootPhase: '完成',
    bootProgress: 100,
    error: null,
    settings: { ...SETTINGS_DEFAULTS, selectedBookId: 1, dailyGoal: 30, ...settings },
  });
}

beforeEach(async () => {
  await __resetStoreForTests();
  mountState(seedTables());
});

describe('secondary pages smoke render (SSR)', () => {
  it('MinePage 渲染页头、Hero、四个分组与 Web 说明', () => {
    const html = renderPage(createElement(MinePage), '/mine');
    for (const text of [
      '我的',
      '2.0.0-rc5',
      '今日已练',
      '天打卡',
      '待复习',
      '学习设置',
      '每日目标',
      '考试倒计时',
      '“会 / 记得”处理方式',
      '错题永远存在错题本',
      '语音与提醒',
      '单词朗读',
      '口音偏好',
      '每日复习提醒',
      '数据与备份',
      '云同步',
      '访问旧版（保留旧数据）',
      '导出 JSON 备份',
      '导入 JSON 备份',
      '自动备份与快照',
      '清空练习记录',
      '更多',
      '配色方案',
      '深浅外观',
      '安装到桌面（PWA）',
      '使用帮助',
      '隐私政策',
      '开放源代码许可',
      '关于',
      'Web 重构版说明',
      '旧版 web-3.0 入口',
    ]) {
      expect(html, `MinePage 应包含：${text}`).toContain(text);
    }
    expect(html).not.toContain('检查更新');
    expect(html).not.toContain('添加桌面小组件');
    expect(html).not.toContain('使用离线语音');
    expect(html).not.toContain('离线语音包</span>');
    // 旧版入口为站内相对链接，GitHub Pages 子路径与自定义域名均可用
    expect(html).toContain('href="./legacy/"');
    // 文本节点保留空格，便于读屏与文案断言（如「5 词」「连续 1 天打卡」）
    const text = html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '');
    expect(text).toContain('5 词');
    expect(text).toContain('连续 1 天打卡');
    expect(text).toContain('待复习 1 词');
  });

  it('MistakesPage 渲染标题、排序、错题元信息与 CTA', () => {
    const html = renderPage(createElement(MistakesPage), '/mistakes');
    for (const text of [
      '错题本 (1)',
      '最近错的',
      '错得最多',
      '最该复习',
      '按字母',
      'abandon',
      '错 ',
      '已连对',
      'Lv.',
      '移出',
      '练习错题 (1)',
      '导出CSV',
    ]) {
      expect(html, `MistakesPage 应包含：${text}`).toContain(text);
    }
    expect(html).not.toContain('ability');
  });

  it('LearnedPage 渲染统计副标题、范围筛选与已学词条', () => {
    const html = renderPage(createElement(LearnedPage), '/learned');
    for (const text of [
      '已学过',
      '已学 2/2 · 掌握 1 · 易忘 1',
      '全部',
      '还没掌握',
      '已掌握',
      '易忘',
      'abandon',
      'ability',
      '屏蔽',
    ]) {
      expect(html, `LearnedPage 应包含：${text}`).toContain(text);
    }
  });

  it('WordListPage · starred 与 blocked 按 kind 正确渲染', () => {
    const starred = renderPage(createElement(WordListPage, { kind: 'starred' }), '/starred');
    for (const text of ['星标词汇 (1)', 'abandon', '取消星标', '练习星标词汇 (1)']) {
      expect(starred, `Starred 应包含：${text}`).toContain(text);
    }
    expect(starred).not.toContain('全部恢复');

    const blocked = renderPage(createElement(WordListPage, { kind: 'blocked' }), '/blocked');
    for (const text of ['已屏蔽单词 (1)', 'absent', '全部恢复', '恢复']) {
      expect(blocked, `Blocked 应包含：${text}`).toContain(text);
    }
    expect(blocked).not.toContain('练习星标词汇');
  });

  it('WordListPage 空态正确', () => {
    const base = seedTables();
    mountState({ ...base, words: base.words.map((w) => ({ ...w, starred: false })) });
    const html = renderPage(createElement(WordListPage, { kind: 'starred' }), '/starred');
    expect(html).toContain('星标词汇 (0)');
    expect(html).toContain('暂无星标词汇');
    expect(html).toContain('去词库挑词');
  });

  it('ReportPage 渲染 Hero、图表、分题型、最该复习与分享按钮', () => {
    const html = renderPage(createElement(ReportPage), '/report');
    for (const text of [
      '学习报告',
      '连续打卡',
      '今日进度',
      '累计答题',
      '累计正确率',
      '近 30 天平均反应',
      '近 7 天练习量',
      '未来 7 天到期复习',
      '近半年打卡热力图',
      '分题型正确率',
      '英译汉',
      '最该复习的词',
      'abandon',
      '分享打卡图',
    ]) {
      expect(html, `ReportPage 应包含：${text}`).toContain(text);
    }
    expect(html).toContain('role="img"');
    expect(html).toContain('近 7 天练习量柱状图');
    expect(html).toContain('未来 7 天到期复习预测柱状图');
    expect(html).toContain('近 180 天打卡热力图');
    expect(html).toContain('<svg');
    expect(html).toContain('aria-label="近 7 天练习量柱状图');
    const text = html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '');
    expect(text).toContain('1 天');
    expect(text).toContain('5/30');
    expect(text).toContain('5 题');
  });

  it('AchievementsPage 渲染 8 枚徽章、进度与解锁状态', () => {
    const html = renderPage(createElement(AchievementsPage), '/achievements');
    expect(html).toContain('成就徽章');
    expect(html).toContain('已获得');
    expect(html).toContain('全部徽章');
    for (const title of ['首个单词', '100 词', '500 词', '连续 3 天', '连续 7 天', '连续 30 天', '掌握 50 词', '快速答对']) {
      expect(html, `Achievements 应包含：${title}`).toContain(title);
    }
    expect(html).toContain('解锁于');
    expect(html).toContain('还差');
    expect(html).toContain('role="progressbar"');
    expect((html.match(/ach-card__title/g) ?? []).length).toBe(8);
  });

  it('VocabTestPage 渲染进度、单词卡与认识/不认识按钮', () => {
    const html = renderPage(createElement(VocabTestPage), '/vocab-test');
    for (const text of ['词汇量自测', '当前词库：高中 3500 词', '逐词判断是否认识', '不认识', '认识', '已认识', '第 ']) {
      expect(html, `VocabTestPage 应包含：${text}`).toContain(text);
    }
    expect(html).toContain('/ 2 词');
    expect(html).toContain('role="progressbar"');
  });

  it('VocabTestPage 空词库显示空态', () => {
    const base = seedTables();
    mountState({ ...base, words: base.words.map((w) => ({ ...w, blocked: true })) });
    const html = renderPage(createElement(VocabTestPage), '/vocab-test');
    expect(html).toContain('当前词库暂无足够词条');
    expect(html).toContain('导入词汇表');
  });

  it('ImportPage 渲染目标词库、来源区、AI 提示词、预览与保存按钮', () => {
    const html = renderPage(createElement(ImportPage), '/import');
    for (const text of [
      '导入词汇表',
      '目标词库',
      '新建词库',
      '追加：自建词表',
      '词库名称',
      '词汇表内容',
      '选择文件',
      '粘贴剪贴板',
      '复制 AI 提示词',
      'AI 智能解析',
      '解析预览',
      '还没有识别到词条',
      '保存导入 (',
      '格式提示',
    ]) {
      expect(html, `ImportPage 应包含：${text}`).toContain(text);
    }
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?保存导入 \(0\)/);
  });
});
