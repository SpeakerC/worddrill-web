/** 界面设置：每日目标、朗读开关、学习包配额、考试倒计时等。和词库数据分开存在 localStorage。 */

const GOAL_KEY = 'worddrill.goal';
const TTS_KEY = 'worddrill.tts';
const AUTO_BACKUP_KEY = 'worddrill.autobackup';
const BACKUP_INTERVAL_KEY = 'worddrill.backupInterval';
const BACKUP_KEEP_KEY = 'worddrill.backupKeep';
const VARY_DISTRACTORS_KEY = 'worddrill.varyDistractors';
const REVEAL_MEANINGS_KEY = 'worddrill.revealMeanings';
const SMART_PARSE_KEY = 'worddrill.smartParse';
const QUICK_COUNT_KEY = 'worddrill.quickCount';
const SELF_RATING_KEY = 'worddrill.selfRating';
const QUOTA_NEW_KEY = 'worddrill.quotaNew';
const QUOTA_REVIEW_KEY = 'worddrill.quotaReview';
const QUOTA_MISTAKE_KEY = 'worddrill.quotaMistake';
const EXAM_NAME_KEY = 'worddrill.examName';
const EXAM_DATE_KEY = 'worddrill.examDate';
const ACCENT_KEY = 'worddrill.accent';
const SPEECH_RATE_KEY = 'worddrill.speechRate';
const REMINDER_ENABLED_KEY = 'worddrill.reminderEnabled';
const REMINDER_HOUR_KEY = 'worddrill.reminderHour';
const EXAMPLE_AI_KEY = 'worddrill.exampleAi';

export const GOAL_DEFAULT = 30;
export const GOAL_MIN = 5;
export const GOAL_MAX = 200;

export const QUICK_COUNT_DEFAULT = 50;
export const QUICK_COUNT_MIN = 5;
export const QUICK_COUNT_MAX = 200;

export const AUTO_BACKUP_DEFAULT = 'on';
export const BACKUP_INTERVAL_DEFAULT = 6;
export const BACKUP_INTERVAL_MIN = 0;
export const BACKUP_INTERVAL_MAX = 168;
export const BACKUP_KEEP_DEFAULT = 3;
export const BACKUP_KEEP_MIN = 1;
export const BACKUP_KEEP_MAX = 50;

/** 每日学习包三类题量（与 Android SettingsStore 的默认值一致）。 */
export const QUOTA_DEFAULT = { new: 20, review: 30, mistake: 10 };
export const QUOTA_MIN = 0;
export const QUOTA_MAX = 100;

export const SPEECH_RATES = [0.75, 1, 1.25];
export const SPEECH_RATE_DEFAULT = 1;

export const REMINDER_HOUR_DEFAULT = 20;
export const REMINDER_HOURS = [8, 12, 18, 20, 21, 22];

function read(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* 隐私模式下写不进去，忽略 */ }
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

/** 每日目标题量，超出范围时回到默认值。 */
export function dailyGoal() {
  const value = Number(read(GOAL_KEY, GOAL_DEFAULT));
  if (!Number.isFinite(value)) return GOAL_DEFAULT;
  return Math.min(Math.max(Math.trunc(value), GOAL_MIN), GOAL_MAX);
}

export function setDailyGoal(value) {
  const next = Math.min(Math.max(Math.trunc(Number(value) || GOAL_DEFAULT), GOAL_MIN), GOAL_MAX);
  write(GOAL_KEY, next);
  return next;
}

/** 快速浏览每轮词量，默认 50，可在设置里调整。 */
export function quickCount() {
  const value = Number(read(QUICK_COUNT_KEY, QUICK_COUNT_DEFAULT));
  if (!Number.isFinite(value)) return QUICK_COUNT_DEFAULT;
  return Math.min(Math.max(Math.trunc(value), QUICK_COUNT_MIN), QUICK_COUNT_MAX);
}

export function setQuickCount(value) {
  const next = Math.min(
    Math.max(Math.trunc(Number(value) || QUICK_COUNT_DEFAULT), QUICK_COUNT_MIN),
    QUICK_COUNT_MAX,
  );
  write(QUICK_COUNT_KEY, next);
  return next;
}

