import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Store, exampleFields, phoneticFields, phraseField } from '../public/js/store.js';
import {
  DAY_MS, DEFAULT_EASE, nextEase, ratingNextLevel, ratingIntervalDays, nextDueAtForRating,
} from '../public/js/review.js';
import { questionFor, pastForm } from '../public/js/wordforms.js';
import { normalizePos, normalizeMeaning, matchesPosFilter } from '../public/js/pos.js';
import { pickConfusablePartners, areConfusable } from '../public/js/confuse.js';
import { buildItems, MODES, makeItem, pickMixed, diagnose, isFast, FAST_ANSWER_MS } from '../public/js/quiz.js';
import { phoneticFor, phoneticsOf, phraseOf } from '../public/js/wordinfo.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const SEED = [
  { w: 'alpha', pos: 'n.', m: '甲' },
  { w: 'beta', pos: 'n.', m: '乙' },
  { w: 'gamma', pos: 'n.', m: '丙' },
  { w: 'delta', pos: 'n.', m: '丁' },
  { w: 'epsilon', pos: 'n.', m: '戊' },
];

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tempStore(entries = SEED) {
  const store = new Store();
  store.seedBuiltin(entries, { name: '测试词库', seedId: 'test' });
  return store;
}

test('词形变化：规则与不规则过去式/复数', () => {
  assert.equal(pastForm('go'), 'went');
  assert.equal(pastForm('stop'), 'stopped');
  assert.equal(pastForm('visit'), 'visited');
  assert.equal(pastForm('study'), 'studied');
  assert.equal(pastForm('be'), 'was');
  assert.equal(questionFor({ word: 'child', pos: 'n.' }).answer, 'children');
  assert.equal(questionFor({ word: 'book', pos: 'n.' }), null);
  assert.deepEqual(questionFor({ word: 'go', pos: 'v.' }), { label: '过去式', answer: 'went' });
});

test('词性解析与筛选与 Android Pos 一致', () => {
  assert.equal(normalizePos('a.&ad.'), 'adj.&adv.');
  assert.equal(normalizePos('vt&vi'), 'vt.&vi.');
  assert.equal(normalizePos('modal v.'), 'modal v.');
  assert.equal(normalizeMeaning('a. 好的；ad. 快地'), 'adj. 好的；adv. 快地');
  assert.equal(matchesPosFilter('vt.&vi.', 'v'), true);
  assert.equal(matchesPosFilter('n.&v.', 'n'), true);
  assert.equal(matchesPosFilter('adj.', 'v'), false);
  assert.equal(matchesPosFilter('', 'n'), false);
});

test('自评 ease 与间隔（SM-2 变体）', () => {
  assert.ok(nextEase(2.5, 'know') > 2.5);
  assert.ok(nextEase(2.5, 'fuzzy') < 2.5);
  assert.ok(nextEase(2.5, 'forgot') < 2.4);
  assert.equal(nextEase(3.0, 'know'), 3.0);
  assert.equal(nextEase(1.3, 'forgot'), 1.3);
  assert.equal(ratingNextLevel(0, 'know'), 1);
  assert.equal(ratingNextLevel(0, 'fuzzy'), 1);
  assert.equal(ratingNextLevel(3, 'fuzzy'), 3);
  assert.equal(ratingNextLevel(5, 'forgot'), 0);
  assert.equal(ratingIntervalDays(1, 'know', DEFAULT_EASE), 1);
  assert.equal(ratingIntervalDays(4, 'know', 3.0), 8);
  assert.equal(ratingIntervalDays(4, 'fuzzy', 3.0), 1);
  const now = 1_700_000_000_000;
  assert.equal(nextDueAtForRating(0, 'know', now) - now, DAY_MS);
  assert.ok(nextDueAtForRating(0, 'fuzzy', now) - now === DAY_MS);
});

