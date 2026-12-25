/**
 * 练习队列（1:1 移植 Android `PracticeQueue.kt`）。
 *
 * 负责「已构建题目 / 计划总量 / 是否全部构建完成」三者关系：
 * - `next(index)`：后面还有题 -> SHOW；没有且已构建完 -> FINISH；否则 WAIT（等待异步追加）。
 * - `requeue` / `append` / `insertAt` 会抬高 plannedTotal；
 * - `removeAt` / `removeLastIfMatching` 在 plannedTotal 大于当前题数时递减。
 * 是否 requeue（闪卡不重排、其他模式每词每轮最多一次）由会话层决定，队列只执行追加。
 */

import type { QuizItem } from './models';

export type PracticeNext =
  | { readonly kind: 'SHOW'; readonly index: number }
  | { readonly kind: 'WAIT' }
  | { readonly kind: 'FINISH' };

/** 兼容别名（Kotlin `PracticeQueue.Next`）。 */
export type Next = PracticeNext;

export const NEXT_SHOW = 'SHOW' as const;
export const NEXT_WAIT = 'WAIT' as const;
export const NEXT_FINISH = 'FINISH' as const;

export function nextShow(index: number): PracticeNext {
  return { kind: 'SHOW', index };
}

export const NEXT_WAIT_STATE: PracticeNext = Object.freeze({ kind: 'WAIT' });
export const NEXT_FINISH_STATE: PracticeNext = Object.freeze({ kind: 'FINISH' });

export function isShowNext(next: PracticeNext): next is { kind: 'SHOW'; index: number } {
  return next.kind === 'SHOW';
}

/** 便捷构造器，对应 Kotlin `Next.Show/Wait/Finish`。 */
export const Next = {
  Show: nextShow,
  show: nextShow,
  Wait: NEXT_WAIT_STATE,
  wait: NEXT_WAIT_STATE,
  Finish: NEXT_FINISH_STATE,
  finish: NEXT_FINISH_STATE,
} as const;

export class PracticeQueue {
  private _items: QuizItem[] = [];
  private _plannedTotal = 0;
  private _builtAll = false;

  get items(): QuizItem[] {
    return this._items;
  }

  get plannedTotal(): number {
    return this._plannedTotal;
  }

  get builtAll(): boolean {
    return this._builtAll;
  }

  /** 重置队列（保持传入数组引用，与 Kotlin 一致）。 */
  reset(items: QuizItem[], plannedTotal: number): void {
    this._items = items;
    this._plannedTotal = plannedTotal;
    this._builtAll = false;
  }

  /** 追加一批题（异步分批构建时使用），同时抬高 plannedTotal。 */
  append(more: readonly QuizItem[]): void {
    for (const item of more) this._items.push(item);
    this._plannedTotal = Math.max(this._plannedTotal, this._items.length);
  }

  /** 标记所有题已构建完成。 */
  markBuilt(): void {
    this._builtAll = true;
    this._plannedTotal = Math.max(this._plannedTotal, this._items.length);
  }

  /** 停止继续构建：builtAll=true 且计划总量收敛到当前题数。 */
  truncate(): void {
    this._builtAll = true;
    this._plannedTotal = this._items.length;
  }

  removeAt(index: number): void {
    if (!(index >= 0 && index < this._items.length)) return;
    this._items.splice(index, 1);
    if (this._plannedTotal > this._items.length) this._plannedTotal -= 1;
  }

  insertAt(index: number, item: QuizItem): void {
    const safe = Math.min(Math.max(Math.trunc(index), 0), this._items.length);
    this._items.splice(safe, 0, item);
    this._plannedTotal = Math.max(this._plannedTotal, this._items.length);
  }

  replaceAt(index: number, item: QuizItem): void {
    if (index >= 0 && index < this._items.length) this._items[index] = item;
  }

  /** 答错重排：追加到队尾；plannedTotal 至少为队列长度。 */
  requeue(item: QuizItem): void {
    this._items.push(item);
    this._plannedTotal = Math.max(this._plannedTotal, this._items.length);
  }

  /** 若队尾正是该词的题（用于撤销刚追加的 requeue），移除并返回 true。 */
  removeLastIfMatching(wordId: number): boolean {
    const last = this._items[this._items.length - 1];
    if (!last || last.word.id !== wordId) return false;
    this._items.pop();
    if (this._plannedTotal > this._items.length) this._plannedTotal -= 1;
    return true;
  }

  /**
   * 根据当前题号决定下一步：
   * - 下一题存在 -> `{ kind: 'SHOW', index: next }`
   * - 没有下一题且已构建完 -> `{ kind: 'FINISH' }`
   * - 否则（异步构建尚未完成）-> `{ kind: 'WAIT' }`
   */
  next(index: number): PracticeNext {
    const next = index + 1;
    if (next < this._items.length) return nextShow(next);
    if (this._builtAll) return NEXT_FINISH_STATE;
    return NEXT_WAIT_STATE;
  }
}

export default PracticeQueue;
