/** 界面设置：每日目标、朗读开关。和词库数据分开存在 localStorage。 */

const GOAL_KEY = 'worddrill.goal';
const TTS_KEY = 'worddrill.tts';
const AUTO_BACKUP_KEY = 'worddrill.autobackup';
const BACKUP_INTERVAL_KEY = 'worddrill.backupInterval';
const BACKUP_KEEP_KEY = 'worddrill.backupKeep';
const VARY_DISTRACTORS_KEY = 'worddrill.varyDistractors';
const REVEAL_MEANINGS_KEY = 'worddrill.revealMeanings';
const SMART_PARSE_KEY = 'worddrill.smartParse';
const QUICK_COUNT_KEY = 'worddrill.quickCount';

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

/** 最多保留多少份自动备份快照（Web 里体现为 localStorage 备份快照份数）。 */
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
