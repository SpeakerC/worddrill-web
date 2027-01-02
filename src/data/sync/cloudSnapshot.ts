/**
 * 云同步快照构造与冲突合并（v3；对齐 `WEB_INTEGRATION.md` §4/§6/§7.2 与 Android `BackupRepository`）。
 *
 * - Web 端只修改自己支持的字段；Android 新增字段（`phraseProgress`、`nextData`、Next 偏好等）
 *   通过 `extras` 原样透传，避免 Web 推送时把 Android 数据覆盖清空。
 * - 合并规则与 Android/协议逐条一致：books/单词按名与 lower(w) 合并；review lastAt 新者胜；
 *   mistakes wrong/lastAt 取大、streak/mode 取 lastAt 新者；phraseProgress 同样；daily/practice 取大；
 *   starred/blocked/known/achievements 并集；known 清理 review/mistakes；notes 本地非空优先；
 *   settings 按顶层 settingsUpdatedAt 新者覆盖、未提供字段保留。
 */

import {
  SYNCABLE_SETTING_KEYS,
  type SettingsSnapshot,
} from '../../domain';
import {
  exportBackupPayload,
  type BackupAchievement,
  type BackupBook,
  type BackupDaily,
  type BackupMistake,
  type BackupNote,
  type BackupPractice,
  type BackupReview,
} from '../backup';
import { mergeNextDataPayloads } from '../nextStore';
import type { DataTables } from '../types';

export interface CloudSnapshot {
  format: 'worddrill-backup';
  version: 3;
  exportedAt: number;
  settingsUpdatedAt?: number;
  settings?: Record<string, unknown>;
  books: BackupBook[];
  mistakes: BackupMistake[];
  starred: string[];
  known: string[];
  blocked: string[];
  daily: BackupDaily[];
  phraseProgress?: unknown[];
  review: BackupReview[];
  practice: BackupPractice[];
  notes?: BackupNote[];
  achievements?: BackupAchievement[];
  nextData?: unknown;
  [key: string]: unknown;
}

export interface CloudExtras {
  snapshot: Record<string, unknown>;
  settings: Record<string, unknown>;
}

/** Web 端实际读写的快照字段；其余字段（phraseProgress/nextData/...）原样透传。 */
const WEB_SNAPSHOT_KEYS = new Set([
  'format',
  'version',
  'exportedAt',
  'settingsUpdatedAt',
  'settings',
  'books',
  'mistakes',
  'starred',
  'known',
  'blocked',
  'daily',
  'review',
  'practice',
  'notes',
  'achievements',
]);

const SYNCABLE_KEY_SET = new Set<string>(SYNCABLE_SETTING_KEYS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function arr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

function int(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function wordKey(value: unknown): string {
  return str(value).trim().toLowerCase();
}

/** 仅提取可同步设置（设备本地项不进入云快照）。 */
export function pickSyncableSettings(
  settings: SettingsSnapshot | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!settings) return out;
  for (const key of SYNCABLE_SETTING_KEYS) {
    const value = settings[key];
    if (value !== undefined) out[key] = Array.isArray(value) ? [...value] : value;
  }
  return out;
}

/** 从快照中提取 Web 未实现的顶层字段与设置字段（用于原样透传）。 */
export function extractExtras(snapshot: unknown): CloudExtras {
  const src = asRecord(snapshot);
  const snapshotExtras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(src)) {
    if (WEB_SNAPSHOT_KEYS.has(key)) continue;
    if (value === undefined) continue;
    snapshotExtras[key] = value;
  }
  const settings = asRecord(src.settings);
  const settingsExtras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (SYNCABLE_KEY_SET.has(key)) continue;
    if (value === undefined) continue;
    settingsExtras[key] = value;
  }
  return { snapshot: snapshotExtras, settings: settingsExtras };
}

/**
 * 由本地 Web 数据构造云快照。
 * @param extras 最近一次从云端合并得到的透传字段；会在本次推送时原样带回。
 */
