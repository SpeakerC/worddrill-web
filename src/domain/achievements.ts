/**
 * 成就定义与判定（1:1 移植 Android `Achievements.kt`）。
 * 8 个成就、4 类指标、阈值与 key 保持不变。
 */

export const ACHIEVEMENT_METRICS = [
  'PRACTICED_WORDS',
  'STREAK',
  'MASTERED_WORDS',
  'FAST_CORRECT',
] as const;
export type AchievementMetric = (typeof ACHIEVEMENT_METRICS)[number];

export interface AchievementDef {
  key: string;
  title: string;
  detail: string;
  metric: AchievementMetric;
  target: number;
}

/** 统计快照；字段缺省视为 0（对齐 Kotlin data class 默认值）。 */
export interface AchievementSnapshot {
  practicedWords?: number;
  streak?: number;
  masteredWords?: number;
  fastCorrect?: number;
}

/** 8 个成就定义（顺序与 Android `Achievements.ALL` 一致）。 */
export const ACHIEVEMENTS: readonly AchievementDef[] = Object.freeze([
  Object.freeze({ key: 'first_word', title: '首个单词', detail: '练过 1 个单词', metric: 'PRACTICED_WORDS', target: 1 }),
  Object.freeze({ key: 'words_100', title: '100 词', detail: '练过 100 个单词', metric: 'PRACTICED_WORDS', target: 100 }),
  Object.freeze({ key: 'words_500', title: '500 词', detail: '练过 500 个单词', metric: 'PRACTICED_WORDS', target: 500 }),
  Object.freeze({ key: 'streak_3', title: '连续 3 天', detail: '连续打卡 3 天', metric: 'STREAK', target: 3 }),
  Object.freeze({ key: 'streak_7', title: '连续 7 天', detail: '连续打卡 7 天', metric: 'STREAK', target: 7 }),
  Object.freeze({ key: 'streak_30', title: '连续 30 天', detail: '连续打卡 30 天', metric: 'STREAK', target: 30 }),
  Object.freeze({ key: 'mastered_50', title: '掌握 50 词', detail: '掌握 50 个单词', metric: 'MASTERED_WORDS', target: 50 }),
  Object.freeze({ key: 'fast_20', title: '快速答对', detail: '3 秒内答对 20 题', metric: 'FAST_CORRECT', target: 20 }),
]);

const BY_KEY: ReadonlyMap<string, AchievementDef> = new Map(ACHIEVEMENTS.map((d) => [d.key, d]));

function metricValue(metric: AchievementMetric, snapshot: AchievementSnapshot): number {
  switch (metric) {
    case 'PRACTICED_WORDS':
      return snapshot.practicedWords ?? 0;
    case 'STREAK':
      return snapshot.streak ?? 0;
    case 'MASTERED_WORDS':
      return snapshot.masteredWords ?? 0;
    case 'FAST_CORRECT':
      return snapshot.fastCorrect ?? 0;
    default:
      return 0;
  }
}

function reached(snapshot: AchievementSnapshot): AchievementDef[] {
  return ACHIEVEMENTS.filter((def) => metricValue(def.metric, snapshot) >= def.target);
}

function progressOf(def: AchievementDef, snapshot: AchievementSnapshot): number {
  if (def.target <= 0) return 1;
  const value = metricValue(def.metric, snapshot);
  return Math.min(1, Math.max(0, value / def.target));
}

export const Achievements = {
  ALL: ACHIEVEMENTS,
  valueOf: metricValue,
  reached,
  progressOf,
  /** 按 key 查定义（不存在返回 undefined）。 */
  get: (key: string): AchievementDef | undefined => BY_KEY.get(key),
  byKey: (key: string): AchievementDef | undefined => BY_KEY.get(key),
};

export default Achievements;
