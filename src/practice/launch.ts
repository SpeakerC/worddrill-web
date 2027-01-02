import type { NavigateFunction } from 'react-router-dom';
import type {
  CollocationCategory,
  PhraseScope,
  PhraseStatusFilter,
  PracticeMode,
  PracticeOrder,
  WordFilter,
} from '../domain/models';

/** 练习启动协议：与 Android `PracticeLaunch` 一一对应。 */
export type PracticeLaunch =
  | {
      type: 'standard';
      bookId: number;
      mode: PracticeMode;
      count: number;
      startOrd: number;
      endOrd: number;
      allowRepeat: boolean;
      filter?: WordFilter;
      /** 出题顺序（rc5）；缺省随机。 */
      order?: PracticeOrder;
      /** 字母序模式下限定的首字母（A–Z，可空=全部）。 */
      startLetter?: string | null;
      /** rc7：固定搭配分类筛选 */
      collocationCategory?: CollocationCategory;
      /** rc7：词组快刷范围筛选 */
      phraseScope?: PhraseScope;
      /** rc7：短语/搭配状态筛选（全部 / 错题 / 收藏） */
      phraseStatusFilter?: PhraseStatusFilter;
    }
  | {
      type: 'dailyPack';
      bookId: number;
      mode: PracticeMode;
    }
  | {
      type: 'dueReview';
      bookId: number | null;
      mode: PracticeMode;
      includeAll?: boolean;
    }
  | {
      type: 'specificWords';
      wordIds: number[];
      mode: PracticeMode;
      /** 快速组卷按词库序/字母序出题时保持给定顺序（不重新洗牌）。 */
      preserveOrder?: boolean;
    };

export const PENDING_LAUNCH_KEY = 'worddrill-web-pending-launch';
export const SESSION_ROUTE = '/session';

let pendingLaunch: PracticeLaunch | null = null;

function isValidLaunch(value: unknown): value is PracticeLaunch {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.mode !== 'string') return false;
  switch (v.type) {
    case 'standard':
      return typeof v.bookId === 'number';
    case 'dailyPack':
      return typeof v.bookId === 'number';
    case 'dueReview':
      return v.bookId === null || typeof v.bookId === 'number';
    case 'specificWords':
      return Array.isArray(v.wordIds);
    default:
      return false;
  }
}

/** 写入内存与 sessionStorage（刷新页面仍可恢复本次启动参数）。 */
export function storePendingLaunch(launch: PracticeLaunch): void {
  pendingLaunch = launch;
  try {
    window.sessionStorage.setItem(PENDING_LAUNCH_KEY, JSON.stringify(launch));
  } catch {
    /* private mode / storage disabled — 内存态仍可用 */
  }
}

/** 仅读取，不消费。 */
export function peekPendingLaunch(): PracticeLaunch | null {
  if (pendingLaunch) return pendingLaunch;
  try {
    const raw = window.sessionStorage.getItem(PENDING_LAUNCH_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidLaunch(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 消费并清除待启动练习；SessionPage 挂载时调用。 */
export function consumePendingLaunch(): PracticeLaunch | null {
  const launch = peekPendingLaunch();
  pendingLaunch = null;
  try {
    window.sessionStorage.removeItem(PENDING_LAUNCH_KEY);
  } catch {
    /* ignore */
  }
  return launch;
}

/** 页面发起练习：写入启动参数并跳转 `/session`。 */
export function launchPractice(navigate: NavigateFunction, launch: PracticeLaunch): void {
  storePendingLaunch(launch);
  navigate(SESSION_ROUTE);
}

/** 供练习内「重练错题」直接重新开始，不必经过路由。 */
export function setPendingLaunchForRetry(launch: PracticeLaunch): void {
  storePendingLaunch(launch);
}
