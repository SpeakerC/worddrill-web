/**
 * WordDrill Web 云同步管理器（v1；对齐 Android `CloudSyncManager.kt` 与 `WEB_INTEGRATION.md` §5）。
 *
 * - 绑定状态与同步元数据保存在 localStorage（`worddrill-web-cloud-sync-v1`），不随本地备份/云快照上传；
 * - 本地数据变化 → 置 dirty + 4s 防抖推送；前台每 2 分钟检查 meta；online 补传；pagehide 尽力补传；
 * - 409 冲突：用响应内联的最新快照做智能合并 → 整包替换本地 → 以新 revision 重试（最多 2 次）；
 * - 整包替换本地时保留 Web 本地 practiceEvents；Android 未实现字段通过 extras 原样透传。
 */

import { SYNCABLE_SETTING_KEYS } from '../../domain';
import {
  applyCloudSnapshot,
  getAppState,
  subscribe as subscribeStore,
} from '../store';
import {
  exportNextDataPayload,
  hasNextUserData,
  replaceNextData,
  subscribeNextStore,
} from '../nextStore';
import {
  exportPhraseProgressArray,
  replacePhraseProgress,
  subscribePhraseProgress,
} from '../phraseStore';
import {
  DEFAULT_SYNC_BASE_URL,
  WordDrillSyncClient,
  type CloudSyncMeta,
  type MetaResult,
  type PushResult,
  type RollbackResult,
  type SnapshotResult,
  type SyncTransport,
} from './cloudSyncClient';
import {
  buildCloudSnapshot,
  extractExtras,
  mergeCloudSnapshots,
  snapshotExtras,
  snapshotSettingsForApply,
  type CloudExtras,
  type CloudSnapshot,
} from './cloudSnapshot';
import { generateSyncCode, maskSyncCode, normalizeSyncCode } from './syncCode';

export const CLOUD_SYNC_STORAGE_KEY = 'worddrill-web-cloud-sync-v1';
const AUTO_CHECK_INTERVAL_MS = 120_000;
const DEFAULT_DEBOUNCE_MS = 4_000;
const MAX_CONFLICT_RETRIES = 2;

const INVALID_CODE = '同步码格式不正确，请核对后重试';
const NO_SNAPSHOT = '未找到云端数据';
const CONFLICT = '云端版本已变化，请重试';
const NOT_CONFIGURED = '云同步服务尚未配置';

export type CloudSyncStatus =
  | 'DISABLED'
  | 'IDLE'
  | 'SYNCING'
  | 'SUCCESS'
  | 'CONFLICT_RESOLVED'
  | 'ERROR'
  | 'NOT_CONFIGURED';

export interface CloudSyncLocalState {
  syncCode: string | null;
  autoSyncEnabled: boolean;
  lastRevision: number;
  lastSyncedAt: number;
  lastCheckAt: number;
  hasPrev: boolean;
  prevUpdatedAt: number;
  dirty: boolean;
  extras: CloudExtras;
}

export interface CloudSyncUiState {
  syncCode: string | null;
  maskedCode: string | null;
  autoSyncEnabled: boolean;
  status: CloudSyncStatus;
  lastSyncedAt: number;
  lastRevision: number;
  hasPrev: boolean;
  prevUpdatedAt: number;
  dirty: boolean;
  isConfigured: boolean;
  lastMessage: string | null;
  lastError: string | null;
}

export type BindProbe =
  | { kind: 'ready_push_local' }
  | { kind: 'ready_pull_remote'; meta: CloudSyncMeta; snapshot: CloudSnapshot }
  | { kind: 'needs_choice'; meta: CloudSyncMeta; snapshot: CloudSnapshot }
  | { kind: 'both_empty' }
  | { kind: 'not_configured' }
  | { kind: 'error'; message: string };