/** 练习时是否自动/手动朗读，默认开启。 */
export function ttsEnabled() {
  return read(TTS_KEY, 'on') !== 'off';
}

export function setTtsEnabled(enabled) {
  write(TTS_KEY, enabled ? 'on' : 'off');
}

/** 是否启用自动备份，默认开启。 */
export function autoBackupEnabled() {
  return read(AUTO_BACKUP_KEY, AUTO_BACKUP_DEFAULT) !== 'off';
}

export function setAutoBackupEnabled(enabled) {
  write(AUTO_BACKUP_KEY, enabled ? 'on' : 'off');
}

/** 自动备份间隔（小时），0 表示只在页面关闭/隐藏前防抖写入，不定时落盘快照。 */
export function backupIntervalHours() {
  const value = Number(read(BACKUP_INTERVAL_KEY, BACKUP_INTERVAL_DEFAULT));
  if (!Number.isFinite(value)) return BACKUP_INTERVAL_DEFAULT;
  return Math.min(Math.max(Math.trunc(value), BACKUP_INTERVAL_MIN), BACKUP_INTERVAL_MAX);
}

export function setBackupIntervalHours(hours) {
  const next = Math.min(Math.max(Math.trunc(Number(hours) || BACKUP_INTERVAL_DEFAULT), BACKUP_INTERVAL_MIN), BACKUP_INTERVAL_MAX);
  write(BACKUP_INTERVAL_KEY, next);
  return next;
}

/** 最多保留多少份自动备份快照（Web 里体现为本地快照份数）。 */
export function backupKeepCount() {
  const value = Number(read(BACKUP_KEEP_KEY, BACKUP_KEEP_DEFAULT));
  if (!Number.isFinite(value)) return BACKUP_KEEP_DEFAULT;
  return Math.min(Math.max(Math.trunc(value), BACKUP_KEEP_MIN), BACKUP_KEEP_MAX);
}

export function setBackupKeepCount(count) {
  const next = Math.min(Math.max(Math.trunc(Number(count) || BACKUP_KEEP_DEFAULT), BACKUP_KEEP_MIN), BACKUP_KEEP_MAX);
  write(BACKUP_KEEP_KEY, next);
  return next;
}

/* ---------- 实验性功能（默认关闭） ---------- */

/** 干扰项是否每次从最像的前 9 个词里重新抽；默认开启，同一词不再固定。 */
export function varyDistractors() {
  return read(VARY_DISTRACTORS_KEY, 'on') !== 'off';
}

export function setVaryDistractors(enabled) {
  write(VARY_DISTRACTORS_KEY, enabled ? 'on' : 'off');
}

/** 汉译英答对后，是否在其余三个选项下面显示它们的中文释义。 */
export function revealOptionMeanings() {
  return read(REVEAL_MEANINGS_KEY, 'off') === 'on';
}

export function setRevealOptionMeanings(enabled) {
  write(REVEAL_MEANINGS_KEY, enabled ? 'on' : 'off');
}

/** 导入页是否显示「AI 智能整理」；默认关闭，开启后才会把粘贴内容发到在线接口。 */
export function smartParseEnabled() {
  return read(SMART_PARSE_KEY, 'off') === 'on';
}

export function setSmartParseEnabled(enabled) {
  write(SMART_PARSE_KEY, enabled ? 'on' : 'off');
}

/** 词详情里是否显示「AI 生成双语例句」；默认关闭，关闭时不联网。 */
export function exampleAiEnabled() {
  return read(EXAMPLE_AI_KEY, 'off') === 'on';
}

export function setExampleAiEnabled(enabled) {
  write(EXAMPLE_AI_KEY, enabled ? 'on' : 'off');
}

/* ---------- 答完题后自评（三档） ---------- */

/** 是否在答完题后显示「认识 / 模糊 / 忘了」自评；默认关闭。 */
export function selfRatingEnabled() {
  return read(SELF_RATING_KEY, 'off') === 'on';
}

export function setSelfRatingEnabled(enabled) {
  write(SELF_RATING_KEY, enabled ? 'on' : 'off');
}

