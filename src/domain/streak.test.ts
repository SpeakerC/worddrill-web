import { describe, expect, it } from 'vitest';
import {
  addDays,
  addDaysToDate,
  dateKey,
  dateKeysForLastDays,
  daysBetweenKeys,
  isSameLocalDay,
  isValidDateKey,
  parseDateKey,
  todayKey,
  tryAddDays,
} from './dates';
import { MAX_STREAK, StreakCalc } from './streak';

describe('dates (local YYYY-MM-DD keys)', () => {
  it('formats local dates from Date and epoch ms', () => {
    const late = new Date(2026, 11, 2, 23, 59, 59, 999);
    expect(dateKey(late)).toBe('2026-12-02');
    expect(dateKey(late.getTime())).toBe('2026-12-02');
    const early = new Date(2026, 0, 5, 0, 0, 0, 0);
    expect(dateKey(early)).toBe('2026-01-05');
    expect(todayKey(early)).toBe('2026-01-05');
    expect(todayKey(early.getTime())).toBe('2026-01-05');
    expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('parses strictly and rejects impossible dates', () => {
    const d = parseDateKey('2026-12-02');
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(11);
    expect(d!.getDate()).toBe(2);
    expect(d!.getHours()).toBe(12);
    expect(parseDateKey('2026-02-29')).toBeNull();
    expect(parseDateKey('2024-02-29')).not.toBeNull();
    expect(parseDateKey('2026-02-30')).toBeNull();
    expect(parseDateKey('2026-13-01')).toBeNull();
    expect(parseDateKey('2026-00-10')).toBeNull();
    expect(parseDateKey('2026-12-32')).toBeNull();
    expect(parseDateKey('2026-2-3')).toBeNull();
    expect(parseDateKey('2026/12/03')).toBeNull();
    expect(parseDateKey('2026-12-03T00:00:00')).toBeNull();
    expect(parseDateKey('')).toBeNull();
    expect(parseDateKey('not-a-date')).toBeNull();
    expect(isValidDateKey('2026-12-03')).toBe(true);
    expect(isValidDateKey('2026-12-32')).toBe(false);
  });

  it('adds/subtracts days across month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2026-12-02', 0)).toBe('2026-12-02');
    expect(addDays('2026-12-02', 30)).toBe('2027-01-01');
    expect(addDays('2026-12-02', -30)).toBe('2026-11-02');
    expect(tryAddDays('bad', 1)).toBeNull();
    expect(() => addDays('bad', 1)).toThrow(RangeError);
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(addDaysToDate(parseDateKey('2026-12-31')!, 1).getFullYear()).toBe(2027);
  });

  it('builds date ranges oldest -> newest and day differences', () => {
    const now = new Date(2026, 11, 3, 10, 30, 0).getTime();
    expect(dateKeysForLastDays(3, now)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(dateKeysForLastDays(1, now)).toEqual(['2026-12-03']);
    expect(dateKeysForLastDays(0, now)).toEqual([]);
    expect(dateKeysForLastDays(-5, now)).toEqual([]);
    expect(dateKeysForLastDays(4, new Date(2026, 0, 2, 8).getTime())).toEqual([
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
    ]);
    expect(daysBetweenKeys('2026-12-01', '2026-12-03')).toBe(2);
    expect(daysBetweenKeys('2026-12-03', '2026-12-01')).toBe(-2);
    expect(daysBetweenKeys('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetweenKeys('bad', '2026-01-01')).toBeNull();
    expect(isSameLocalDay(new Date(2026, 11, 2, 1), new Date(2026, 11, 2, 23))).toBe(true);
    expect(isSameLocalDay(new Date(2026, 11, 2, 1), new Date(2026, 11, 3, 1))).toBe(false);
  });
});

describe('StreakCalc (ported StreakCalcTest + edge cases)', () => {
  it('counts consecutive days including yesterday grace', () => {
    const studied = new Set(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(StreakCalc.current('2026-12-02', studied)).toBe(3);
    expect(StreakCalc.current('2026-12-03', studied)).toBe(3);
    expect(StreakCalc.current('2026-12-04', studied)).toBe(0);
  });

  it('handles empty sets, gaps, and invalid today keys', () => {
    expect(StreakCalc.current('2026-12-02', new Set())).toBe(0);
    expect(StreakCalc.current('not-a-date', new Set(['2026-12-02']))).toBe(0);
    expect(StreakCalc.current('2026-02-30', new Set(['2026-02-28']))).toBe(0);
    // Gap two days ago breaks the streak even with yesterday studied.
    expect(StreakCalc.current('2026-12-04', new Set(['2026-12-01', '2026-12-03']))).toBe(1);
    // Only old dates -> 0.
    expect(StreakCalc.current('2026-12-04', new Set(['2026-12-01']))).toBe(0);
  });

  it('crosses month and year boundaries', () => {
    const studied = new Set(['2025-12-30', '2025-12-31', '2026-01-01']);
    expect(StreakCalc.current('2026-01-01', studied)).toBe(3);
    expect(StreakCalc.current('2026-01-02', studied)).toBe(3);
    expect(StreakCalc.current('2026-01-03', studied)).toBe(0);
    // Leap day included.
    expect(
      StreakCalc.current('2024-03-01', new Set(['2024-02-28', '2024-02-29', '2024-03-01'])),
    ).toBe(3);
  });

  it('caps the streak at 3650 days', () => {
    expect(MAX_STREAK).toBe(3650);
    const dates = new Set<string>();
    let cursor = parseDateKey('2026-12-02')!;
    for (let i = 0; i < 3660; i++) {
      dates.add(dateKey(cursor));
      cursor = addDaysToDate(cursor, -1);
    }
    expect(StreakCalc.current('2026-12-02', dates)).toBe(3650);
    // Today not studied (3650 prior consecutive days) still caps at 3650.
    dates.delete('2026-12-02');
    expect(StreakCalc.current('2026-12-02', dates)).toBe(3650);
    // A shorter run is unaffected.
    const short = new Set(['2026-12-01', '2026-12-02']);
    expect(StreakCalc.current('2026-12-02', short)).toBe(2);
  });
});
