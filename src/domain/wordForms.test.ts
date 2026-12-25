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
    expect(WordForms.questionFor(word('go', 'v.'))).toEqual({ label: '过去式', answer: 'went' });
    expect(WordForms.questionFor(word('Go', ' v. '))).toEqual({ label: '过去式', answer: 'went' });
    expect(WordForms.questionFor(word('study', 'vt.'))).toEqual({ label: '过去式', answer: 'studied' });
    expect(WordForms.questionFor(word('wolf', 'n.'))).toEqual({ label: '复数', answer: 'wolves' });
    expect(WordForms.questionFor(word('hero', 'n.'))).toEqual({ label: '复数', answer: 'heroes' });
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
});
