import { test } from 'node:test';
import assert from 'node:assert';

import { hint, isCorrect, buildItems, OPTION_COUNT, normalize, blankExample, exampleOf, isAcceptable, MODES } from '../public/js/quiz.js';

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

const words = [
  { id: 1, word: 'apple', pos: 'n.', meaning: '苹果', starred: false },
  { id: 2, word: 'pear', pos: 'n.', meaning: '梨', starred: false },
  { id: 3, word: 'pick out', pos: '', meaning: '挑选', starred: false },
  { id: 4, word: 'lemon', pos: 'n.', meaning: '柠檬', starred: false },
  { id: 5, word: 'grape', pos: 'n.', meaning: '葡萄', starred: false },
];

test('拼写提示：每个单词首字母 + 下划线，空格显示为 /', () => {
  assert.equal(hint('apple'), 'a _ _ _ _');
  assert.equal(hint('pick out'), 'p _ _ _ / o _ _');
  assert.equal(hint('well-known'), 'w _ _ _ - k _ _ _ _');
});

test('拼写判定忽略大小写与多余空格', () => {
  assert.equal(normalize('  Pick   Out '), 'pick out');
  assert.ok(isCorrect('PICK  out', 'pick out'));
  assert.ok(!isCorrect('pickout', 'pick out'));
  assert.ok(!isCorrect('   ', 'pick out'));
});

test('选择题：四个不重复选项，且包含正确答案', () => {
  for (const mode of ['en_zh', 'zh_en']) {
    const items = buildItems(words, words, 3, mode);
    assert.equal(items.length, 3);
    for (const item of items) {
      assert.equal(item.options.length, OPTION_COUNT);
      assert.equal(new Set(item.options).size, OPTION_COUNT);
      assert.ok(item.options.includes(item.answer));
      assert.equal(item.options[item.correctOption], item.answer);
      assert.equal(item.spell, false);
    }
  }
});

test('快速浏览排在练习方式第一位', () => {
  assert.equal(Object.keys(MODES)[0], 'quick');
  assert.equal(MODES.quick.label, '快速浏览');
});

test('快速浏览：英文题面、中文答案，不生成选项和拼写提示', () => {
  const [item] = buildItems([words[0]], words, 1, 'quick');
  assert.equal(item.prompt, 'apple');
  assert.equal(item.answer, 'n. 苹果');
  assert.equal(item.meaning, 'n. 苹果');
  assert.equal(item.options.length, 0);
  assert.equal(item.correctOption, -1);
  assert.equal(item.quick, true);
  assert.equal(item.spell, false);
  assert.equal(item.listen, false);
  assert.equal(item.hint, '');
});

test('默写题：有答案与提示，无选项', () => {
  const [item] = buildItems([words[2]], words, 1, 'spell');
  assert.equal(item.answer, 'pick out');
  assert.equal(item.prompt, '挑选');
  assert.equal(item.options.length, 0);
  assert.equal(item.spell, true);
  assert.equal(item.hint, 'p _ _ _ / o _ _');
});

test('选择题：干扰项走混淆算法，同义派生词被排除', () => {
  const pool = [
    { id: 1, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 2, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 3, word: 'adept', pos: 'a.', meaning: '熟练的' },
    { id: 4, word: 'adaptation', pos: 'n.', meaning: '适应，改编本' },
    { id: 5, word: 'apple', pos: 'n.', meaning: '苹果' },
  ];
  const [en] = buildItems([pool[0]], pool, 1, 'en_zh', seeded(5));
  assert.equal(en.options.length, OPTION_COUNT);
  assert.ok(en.options.includes('v. 适应'));
  assert.ok(!en.options.includes('n. 适应，改编本'), '同义的 adaptation 不能当干扰项');

  const [zh] = buildItems([pool[0]], pool, 1, 'zh_en', seeded(5));
  assert.equal(zh.options.length, OPTION_COUNT);
  assert.ok(zh.options.includes('adapt'));
  assert.ok(!zh.options.includes('adaptation'), '同义的 adaptation 不能当干扰项');
});

test('选择题：干扰项只从本题涉及的词库取', () => {
  const book1 = [
    { id: 1, bookId: 1, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 2, bookId: 1, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 3, bookId: 1, word: 'adept', pos: 'a.', meaning: '熟练的' },
    { id: 4, bookId: 1, word: 'apple', pos: 'n.', meaning: '苹果' },
  ];
  const book2 = [
    { id: 9, bookId: 2, word: 'adapter', pos: 'n.', meaning: '适配器' },
    { id: 10, bookId: 2, word: 'adeptly', pos: 'ad.', meaning: '熟练地' },
  ];
  const [item] = buildItems([book1[0]], [...book1, ...book2], 1, 'zh_en', seeded(1));
  assert.equal(item.options.length, OPTION_COUNT);
  assert.ok(item.options.includes('adapt'));
  assert.ok(!item.options.includes('adapter'));
  assert.ok(!item.options.includes('adeptly'));
});

