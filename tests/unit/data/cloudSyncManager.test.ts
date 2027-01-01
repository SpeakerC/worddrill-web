import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../../src/domain';
import {
  CloudSyncManager,
  CLOUD_SYNC_STORAGE_KEY,
  type CloudSyncManagerDeps,
  type StorageLike,
} from '../../../src/data/sync/cloudSync';
import type {
  CloudSyncMeta,
  MetaResult,
  PushResult,
  RollbackResult,
  SnapshotResult,
  SyncTransport,
} from '../../../src/data/sync/cloudSyncClient';
import type { CloudSnapshot } from '../../../src/data/sync/cloudSnapshot';
import { pickSyncableSettings } from '../../../src/data/sync/cloudSnapshot';
import type { SettingsSnapshot } from '../../../src/domain';
import { normalizeSyncCode } from '../../../src/data/sync/syncCode';

const CODE = 'WD-ABCD-EFGH-JKLM-NPQR-STUV';
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function makeSnap(overrides: Partial<CloudSnapshot> = {}): CloudSnapshot {
  return {
    format: 'worddrill-backup',
    version: 3,
    exportedAt: 100,
    settingsUpdatedAt: 100,
    settings: {
      dailyGoal: 30,
      newQuota: 20,
      reviewQuota: 30,
      mistakeQuota: 10,
      accent: 'US',
      selfRatingEnabled: false,
      varyDistractors: true,
      revealOptionMeanings: false,
      themeMode: 'SYSTEM',
      colorPalette: 'INDIGO_MIST',
      knownBehavior: 'ENTER_REVIEW',
      practiceOrder: 'SHUFFLE',
      keepMistakesPermanently: false,
    },
    books: [],
    mistakes: [],
    starred: [],
    known: [],
    blocked: [],
    daily: [],
    review: [],
    practice: [],
    notes: [],
    achievements: [],
    ...overrides,
  };
}

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  raw(key: string): string | null {
    return this.getItem(key);
  }
}

/** 内存版云服务（实现 v1 协议：乐观锁、409 内联快照、历史回滚）。 */
class FakeServer implements SyncTransport {
  configured = true;
  code = CODE;
  revision = 0;
  snapshot: CloudSnapshot | null = null;
  prevSnapshot: CloudSnapshot | null = null;
  putCalls = 0;
  getMetaCalls = 0;
  getSnapshotCalls = 0;
  rollbackCalls = 0;
  conflictOnce = 0;
  updatedAt = 1000;

  isConfigured(): boolean {
    return this.configured;
  }

  private meta(): CloudSyncMeta {
    return {
      revision: this.revision,
      updatedAt: this.updatedAt,
      schemaVersion: 3,
      payloadBytes: 0,
      sha256: 'sha',
      deviceName: 'Android',
      clientPlatform: 'android',
      hasPrev: this.prevSnapshot !== null,
      prevRevision: this.prevSnapshot ? this.revision - 1 : null,
      prevUpdatedAt: this.prevSnapshot ? this.updatedAt - 1 : null,
    };
  }

  currentMeta(): CloudSyncMeta {
    return this.meta();
  }

  setRemote(revision: number, snapshot: CloudSnapshot): void {
    if (this.snapshot) this.prevSnapshot = clone(this.snapshot);
    this.revision = revision;
    this.snapshot = clone(snapshot);
    this.updatedAt = 1000 + revision;
    if (!this.prevSnapshot) this.prevSnapshot = clone(makeSnap({ exportedAt: 1 }));
  }

  async getMeta(): Promise<MetaResult> {
    this.getMetaCalls += 1;
    if (!this.snapshot) return { kind: 'not_found' };
    return { kind: 'found', meta: clone(this.meta()) };
  }

  async getSnapshot<T = Record<string, unknown>>(): Promise<SnapshotResult<T>> {
    this.getSnapshotCalls += 1;
    if (!this.snapshot) return { kind: 'not_found' };
    return {
      kind: 'found',
      meta: clone(this.meta()),
      snapshot: clone(this.snapshot) as unknown as T,
    };
  }

  async putSnapshot<T = Record<string, unknown>>(
    _code: string,
    baseRevision: number,
    snapshot: T,
    force = false,
  ): Promise<PushResult<T>> {
    this.putCalls += 1;
    if (this.conflictOnce > 0) {
      this.conflictOnce -= 1;
      return {
        kind: 'conflict',
        meta: clone(this.meta()),
        snapshot: clone(this.snapshot) as unknown as T,
      };
    }
    if (!force && baseRevision !== this.revision) {
      return {
        kind: 'conflict',
        meta: this.snapshot ? clone(this.meta()) : null,
        snapshot: this.snapshot ? (clone(this.snapshot) as unknown as T) : null,
      };
    }
    if (this.snapshot) this.prevSnapshot = clone(this.snapshot);
    this.snapshot = clone(snapshot) as unknown as CloudSnapshot;
    this.revision += 1;
    this.updatedAt = 2000 + this.revision;
    return { kind: 'ok', meta: clone(this.meta()) };
  }