export function buildCloudSnapshot(
  tables: DataTables,
  settings: SettingsSnapshot,
  now: number,
  extras?: CloudExtras,
): CloudSnapshot {
  const base = exportBackupPayload(tables, now, settings);
  const snapshot: CloudSnapshot = {
    ...(extras?.snapshot ?? {}),
    format: 'worddrill-backup',
    version: 3,
    exportedAt: now,
    settingsUpdatedAt: settings.settingsUpdatedAt || 0,
    settings: { ...(extras?.settings ?? {}), ...pickSyncableSettings(settings) },
    books: base.books,
    mistakes: base.mistakes,
    starred: base.starred,
    known: base.known,
    blocked: base.blocked,
    daily: base.daily,
    review: base.review,
    practice: base.practice,
    notes: base.notes,
    achievements: base.achievements,
  };
  // practiceEvents 仅 Web 本地使用，不随云同步传输。
  delete snapshot.practiceEvents;
  return snapshot;
}

function unionWords(a: unknown, b: unknown): string[] {
  const map = new Map<string, string>();
  for (const raw of [...arr<unknown>(a), ...arr<unknown>(b)]) {
    const text = str(raw).trim();
    const key = text.toLowerCase();
    if (key && !map.has(key)) map.set(key, text);
  }
  return [...map.values()];
}

function mergeBooks(localRaw: unknown, remoteRaw: unknown): BackupBook[] {
  const local = arr<Record<string, unknown>>(localRaw);
  const remote = arr<Record<string, unknown>>(remoteRaw);
  const books = new Map<string, BackupBook>();
  for (const b of local) {
    const name = str(b.name).trim();
    books.set(name, { ...(b as unknown as BackupBook), name, words: [...arr<Record<string, unknown>>(b.words)] as unknown as BackupBook['words'] });
  }
  for (const rb of remote) {
    const rawName = str(rb.name).trim();
    const name = rawName || '导入词库';
    const remoteWords = arr<Record<string, unknown>>(rb.words);
    const existing = books.get(name);
    if (!existing) {
      books.set(name, {
        ...(rb as unknown as BackupBook),
        name,
        words: remoteWords.map((w) => ({ ...w })) as unknown as BackupBook['words'],
      });
      continue;
    }
    const wordMap = new Map<string, Record<string, unknown>>();
    for (const w of existing.words as unknown as Record<string, unknown>[]) {
      const key = wordKey(w.w);
      if (key && !wordMap.has(key)) wordMap.set(key, w);
    }
    for (const rw of remoteWords) {
      const key = wordKey(rw.w);
      if (!key) continue;
      const prev = wordMap.get(key);
      if (!prev) {
        const copy = { ...rw };
        existing.words.push(copy as unknown as BackupBook['words'][number]);
        wordMap.set(key, copy);
      } else {
        prev.star = bool(prev.star) || bool(rw.star);
        prev.block = bool(prev.block) || bool(rw.block);
        prev.known = bool(prev.known) || bool(rw.known);
        if (!str(prev.note) && str(rw.note)) prev.note = str(rw.note);
      }
    }
  }
  return [...books.values()];
}

function mergePhraseProgress(localRaw: unknown, remoteRaw: unknown): unknown[] | undefined {
  if (localRaw === undefined && remoteRaw === undefined) return undefined;
  const map = new Map<string, Record<string, unknown>>();
  for (const raw of arr<Record<string, unknown>>(localRaw)) {
    const key = str(raw.phraseKey);
    if (key) map.set(key, { ...raw });
  }
  for (const raw of arr<Record<string, unknown>>(remoteRaw)) {
    const key = str(raw.phraseKey);
    if (!key) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...raw });
      continue;
    }
    const takeRemote = int(raw.lastAt) >= int(prev.lastAt);
    map.set(key, {
      ...prev,
      correctCount: Math.max(int(prev.correctCount), int(raw.correctCount)),
      wrongCount: Math.max(int(prev.wrongCount), int(raw.wrongCount)),
      streak: takeRemote ? int(raw.streak) : int(prev.streak),
      starred: bool(prev.starred) || bool(raw.starred),
      lastAt: Math.max(int(prev.lastAt), int(raw.lastAt)),
    });
  }
  return [...map.values()];
}