test('答题会写入 ease；自评会调整等级/错题', () => {
  const store = tempStore();
  const [first] = store.words(1);
  store.recordAnswer(first.id, 'en_zh', true);
  let record = store.db.review.find((r) => r.wordId === first.id);
  assert.equal(record.level, 1);
  assert.equal(record.ease, 2.6);

  store.rateWord(first.id, 'forgot');
  record = store.db.review.find((r) => r.wordId === first.id);
  assert.equal(record.level, 0);
  assert.ok(record.ease < 2.6);
  assert.ok(store.db.mistakes.some((m) => m.wordId === first.id), '忘了会进错题');

  store.rateWord(first.id, 'fuzzy');
  record = store.db.review.find((r) => r.wordId === first.id);
  assert.ok(record.level >= 1);

  store.recordAnswer(first.id, 'en_zh', true);
  const before = store.db.review.find((r) => r.wordId === first.id).level;
  store.rateWord(first.id, 'know');
  assert.ok(store.db.review.find((r) => r.wordId === first.id).level > before);
});

test('今日学习包：到期复习、错题、新词按配额且不重复', () => {
  const store = tempStore();
  const words = store.words(1);
  const now = Date.now();
  store.recordAnswer(words[0].id, 'en_zh', false);
  store.recordAnswer(words[2].id, 'en_zh', false);
  store.recordAnswer(words[2].id, 'en_zh', false);
  store.db.review.find((r) => r.wordId === words[0].id).dueAt = now - 1000;
  store.db.review.find((r) => r.wordId === words[2].id).dueAt = now + 10_000;

  const pack = store.dailyPack(1, { review: 1, mistake: 1, new: 1 }, now);
  assert.equal(pack.total, 3);
  assert.deepEqual(pack.due, [words[0].id]);
  assert.deepEqual(pack.mistakes, [words[2].id]);
  assert.deepEqual(pack.fresh, [words[1].id]);
  assert.equal(new Set(pack.wordIds).size, 3);

  const zero = store.dailyPack(1, { review: 0, mistake: 0, new: 0 }, now);
  assert.equal(zero.total, 0);
});

test('快速筛选组卷：来源、词性、排除已掌握、乱序', () => {
  const store = tempStore([
    { w: 'adapt', pos: 'v.', m: '适应' },
    { w: 'adopt', pos: 'v.', m: '采用' },
    { w: 'apple', pos: 'n.', m: '苹果' },
    { w: 'quiet', pos: 'adj.', m: '安静的' },
    { w: 'quite', pos: 'adv.', m: '相当' },
  ]);
  const words = store.words(1);
  const adapt = words[0];
  const adopt = words[1];
  const apple = words[2];
  store.setStar(adapt.id, true);
  store.setNote(apple.id, '词根助记');
  store.setLearned(adapt.id, true);
  store.recordAnswer(adopt.id, 'en_zh', false);
  store.recordAnswer(adopt.id, 'en_zh', false);

  assert.deepEqual(store.filterQuizIds(1, { source: 'starred', excludeKnown: true, shuffleOrder: false }), []);
  assert.deepEqual(store.filterQuizIds(1, { source: 'starred', excludeKnown: false, shuffleOrder: false }), [adapt.id]);
  assert.deepEqual(store.filterQuizIds(1, { source: 'with_note', shuffleOrder: false }), [apple.id]);
  assert.deepEqual(store.filterQuizIds(1, { source: 'mistakes_all', shuffleOrder: false }), [adopt.id]);
  assert.deepEqual(store.filterQuizIds(1, { source: 'difficult', shuffleOrder: false }), [adopt.id]);
  assert.ok(store.filterQuizIds(1, { source: 'mistakes_7d', shuffleOrder: false }).includes(adopt.id));
  assert.ok(!store.filterQuizIds(1, { source: 'unlearned', shuffleOrder: false }).includes(adopt.id));
  assert.ok(store.filterQuizIds(1, { source: 'all', posFilter: 'n', shuffleOrder: false }).includes(apple.id));
  assert.ok(!store.filterQuizIds(1, { source: 'all', posFilter: 'n', shuffleOrder: false }).includes(adopt.id));
  assert.ok(!store.filterQuizIds(1, { source: 'all', posFilter: 'n', shuffleOrder: false }).includes(adapt.id));
});