  async rollback<T = Record<string, unknown>>(
    _code: string,
    expectedRevision?: number,
  ): Promise<RollbackResult<T>> {
    this.rollbackCalls += 1;
    if (!this.prevSnapshot || !this.snapshot) return { kind: 'no_previous' };
    if (expectedRevision && expectedRevision !== this.revision) {
      return { kind: 'conflict', meta: clone(this.meta()) };
    }
    const current = this.snapshot;
    const restored = this.prevSnapshot;
    this.prevSnapshot = current;
    this.snapshot = restored;
    this.revision += 1;
    this.updatedAt = 3000 + this.revision;
    return {
      kind: 'ok',
      meta: clone(this.meta()),
      snapshot: clone(restored) as unknown as T,
    };
  }
}

interface Harness {
  manager: CloudSyncManager;
  server: FakeServer;
  storage: MemoryStorage;
  applied: CloudSnapshot[];
  getLocal(): CloudSnapshot;
  setLocal(snapshot: CloudSnapshot): void;
  setHasData(v: boolean): void;
  deps: CloudSyncManagerDeps;
}

function makeHarness(
  options: {
    local?: CloudSnapshot;
    hasData?: boolean;
    server?: FakeServer;
    storage?: MemoryStorage;
    debounceMs?: number;
    now?: () => number;
  } = {},
): Harness {
  const server = options.server ?? new FakeServer();
  const storage = options.storage ?? new MemoryStorage();
  let local = clone(options.local ?? makeSnap());
  let hasData = options.hasData ?? true;
  const applied: CloudSnapshot[] = [];
  const deps: CloudSyncManagerDeps = {
    transport: server,
    storage,
    now: options.now ?? (() => 5000),
    debounceMs: options.debounceMs ?? 60_000,
    getLocalSnapshot: (extras) => {
      const next = clone(local);
      return {
        ...next,
        ...(extras.snapshot ?? {}),
        settings: {
          ...pickSyncableSettings(next.settings as unknown as SettingsSnapshot),
          ...(extras.settings ?? {}),
        },
      };
    },
    hasLocalData: () => hasData,
    applySnapshot: async (snapshot) => {
      applied.push(clone(snapshot));
      local = clone(snapshot);
      hasData = true;
    },
  };
  const manager = new CloudSyncManager(deps);
  return {
    manager,
    server,
    storage,
    applied,
    getLocal: () => local,
    setLocal: (s) => {
      local = clone(s);
    },
    setHasData: (v) => {
      hasData = v;
    },
    deps,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('CloudSyncManager · 绑定与首次同步', () => {
  it('创建新同步空间：生成同步码、上传首包、保存绑定并刷新后保持', async () => {
    const local = makeSnap({
      settingsUpdatedAt: 500,
      settings: { ...makeSnap().settings, dailyGoal: 45, keepMistakesPermanently: true, speechRate: 1.25 },
      starred: ['apple'],
      nextData: { progress: { apple: 2 } },
    });
    const h = makeHarness({ local });
    const out = await h.manager.createNewSyncSpace();
    expect(out.kind).toBe('success');
    expect(h.manager.getState()).toMatchObject({
      status: 'SUCCESS',
      dirty: false,
      lastRevision: 1,
      autoSyncEnabled: true,
    });
    expect(normalizeSyncCode(h.manager.getState().syncCode ?? '')).toBe(h.manager.getState().syncCode);
    expect(h.manager.getState().syncCode).toMatch(/^WD-/);
    expect(h.server.snapshot?.settings).toMatchObject({
      dailyGoal: 45,
      keepMistakesPermanently: true,
    });
    expect(h.server.snapshot?.settings).not.toHaveProperty('speechRate');
    expect(h.server.snapshot?.starred).toEqual(['apple']);
    expect(h.server.snapshot?.nextData).toEqual({ progress: { apple: 2 } });
    // 刷新：使用同一 localStorage 新建 manager，保留绑定与 revision
    const stored = JSON.parse(h.storage.raw(CLOUD_SYNC_STORAGE_KEY)!) as Record<string, unknown>;
    expect(stored.syncCode).toBe(h.manager.getState().syncCode);
    expect(stored.lastRevision).toBe(1);
    const h2 = makeHarness({ storage: h.storage, server: h.server });
    expect(h2.manager.getState()).toMatchObject({
      syncCode: h.manager.getState().syncCode,
      lastRevision: 1,
      dirty: false,
      autoSyncEnabled: true,
    });
  });

  it('probeCode：校验同步码与本地/云端四象限', async () => {
    const localSnap = makeSnap({ starred: ['local'] });
    const remoteSnap = makeSnap({ starred: ['remote'] });
    const invalid = makeHarness();
    expect(await invalid.manager.probeCode('bad-code')).toEqual({
      kind: 'error',
      message: '同步码格式不正确，请核对后重试',
    });
    invalid.server.configured = false;
    expect(await invalid.manager.probeCode(CODE)).toEqual({ kind: 'not_configured' });

    // 云端 404 + 本地有数据 → 直接上传
    const pushLocal = makeHarness({ local: localSnap, hasData: true });
    expect(await pushLocal.manager.probeCode(CODE)).toEqual({ kind: 'ready_push_local' });

    // 云端 404 + 本地无数据 → 双空
    const bothEmpty = makeHarness({ local: makeSnap(), hasData: false });
    expect(await bothEmpty.manager.probeCode(CODE)).toEqual({ kind: 'both_empty' });

    // 云端有 + 本地无 → 直接拉取
    const pull = makeHarness({ local: makeSnap(), hasData: false });
    pull.server.setRemote(3, remoteSnap);
    const pulled = await pull.manager.probeCode(CODE);
    expect(pulled.kind).toBe('ready_pull_remote');
    if (pulled.kind === 'ready_pull_remote') expect(pulled.meta.revision).toBe(3);

    // 云端有 + 本地有 → 需要用户选择
    const choice = makeHarness({ local: localSnap, hasData: true });
    choice.server.setRemote(2, remoteSnap);
    const chosen = await choice.manager.probeCode(CODE);
    expect(chosen.kind).toBe('needs_choice');
    if (chosen.kind === 'needs_choice') {
      expect(chosen.meta.revision).toBe(2);
      expect(chosen.snapshot.starred).toEqual(['remote']);
    }
  });

  it('绑定已有同步码：以云端覆盖本地（不推送）', async () => {
    const remote = makeSnap({ settingsUpdatedAt: 900, starred: ['remote'], mistakes: [{ w: 'foo', wrong: 2, mode: 'EN_ZH', lastAt: 50, streak: 1 }] });
    const h = makeHarness({ local: makeSnap({ starred: ['local'] }), hasData: true });
    h.server.setRemote(3, remote);
    const out = await h.manager.completeBindExisting(CODE, {
      mergeWithLocal: false,
      probedMeta: { ...h.server.currentMeta(), revision: 3 },
      probedSnapshot: remote,
    });
    expect(out.kind).toBe('success');
    expect(h.server.putCalls).toBe(0);
    expect(h.applied).toHaveLength(1);
    expect(h.getLocal().starred).toEqual(['remote']);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 3, dirty: false, status: 'SUCCESS' });
  });

  it('绑定已有同步码：智能合并本地+云端并推送，未知字段透传', async () => {
    const remote = makeSnap({
      settingsUpdatedAt: 800,
      settings: { ...makeSnap().settings, dailyGoal: 50, nextSkipMastered: true, appMode: 'NEXT' },
      starred: ['remote'],
      nextData: { progress: { remote: 1 } },
    });
    const local = makeSnap({
      settingsUpdatedAt: 700,
      settings: { ...makeSnap().settings, dailyGoal: 40 },
      starred: ['local'],
    });
    const h = makeHarness({ local, hasData: true });
    h.server.setRemote(3, remote);
    const out = await h.manager.completeBindExisting(CODE, {
      mergeWithLocal: true,
      probedMeta: { ...h.server.currentMeta(), revision: 3 },
      probedSnapshot: remote,
    });
    expect(out.kind).toBe('success');
    expect(out.kind === 'success' && out.message).toContain('合并');
    expect(h.server.putCalls).toBe(1);
    expect(h.server.revision).toBe(4);
    expect(h.applied).toHaveLength(1);
    expect(h.getLocal().starred.sort()).toEqual(['local', 'remote']);
    expect(h.server.snapshot?.starred.sort()).toEqual(['local', 'remote']);
    expect(h.server.snapshot?.settings).toMatchObject({
      dailyGoal: 50,
      nextSkipMastered: true,
      appMode: 'NEXT',
    });
    expect(h.server.snapshot?.nextData).toEqual({ progress: { remote: 1 } });
    expect(h.manager.getState()).toMatchObject({
      lastRevision: 4,
      dirty: false,
      status: 'CONFLICT_RESOLVED',
      syncCode: CODE,
    });
  });
});

