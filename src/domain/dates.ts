/**
 * 本地日期键工具（`YYYY-MM-DD`）。
 *
 * 与 Android 端 `SimpleDateFormat("yyyy-MM-dd")` + `Calendar`（默认时区）保持一致：
 * 所有「一天」都按浏览器/设备本地时区计算；内部以本地正午（12:00）为锚点，
 * 避免夏令时切换导致日期漂移。纯函数、不依赖第三方库，可在 Node 与浏览器共用。
 */

export const DATE_KEY_FORMAT = 'yyyy-MM-dd';
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  const s = String(Math.abs(n));
  return `${n < 0 ? '-' : ''}${s.padStart(4, '0')}`;
}

/** 把 Date / epoch ms 转成本地日期键 `YYYY-MM-DD`。 */
export function dateKey(now: number | Date): string {
  const date = now instanceof Date ? now : new Date(now);
  return `${pad4(date.getFullYear())}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 当前本地日期键。`now` 可为 Date 或毫秒时间戳（默认 `Date.now()`）。 */
export function todayKey(now: Date | number = Date.now()): string {
  return dateKey(now);
}

/**
 * 严格解析 `YYYY-MM-DD` 为本地正午的 Date；非法日期（格式错误、2 月 30 日等）返回 null。
 * 与 Kotlin `SimpleDateFormat(...).apply { isLenient = false }` 的严格校验对齐。
 */
export function parseDateKey(key: string): Date | null {
  if (typeof key !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // 先落到 2000 年再 setFullYear，规避 JS Date 对 0..99 年的 1900+ 偏移。
  const d = new Date(2000, month - 1, day, 12, 0, 0, 0);
  d.setFullYear(year, month - 1, day);
  d.setHours(12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

/** 校验日期键是否合法。 */
export function isValidDateKey(key: string): boolean {
  return parseDateKey(key) !== null;
}

/** 给 Date 加减天数（按本地日历日，保持正午锚点）。返回新 Date。 */
export function addDaysToDate(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d;
}

/**
 * 日期键加减天数（本地日历日）。非法日期键抛出 RangeError。
 * 合法输入总是返回新的合法日期键；如需安全版本请用 `tryAddDays`。
 */
export function addDays(key: string, days: number): string {
  const d = parseDateKey(key);
  if (!d) throw new RangeError(`addDays: invalid date key "${key}"`);
  return dateKey(addDaysToDate(d, days));
}

/** 日期键加减天数；非法输入返回 null。 */
export function tryAddDays(key: string, days: number): string | null {
  const d = parseDateKey(key);
  if (!d) return null;
  return dateKey(addDaysToDate(d, days));
}

/**
 * 返回最近 `days` 天的本地日期键，按「旧 → 新」排序，末尾恒为 `now` 当天。
 * 例如 `dateKeysForLastDays(3, t)` -> `['前天', '昨天', '今天']`；`days <= 0` -> `[]`。
 */
export function dateKeysForLastDays(days: number, now: Date | number = Date.now()): string[] {
  const count = Math.max(0, Math.floor(days));
  const out: string[] = [];
  if (count === 0) return out;
  const base = parseDateKey(todayKey(now));
  if (!base) return out;
  for (let i = count - 1; i >= 0; i--) {
    out.push(dateKey(addDaysToDate(base, -i)));
  }
  return out;
}

/** 两个日期键相差的日历天数（b - a）；非法输入返回 null。 */
export function daysBetweenKeys(a: string, b: string): number | null {
  const da = parseDateKey(a);
  const db = parseDateKey(b);
  if (!da || !db) return null;
  return Math.round((db.getTime() - da.getTime()) / MS_PER_DAY);
}

/** 两个 Date 是否落在同一本地日历日。 */
export function isSameLocalDay(a: Date, b: Date): boolean {
  return dateKey(a) === dateKey(b);
}
