/**
 * 间隔重复调度（SM-2 变体，对应 Android `ReviewScheduler`）。
 *
 * 与 1.x 完全一致：等级 1..7 对应 [1,2,4,7,15,30,60] 天；
 * 三档自评 KNOW/FUZZY/FORGOT 调整 ease（默认 2.5，夹取 1.3..3.0）。
 *
 * 关键语义：`nextDueAt(..., ease)` 使用**当前** ease 计算间隔，
 * 不会在内部先算 `nextEase`（与 Kotlin 一致；ease 由调用方在答完后更新）。
 */

import type { ReviewRating } from './models';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_LEVEL = 7;
export const DEFAULT_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_EASE = 3.0;
export const INTERVALS: readonly number[] = [1, 2, 4, 7, 15, 30, 60];

const EASE_DELTA: Record<ReviewRating, number> = {
  KNOW: 0.1,
  FUZZY: -0.14,
  FORGOT: -0.2,
};

function clampLevel(level: number): number {
  if (level < 1) return 1;
  if (level > MAX_LEVEL) return MAX_LEVEL;
  return level;
}

function isRating(value: unknown): value is ReviewRating {
  return value === 'KNOW' || value === 'FUZZY' || value === 'FORGOT';
}

/**
 * 下一等级。
 * - 布尔 API：答对 `min(max(0,level)+1, 7)`；答错 0。
 * - 自评 API：KNOW `+1`(封顶 7)；FUZZY `max(level, 1)`（保持/补到 1）；FORGOT 0。
 */
export function nextLevel(currentLevel: number, correct: boolean): number;
export function nextLevel(currentLevel: number, rating: ReviewRating): number;
export function nextLevel(currentLevel: number, correctOrRating: boolean | ReviewRating): number {
  if (typeof correctOrRating === 'boolean') {
    if (!correctOrRating) return 0;
    return Math.min(Math.max(0, currentLevel) + 1, MAX_LEVEL);
  }
  switch (correctOrRating) {
    case 'KNOW':
      return Math.min(Math.max(0, currentLevel) + 1, MAX_LEVEL);
    case 'FUZZY':
      return Math.max(currentLevel, 1);
    case 'FORGOT':
      return 0;
    default:
      return 0;
  }
}

/**
 * 间隔天数。
 * - 布尔 API：答错恒 1；答对取当前等级对应基础间隔 [1,2,4,7,15,30,60]。
 * - 自评 API：仅 KNOW 按 `round(base * (ease/2.5))` 计算并夹取 1..365；
 *   FUZZY/FORGOT 恒 1 天。`ease <= 0` 时回退默认 2.5。
 */
export function intervalDays(level: number, correct: boolean): number;
export function intervalDays(level: number, rating: ReviewRating, ease?: number): number;
export function intervalDays(
  level: number,
  correctOrRating: boolean | ReviewRating,
  ease?: number,
): number {
  if (typeof correctOrRating === 'boolean') {
    if (!correctOrRating) return 1;
    return INTERVALS[clampLevel(level) - 1]!;
  }
  if (correctOrRating !== 'KNOW') return 1;
  const base = INTERVALS[clampLevel(level) - 1]!;
  const rawEase = ease ?? DEFAULT_EASE;
  const effectiveEase = rawEase > 0 ? rawEase : DEFAULT_EASE;
  const factor = effectiveEase / DEFAULT_EASE;
  const days = Math.round(base * factor);
  return Math.min(365, Math.max(1, days));
}

/** 下次到期时间戳（毫秒）。布尔 API 固定按基础间隔，不含 ease 修正。 */
export function nextDueAt(currentLevel: number, correct: boolean, now: number): number;
export function nextDueAt(
  currentLevel: number,
  rating: ReviewRating,
  now: number,
  ease?: number,
): number;
export function nextDueAt(
  currentLevel: number,
  correctOrRating: boolean | ReviewRating,
  now: number,
  ease?: number,
): number {
  if (typeof correctOrRating === 'boolean') {
    const level = nextLevel(currentLevel, correctOrRating);
    return now + intervalDays(level, correctOrRating) * DAY_MS;
  }
  const level = nextLevel(currentLevel, correctOrRating);
  // 注意：这里传入的是「当前 ease」，不是 nextEase 之后的值（与 Kotlin 一致）。
  return now + intervalDays(level, correctOrRating, ease) * DAY_MS;
}

/** 依据自评更新 ease：KNOW +0.10、FUZZY -0.14、FORGOT -0.20，夹取 1.3..3.0。 */
export function nextEase(currentEase: number, rating: ReviewRating): number {
  if (!isRating(rating)) return DEFAULT_EASE;
  const base = currentEase > 0 ? currentEase : DEFAULT_EASE;
  const next = base + EASE_DELTA[rating];
  return Math.min(MAX_EASE, Math.max(MIN_EASE, next));
}

/** 只有 FORGOT 计入错题本。 */
export function addsToMistakes(rating: ReviewRating): boolean {
  return rating === 'FORGOT';
}

export const ReviewScheduler = {
  DAY_MS,
  MAX_LEVEL,
  DEFAULT_EASE,
  MIN_EASE,
  MAX_EASE,
  INTERVALS,
  nextLevel,
  intervalDays,
  nextDueAt,
  nextEase,
  addsToMistakes,
};

export default ReviewScheduler;
