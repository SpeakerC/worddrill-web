/**
 * 词组 / 固定搭配进度存储（对齐 Android `PhraseProgressRepository.kt`）。
 *
 * 与标准单词表解耦，存放在 `worddrill_web` IDB v2 的 `phrase_progress` store；
 * 并提供同步/备份用的导出与合并接口（与 `cloudSnapshot.ts` / Android 格式一致）。
 */

import { useSyncExternalStore } from 'react';
import type { PhraseProgressRow } from '../domain';
import { storage } from './idb';

export interface PhraseUndoSnapshot {
  phraseKey: string;
  previous: PhraseProgressRow | null;
}

const progressMap = new Map<string, PhraseProgressRow>();
let loaded = false;
let loadPromise: Promise<ReadonlyMap<string, PhraseProgressRow>> | null = null;
let version = 0;
let cachedSnapshot: { version: number; map: ReadonlyMap<string, PhraseProgressRow> } = {
  version: 0,
  map: progressMap,
};
const listeners = new Set<() => void>();

function emit(): void {
  version++;
  cachedSnapshot = { version, map: new Map(progressMap) };
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export async function ensurePhraseProgressLoaded(): Promise<ReadonlyMap<string, PhraseProgressRow>> {
  if (loaded) return cachedSnapshot.map;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    await storage.open();
    const rows = await storage.loadStoreRows<PhraseProgressRow>('phrase_progress');
    progressMap.clear();
    for (const row of rows) {
      if (row && typeof row.phraseKey === 'string' && row.phraseKey.length > 0) {
        progressMap.set(row.phraseKey, { ...row });
      }
    }
    loaded = true;
    emit();
    return cachedSnapshot.map;
  })();
  return loadPromise;
}

export function getPhraseProgressMap(): ReadonlyMap<string, PhraseProgressRow> {
  return cachedSnapshot.map;
}

export function subscribePhraseProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePhraseProgress(): ReadonlyMap<string, PhraseProgressRow> {
  return useSyncExternalStore(
    subscribePhraseProgress,
    () => cachedSnapshot,
    () => cachedSnapshot,
  ).map;
}

export async function recordPhraseAnswer(
  phraseKey: string,
  kind: string,
  category: string,
  correct: boolean,
  now: number = Date.now(),
): Promise<PhraseUndoSnapshot> {
  await ensurePhraseProgressLoaded();
  const prev = progressMap.get(phraseKey) ?? null;
  const point = correct ? 1 : 0;
  const base: PhraseProgressRow = prev ?? {
    phraseKey,
    kind,
    category,
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
    starred: false,
    lastAt: 0,
  };
  const updated: PhraseProgressRow = {
    ...base,
    kind,
    category,
    correctCount: base.correctCount + point,
    wrongCount: base.wrongCount + (1 - point),
    streak: correct ? base.streak + 1 : 0,
    lastAt: now,
  };
  progressMap.set(phraseKey, updated);
  emit();
  await storage.writeOps({ phraseProgress: { puts: [updated] } });
  return { phraseKey, previous: prev ? { ...prev } : null };
}

export async function restorePhraseSnapshot(snapshot: PhraseUndoSnapshot): Promise<void> {
  await ensurePhraseProgressLoaded();
  if (snapshot.previous === null) {
    progressMap.delete(snapshot.phraseKey);
    emit();
    await storage.writeOps({ phraseProgress: { deletes: [snapshot.phraseKey] } });
  } else {
    const row = { ...snapshot.previous };
    progressMap.set(snapshot.phraseKey, row);
    emit();
    await storage.writeOps({ phraseProgress: { puts: [row] } });
  }
}

export async function setPhraseStarred(
  phraseKey: string,
  kind: string,
  category: string,
  starred: boolean,
): Promise<void> {
  await ensurePhraseProgressLoaded();
  const prev = progressMap.get(phraseKey);
  const updated: PhraseProgressRow = {
    ...(prev ?? {
      phraseKey,
      kind,
      category,
      correctCount: 0,
      wrongCount: 0,
      streak: 0,
      starred: false,
      lastAt: 0,
    }),
    kind,
    category,
    starred,
  };
  progressMap.set(phraseKey, updated);
  emit();
  await storage.writeOps({ phraseProgress: { puts: [updated] } });
}

export function exportPhraseProgressArray(): PhraseProgressRow[] {
  return Array.from(progressMap.values()).map((r) => ({ ...r }));
}

export async function replacePhraseProgress(raw: unknown): Promise<void> {
  await storage.open();
  await storage.clearStore('phrase_progress');
  progressMap.clear();
  const puts: PhraseProgressRow[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const key = typeof o.phraseKey === 'string' ? o.phraseKey.trim() : '';
      if (!key) continue;
      const row: PhraseProgressRow = {
        phraseKey: key,
        kind: typeof o.kind === 'string' ? o.kind : 'collocation',
        category: typeof o.category === 'string' ? o.category : '',
        correctCount: typeof o.correctCount === 'number' && Number.isFinite(o.correctCount) ? Math.trunc(o.correctCount) : 0,
        wrongCount: typeof o.wrongCount === 'number' && Number.isFinite(o.wrongCount) ? Math.trunc(o.wrongCount) : 0,
        streak: typeof o.streak === 'number' && Number.isFinite(o.streak) ? Math.trunc(o.streak) : 0,
        starred: o.starred === true,
        lastAt: typeof o.lastAt === 'number' && Number.isFinite(o.lastAt) ? Math.trunc(o.lastAt) : 0,
      };
      progressMap.set(key, row);
      puts.push(row);
    }
  }
  loaded = true;
  loadPromise = null;
  emit();
  if (puts.length > 0) {
    await storage.writeOps({ phraseProgress: { puts } });
  }
}

export function __resetPhraseStoreForTests(): void {
  progressMap.clear();
  loaded = false;
  loadPromise = null;
  emit();
}
