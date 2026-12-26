import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_METRICS,
  Achievements,
  type AchievementMetric,
  type AchievementSnapshot,
} from './achievements';

describe('Achievements (ported AchievementsTest + full definitions)', () => {
  it('defines exactly 8 achievements with Android keys, metrics and targets', () => {
    expect(ACHIEVEMENTS).toHaveLength(8);
    expect(Achievements.ALL).toBe(ACHIEVEMENTS);
    expect(ACHIEVEMENTS.map((d) => d.key)).toEqual([
      'first_word',
      'words_100',
      'words_500',
      'streak_3',
      'streak_7',
      'streak_30',
      'mastered_50',
      'fast_20',
    ]);
    expect(ACHIEVEMENTS.map((d) => [d.metric, d.target])).toEqual([
      ['PRACTICED_WORDS', 1],
      ['PRACTICED_WORDS', 100],
      ['PRACTICED_WORDS', 500],
      ['STREAK', 3],
      ['STREAK', 7],
      ['STREAK', 30],
      ['MASTERED_WORDS', 50],
      ['FAST_CORRECT', 20],
    ]);
    expect(ACHIEVEMENT_METRICS).toEqual([
      'PRACTICED_WORDS',
      'STREAK',
      'MASTERED_WORDS',
      'FAST_CORRECT',
    ]);
    expect(ACHIEVEMENTS[0]).toEqual({
      key: 'first_word',
      title: '首个单词',
      detail: '练过 1 个单词',
      metric: 'PRACTICED_WORDS',
      target: 1,
    });
    expect(ACHIEVEMENTS[7]).toEqual({
      key: 'fast_20',
      title: '快速答对',
      detail: '3 秒内答对 20 题',
      metric: 'FAST_CORRECT',
      target: 20,
    });
    expect(Achievements.get('streak_30')?.target).toBe(30);
    expect(Achievements.get('nope')).toBeUndefined();
  });

  it('evaluates thresholds and progress (Kotlin test)', () => {
    const snap: AchievementSnapshot = {
      practicedWords: 120,
      streak: 7,
      masteredWords: 50,
      fastCorrect: 10,
    };
    const keys = Achievements.reached(snap).map((d) => d.key);
    expect(new Set(keys)).toEqual(
      new Set(['first_word', 'words_100', 'streak_3', 'streak_7', 'mastered_50']),
    );
    // reached preserves definition order.
    expect(keys).toEqual(['first_word', 'words_100', 'streak_3', 'streak_7', 'mastered_50']);
    const fast = Achievements.ALL.find((d) => d.key === 'fast_20')!;
    expect(Achievements.progressOf(fast, snap)).toBeCloseTo(0.5, 5);
  });

  it('valueOf maps each metric and defaults missing fields to 0', () => {
    const snap: AchievementSnapshot = {
      practicedWords: 321,
      streak: 12,
      masteredWords: 45,
      fastCorrect: 7,
    };
    expect(Achievements.valueOf('PRACTICED_WORDS', snap)).toBe(321);
    expect(Achievements.valueOf('STREAK', snap)).toBe(12);
    expect(Achievements.valueOf('MASTERED_WORDS', snap)).toBe(45);
    expect(Achievements.valueOf('FAST_CORRECT', snap)).toBe(7);
    expect(Achievements.valueOf('STREAK', {})).toBe(0);
    expect(Achievements.reached({})).toEqual([]);
    expect(Achievements.reached({ streak: 3 }).map((d) => d.key)).toEqual(['streak_3']);
  });

  it('boundary checks at exact targets', () => {
    const at = (metric: AchievementMetric, value: number): string[] => {
      const snap: AchievementSnapshot =
        metric === 'PRACTICED_WORDS'
          ? { practicedWords: value }
          : metric === 'STREAK'
            ? { streak: value }
            : metric === 'MASTERED_WORDS'
              ? { masteredWords: value }
              : { fastCorrect: value };
      return Achievements.reached(snap).map((d) => d.key);
    };
    expect(at('PRACTICED_WORDS', 0)).toEqual([]);
    expect(at('PRACTICED_WORDS', 1)).toEqual(['first_word']);
    expect(at('PRACTICED_WORDS', 99)).toEqual(['first_word']);
    expect(at('PRACTICED_WORDS', 100)).toEqual(['first_word', 'words_100']);
    expect(at('PRACTICED_WORDS', 499)).toEqual(['first_word', 'words_100']);
    expect(at('PRACTICED_WORDS', 500)).toEqual(['first_word', 'words_100', 'words_500']);
    expect(at('STREAK', 2)).toEqual([]);
    expect(at('STREAK', 3)).toEqual(['streak_3']);
    expect(at('STREAK', 6)).toEqual(['streak_3']);
    expect(at('STREAK', 7)).toEqual(['streak_3', 'streak_7']);
    expect(at('STREAK', 29)).toEqual(['streak_3', 'streak_7']);
    expect(at('STREAK', 30)).toEqual(['streak_3', 'streak_7', 'streak_30']);
    expect(at('MASTERED_WORDS', 49)).toEqual([]);
    expect(at('MASTERED_WORDS', 50)).toEqual(['mastered_50']);
    expect(at('FAST_CORRECT', 19)).toEqual([]);
    expect(at('FAST_CORRECT', 20)).toEqual(['fast_20']);
  });

  it('progressOf clamps to 0..1 and handles non-positive targets', () => {
    const def = (metric: AchievementMetric, target: number) => ({
      key: 'tmp',
      title: 't',
      detail: 'd',
      metric,
      target,
    });
    expect(Achievements.progressOf(def('STREAK', 10), { streak: 5 })).toBeCloseTo(0.5, 10);
    expect(Achievements.progressOf(def('STREAK', 10), { streak: 50 })).toBe(1);
    expect(Achievements.progressOf(def('STREAK', 10), {})).toBe(0);
    expect(Achievements.progressOf(def('STREAK', 10), { streak: -3 })).toBe(0);
    expect(Achievements.progressOf(def('STREAK', 0), { streak: 0 })).toBe(1);
    expect(Achievements.progressOf(def('STREAK', -1), { streak: 0 })).toBe(1);
  });
});
