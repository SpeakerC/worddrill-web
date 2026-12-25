/**
 * 成就徽章，规则与 Android 版 Achievements 一致。
 * 纯定义与进度计算；解锁时间由 store / repo 写入数据库。
 */

export const ACHIEVEMENTS = [
  { key: 'first_word', title: '首个单词', detail: '练会 1 个单词', metric: 'practicedWords', target: 1 },
  { key: 'words_100', title: '100 词', detail: '练过 100 个单词', metric: 'practicedWords', target: 100 },
  { key: 'words_500', title: '500 词', detail: '练过 500 个单词', metric: 'practicedWords', target: 500 },
  { key: 'streak_3', title: '连续 3 天', detail: '连续打卡 3 天', metric: 'streak', target: 3 },
  { key: 'streak_7', title: '连续 7 天', detail: '连续打卡 7 天', metric: 'streak', target: 7 },
  { key: 'streak_30', title: '连续 30 天', detail: '连续打卡 30 天', metric: 'streak', target: 30 },
  { key: 'mastered_50', title: '掌握 50 词', detail: '掌握 50 个单词', metric: 'masteredWords', target: 50 },
  { key: 'fast_20', title: '快速答对', detail: '3 秒内答对 20 题', metric: 'fastCorrect', target: 20 },
];

export function emptyAchievementSnapshot() {
  return { practicedWords: 0, streak: 0, masteredWords: 0, fastCorrect: 0 };
}

export function achievementValue(metric, snapshot) {
  const value = Number(snapshot && snapshot[metric]) || 0;
  return Math.max(0, Math.trunc(value));
}

export function reachedAchievements(snapshot) {
  return ACHIEVEMENTS.filter((def) => achievementValue(def.metric, snapshot) >= def.target);
}

export function achievementProgress(def, snapshot) {
  if (!def || def.target <= 0) return 1;
  return Math.min(1, Math.max(0, achievementValue(def.metric, snapshot) / def.target));
}