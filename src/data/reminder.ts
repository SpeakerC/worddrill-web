/**
 * 浏览器通知提醒（页面打开期间），替代 Android WorkManager 定时通知。
 *
 * Android 的每日定时通知在 Web 无法在页面关闭后可靠复刻；这里在页面打开时定期检查：
 * 若开启提醒、已授权通知、当前时间已过提醒小时、今日尚未提醒且存在到期复习词，
 * 则弹出一条浏览器通知（每天最多一次）。
 *
 * 所有 API 在 SSR / 不支持 Notification 的环境安全返回 false，不抛异常。
 */

import { todayKey } from '../domain';
import type { AppState } from './types';
import { getAppState } from './store';

export const REMINDER_LAST_STORAGE_KEY = 'worddrill-web-reminder-last';
export const REMINDER_NOTIFICATION_TAG = 'worddrill-review';
export const REMINDER_TITLE = '复习提醒';
const CHECK_INTERVAL_MS = 60_000;

let timer: ReturnType<typeof setInterval> | null = null;

function getLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** 浏览器是否提供 Notification API。 */
export function notificationSupported(): boolean {
  try {
    return typeof Notification !== 'undefined';
  } catch {
    return false;
  }
}

/** 当前通知权限状态（不支持时返回 'unsupported'）。 */
export function reminderPermissionState(): NotificationPermission | 'unsupported' {
  try {
    if (!notificationSupported()) return 'unsupported';
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/**
 * 确保通知权限已授予：已授予 → true；已拒绝/不支持 → false；
 * 尚未决定 → 请求权限并返回是否授予。需在用户手势内调用（浏览器要求）。
 */
export async function ensureReminderPermission(): Promise<boolean> {
  try {
    if (!notificationSupported()) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    if (typeof Notification.requestPermission !== 'function') return false;
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch {
    return false;
  }
}

/** 计算到期复习词数（review.due_at <= now 且词未屏蔽；口径同 `studySummary.dueReview`，不筛 known）。 */
export function dueReviewCountForReminder(state: Pick<AppState, 'review' | 'words'>, now: number = Date.now()): number {
  const wordById = new Map<number, { blocked: boolean }>();
  for (const w of state.words) if (!wordById.has(w.id)) wordById.set(w.id, w);
  let due = 0;
  for (const r of state.review) {
    if (r.dueAt > now) continue;
    const w = wordById.get(r.wordId);
    if (!w || w.blocked) continue;
    due += 1;
  }
  return due;
}

/** 今日是否已提醒过（每天最多一次）。 */
export function alreadyNotifiedToday(now: number = Date.now()): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    return storage.getItem(REMINDER_LAST_STORAGE_KEY) === todayKey(now);
  } catch {
    return false;
  }
}

function markNotifiedToday(now: number): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(REMINDER_LAST_STORAGE_KEY, todayKey(now));
  } catch {
    /* ignore */
  }
}

/**
 * 若满足条件则弹出一条浏览器通知（页面打开期间、每天最多一次）。
 * 条件：settings.reminderEnabled、通知已授权、当前本地小时 >= reminderHour、
 * 今日未提醒、到期复习词数 > 0。
 * @returns 是否实际弹出了通知。
 */
export function maybeNotifyReminder(state: AppState, now: number = Date.now()): boolean {
  try {
    if (!state || !state.settings || !state.settings.reminderEnabled) return false;
    if (!notificationSupported()) return false;
    if (Notification.permission !== 'granted') return false;
    const hour = new Date(now).getHours();
    const reminderHour = Math.max(0, Math.min(23, Math.trunc(state.settings.reminderHour ?? 0)));
    if (hour < reminderHour) return false;
    if (alreadyNotifiedToday(now)) return false;

    const due = dueReviewCountForReminder(state, now);
    if (due <= 0) return false;

    const notification = new Notification(REMINDER_TITLE, {
      body: `今天有 ${due} 个单词到期`,
      tag: REMINDER_NOTIFICATION_TAG,
      icon: new URL('icons/icon-192.png', document.baseURI).href,
      badge: new URL('icons/icon-192.png', document.baseURI).href,
    });
    try {
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          /* ignore */
        }
        try {
          notification.close();
        } catch {
          /* ignore */
        }
      };
    } catch {
      /* ignore */
    }
    markNotifiedToday(now);
    return true;
  } catch {
    return false;
  }
}

export type ReminderStateGetter = () => AppState;

/**
 * 启动页面内提醒检查（立即检查一次 + 每 60 秒一次）。重复调用会替换旧定时器。
 * 默认读取 `getAppState()`；root 在应用就绪后调用，MinePage 在开启/修改提醒时间后可再次调用。
 * @returns 停止检查的函数（SSR 返回 no-op）。
 */
export function scheduleReminderCheck(getState: ReminderStateGetter = getAppState): () => void {
  unscheduleReminderCheck();
  const run = () => {
    try {
      maybeNotifyReminder(getState());
    } catch {
      /* ignore */
    }
  };
  run();
  try {
    if (typeof setInterval !== 'function') return () => {};
    timer = setInterval(run, CHECK_INTERVAL_MS);
    // Node 测试环境：避免定时器阻止进程退出
    const maybeUnref = timer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === 'function') maybeUnref.unref();
    return () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
  } catch {
    return () => {};
  }
}

/** 停止提醒检查定时器。 */
export function unscheduleReminderCheck(): void {
  if (timer !== null) {
    try {
      clearInterval(timer);
    } catch {
      /* ignore */
    }
    timer = null;
  }
}

/** 测试辅助：停止定时器并清除「今日已提醒」记录。 */
export function __resetReminderForTests(): void {
  unscheduleReminderCheck();
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.removeItem(REMINDER_LAST_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}