export type SyncOutcome =
  | { kind: 'success'; message: string; meta: CloudSyncMeta | null; dataChanged: boolean }
  | { kind: 'up_to_date'; meta: CloudSyncMeta | null }
  | { kind: 'skipped'; reason: string }
  | { kind: 'error'; message: string };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CloudSyncManagerDeps {
  transport: SyncTransport;
  storage?: StorageLike | null;
  now?: () => number;
  debounceMs?: number;
  /** 构造本机快照（包含 extras 透传字段）。 */
  getLocalSnapshot: (extras: CloudExtras) => CloudSnapshot;
  /** 本机是否存在用户学习数据（用于绑定探测，对齐 Android `hasUserData`）。 */
  hasLocalData: () => boolean;
  /** 把合并/拉取后的快照应用到本机 store。 */
  applySnapshot: (snapshot: CloudSnapshot) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function int(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function emptyLocal(): CloudSyncLocalState {
  return {
    syncCode: null,
    autoSyncEnabled: true,
    lastRevision: 0,
    lastSyncedAt: 0,
    lastCheckAt: 0,
    hasPrev: false,
    prevUpdatedAt: 0,
    dirty: false,
    extras: { snapshot: {}, settings: {} },
  };
}

function parseExtras(raw: unknown): CloudExtras {
  if (!isRecord(raw)) return { snapshot: {}, settings: {} };
  return {
    snapshot: isRecord(raw.snapshot) ? raw.snapshot : {},
    settings: isRecord(raw.settings) ? raw.settings : {},
  };
}

function loadLocal(storage: StorageLike | null): CloudSyncLocalState {
  if (!storage) return emptyLocal();
  try {
    const raw = storage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return emptyLocal();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return emptyLocal();
    const code = typeof parsed.syncCode === 'string' ? normalizeSyncCode(parsed.syncCode) : null;
    return {
      syncCode: code,
      autoSyncEnabled: parsed.autoSyncEnabled !== false,
      lastRevision: Math.max(0, int(parsed.lastRevision)),
      lastSyncedAt: Math.max(0, int(parsed.lastSyncedAt)),
      lastCheckAt: Math.max(0, int(parsed.lastCheckAt)),
      hasPrev: parsed.hasPrev === true,
      prevUpdatedAt: Math.max(0, int(parsed.prevUpdatedAt)),
      dirty: parsed.dirty === true,
      extras: parseExtras(parsed.extras),
    };
  } catch {
    return emptyLocal();
  }
}

function saveLocal(storage: StorageLike | null, local: CloudSyncLocalState): void {
  if (!storage) return;
  try {
    storage.setItem(CLOUD_SYNC_STORAGE_KEY, JSON.stringify(local));
  } catch {
    /* localStorage 配额/隐私模式：同步元数据落盘失败不阻塞本次同步 */
  }
}

/** 本机是否有值得同步的用户数据（不含设备本地设置）。 */
export function hasLocalUserData(): boolean {
  const s = getAppState();
  if (s.books.some((b) => !b.builtin)) return true;
  if (s.mistakes.length > 0 || s.review.length > 0 || s.daily.length > 0 || s.practiceLog.length > 0) {
    return true;
  }
  if (s.achievements.length > 0) return true;
  if (exportPhraseProgressArray().length > 0) return true;
  if (hasNextUserData()) return true;
  return s.words.some((w) => w.starred || w.known || w.blocked || w.note !== '');
}

function defaultGetLocalSnapshot(extras: CloudExtras, now: number): CloudSnapshot {
  const s = getAppState();
  const phraseRows = exportPhraseProgressArray();
  const nextPayload = exportNextDataPayload();
  const nextHasData =
    nextPayload.progress.length > 0 ||
    nextPayload.favorites.length > 0 ||
    nextPayload.attempts.length > 0;
  const mergedExtras: CloudExtras = {
    snapshot: {
      ...extras.snapshot,
      ...(phraseRows.length > 0 ? { phraseProgress: phraseRows } : {}),
      ...(nextHasData ? { nextData: nextPayload } : {}),
    },
    settings: extras.settings,
  };
  return buildCloudSnapshot(s, s.settings, now, mergedExtras);
}

async function defaultApplySnapshot(snapshot: CloudSnapshot): Promise<void> {
  await applyCloudSnapshot(
    JSON.stringify(snapshot),
    snapshotSettingsForApply(snapshot),
    snapshot.settingsUpdatedAt ?? 0,
  );
  if (snapshot.phraseProgress !== undefined) {
    await replacePhraseProgress(snapshot.phraseProgress);
  }
  if (snapshot.nextData !== undefined) {
    await replaceNextData(snapshot.nextData);
  }
}

export class CloudSyncManager {
  private readonly transport: SyncTransport;
  private readonly storage: StorageLike | null;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly getLocalSnapshot: (extras: CloudExtras) => CloudSnapshot;
  private readonly hasLocalData: () => boolean;
  private readonly applySnapshot: (snapshot: CloudSnapshot) => Promise<void>;

  private local: CloudSyncLocalState;
  private status: CloudSyncStatus | null = null;
  private lastMessage: string | null = null;
  private lastError: string | null = null;
  private cachedState: CloudSyncUiState | null = null;
  private editVersion = 0;
  private bindEpoch = 0;
  private applyingRemote = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(deps: CloudSyncManagerDeps) {
    this.transport = deps.transport;
    this.storage =
      deps.storage !== undefined
        ? deps.storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    this.now = deps.now ?? (() => Date.now());
    this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.getLocalSnapshot = deps.getLocalSnapshot;
    this.hasLocalData = deps.hasLocalData;
    this.applySnapshot = deps.applySnapshot;
    this.local = loadLocal(this.storage);
  }

  /* ------------------------------ 状态订阅 ------------------------------ */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): CloudSyncUiState => {
    if (this.cachedState) return this.cachedState;
    const configured = this.transport.isConfigured();
    const status: CloudSyncStatus =
      this.status ??
      (!configured
        ? 'NOT_CONFIGURED'
        : this.local.syncCode
          ? 'IDLE'
          : 'DISABLED');
    this.cachedState = {
      syncCode: this.local.syncCode,
      maskedCode: this.local.syncCode ? maskSyncCode(this.local.syncCode) : null,
      autoSyncEnabled: this.local.autoSyncEnabled,
      status,
      lastSyncedAt: this.local.lastSyncedAt,
      lastRevision: this.local.lastRevision,
      hasPrev: this.local.hasPrev,
      prevUpdatedAt: this.local.prevUpdatedAt,
      dirty: this.local.dirty,
      isConfigured: configured,
      lastMessage: this.lastMessage,
      lastError: this.lastError,
    };
    return this.cachedState;
  };

  isApplyingRemote(): boolean {
    return this.applyingRemote;
  }

  private emit(): void {
    this.cachedState = null;
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch (error) {
        try {
          console.error('[worddrill] cloud sync listener failed:', error);
        } catch {
          /* ignore */
        }
      }
    }
  }

  private persist(): void {
    saveLocal(this.storage, this.local);
  }

  private setRuntime(
    status: CloudSyncStatus | null,
    message: string | null = null,
    error: string | null = null,
  ): void {
    this.status = status;
    this.lastMessage = message;
    this.lastError = error;
    this.emit();
  }

  private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /* ------------------------------ 本地脏标记 / 自动推送 ------------------------------ */

  markDirty(): void {
    this.editVersion += 1;
    if (!this.local.syncCode) return;
    this.local.dirty = true;
    this.persist();
    this.emit();
    this.schedulePush();
  }

  private schedulePush(): void {
    if (!this.local.autoSyncEnabled || !this.transport.isConfigured() || !this.local.syncCode) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.canSync(false)) return;
      void this.operation(() => this.syncInternal(false));
    }, this.debounceMs);
  }

  private canSync(foreground: boolean): boolean {
    if (!this.local.syncCode || !this.local.autoSyncEnabled || !this.transport.isConfigured()) {
      return false;
    }
    if (foreground) return this.now() - this.local.lastCheckAt >= AUTO_CHECK_INTERVAL_MS;
    return this.local.dirty;
  }

  setAutoSyncEnabled(enabled: boolean): void {
    this.local.autoSyncEnabled = enabled === true;
    this.persist();
    this.emit();
    if (!enabled) {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
    } else if (this.local.dirty) {
      this.schedulePush();
    }
  }

  /** 启动后调用：若上次遗留 dirty，则按自动同步策略补传。 */
  resume(): void {
    if (this.local.syncCode && this.local.autoSyncEnabled && this.local.dirty) this.schedulePush();
  }

  onForeground(): void {
    if (!this.canSync(true)) return;
    void this.operation(() => this.syncInternal(true));
  }

  onBackground(): void {
    if (!this.local.syncCode || !this.local.autoSyncEnabled || !this.local.dirty) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    void this.operation(() => this.syncInternal(false));
  }

  onOnline(): void {
    if (!this.local.syncCode || !this.local.autoSyncEnabled || !this.local.dirty) return;
    void this.operation(() => this.syncInternal(false));
  }

  dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.listeners.clear();
  }

  /* ------------------------------ 绑定 / 解绑 ------------------------------ */

  async probeCode(rawCode: string): Promise<BindProbe> {
    if (!this.transport.isConfigured()) return { kind: 'not_configured' };
    const code = normalizeSyncCode(rawCode);
    if (!code) return { kind: 'error', message: INVALID_CODE };
    const result = await this.transport.getSnapshot(code);
    if (result.kind === 'error') return { kind: 'error', message: result.message };
    if (result.kind === 'not_found') {
      return this.hasLocalData() ? { kind: 'ready_push_local' } : { kind: 'both_empty' };
    }
    if (this.hasLocalData()) {
      return { kind: 'needs_choice', meta: result.meta, snapshot: result.snapshot as CloudSnapshot };
    }
    return { kind: 'ready_pull_remote', meta: result.meta, snapshot: result.snapshot as CloudSnapshot };
  }

  async createNewSyncSpace(): Promise<SyncOutcome> {
    return this.operation(async () => {
      const code = generateSyncCode();
      const outcome = await this.pushInternal(code, 0, {
        message: '已开启云同步并上传当前数据',
        allowMerge: false,
      });
      if (outcome.kind === 'success') {
        this.local.autoSyncEnabled = true;
        this.persist();
      }
      return outcome;
    });
  }

  async completeBindExisting(
    rawCode: string,
    choice: { mergeWithLocal: boolean; probedMeta?: CloudSyncMeta | null; probedSnapshot?: CloudSnapshot | null },
  ): Promise<SyncOutcome> {
    const code = normalizeSyncCode(rawCode);
    if (!code) return { kind: 'error', message: INVALID_CODE };
    return this.operation(async () => {
      const meta = choice.probedMeta ?? null;
      const remote = choice.probedSnapshot ?? null;
      if (!meta || !remote) {
        return this.pushInternal(code, 0, {
          message: '已绑定同步码并上传数据',
          allowMerge: false,
        });
      }
      if (choice.mergeWithLocal) {
        const local = this.getLocalSnapshot(this.local.extras);
        const merged = mergeCloudSnapshots(local, remote, this.now());
        await this.applyMerged(merged);
        this.local.dirty = true;
        return this.pushInternal(code, meta.revision, {
          message: '已智能合并并同步完成',
          merged: true,
        });
      }
      await this.applyMerged(remote);
      this.local.dirty = false;
      this.saveBinding(code, meta, this.editVersion);
      return { kind: 'success', message: '已从云端恢复数据', meta, dataChanged: true };
    });
  }

  async unbind(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    const auto = this.local.autoSyncEnabled;
    this.editVersion += 1;
    this.bindEpoch += 1;
    this.local = { ...emptyLocal(), autoSyncEnabled: auto };
    this.persist();
    this.status = null;
    this.lastMessage = null;
    this.lastError = null;
    this.emit();
    await this.runExclusive(async () => {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.local = { ...emptyLocal(), autoSyncEnabled: this.local.autoSyncEnabled };
      this.persist();
      this.status = null;
      this.lastMessage = null;
      this.lastError = null;
      this.emit();
    });
  }

  /** 从存储重新同步绑定状态（用于跨标签页解绑/绑定）。 */
  reloadFromStorage(): void {
    this.bindEpoch += 1;
    this.local = loadLocal(this.storage);
    this.status = null;
    this.lastMessage = null;
    this.lastError = null;
    this.emit();
  }

  /* ------------------------------ 同步主流程 ------------------------------ */

  async syncNow(): Promise<SyncOutcome> {
    return this.operation(() => this.syncInternal(false));
  }

  async overwriteLocalFromCloud(): Promise<SyncOutcome> {
    return this.operation(async () => {
      const code = this.local.syncCode;
      if (!code) return { kind: 'error', message: '尚未绑定同步码' };
      const result = await this.transport.getSnapshot(code);
      if (result.kind === 'error') return { kind: 'error', message: result.message };
      if (result.kind === 'not_found') return { kind: 'error', message: NO_SNAPSHOT };
      await this.applyMerged(result.snapshot as CloudSnapshot);
      this.local.dirty = false;
      this.saveBinding(code, result.meta, this.editVersion);
      return { kind: 'success', message: '已从云端恢复数据', meta: result.meta, dataChanged: true };
    });
  }

  async overwriteCloudFromLocal(): Promise<SyncOutcome> {
    return this.operation(async () => {
      const code = this.local.syncCode;
      if (!code) return { kind: 'error', message: '尚未绑定同步码' };
      return this.pushInternal(code, this.local.lastRevision, {
        message: '已用本地数据覆盖云端',
        force: true,
        allowMerge: false,
      });
    });
  }

  async rollbackCloudAndRestoreLocal(): Promise<SyncOutcome> {
    return this.operation(async () => {
      const code = this.local.syncCode;
      if (!code) return { kind: 'error', message: '尚未绑定同步码' };
      const expected = this.local.lastRevision > 0 ? this.local.lastRevision : undefined;
      const result: RollbackResult = await this.transport.rollback(code, expected);
      if (result.kind === 'error') return { kind: 'error', message: result.message };
      if (result.kind === 'no_previous') return { kind: 'error', message: '云端没有可回滚的上一版本' };
      if (result.kind === 'conflict') return { kind: 'error', message: CONFLICT };
      await this.applyMerged(result.snapshot as CloudSnapshot);
      this.local.dirty = false;
      this.saveBinding(code, result.meta, this.editVersion);
      return {
        kind: 'success',
        message: '已回滚云端并恢复本地数据',
        meta: result.meta,
        dataChanged: true,
      };
    });
  }

  private async syncInternal(foreground: boolean): Promise<SyncOutcome> {
    const code = this.local.syncCode;
    if (!code) return { kind: 'error', message: '尚未绑定同步码' };
    const metaResult: MetaResult = await this.transport.getMeta(code);
    if (foreground && metaResult.kind !== 'error') {
      this.local.lastCheckAt = this.now();
      this.persist();
    }
    if (metaResult.kind === 'error') return { kind: 'error', message: metaResult.message };
    if (metaResult.kind === 'not_found') {
      return this.pushInternal(code, 0, { message: '已上传本地进度' });
    }
    const meta = metaResult.meta;
    if (meta.revision > this.local.lastRevision) {
      const snapResult: SnapshotResult = await this.transport.getSnapshot(code);
      if (snapResult.kind === 'error') return { kind: 'error', message: snapResult.message };
      if (snapResult.kind === 'not_found') return { kind: 'error', message: NO_SNAPSHOT };
      const remote = snapResult.snapshot as CloudSnapshot;
      if (this.local.lastRevision > 0 && !this.local.dirty) {
        await this.applyMerged(remote);
        this.local.dirty = false;
        this.saveBinding(code, snapResult.meta, this.editVersion);
        return {
          kind: 'success',
          message: '已拉取云端最新进度',
          meta: snapResult.meta,
          dataChanged: true,
        };
      }
      const local = this.getLocalSnapshot(this.local.extras);
      const merged = mergeCloudSnapshots(local, remote, this.now());
      await this.applyMerged(merged);
      this.local.dirty = true;
      return this.pushInternal(code, snapResult.meta.revision, {
        message: '已合并双端进度并同步',
        merged: true,
      });
    }
    if (this.local.dirty || this.local.lastRevision === 0) {
      return this.pushInternal(code, meta.revision, { message: '已上传本地进度' });
    }
    this.local.lastSyncedAt = this.now();
    this.local.hasPrev = meta.hasPrev;
    this.local.prevUpdatedAt = meta.prevUpdatedAt ?? 0;
    this.persist();
    this.emit();
    return { kind: 'up_to_date', meta };
  }

  private async pushInternal(
    code: string,
    baseRevision: number,
    options: { message?: string; merged?: boolean; force?: boolean; allowMerge?: boolean } = {},
  ): Promise<SyncOutcome> {
    let revision = baseRevision;
    let retries = 0;
    const epoch = this.bindEpoch;
    for (;;) {
      const version = this.editVersion;
      const snapshot = this.getLocalSnapshot(this.local.extras);
      const result: PushResult = await this.transport.putSnapshot(
        code,
        revision,
        snapshot,
        options.force === true,
      );
      if (result.kind === 'ok') {
        this.saveBinding(code, result.meta, version, epoch);
        return {
          kind: 'success',
          message:
            retries > 0 && !options.merged ? '已合并双端进度并同步' : (options.message ?? '已上传本地进度'),
          meta: result.meta,
          dataChanged: options.merged === true || retries > 0,
        };
      }
      if (result.kind === 'error') {
        this.local.dirty = true;
        this.persist();
        this.emit();
        return { kind: 'error', message: result.message };
      }
      // 409 REVISION_CONFLICT
      if (options.force || options.allowMerge === false || retries >= MAX_CONFLICT_RETRIES) {
        this.local.dirty = true;
        this.persist();
        this.emit();
        return { kind: 'error', message: CONFLICT };
      }
      let latestMeta: CloudSyncMeta | null = result.meta;
      let latestSnapshot: CloudSnapshot | null = result.snapshot as CloudSnapshot | null;
      if (!latestMeta || !latestSnapshot) {
        const fetched: SnapshotResult = await this.transport.getSnapshot(code);
        if (fetched.kind === 'error') return { kind: 'error', message: fetched.message };
        if (fetched.kind === 'not_found') return { kind: 'error', message: NO_SNAPSHOT };
        latestMeta = fetched.meta;
        latestSnapshot = fetched.snapshot as CloudSnapshot;
      }
      const local = this.getLocalSnapshot(this.local.extras);
      const merged = mergeCloudSnapshots(local, latestSnapshot, this.now());
      await this.applyMerged(merged);
      this.local.dirty = true;
      revision = latestMeta.revision;
      retries += 1;
    }
  }

  /* ------------------------------ 内部工具 ------------------------------ */

  private async applyMerged(snapshot: CloudSnapshot): Promise<void> {
    this.applyingRemote = true;
    try {
      await this.applySnapshot(snapshot);
      this.local.extras = snapshotExtras(snapshot);
    } finally {
      this.applyingRemote = false;
    }
  }

  private saveBinding(code: string, meta: CloudSyncMeta, version: number, expectedEpoch = this.bindEpoch): void {
    // 若在请求在途期间用户已解除绑定或跨标签同步了绑定状态，丢弃过期写回，防止解绑状态复活。
    if (expectedEpoch !== this.bindEpoch) return;
    const stillDirty = version !== this.editVersion;
    this.local = {
      ...this.local,
      syncCode: code,
      lastRevision: meta.revision,
      lastSyncedAt: this.now(),
      lastCheckAt: this.now(),
      hasPrev: meta.hasPrev,
      prevUpdatedAt: meta.prevUpdatedAt ?? 0,
      dirty: stillDirty,
    };
    this.persist();
    this.emit();
    if (stillDirty) this.schedulePush();
  }

  private async operation(fn: () => Promise<SyncOutcome>): Promise<SyncOutcome> {
    return this.runExclusive(async () => {
      if (!this.transport.isConfigured()) {
        this.setRuntime('NOT_CONFIGURED', null, NOT_CONFIGURED);
        return { kind: 'error', message: NOT_CONFIGURED };
      }
      this.setRuntime('SYNCING');
      let outcome: SyncOutcome;
      try {
        outcome = await fn();
      } catch (error) {
        outcome = {
          kind: 'error',
          message: error instanceof Error && error.message ? error.message : '云同步失败，请稍后重试',
        };
      }
      if (outcome.kind === 'success') {
        const status: CloudSyncStatus = outcome.message.includes('合并')
          ? 'CONFLICT_RESOLVED'
          : 'SUCCESS';
        this.setRuntime(status, outcome.message, null);
      } else if (outcome.kind === 'up_to_date') {
        this.setRuntime('SUCCESS', '已是最新进度', null);
      } else if (outcome.kind === 'error') {
        this.setRuntime('ERROR', null, outcome.message);
      } else {
        this.setRuntime(null);
      }
      return outcome;
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 默认单例 / 自动触发接线                                                     */
/* -------------------------------------------------------------------------- */

function createDefaultManager(): CloudSyncManager {
  const transport = new WordDrillSyncClient(DEFAULT_SYNC_BASE_URL);
  return new CloudSyncManager({
    transport,
    getLocalSnapshot: (extras) => defaultGetLocalSnapshot(extras, Date.now()),
    hasLocalData: hasLocalUserData,
    applySnapshot: defaultApplySnapshot,
  });
}

let singleton: CloudSyncManager | null = null;
let initialized = false;
let unsubscribeStore: (() => void) | null = null;
let listenersAttached = false;

export function getCloudSyncManager(): CloudSyncManager {
  if (!singleton) singleton = createDefaultManager();
  return singleton;
}

interface DirtyFingerprint {
  books: unknown;
  words: unknown;
  mistakes: unknown;
  practiceLog: unknown;
  daily: unknown;
  review: unknown;
  achievements: unknown;
  syncSettings: string;
}

function fingerprint(): DirtyFingerprint {
  const s = getAppState();
  const syncSettings = JSON.stringify([
    SYNCABLE_SETTING_KEYS.map((k) => s.settings[k]),
    s.settings.settingsUpdatedAt,
  ]);
  return {
    books: s.books,
    words: s.words,
    mistakes: s.mistakes,
    practiceLog: s.practiceLog,
    daily: s.daily,
    review: s.review,
    achievements: s.achievements,
    syncSettings,
  };
}

function sameFingerprint(a: DirtyFingerprint, b: DirtyFingerprint): boolean {
  return (
    a.books === b.books &&
    a.words === b.words &&
    a.mistakes === b.mistakes &&
    a.practiceLog === b.practiceLog &&
    a.daily === b.daily &&
    a.review === b.review &&
    a.achievements === b.achievements &&
    a.syncSettings === b.syncSettings
  );
}

function onStoreChange(): void {
  const manager = getCloudSyncManager();
  if (!getAppState().ready) return;
  const next = fingerprint();
  if (manager.isApplyingRemote()) {
    // 拉取/合并/回滚期间 store 会多次 emit：同步指纹，避免下一次普通 emit 被误判为本地改动。
    fingerprintRef = next;
    return;
  }
  if (!fingerprintReady) {
    // 启动完成后的第一次 emit 只建立基线，不把启动装载误判为本地编辑。
    fingerprintRef = next;
    fingerprintReady = true;
    return;
  }
  const prev = fingerprintRef;
  fingerprintRef = next;
  if (prev && !sameFingerprint(prev, next)) manager.markDirty();
}

let fingerprintRef: DirtyFingerprint | null = null;
let fingerprintReady = false;

function onVisibilityChange(): void {
  const manager = getCloudSyncManager();
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'visible') manager.onForeground();
  else manager.onBackground();
}

function onOnline(): void {
  getCloudSyncManager().onOnline();
}

function onPageHide(): void {
  getCloudSyncManager().onBackground();
}

function onStorageChange(e: StorageEvent): void {
  if (e.key === CLOUD_SYNC_STORAGE_KEY) {
    getCloudSyncManager().reloadFromStorage();
  }
}

/**
 * 初始化云同步自动接线（幂等）：订阅 store 变更 → dirty → 4s 防抖推送；
 * 前台节流检查、online 补传、pagehide 尽力补传。应用启动时调用一次。
 */
export function initCloudSync(): CloudSyncManager {
  const manager = getCloudSyncManager();
  if (initialized) return manager;
  initialized = true;
  if (getAppState().ready) {
    fingerprintRef = fingerprint();
    fingerprintReady = true;
  } else {
    fingerprintRef = null;
    fingerprintReady = false;
  }
  unsubscribeStore = subscribeStore(onStoreChange);
  const unsubPhrase = subscribePhraseProgress(() => {
    const m = getCloudSyncManager();
    if (!m.isApplyingRemote()) m.markDirty();
  });
  const unsubNext = subscribeNextStore(() => {
    const m = getCloudSyncManager();
    if (!m.isApplyingRemote()) m.markDirty();
  });
  const prevUnsub = unsubscribeStore;
  unsubscribeStore = () => {
    prevUnsub();
    unsubPhrase();
    unsubNext();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('storage', onStorageChange);
  }
  listenersAttached = true;
  manager.resume();
  return manager;
}

/** 测试/热更新清理：解除自动接线并丢弃单例。 */
export function __resetCloudSyncForTests(): void {
  if (unsubscribeStore) {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  if (listenersAttached && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }
  if (listenersAttached && typeof window !== 'undefined') {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('storage', onStorageChange);
  }
  listenersAttached = false;
  initialized = false;
  fingerprintRef = null;
  fingerprintReady = false;
  singleton?.dispose();
  singleton = null;
}

/** 供测试注入：替换单例（需先 reset）。 */
export function __setCloudSyncManagerForTests(manager: CloudSyncManager): void {
  singleton = manager;
}

export { extractExtras };