test('汉译英：每个选项都带自己的中文释义', () => {
  const pool = [
    { id: 1, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 2, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 3, word: 'adept', pos: 'adj.', meaning: '熟练的' },
    { id: 4, word: 'adapter', pos: 'n.', meaning: '适配器' },
    { id: 5, word: 'apple', pos: 'n.', meaning: '苹果' },
  ];
  const [item] = buildItems([pool[0]], pool, 1, 'zh_en', seeded(2));
  assert.equal(item.optionMeanings.length, item.options.length);
  assert.equal(item.optionMeanings[item.correctOption], 'v. 适应');
  for (let i = 0; i < item.options.length; i += 1) {
    const word = pool.find((entry) => entry.word === item.options[i]);
    assert.ok(word, `选项 ${item.options[i]} 应来自候选池`);
    assert.equal(item.optionMeanings[i], `${word.pos} ${word.meaning}`);
  }
  const [en] = buildItems([pool[0]], pool, 1, 'en_zh', seeded(2));
  assert.deepEqual(en.optionMeanings, en.options.map(() => ''), '英译汉选项本身就是释义，不再附加');
});

test('干扰项变化：默认固定，打开后从最像的候选里换', () => {
  const pool = [
    { id: 1, word: 'adapt', pos: 'v.', meaning: '适应' },
    { id: 2, word: 'adopt', pos: 'v.', meaning: '采用' },
    { id: 3, word: 'adept', pos: 'adj.', meaning: '熟练的' },
    { id: 4, word: 'adapter', pos: 'n.', meaning: '适配器' },
    { id: 5, word: 'adoption', pos: 'n.', meaning: '收养' },
    { id: 6, word: 'adaptive', pos: 'adj.', meaning: '适应的' },
    { id: 7, word: 'adoptive', pos: 'adj.', meaning: '收养的' },
    { id: 8, word: 'adoptable', pos: 'adj.', meaning: '可收养的' },
    { id: 9, word: 'adapter cable', pos: 'n.', meaning: '转接线' },
  ];
  const fixed = new Set();
  for (const seed of [1, 2, 3, 4, 5]) {
    const [item] = buildItems([pool[0]], pool, 1, 'zh_en', seeded(seed));
    fixed.add([...item.options].sort().join('|'));
  }
  assert.equal(fixed.size, 1, `默认应固定，实际出现 ${fixed.size} 组选项`);

  const varied = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const [item] = buildItems([pool[0]], pool, 1, 'zh_en', seeded(seed), { vary: true });
    varied.add([...item.options].sort().join('|'));
  }
  assert.ok(varied.size > 1, `打开变化后应出现多组选项，实际 ${varied.size} 组`);
});

test('例句填词：挖空原词/变形，原形和变形都算对，没有例句不出题', () => {
  const word = {
    id: 1,
    word: 'abandon',
    pos: 'v.',
    meaning: '放弃',
    exampleEn: 'He abandoned the plan yesterday.',
    exampleZh: '他昨天放弃了这个计划。',
  };
  assert.deepEqual(exampleOf(word), { en: 'He abandoned the plan yesterday.', zh: '他昨天放弃了这个计划。' });
  const blank = blankExample(word.exampleEn, word.word);
  assert.equal(blank.token, 'abandoned');
  assert.equal(blank.line, 'He ____ the plan yesterday.');

  const [item] = buildItems([word], [word], 1, 'ex_spell', seeded(1));
  assert.equal(item.spell, true);
  assert.equal(item.answer, 'abandoned');
  assert.equal(item.prompt, `他昨天放弃了这个计划。\nHe ____ the plan yesterday.`);
  assert.ok(item.accept.includes('abandon'));
  assert.ok(isAcceptable('abandon', item.answer, item.accept));
  assert.ok(isAcceptable('Abandoned', item.answer, item.accept));
  assert.ok(!isAcceptable('abandoning', item.answer, item.accept));

  const noExample = { id: 2, word: 'plain', pos: 'a.', meaning: '简单的' };
  assert.equal(buildItems([noExample], [noExample], 1, 'ex_spell').length, 0);
});
