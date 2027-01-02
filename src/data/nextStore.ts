/**
 * WordDrill Next · 数据存储与状态（对齐 Android `NextRepository.kt` v2.2.6）。
 *
 * - 使用 `worddrill_web` IDB v2 的 3 张独立 store：`next_progress` / `next_favorites` / `next_attempts`；
 * - 完整支持：记录答题/批量答题、撤销、手动设等级、移除/恢复/清空错题、收藏切换；
 * - 与 Android 云同步/备份格式 `nextData: { progress, favorites, attempts }` 完全互通。
 */

import { useSyncExternalStore } from 'react';
import {
  emptyNextProgress,
  NextDays,
  NextScheduler,
  type NextAttempt,
  type NextDataPayload,
  type NextDayCount,
  type NextFavoriteRow,
  type NextFlashMastery,
  type NextProgress,
} from '../domain';
import { storage } from './idb';

export interface NextStoreSnapshot {
  version: number;
  loaded: boolean;
  progress: ReadonlyMap<string, NextProgress>;
  favorites: ReadonlyMap<string, number>;
  attempts: readonly NextAttempt[];
}

const progressMap = new Map<string, NextProgress>();
const favoritesMap = new Map<string, number>();
const attemptsMap = new Map<string, NextAttempt>();
let loaded = false;
let loadPromise: Promise<NextStoreSnapshot> | null = null;
let version = 0;

let cachedSnapshot: NextStoreSnapshot = {
  version: 0,
  loaded: false,
  progress: progressMap,
  favorites: favoritesMap,
  attempts: [],
};

const listeners = new Set<() => void>();

function emit(): void {
  version++;
  cachedSnapshot = {
    version,
    loaded,
    progress: new Map(progressMap),
    favorites: new Map(favoritesMap),
    attempts: Array.from(attemptsMap.values()),
  };
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeNextStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getNextStoreSnapshot(): NextStoreSnapshot {
  return cachedSnapshot;
}

export function useNextStore(): NextStoreSnapshot {
  return useSyncExternalStore(
    subscribeNextStore,
    () => cachedSnapshot,
    () => cachedSnapshot,
  );
}

export async function ensureNextStoreLoaded(): Promise<NextStoreSnapshot> {
  if (loaded) return cachedSnapshot;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    await storage.open();
    const [progRows, favRows, attRows] = await Promise.all([
      storage.loadStoreRows<NextProgress>('next_progress'),
      storage.loadStoreRows<NextFavoriteRow>('next_favorites'),
      storage.loadStoreRows<NextAttempt>('next_attempts'),
    ]);
    progressMap.clear();
    for (const r of progRows) {
      if (r && typeof r.senseId === 'string' && r.senseId.length > 0) {
        progressMap.set(r.senseId, { ...r });
      }
    }
    favoritesMap.clear();
    for (const f of favRows) {
      if (f && typeof f.wordId === 'string' && f.wordId.length > 0) {
        favoritesMap.set(f.wordId, Number(f.createdAt ?? 0));
      }
    }
    attemptsMap.clear();
    for (const a of attRows) {
      if (a && typeof a.id === 'string' && a.id.length > 0) {
        attemptsMap.set(a.id, { ...a });
      }
    }
    loaded = true;
    emit();
    return cachedSnapshot;
  })();
  return loadPromise;
}

export function computeNextDayCounts(
  today: string = NextDays.todayIso(),
  count: number = 7,
): NextDayCount[] {
  const days = NextDays.recentDays(today, count);
  if (days.length === 0) return [];
  const first = days[0]!;
  const stats = new Map<string, NextDayCount>();
  for (const a of attemptsMap.values()) {
    if (a.day < first || a.day > today) continue;
    const prev = stats.get(a.day) ?? { day: a.day, total: 0, objective: 0, correct: 0 };
    prev.total += 1;
    if (a.kind !== 'FLASH') {
      prev.objective += 1;
      if (a.correct) prev.correct += 1;
    }
    stats.set(a.day, prev);
  }
  return days.map((day) => stats.get(day) ?? { day, total: 0, objective: 0, correct: 0 });
}

export async function recordNextAttempt(
  attempt: NextAttempt,
  flashMastery: NextFlashMastery,
  keepMistakesPermanently = false,
): Promise<{ previous: NextProgress | null; updated: NextProgress }> {
  await ensureNextStoreLoaded();
  const prev = progressMap.get(attempt.senseId) ?? null;
  const updated = NextScheduler.after(
    prev ?? emptyNextProgress(attempt.senseId),
    attempt,
    flashMastery,
    keepMistakesPermanently,
  );
  progressMap.set(attempt.senseId, updated);
  attemptsMap.set(attempt.id, { ...attempt });
  emit();
  await storage.writeOps({
    nextProgress: { puts: [updated] },
    nextAttempts: { puts: [{ ...attempt }] },
  });
  return { previous: prev ? { ...prev } : null, updated };
}