test('成就：练过词数解锁，且不重复计入', () => {
  const store = tempStore();
  const words = store.words(1);
  const first = store.checkAchievements();
  assert.deepEqual(first, [], '还没练过不应解锁');
  store.recordAnswer(words[0].id, 'en_zh', true, 1000);
  const unlocked = store.checkAchievements();
  assert.deepEqual(unlocked.map((item) => item.key), ['first_word']);
  assert.deepEqual(store.checkAchievements(), []);
  const state = store.achievementState();
  assert.equal(state.items.find((item) => item.key === 'first_word').unlockedAt > 0, true);
  assert.equal(state.snapshot.practicedWords, 1);
  assert.equal(state.snapshot.fastCorrect, 1);
});

test('词条详情数据：音标、搭配、笔记、例句、易混词', () => {
  const store = tempStore([
    { w: 'adapt', pos: 'v.', m: '适应', us: 'əˈdæpt', uk: 'əˈdæpt', ph: 'adapt to=适应' },
    { w: 'adopt', pos: 'v.', m: '采用', us: 'əˈdɒpt', uk: 'əˈdɒpt' },
    { w: 'adept', pos: 'adj.', m: '熟练的' },
  ]);
  const words = store.words(1);
  store.setNote(words[0].id, 'ad + apt 适应');
  store.setExample(words[0].id, 'We adapt to change.', '我们适应变化。');
  const word = store.wordById(words[0].id);
  assert.equal(word.phoneticUs, 'əˈdæpt');
  assert.equal(word.phrases, 'adapt to=适应');
  assert.equal(word.note, 'ad + apt 适应');
  assert.equal(word.exampleEn, 'We adapt to change.');
  assert.equal(phoneticFor(word, 'US'), 'əˈdæpt');
  assert.deepEqual(phoneticsOf(word), { us: 'əˈdæpt', uk: 'əˈdæpt' });
  assert.deepEqual(phraseOf(word), { en: 'adapt to', zh: '适应' });
  assert.ok(store.confusableWords(words[0].id, 2).some((item) => item.word === 'adopt'));
});

test('形近词 partners 与 areConfusable', () => {
  const adapt = { id: 1, word: 'adapt', pos: 'v.', meaning: '适应' };
  const adopt = { id: 2, word: 'adopt', pos: 'v.', meaning: '采用' };
  const adept = { id: 3, word: 'adept', pos: 'adj.', meaning: '熟练的' };
  const apple = { id: 4, word: 'apple', pos: 'n.', meaning: '苹果' };
  assert.equal(areConfusable(adapt, adopt), true);
  assert.equal(areConfusable(adapt, apple), false);
  const partners = pickConfusablePartners(adapt, [adapt, adopt, adept, apple], 2);
  assert.ok(partners.some((item) => item.word === 'adopt'));
  assert.ok(!partners.some((item) => item.word === 'apple'));
});

test('导入自建词库会用已有词条补齐音标/搭配/例句', () => {
  const store = tempStore([
    { w: 'abandon', pos: 'v.', m: '放弃', us: 'əˈbændən', uk: 'əˈbænd(ə)n', ph: 'with abandon=放纵', ex: 'He abandoned it.||他放弃了。' },
  ]);
  const result = store.importEntries(null, '临时词库', [{ word: 'abandon', pos: 'a.', meaning: 'a. 放弃' }]);
  const imported = store.words(result.bookId)[0];
  assert.equal(imported.phoneticUs, 'əˈbændən');
  assert.equal(imported.phrases, 'with abandon=放纵');
  assert.equal(imported.exampleEn, 'He abandoned it.');
  assert.equal(imported.pos, 'adj.');
});