describe('CloudSyncManager · 同步 / 冲突 / 恢复', () => {
  async function bindFresh(local = makeSnap({ starred: ['local'] })): Promise<Harness> {
    const h = makeHarness({ local });
    const out = await h.manager.createNewSyncSpace();
    expect(out.kind).toBe('success');
    return h;
  }

  it('无本地改动且云端有新版本：整包替换本地（支持单端删除生效）', async () => {
    const h = await bindFresh(makeSnap({ starred: ['local'], settings: { ...makeSnap().settings, dailyGoal: 40 } }));
    // Android 端推送 rev2：取消星标、改设置、新增错题
    h.server.setRemote(
      2,
      makeSnap({
        settingsUpdatedAt: 2000,
        settings: { ...makeSnap().settings, dailyGoal: 55 },
        starred: [],
        mistakes: [{ w: 'foo', wrong: 1, mode: 'EN_ZH', lastAt: 100, streak: 0 }],
      }),
    );
    const out = await h.manager.syncNow();
    expect(out).toMatchObject({ kind: 'success', message: '已拉取云端最新进度', dataChanged: true });
    expect(h.applied).toHaveLength(1);
    expect(h.getLocal().starred).toEqual([]);
    expect(h.getLocal().settings?.dailyGoal).toBe(55);
    expect(h.getLocal().mistakes).toHaveLength(1);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 2, dirty: false, status: 'SUCCESS' });
  });

  it('本地有未上传改动且云端也前进：合并后以新 revision 推送', async () => {
    const h = await bindFresh();
    // 本地新增错题并标脏（防抖设很长，手动触发同步）
    h.setLocal({ ...h.getLocal(), mistakes: [{ w: 'localword', wrong: 1, mode: 'EN_ZH', lastAt: 300, streak: 0 }] });
    h.manager.markDirty();
    expect(h.manager.getState().dirty).toBe(true);
    h.server.setRemote(2, makeSnap({ starred: ['remote'], mistakes: [{ w: 'remoteword', wrong: 2, mode: 'EN_ZH', lastAt: 200, streak: 1 }] }));
    const out = await h.manager.syncNow();
    expect(out.kind).toBe('success');
    expect(out.kind === 'success' && out.message).toContain('合并');
    expect(h.server.revision).toBe(3);
    expect(h.getLocal().mistakes.map((m) => m.w).sort()).toEqual(['localword', 'remoteword']);
    expect(h.server.snapshot?.mistakes.map((m) => m.w).sort()).toEqual(['localword', 'remoteword']);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 3, dirty: false, status: 'CONFLICT_RESOLVED' });
  });

  it('409 冲突：用内联快照合并后以新 revision 重试成功', async () => {
    const h = await bindFresh();
    h.setLocal({ ...h.getLocal(), starred: ['local', 'newstar'] });
    h.manager.markDirty();
    h.server.setRemote(2, makeSnap({ starred: ['remote'] }));
    h.server.conflictOnce = 1; // 第一次 PUT 返回 409
    const out = await h.manager.syncNow();
    expect(out.kind).toBe('success');
    expect(h.server.putCalls).toBe(3); // create(1) + 合并推送冲突(2) + 重试成功(3)
    expect(h.server.revision).toBe(3);
    expect(h.server.snapshot?.starred.sort()).toEqual(['local', 'newstar', 'remote']);
    expect(h.manager.getState().dirty).toBe(false);
    expect(h.manager.getState().lastRevision).toBe(3);
  });

  it('409 重试次数用尽后报错并保留 dirty', async () => {
    const h = await bindFresh();
    h.setLocal({ ...h.getLocal(), starred: ['local', 'x'] });
    h.manager.markDirty();
    h.server.setRemote(2, makeSnap({ starred: ['remote'] }));
    h.server.conflictOnce = 10;
    const out = await h.manager.syncNow();
    expect(out).toEqual({ kind: 'error', message: '云端版本已变化，请重试' });
    expect(h.manager.getState().status).toBe('ERROR');
    expect(h.manager.getState().dirty).toBe(true);
  });

  it('以本地覆盖云端（force）与以云端覆盖本地', async () => {
    const h = await bindFresh(makeSnap({ starred: ['original'] }));
    h.setLocal({ ...h.getLocal(), starred: ['forced'] });
    h.manager.markDirty();
    const forced = await h.manager.overwriteCloudFromLocal();
    expect(forced.kind).toBe('success');
    expect(h.server.snapshot?.starred).toEqual(['forced']);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 2, dirty: false });

    // 云端另有更新；本地有 dirty 时仍强制覆盖本地
    h.server.setRemote(3, makeSnap({ starred: ['cloud'] }));
    h.setLocal({ ...h.getLocal(), starred: ['dirty-local'] });
    h.manager.markDirty();
    const pulled = await h.manager.overwriteLocalFromCloud();
    expect(pulled.kind).toBe('success');
    expect(h.getLocal().starred).toEqual(['cloud']);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 3, dirty: false });
  });

  it('回滚云端到上一版并恢复本地', async () => {
    const h = await bindFresh(makeSnap({ starred: ['v1'] }));
    h.setLocal({ ...h.getLocal(), starred: ['v2'] });
    h.manager.markDirty();
    await h.manager.syncNow();
    expect(h.server.snapshot?.starred).toEqual(['v2']);
    expect(h.server.revision).toBe(2);
    const out = await h.manager.rollbackCloudAndRestoreLocal();
    expect(out.kind).toBe('success');
    expect(out.kind === 'success' && out.message).toContain('回滚');
    expect(h.server.revision).toBe(3);
    expect(h.server.snapshot?.starred).toEqual(['v1']);
    expect(h.getLocal().starred).toEqual(['v1']);
    expect(h.manager.getState()).toMatchObject({ lastRevision: 3, dirty: false });
  });

  it('解除绑定：清除本地同步元数据但保留自动同步偏好', async () => {
    const h = await bindFresh();
    h.manager.setAutoSyncEnabled(false);
    await h.manager.unbind();
    expect(h.manager.getState()).toMatchObject({
      syncCode: null,
      status: 'DISABLED',
      dirty: false,
      autoSyncEnabled: false,
    });
    const stored = JSON.parse(h.storage.raw(CLOUD_SYNC_STORAGE_KEY)!) as Record<string, unknown>;
    expect(stored.syncCode).toBeNull();
    expect(stored.autoSyncEnabled).toBe(false);
  });
});