export async function undoNextAttempt(
  attemptId: string,
  senseId: string,
  previousProgress: NextProgress | null,
): Promise<void> {
  await ensureNextStoreLoaded();
  attemptsMap.delete(attemptId);
  if (previousProgress === null) {
    progressMap.delete(senseId);
    emit();
    await storage.writeOps({
      nextAttempts: { deletes: [attemptId] },
      nextProgress: { deletes: [senseId] },
    });
  } else {
    const row = { ...previousProgress };
    progressMap.set(senseId, row);
    emit();
    await storage.writeOps({
      nextAttempts: { deletes: [attemptId] },
      nextProgress: { puts: [row] },
    });
  }
}

export async function setNextManualLevel(
  senseId: string,
  level: number,
  today: string = NextDays.todayIso(),
): Promise<NextProgress> {
  await ensureNextStoreLoaded();
  const updated = NextScheduler.setLevel(
    progressMap.get(senseId) ?? emptyNextProgress(senseId),
    level,
    today,
  );
  progressMap.set(senseId, updated);
  emit();
  await storage.writeOps({ nextProgress: { puts: [updated] } });
  return updated;
}

export async function removeNextMistake(senseId: string): Promise<NextProgress | null> {
  await ensureNextStoreLoaded();
  const prev = progressMap.get(senseId);
  if (!prev || !prev.mistakeActive) return null;
  const updated: NextProgress = {
    ...prev,
    mistakeActive: false,
    streak: 0,
    updatedAt: Date.now(),
  };
  progressMap.set(senseId, updated);
  emit();
  await storage.writeOps({ nextProgress: { puts: [updated] } });
  return { ...prev };
}

export async function restoreNextMistake(previous: NextProgress): Promise<void> {
  await ensureNextStoreLoaded();
  const row = { ...previous };
  progressMap.set(row.senseId, row);
  emit();
  await storage.writeOps({ nextProgress: { puts: [row] } });
}

export async function clearNextMistakes(senseIds: Iterable<string>): Promise<NextProgress[]> {
  await ensureNextStoreLoaded();
  const now = Date.now();
  const previousRows: NextProgress[] = [];
  const puts: NextProgress[] = [];
  for (const sid of senseIds) {
    const prev = progressMap.get(sid);
    if (!prev || !prev.mistakeActive) continue;
    previousRows.push({ ...prev });
    const updated: NextProgress = { ...prev, mistakeActive: false, streak: 0, updatedAt: now };
    progressMap.set(sid, updated);
    puts.push(updated);
  }
  if (puts.length > 0) {
    emit();
    await storage.writeOps({ nextProgress: { puts } });
  }
  return previousRows;
}

export async function restoreNextMistakes(rows: readonly NextProgress[]): Promise<void> {
  if (rows.length === 0) return;
  await ensureNextStoreLoaded();
  const puts = rows.map((r) => {
    const copy = { ...r };
    progressMap.set(copy.senseId, copy);
    return copy;
  });
  emit();
  await storage.writeOps({ nextProgress: { puts } });
}

export async function toggleNextFavorite(wordId: string): Promise<boolean> {
  await ensureNextStoreLoaded();
  if (favoritesMap.has(wordId)) {
    favoritesMap.delete(wordId);
    emit();
    await storage.writeOps({ nextFavorites: { deletes: [wordId] } });
    return false;
  }
  const createdAt = Date.now();
  favoritesMap.set(wordId, createdAt);
  emit();
  await storage.writeOps({ nextFavorites: { puts: [{ wordId, createdAt }] } });
  return true;
}

export function exportNextDataPayload(): NextDataPayload {
  const progress = Array.from(progressMap.values())
    .sort((a, b) => a.senseId.localeCompare(b.senseId))
    .map((p) => ({ ...p }));
  const favorites = Array.from(favoritesMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([wordId, createdAt]) => ({ wordId, createdAt }));
  const attempts = Array.from(attemptsMap.values())
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => ({ ...a }));
  return { progress, favorites, attempts };
}

export function hasNextUserData(): boolean {
  return progressMap.size > 0 || favoritesMap.size > 0 || attemptsMap.size > 0;
}

