/**
 * 连续打卡天数计算（对应 Android `StreakCalc`）。
 *
 * 规则：从今天开始往前数连续学习日；若今天尚未学习，则给「今天」一天宽限，
 * 从昨天开始往前数（这样昨晚打卡、今天还没学不会立刻断签）。
 * 上限 3650 天（避免异常数据导致死循环）。
 */

import { DATE_KEY_FORMAT, addDaysToDate, dateKey, parseDateKey } from './dates';

export const MAX_STREAK = 3650;

export const StreakCalc = {
  DATE_FORMAT: DATE_KEY_FORMAT,
  MAX_STREAK,

  /**
   * @param today       本地日期键 `YYYY-MM-DD`；非法格式返回 0。
   * @param studiedDates 有学习记录的本地日期键集合。
   */
  current(today: string, studiedDates: ReadonlySet<string>): number {
    let cursor = parseDateKey(today);
    if (!cursor) return 0;

    // 今天没学则从昨天起算（宽限一天）。
    if (!studiedDates.has(dateKey(cursor))) {
      cursor = addDaysToDate(cursor, -1);
    }

    let streak = 0;
    while (streak < MAX_STREAK) {
      const key = dateKey(cursor);
      if (!studiedDates.has(key)) break;
      streak += 1;
      cursor = addDaysToDate(cursor, -1);
    }
    return streak;
  },
};

export default StreakCalc;