/**
 * 合并本地快照与云端快照，返回新的完整快照（不修改入参）。
 * 合并结果可直接用于整包替换本地，并在冲突重试时推送回云端。
 */
export function mergeCloudSnapshots(
  localRaw: unknown,
  remoteRaw: unknown,
  now: number = Date.now(),
): CloudSnapshot {
  const local = asRecord(localRaw);
  const remote = asRecord(remoteRaw);
  const localExtras = extractExtras(local);
  const remoteExtras = extractExtras(remote);

  const books = mergeBooks(local.books, remote.books);
  const starred = unionWords(local.starred, remote.starred);
  const blocked = unionWords(local.blocked, remote.blocked);
  const known = unionWords(local.known, remote.known);
  const knownSet = new Set(known.map((w) => w.toLowerCase()));

  // review：lastAt 较新者胜出；known 词剔除。
  const reviewMap = new Map<string, BackupReview>();
  for (const raw of [...arr<Record<string, unknown>>(local.review), ...arr<Record<string, unknown>>(remote.review)]) {
    const key = wordKey(raw.w);
    if (!key || knownSet.has(key)) continue;
    const entry: BackupReview = {
      w: str(raw.w).trim(),
      level: int(raw.level),
      dueAt: int(raw.dueAt),
      lastAt: int(raw.lastAt),
      lapses: int(raw.lapses),
      ease: num(raw.ease, 2.5),
    };
    const prev = reviewMap.get(key);
    if (!prev || entry.lastAt > prev.lastAt) reviewMap.set(key, entry);
  }

  // mistakes：wrong/lastAt 取大；streak/mode 取 lastAt 较新者；known 词剔除。
  const mistakeMap = new Map<string, BackupMistake>();
  const mergeMistake = (raw: Record<string, unknown>): void => {
    const key = wordKey(raw.w);
    if (!key || knownSet.has(key)) return;
    const prev = mistakeMap.get(key);
    if (!prev) {
      mistakeMap.set(key, {
        w: str(raw.w).trim(),
        wrong: int(raw.wrong),
        mode: str(raw.mode) || 'EN_ZH',
        lastAt: int(raw.lastAt),
        streak: int(raw.streak),
      });
      return;
    }
    const takeRemote = int(raw.lastAt) > prev.lastAt;
    mistakeMap.set(key, {
      w: prev.w,
      wrong: Math.max(prev.wrong, int(raw.wrong)),
      lastAt: Math.max(prev.lastAt, int(raw.lastAt)),
      streak: takeRemote ? int(raw.streak) : (prev.streak ?? 0),
      mode: takeRemote ? str(raw.mode) || prev.mode : prev.mode,
    });
  };
  for (const raw of arr<Record<string, unknown>>(local.mistakes)) mergeMistake(raw);
  for (const raw of arr<Record<string, unknown>>(remote.mistakes)) mergeMistake(raw);

  const phraseProgress = mergePhraseProgress(local.phraseProgress, remote.phraseProgress);
  const nextData = mergeNextDataPayloads(local.nextData, remote.nextData);

  // daily：按日期取最大 answered / correct。
  const dailyMap = new Map<string, BackupDaily>();
  for (const raw of [...arr<Record<string, unknown>>(local.daily), ...arr<Record<string, unknown>>(remote.daily)]) {
    const date = str(raw.d);
    if (!date) continue;
    const prev = dailyMap.get(date);
    dailyMap.set(date, {
      d: date,
      a: Math.max(prev?.a ?? 0, int(raw.a)),
      c: Math.max(prev?.c ?? 0, int(raw.c)),
    });
  }
  const daily = [...dailyMap.values()].sort((a, b) => a.d.localeCompare(b.d));

  // practice：times / lastAt 取大。
  const practiceMap = new Map<string, BackupPractice>();
  for (const raw of [...arr<Record<string, unknown>>(local.practice), ...arr<Record<string, unknown>>(remote.practice)]) {
    const key = wordKey(raw.w);
    if (!key) continue;
    const prev = practiceMap.get(key);
    practiceMap.set(key, {
      w: prev?.w ?? str(raw.w).trim(),
      times: Math.max(prev?.times ?? 0, int(raw.times)),
      lastAt: Math.max(prev?.lastAt ?? 0, int(raw.lastAt)),
    });
  }

  // notes：本地非空优先；本地为空时采用云端非空笔记。
  const noteMap = new Map<string, BackupNote>();
  for (const raw of arr<Record<string, unknown>>(local.notes)) {
    const key = wordKey(raw.w);
    const note = str(raw.note).trim();
    if (key && note) noteMap.set(key, { w: str(raw.w).trim(), note });
  }
  for (const raw of arr<Record<string, unknown>>(remote.notes)) {
    const key = wordKey(raw.w);
    const note = str(raw.note).trim();
    if (key && note && !noteMap.has(key)) noteMap.set(key, { w: str(raw.w).trim(), note });
  }

  // achievements：按 key 并集，保留较早的解锁时间。
  const achMap = new Map<string, BackupAchievement>();
  for (const raw of [...arr<Record<string, unknown>>(local.achievements), ...arr<Record<string, unknown>>(remote.achievements)]) {
    const key = str(raw.key);
    if (!key) continue;
    const unlockedAt = int(raw.unlockedAt);
    const prev = achMap.get(key);
    achMap.set(key, {
      key,
      unlockedAt: prev ? Math.min(prev.unlockedAt, unlockedAt) : unlockedAt,
    });
  }

  // settings：比较顶层 settingsUpdatedAt，较新一方覆盖；未提供字段保留另一方。
  const localSettings = asRecord(local.settings);
  const remoteSettings = asRecord(remote.settings);
  const localTs = int(local.settingsUpdatedAt);
  const remoteTs = int(remote.settingsUpdatedAt);
  const useRemote = remoteTs > localTs || (localTs === 0 && remoteTs === 0);
  const settings = useRemote
    ? { ...localSettings, ...remoteSettings }
    : { ...remoteSettings, ...localSettings };
  const settingsUpdatedAt = Math.max(localTs, remoteTs);

  // 未知顶层字段：云端最新优先；本地 extras 兜底（云端缺失时保留本地已有透传数据）。
  const snapshotExtras: Record<string, unknown> = {
    ...localExtras.snapshot,
    ...remoteExtras.snapshot,
  };
  if (phraseProgress !== undefined) snapshotExtras.phraseProgress = phraseProgress;
  else delete snapshotExtras.phraseProgress;
  if (nextData !== undefined) snapshotExtras.nextData = nextData;
  else delete snapshotExtras.nextData;

  return {
    ...snapshotExtras,
    format: 'worddrill-backup',
    version: 3,
    exportedAt: now,
    settingsUpdatedAt,
    settings,
    books,
    mistakes: [...mistakeMap.values()],
    starred,
    known,
    blocked,
    daily,
    review: [...reviewMap.values()],
    practice: [...practiceMap.values()],
    notes: [...noteMap.values()],
    achievements: [...achMap.values()],
  };
}

/** 仅把快照中 Web 支持的设置字段转成可传入 store 的 patch（保留未知字段给 extras）。 */
export function snapshotSettingsForApply(snapshot: CloudSnapshot): Record<string, unknown> {
  const settings = asRecord(snapshot.settings);
  const out: Record<string, unknown> = {};
  for (const key of SYNCABLE_SETTING_KEYS) {
    if (settings[key] !== undefined) out[key] = settings[key];
  }
  return out;
}

/** 提取合并后快照中需要透传给下次推送的 extras。 */
export function snapshotExtras(snapshot: CloudSnapshot): CloudExtras {
  return extractExtras(snapshot);
}
