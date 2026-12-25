import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  DEFAULT_EASE,
  INTERVALS,
  MAX_EASE,
  MAX_LEVEL,
  MIN_EASE,
  ReviewScheduler,
  addsToMistakes,
  intervalDays,
  nextDueAt,
  nextEase,
  nextLevel,
} from './scheduler';

describe('ReviewScheduler (ported ReviewSchedulerTest + edge cases)', () => {
  it('levelProgressionMatches1xCurve', () => {
    expect(ReviewScheduler.nextLevel(0, true)).toBe(1);
    expect(ReviewScheduler.nextLevel(7, true)).toBe(7);
    expect(ReviewScheduler.nextLevel(5, false)).toBe(0);

    expect(ReviewScheduler.intervalDays(1, true)).toBe(1);
    expect(ReviewScheduler.intervalDays(2, true)).toBe(2);
    expect(ReviewScheduler.intervalDays(3, true)).toBe(4);
    expect(ReviewScheduler.intervalDays(4, true)).toBe(7);
    expect(ReviewScheduler.intervalDays(5, true)).toBe(15);
    expect(ReviewScheduler.intervalDays(6, true)).toBe(30);
    expect(ReviewScheduler.intervalDays(7, true)).toBe(60);
    expect(ReviewScheduler.intervalDays(5, false)).toBe(1);
  });

  it('selfRatingAdjustsEaseAndMistakes', () => {
    expect(ReviewScheduler.nextEase(2.5, 'KNOW')).toBeGreaterThan(2.5);
    expect(ReviewScheduler.nextEase(2.5, 'FUZZY')).toBeLessThan(2.5);
    expect(ReviewScheduler.nextEase(2.5, 'FORGOT')).toBeLessThan(2.4);
    expect(ReviewScheduler.addsToMistakes('FORGOT')).toBe(true);
    expect(ReviewScheduler.addsToMistakes('FUZZY')).toBe(false);
    expect(ReviewScheduler.addsToMistakes('KNOW')).toBe(false);
  });

  it('exposes constants matching Kotlin object', () => {
    expect(DAY_MS).toBe(86_400_000);
    expect(ReviewScheduler.DAY_MS).toBe(DAY_MS);
    expect(MAX_LEVEL).toBe(7);
    expect(ReviewScheduler.MAX_LEVEL).toBe(7);
    expect(DEFAULT_EASE).toBe(2.5);
    expect(MIN_EASE).toBe(1.3);
    expect(MAX_EASE).toBe(3.0);
    expect(INTERVALS).toEqual([1, 2, 4, 7, 15, 30, 60]);
    expect(ReviewScheduler.INTERVALS).toEqual(INTERVALS);
  });

  it('clamps levels and supports boundary boolean inputs', () => {
    expect(nextLevel(-3, true)).toBe(1);
    expect(nextLevel(0, false)).toBe(0);
    expect(intervalDays(0, true)).toBe(1);
    expect(intervalDays(-5, true)).toBe(1);
    expect(intervalDays(8, true)).toBe(60);
    expect(intervalDays(99, true)).toBe(60);
    expect(intervalDays(99, false)).toBe(1);
  });

  it('rating level rules: KNOW +1 capped, FUZZY keeps min 1, FORGOT resets', () => {
    expect(nextLevel(0, 'KNOW')).toBe(1);
    expect(nextLevel(6, 'KNOW')).toBe(7);
    expect(nextLevel(7, 'KNOW')).toBe(7);
    expect(nextLevel(5, 'FUZZY')).toBe(5);
    expect(nextLevel(0, 'FUZZY')).toBe(1);
    expect(nextLevel(-4, 'FUZZY')).toBe(1);
    expect(nextLevel(7, 'FUZZY')).toBe(7);
    expect(nextLevel(5, 'FORGOT')).toBe(0);
    expect(nextLevel(7, 'FORGOT')).toBe(0);
  });

  it('rating interval rules with ease scaling', () => {
    expect(intervalDays(3, 'KNOW', DEFAULT_EASE)).toBe(4);
    // base 4 * (3.0 / 2.5) = 4.8 -> round = 5
    expect(intervalDays(3, 'KNOW', 3.0)).toBe(5);
    // base 60 * 1.2 = 72
    expect(intervalDays(7, 'KNOW', 3.0)).toBe(72);
    // base 60 * (1.3/2.5) = 31.2 -> 31
    expect(intervalDays(7, 'KNOW', 1.3)).toBe(31);
    // ease <= 0 falls back to default 2.5 -> base
    expect(intervalDays(3, 'KNOW', 0)).toBe(4);
    expect(intervalDays(3, 'KNOW', -2)).toBe(4);
    expect(intervalDays(3, 'KNOW', undefined)).toBe(4);

    expect(intervalDays(7, 'FUZZY', 3.0)).toBe(1);
    expect(intervalDays(7, 'FORGOT', 3.0)).toBe(1);
    expect(intervalDays(0, 'KNOW', 2.5)).toBe(1);
  });

  it('nextEase deltas, clamping, and default fallback', () => {
    expect(nextEase(2.5, 'KNOW')).toBeCloseTo(2.6, 10);
    expect(nextEase(2.5, 'FUZZY')).toBeCloseTo(2.36, 10);
    expect(nextEase(2.5, 'FORGOT')).toBeCloseTo(2.3, 10);
    // MAX_EASE clamp
    expect(nextEase(3.0, 'KNOW')).toBe(3.0);
    expect(nextEase(2.95, 'KNOW')).toBe(3.0);
    // MIN_EASE clamp
    expect(nextEase(1.3, 'FORGOT')).toBe(1.3);
    expect(nextEase(1.35, 'FORGOT')).toBe(1.3);
    // non-positive current ease -> DEFAULT_EASE then delta
    expect(nextEase(0, 'KNOW')).toBeCloseTo(2.6, 10);
    expect(nextEase(-1, 'FORGOT')).toBeCloseTo(2.3, 10);
  });

  it('boolean nextDueAt uses level-bool interval', () => {
    const now = 1_700_000_000_000;
    expect(nextDueAt(0, true, now)).toBe(now + 1 * DAY_MS);
    expect(nextDueAt(2, true, now)).toBe(now + 4 * DAY_MS);
    expect(nextDueAt(7, true, now)).toBe(now + 60 * DAY_MS);
    expect(nextDueAt(5, false, now)).toBe(now + 1 * DAY_MS);
    expect(ReviewScheduler.nextDueAt(2, true, now)).toBe(now + 4 * DAY_MS);
  });

  it('rating nextDueAt uses CURRENT ease, not nextEase', () => {
    const now = 1_700_000_000_000;
    // level 5 -> KNOW -> level 6, base 30 days.
    // current ease 2.9 -> 30 * (2.9/2.5) = 34.8 -> round 35 days.
    // if it (incorrectly) used nextEase(2.9, KNOW) = 3.0 -> 36 days.
    const due = nextDueAt(5, 'KNOW', now, 2.9);
    expect(due).toBe(now + 35 * DAY_MS);
    expect(due).not.toBe(now + 36 * DAY_MS);
    expect(ReviewScheduler.nextDueAt(5, 'KNOW', now, 2.9)).toBe(due);

    // default ease -> base interval
    expect(nextDueAt(2, 'KNOW', now)).toBe(now + 4 * DAY_MS);
    // FUZZY/FORGOT -> 1 day regardless of ease
    expect(nextDueAt(5, 'FUZZY', now, 3.0)).toBe(now + 1 * DAY_MS);
    expect(nextDueAt(5, 'FORGOT', now, 3.0)).toBe(now + 1 * DAY_MS);
    // FUZZY on level 0 -> level 1 -> 1 day
    expect(nextDueAt(0, 'FUZZY', now, 3.0)).toBe(now + 1 * DAY_MS);
  });

  it('addsToMistakes only for FORGOT (top-level + object)', () => {
    expect(addsToMistakes('FORGOT')).toBe(true);
    expect(addsToMistakes('FUZZY')).toBe(false);
    expect(addsToMistakes('KNOW')).toBe(false);
    expect(ReviewScheduler.addsToMistakes('FORGOT')).toBe(true);
  });
});
