import { describe, expect, it } from 'vitest';
import { createWord } from './models';
import { WordForms } from './wordForms';

const word = (text: string, pos: string) => createWord({ id: 1, bookId: 1, ord: 1, word: text, pos, meaning: 'x' });

describe('WordForms (ported WordFormsTest + edge cases)', () => {
  it('produces past and irregular plurals', () => {
    expect(WordForms.pastForm('go')).toBe('went');
    expect(WordForms.pastForm('stop')).toBe('stopped');
    expect(WordForms.pastForm('visit')).toBe('visited');
    expect(WordForms.pastForm('study')).toBe('studied');
    expect(WordForms.questionFor(word('child', 'n.'))?.answer).toBe('children');
    expect(WordForms.questionFor(word('book', 'n.'))).toBeNull();
  });

  it('regular past rules: -e, consonant+y, doubling, default', () => {
    expect(WordForms.pastForm('like')).toBe('liked');
    expect(WordForms.pastForm('use')).toBe('used');
    expect(WordForms.pastForm('play')).toBe('played');
    expect(WordForms.pastForm('stay')).toBe('stayed');
    expect(WordForms.pastForm('try')).toBe('tried');
    expect(WordForms.pastForm('cry')).toBe('cried');
    expect(WordForms.pastForm('plan')).toBe('planned');
    expect(WordForms.pastForm('drop')).toBe('dropped');
    expect(WordForms.pastForm('stop')).toBe('stopped');
    expect(WordForms.pastForm('happen')).toBe('happened');
    expect(WordForms.pastForm('open')).toBe('opened');
    expect(WordForms.pastForm('fix')).toBe('fixed');
    expect(WordForms.pastForm('show')).toBe('showed');
    expect(WordForms.pastForm('snow')).toBe('snowed');
    expect(WordForms.pastForm('box')).toBe('boxed');
    expect(WordForms.pastForm('visit')).toBe('visited');
  });

  it('irregular past table and short/invalid inputs', () => {
    expect(WordForms.pastForm('be')).toBe('was');
    expect(WordForms.pastForm('have')).toBe('had');
    expect(WordForms.pastForm('read')).toBe('read');
    expect(WordForms.pastForm('understand')).toBe('understood');
    expect(WordForms.pastForm('')).toBeNull();
    expect(WordForms.pastForm('a')).toBeNull();
    expect(WordForms.pastForm('go1')).toBeNull();
    // Length guard (<3) rejects two-letter bases even when they are irregular.
    expect(WordForms.pastForm('Go')).toBeNull();
  });

  it('questionFor selects past for v* and irregular plural for n*', () => {
    expect(WordForms.questionFor(word('go', 'v.'))).toEqual({ label: '过去式', answer: 'went', accept: [] });
    expect(WordForms.questionFor(word('Go', ' v. '))).toEqual({ label: '过去式', answer: 'went', accept: [] });
    expect(WordForms.questionFor(word('study', 'vt.'))).toEqual({ label: '过去式', answer: 'studied', accept: [] });
    expect(WordForms.questionFor(word('wolf', 'n.'))).toEqual({ label: '复数', answer: 'wolves', accept: [] });
    expect(WordForms.questionFor(word('hero', 'n.'))).toEqual({ label: '复数', answer: 'heroes', accept: [] });
    // Regular plural nouns are not quizzed.
    expect(WordForms.questionFor(word('book', 'n.'))).toBeNull();
    // Other POS produce no question.
    expect(WordForms.questionFor(word('happy', 'adj.'))).toBeNull();
    expect(WordForms.questionFor(word('quickly', 'adv.'))).toBeNull();
    // Non-letter words are rejected.
    expect(WordForms.questionFor(word('pick up', 'v.'))).toBeNull();
    expect(WordForms.questionFor(word('', 'v.'))).toBeNull();
    expect(WordForms.questionFor(word('123', 'v.'))).toBeNull();
  });

  it('rc5：补齐不规则动词、重读闭音节双写、-ic 规则与可接受备选形（审计 F-02/F-14）', () => {
    // 审计列出的 35 个严格不规则动词抽样
    expect(WordForms.pastForm('arise')).toBe('arose');
    expect(WordForms.pastForm('forbid')).toBe('forbade');
    expect(WordForms.pastForm('foresee')).toBe('foresaw');
    expect(WordForms.pastForm('overcome')).toBe('overcame');
    expect(WordForms.pastForm('withdraw')).toBe('withdrew');
    expect(WordForms.pastForm('weep')).toBe('wept');
    expect(WordForms.pastForm('sweep')).toBe('swept');
    expect(WordForms.pastForm('swell')).toBe('swelled');
    expect(WordForms.pastForm('wind')).toBe('wound');
    expect(WordForms.pastForm('withstand')).toBe('withstood');
    // 多音节末尾重读闭音节双写（18 词集合）
    expect(WordForms.pastForm('admit')).toBe('admitted');
    expect(WordForms.pastForm('commit')).toBe('committed');
    expect(WordForms.pastForm('control')).toBe('controlled');
    expect(WordForms.pastForm('equip')).toBe('equipped');
    expect(WordForms.pastForm('occur')).toBe('occurred');
    expect(WordForms.pastForm('permit')).toBe('permitted');
    expect(WordForms.pastForm('prefer')).toBe('preferred');
    expect(WordForms.pastForm('refer')).toBe('referred');
    expect(WordForms.pastForm('submit')).toBe('submitted');
    expect(WordForms.pastForm('regret')).toBe('regretted');
    expect(WordForms.pastForm('omit')).toBe('omitted');
    // -ic 结尾 +ked
    expect(WordForms.pastForm('panic')).toBe('panicked');
    // 备选形
    expect(WordForms.questionFor(word('burn', 'v.'))).toEqual({
      label: '过去式',
      answer: 'burnt',
      accept: ['burned'],
    });
    expect(WordForms.questionFor(word('awake', 'v.'))).toEqual({
      label: '过去式',
      answer: 'awoke',
      accept: ['awaked'],
    });
    expect(WordForms.questionFor(word('quit', 'v.'))).toEqual({
      label: '过去式',
      answer: 'quit',
      accept: ['quitted'],
    });
    expect(WordForms.questionFor(word('learn', 'v.'))).toEqual({
      label: '过去式',
      answer: 'learnt',
      accept: ['learned'],
    });
    // pos 含多词性（如 "n.&v."）时按 token 判断为动词；名词仍走复数。
    expect(WordForms.questionFor(word('run', 'n.&v.'))?.answer).toBe('ran');
    expect(WordForms.questionFor(word('child', 'n.'))?.answer).toBe('children');
  });
});