test('新题型：听音选义、易混词辨析、词形变化、闪卡、混合', () => {
  const words = [
    { id: 1, bookId: 1, ord: 1, word: 'go', pos: 'v.', meaning: '去' },
    { id: 2, bookId: 1, ord: 2, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 3, bookId: 1, ord: 3, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 4, bookId: 1, ord: 4, word: 'apple', pos: 'n.', meaning: '苹果' },
    { id: 5, bookId: 1, ord: 5, word: 'go', pos: 'v.', meaning: '去' },
    { id: 6, bookId: 1, ord: 6, word: 'taken', pos: 'v.', meaning: '拿' },
  ];
  // 用不同的 id 让混合题型能覆盖到不同分支。
  const pool = [
    { id: 1, bookId: 1, ord: 1, word: 'go', pos: 'v.', meaning: '去' },
    { id: 2, bookId: 1, ord: 2, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 3, bookId: 1, ord: 3, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 4, bookId: 1, ord: 4, word: 'apple', pos: 'n.', meaning: '苹果' },
  ];
  assert.deepEqual(Object.keys(MODES).slice(0, 2), ['quick', 'flashcard']);
  assert.ok(['listen_zh', 'form', 'mixed', 'confusable', 'flashcard'].every((key) => MODES[key]));

  const [listenZh] = buildItems([pool[0]], pool, 1, 'listen_zh', seeded(1));
  assert.equal(listenZh.listen, true);
  assert.equal(listenZh.spell, false);
  assert.equal(listenZh.prompt, '点这里再听一遍');
  assert.equal(listenZh.options.length, 4);
  assert.equal(listenZh.options[listenZh.correctOption], listenZh.answer);

  const [confusable] = buildItems([pool[1]], pool, 1, 'confusable', seeded(2));
  assert.equal(confusable.mode, 'confusable');
  assert.equal(confusable.options[confusable.correctOption], 'adapt');
  assert.ok(confusable.confusablePartner);
  assert.ok(confusable.options.includes('adopt'));

  const [form] = buildItems([pool[0]], pool, 1, 'form', seeded(1));
  assert.equal(form.spell, true);
  assert.equal(form.answer, 'went');
  assert.ok(form.prompt.includes('过去式'));

  const [card] = buildItems([pool[0]], pool, 1, 'flashcard', seeded(1));
  assert.equal(card.flashcard, true);
  assert.equal(card.prompt, 'go');

  const mixed = buildItems([pool[0]], pool, 1, 'mixed', seeded(1), { ttsEnabled: true });
  assert.ok(['en_zh', 'zh_en', 'spell', 'listen', 'listen_zh', 'ex_spell'].includes(mixed[0].mode));
  const fixed = pickMixed(pool[0], true);
  assert.equal(pickMixed(pool[0], true), fixed, '同一个词的混合题型应固定');
  assert.ok(!pickMixed({ ...pool[0], id: 9 }, false, true).startsWith('listen'));
  // 混合题型单词本身也保留字段
  assert.ok(mixed[0].wordId);
});

test('拼写诊断与快速答对判定', () => {
  assert.ok(diagnose('adpt', 'adapt').includes('1 个字母'));
  assert.ok(diagnose('recieve', 'receive').includes('ie'));
  assert.equal(diagnose('adapt', 'adapt'), null);
  assert.equal(diagnose('', 'adapt'), null);
  assert.equal(isFast(2999, true), true);
  assert.equal(isFast(3000, true), true);
  assert.equal(isFast(3001, true), false);
  assert.equal(isFast(100, false), false);
});

test('内置词表带音标与搭配', () => {
  for (const file of ['words3500.json', 'words-cet4.json']) {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', file), 'utf8'));
    assert.ok(raw.length > 3000);
    const withUs = raw.filter((entry) => entry.phoneticUs).length;
    const withUk = raw.filter((entry) => entry.phoneticUk).length;
    const withPhrase = raw.filter((entry) => entry.phrases).length;
    assert.ok(withUs / raw.length > 0.9, `${file} 美式音标覆盖率 ${withUs}/${raw.length}`);
    assert.ok(withUk / raw.length > 0.85, `${file} 英式音标覆盖率 ${withUk}/${raw.length}`);
    assert.ok(withPhrase > 2000, `${file} 搭配数 ${withPhrase}`);
    // 例子字段仍兼容
    assert.ok(raw.some((entry) => entry.exampleEn));
  }
});

test('字段解析兼容 Android 的 us/uk/ph 与 Web 的 exampleEn/exampleZh', () => {
  assert.deepEqual(phoneticFields({ us: 'a', uk: 'b' }), { phoneticUs: 'a', phoneticUk: 'b' });
  assert.equal(phraseField({ ph: 'x=y' }), 'x=y');
  assert.deepEqual(exampleFields({ ex: 'Hello.||你好。' }), { exampleEn: 'Hello.', exampleZh: '你好。' });
});