/* ---------- 每日学习包配额 ---------- */

function quota(key, fallback) {
  return clampInt(read(key, fallback), QUOTA_MIN, QUOTA_MAX, fallback);
}

function setQuota(key, value, fallback) {
  const next = clampInt(value, QUOTA_MIN, QUOTA_MAX, fallback);
  write(key, next);
  return next;
}

export function newQuota() { return quota(QUOTA_NEW_KEY, QUOTA_DEFAULT.new); }
export function reviewQuota() { return quota(QUOTA_REVIEW_KEY, QUOTA_DEFAULT.review); }
export function mistakeQuota() { return quota(QUOTA_MISTAKE_KEY, QUOTA_DEFAULT.mistake); }

export function setNewQuota(value) { return setQuota(QUOTA_NEW_KEY, value, QUOTA_DEFAULT.new); }
export function setReviewQuota(value) { return setQuota(QUOTA_REVIEW_KEY, value, QUOTA_DEFAULT.review); }
export function setMistakeQuota(value) { return setQuota(QUOTA_MISTAKE_KEY, value, QUOTA_DEFAULT.mistake); }

export function dailyQuotas() {
  return { new: newQuota(), review: reviewQuota(), mistake: mistakeQuota() };
}

export function setDailyQuotas({ new: newCount, review, mistake }) {
  return {
    new: setNewQuota(newCount),
    review: setReviewQuota(review),
    mistake: setMistakeQuota(mistake),
  };
}

/* ---------- 考试倒计时 ---------- */

export function examName() {
  return String(read(EXAM_NAME_KEY, '') || '').trim();
}

export function examDate() {
  const value = Number(read(EXAM_DATE_KEY, 0));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 设置考试：days 为从今天起的天数；0 或负数表示清除。 */
export function setExam(name, dateMillis) {
  const date = Number(dateMillis);
  if (!Number.isFinite(date) || date <= 0) {
    write(EXAM_NAME_KEY, '');
    write(EXAM_DATE_KEY, 0);
    return { name: '', date: 0 };
  }
  const cleanName = String(name || '').trim().slice(0, 40);
  write(EXAM_NAME_KEY, cleanName);
  write(EXAM_DATE_KEY, Math.trunc(date));
  return { name: cleanName, date: Math.trunc(date) };
}

/** 距离考试还有几天（向上取整，过期则为 0）。 */
export function examDaysLeft(now = Date.now()) {
  const date = examDate();
  if (!date || date <= now) return 0;
  return Math.ceil((date - now) / 86400000);
}

/* ---------- 口音与语速 ---------- */

export function accent() {
  return String(read(ACCENT_KEY, 'US')).toUpperCase() === 'UK' ? 'UK' : 'US';
}

export function setAccent(value) {
  const next = String(value).toUpperCase() === 'UK' ? 'UK' : 'US';
  write(ACCENT_KEY, next);
  return next;
}

export function speechRate() {
  const value = Number(read(SPEECH_RATE_KEY, SPEECH_RATE_DEFAULT));
  return SPEECH_RATES.find((rate) => Math.abs(rate - value) < 0.01) || SPEECH_RATE_DEFAULT;
}

export function setSpeechRate(value) {
  const rate = SPEECH_RATES.find((item) => Math.abs(item - Number(value)) < 0.01) || SPEECH_RATE_DEFAULT;
  write(SPEECH_RATE_KEY, rate);
  return rate;
}

/* ---------- 每日复习提醒（网页只在打开时能发通知） ---------- */

export function reminderEnabled() {
  return read(REMINDER_ENABLED_KEY, 'off') === 'on';
}

export function setReminderEnabled(enabled) {
  write(REMINDER_ENABLED_KEY, enabled ? 'on' : 'off');
}

export function reminderHour() {
  return clampInt(read(REMINDER_HOUR_KEY, REMINDER_HOUR_DEFAULT), 0, 23, REMINDER_HOUR_DEFAULT);
}

export function setReminderHour(hour) {
  const next = clampInt(hour, 0, 23, REMINDER_HOUR_DEFAULT);
  write(REMINDER_HOUR_KEY, next);
  return next;
}