describe('CloudSyncManager · 自动同步触发', () => {
  it('markDirty 后按防抖自动推送；关闭自动同步后不推送', async () => {
    const local = makeSnap({ starred: ['a'] });
    const h = makeHarness({ local, debounceMs: 15 });
    await h.manager.createNewSyncSpace();
    h.setLocal({ ...h.getLocal(), starred: ['a', 'b'] });
    h.manager.markDirty();
    expect(h.manager.getState().dirty).toBe(true);
    await wait(60);
    expect(h.server.revision).toBe(2);
    expect(h.server.snapshot?.starred.sort()).toEqual(['a', 'b']);
    expect(h.manager.getState().dirty).toBe(false);

    h.manager.setAutoSyncEnabled(false);
    h.setLocal({ ...h.getLocal(), starred: ['a', 'b', 'c'] });
    h.manager.markDirty();
    await wait(60);
    expect(h.server.revision).toBe(2);
    expect(h.manager.getState().dirty).toBe(true);
    h.manager.dispose();
  });

  it('恢复前台检查按 2 分钟节流；online 时补传 dirty', async () => {
    let now = 10_000;
    const h = makeHarness({ local: makeSnap({ starred: ['a'] }), debounceMs: 60_000, now: () => now });
    await h.manager.createNewSyncSpace();
    // 刚同步过（lastCheckAt=now）：前台检查应被节流
    const metaBefore = h.server.getMetaCalls;
    h.manager.onForeground();
    await wait(10);
    expect(h.server.getMetaCalls).toBe(metaBefore);
    // 2 分钟后：检查 meta
    now += 120_001;
    h.manager.onForeground();
    await wait(20);
    expect(h.server.getMetaCalls).toBe(metaBefore + 1);
    // online 补传
    h.setLocal({ ...h.getLocal(), starred: ['a', 'online'] });
    h.manager.markDirty();
    h.manager.onOnline();
    await wait(20);
    expect(h.server.snapshot?.starred.sort()).toEqual(['a', 'online']);
    h.manager.dispose();
  });

  it('lastCheckAt 节流在重新加载后仍生效', async () => {
    const now = 1_000_000;
    const h = makeHarness({ local: makeSnap({ starred: ['a'] }), now: () => now });
    await h.manager.createNewSyncSpace();
    const h2 = makeHarness({ storage: h.storage, server: h.server, now: () => now + 60_000 });
    const before = h.server.getMetaCalls;
    h2.manager.onForeground();
    await wait(20);
    expect(h.server.getMetaCalls).toBe(before);
  });
});
