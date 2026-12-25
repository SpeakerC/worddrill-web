import { describe, expect, it } from 'vitest';
import { createWord, makeQuizItem } from './models';
import { Next, PracticeQueue } from './queue';

const item = (id: number) =>
  makeQuizItem(
    createWord({ id, bookId: 1, ord: id, word: `w${id}`, pos: 'n.', meaning: `m${id}` }),
    `w${id}`,
    `m${id}`,
  );

describe('PracticeQueue (ported PracticeQueueTest + edge cases)', () => {
  it('tracks waiting, built and requeue (Kotlin test)', () => {
    const q = new PracticeQueue();
    q.reset([item(1)], 2);
    expect(q.next(0)).toEqual({ kind: 'WAIT' });

    q.append([item(2)]);
    q.markBuilt();
    expect(q.next(0)).toEqual({ kind: 'SHOW', index: 1 });
    expect(q.next(1)).toEqual({ kind: 'FINISH' });

    q.requeue(item(1));
    expect(q.plannedTotal).toBe(3);
    expect(q.next(1)).toEqual({ kind: 'SHOW', index: 2 });
  });

  it('reset exposes items, plannedTotal and clears builtAll', () => {
    const q = new PracticeQueue();
    const items = [item(1), item(2)];
    q.reset(items, 5);
    expect(q.items).toBe(items);
    expect(q.plannedTotal).toBe(5);
    expect(q.builtAll).toBe(false);
    expect(q.next(0)).toEqual({ kind: 'SHOW', index: 1 });
    expect(q.next(1)).toEqual({ kind: 'WAIT' });
    q.markBuilt();
    expect(q.builtAll).toBe(true);
    expect(q.plannedTotal).toBe(5);
    expect(q.next(1)).toEqual({ kind: 'FINISH' });
  });

  it('append and requeue raise plannedTotal only when needed', () => {
    const q = new PracticeQueue();
    q.reset([item(1)], 5);
    q.append([item(2), item(3)]);
    expect(q.items.map((i) => i.word.id)).toEqual([1, 2, 3]);
    expect(q.plannedTotal).toBe(5);
    q.append([]);
    expect(q.plannedTotal).toBe(5);
    q.reset([item(1)], 1);
    q.append([item(2), item(3)]);
    expect(q.plannedTotal).toBe(3);
    q.requeue(item(4));
    expect(q.plannedTotal).toBe(4);
    expect(q.items.at(-1)?.word.id).toBe(4);
  });

  it('truncate marks built and collapses plannedTotal to current size', () => {
    const q = new PracticeQueue();
    q.reset([item(1), item(2)], 10);
    q.truncate();
    expect(q.builtAll).toBe(true);
    expect(q.plannedTotal).toBe(2);
    expect(q.next(1)).toEqual({ kind: 'FINISH' });
    expect(q.next(0)).toEqual({ kind: 'SHOW', index: 1 });
  });

  it('removeAt, insertAt and replaceAt follow Kotlin index semantics', () => {
    const q = new PracticeQueue();
    q.reset([item(1), item(2), item(3)], 5);
    q.removeAt(99);
    q.removeAt(-1);
    expect(q.items).toHaveLength(3);
    expect(q.plannedTotal).toBe(5);

    q.removeAt(1);
    expect(q.items.map((i) => i.word.id)).toEqual([1, 3]);
    expect(q.plannedTotal).toBe(4);

    // Planned total equal to size: removal reduces plannedTotal too.
    q.reset([item(1), item(2), item(3)], 3);
    q.removeAt(0);
    expect(q.items.map((i) => i.word.id)).toEqual([2, 3]);
    expect(q.plannedTotal).toBe(2);

    q.insertAt(-5, item(9));
    expect(q.items.map((i) => i.word.id)).toEqual([9, 2, 3]);
    expect(q.plannedTotal).toBe(3);
    q.insertAt(100, item(8));
    expect(q.items.map((i) => i.word.id)).toEqual([9, 2, 3, 8]);
    expect(q.plannedTotal).toBe(4);

    q.replaceAt(1, item(7));
    expect(q.items.map((i) => i.word.id)).toEqual([9, 7, 3, 8]);
    q.replaceAt(99, item(6));
    q.replaceAt(-1, item(6));
    expect(q.items.map((i) => i.word.id)).toEqual([9, 7, 3, 8]);
  });

  it('removeLastIfMatching removes only a matching tail and adjusts plannedTotal', () => {
    const q = new PracticeQueue();
    expect(q.removeLastIfMatching(1)).toBe(false);

    q.reset([item(1), item(2)], 5);
    expect(q.removeLastIfMatching(1)).toBe(false);
    expect(q.items.map((i) => i.word.id)).toEqual([1, 2]);
    expect(q.removeLastIfMatching(2)).toBe(true);
    expect(q.items.map((i) => i.word.id)).toEqual([1]);
    expect(q.plannedTotal).toBe(4);

    // Requeued item at tail matches; plannedTotal shrinks only while above size.
    q.reset([item(1)], 1);
    q.requeue(item(1));
    expect(q.plannedTotal).toBe(2);
    expect(q.removeLastIfMatching(1)).toBe(true);
    expect(q.items.map((i) => i.word.id)).toEqual([1]);
    expect(q.plannedTotal).toBe(1);
    expect(q.removeLastIfMatching(1)).toBe(true);
    expect(q.items).toEqual([]);
    expect(q.plannedTotal).toBe(0);
    expect(q.removeLastIfMatching(1)).toBe(false);
  });

  it('next handles negative index and empty queue', () => {
    const q = new PracticeQueue();
    expect(q.next(0)).toEqual({ kind: 'WAIT' });
    q.markBuilt();
    expect(q.next(0)).toEqual({ kind: 'FINISH' });
    q.reset([item(1)], 1);
    expect(q.next(-1)).toEqual({ kind: 'SHOW', index: 0 });
    expect(q.next(0)).toEqual({ kind: 'WAIT' });
  });

  it('Next helpers construct matching shapes', () => {
    expect(Next.Show(2)).toEqual({ kind: 'SHOW', index: 2 });
    expect(Next.show(2)).toEqual({ kind: 'SHOW', index: 2 });
    expect(Next.Wait).toEqual({ kind: 'WAIT' });
    expect(Next.Finish).toEqual({ kind: 'FINISH' });
    expect(Next.wait.kind).toBe('WAIT');
    expect(Next.finish.kind).toBe('FINISH');
  });
});