/** 合并两份 `nextData`（与 Android `NextRepository.mergeNextDataJson` 语义一致）。 */
export function mergeNextDataPayloads(localRaw: unknown, remoteRaw: unknown): NextDataPayload | undefined {
  if (!localRaw && !remoteRaw) return undefined;
  const asObj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const local = asObj(localRaw);
  const remote = asObj(remoteRaw);
  // 若任一端携带非标准数组格式的 nextData（例如旧版/测试透传对象），保留云端优先以避免数据丢失。
  const isStandard = (obj: Record<string, unknown>) =>
    Object.keys(obj).length === 0 ||
    obj.progress === undefined ||
    Array.isArray(obj.progress);
  if (!isStandard(local) || !isStandard(remote)) {
    return (remoteRaw ?? localRaw) as NextDataPayload;
  }

  const progMap = new Map<string, NextProgress>();
  for (const row of [...arr(local.progress), ...arr(remote.progress)]) {
    const sid = typeof row.senseId === 'string' ? row.senseId : '';
    if (!sid) continue;
    const updatedAt = typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? Math.trunc(row.updatedAt) : 0;
    const prev = progMap.get(sid);
    if (!prev || updatedAt > prev.updatedAt) {
      progMap.set(sid, {
        senseId: sid,
        level: typeof row.level === 'number' ? Math.trunc(row.level) : 0,
        dueDay: typeof row.dueDay === 'string' ? row.dueDay : null,
        scheduledDay: typeof row.scheduledDay === 'string' ? row.scheduledDay : null,
        mistakeActive: row.mistakeActive === true,
        streak: typeof row.streak === 'number' ? Math.trunc(row.streak) : 0,
        lastKind: typeof row.lastKind === 'string' ? row.lastKind : null,
        updatedAt,
      });
    }
  }

  const favMap = new Map<string, number>();
  for (const row of [...arr(local.favorites), ...arr(remote.favorites)]) {
    const wid = typeof row.wordId === 'string' ? row.wordId : '';
    if (!wid) continue;
    const createdAt = typeof row.createdAt === 'number' && Number.isFinite(row.createdAt) ? Math.trunc(row.createdAt) : 0;
    const prev = favMap.get(wid);
    if (prev === undefined || createdAt < prev) favMap.set(wid, createdAt);
  }

  const attMap = new Map<string, NextAttempt>();
  for (const row of [...arr(local.attempts), ...arr(remote.attempts)]) {
    const id = typeof row.id === 'string' ? row.id : '';
    if (!id || attMap.has(id)) continue;
    attMap.set(id, {
      id,
      sessionId: typeof row.sessionId === 'string' ? row.sessionId : '',
      mode: (typeof row.mode === 'string' ? row.mode : 'TODAY') as NextAttempt['mode'],
      senseId: typeof row.senseId === 'string' ? row.senseId : '',
      kind: (typeof row.kind === 'string' ? row.kind : 'FLASH') as NextAttempt['kind'],
      correct: row.correct === true,
      day: typeof row.day === 'string' ? row.day : '',
      timeMs: typeof row.timeMs === 'number' ? Math.trunc(row.timeMs) : 0,
      choice: typeof row.choice === 'string' ? row.choice : null,
      elapsedMs: typeof row.elapsedMs === 'number' && row.elapsedMs > 0 ? Math.trunc(row.elapsedMs) : 0,
    });
  }

  return {
    progress: Array.from(progMap.values()).sort((a, b) => a.senseId.localeCompare(b.senseId)),
    favorites: Array.from(favMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([wordId, createdAt]) => ({ wordId, createdAt })),
    attempts: Array.from(attMap.values()).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export async function replaceNextData(raw: unknown): Promise<void> {
  await storage.open();
  await Promise.all([
    storage.clearStore('next_progress'),
    storage.clearStore('next_favorites'),
    storage.clearStore('next_attempts'),
  ]);
  progressMap.clear();
  favoritesMap.clear();
  attemptsMap.clear();

  const merged = mergeNextDataPayloads(null, raw);
  if (merged) {
    for (const p of merged.progress) progressMap.set(p.senseId, p);
    for (const f of merged.favorites) favoritesMap.set(f.wordId, f.createdAt);
    for (const a of merged.attempts) attemptsMap.set(a.id, a);
    await storage.writeOps({
      nextProgress: merged.progress.length > 0 ? { puts: merged.progress } : undefined,
      nextFavorites: merged.favorites.length > 0 ? { puts: merged.favorites } : undefined,
      nextAttempts: merged.attempts.length > 0 ? { puts: merged.attempts } : undefined,
    });
  }
  loaded = true;
  loadPromise = null;
  emit();
}

export function __resetNextStoreForTests(): void {
  progressMap.clear();
  favoritesMap.clear();
  attemptsMap.clear();
  loaded = false;
  loadPromise = null;
  emit();
}
