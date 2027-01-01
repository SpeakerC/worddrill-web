/**
 * WordDrill 云同步 HTTP 客户端（v1 协议；对齐 Android `CloudSyncClient.kt` 与 `WEB_INTEGRATION.md` §7.1）。
 *
 * 约束：
 * - 请求体发送明文 UTF-8 JSON（不做 gzip），单次 <= 5 MiB；
 * - 请求头携带 `Authorization: Bearer <同步码>`、`X-WordDrill-Client: web`、`X-WordDrill-Device`；
 * - 所有响应 `cache: no-store`；超时 20s；409 由上层合并重试。
 */

import { normalizeSyncCode } from './syncCode';

export const DEFAULT_SYNC_BASE_URL = 'https://wdsync.mteacase.dpdns.org';
export const MAX_SYNC_PAYLOAD_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

export interface CloudSyncMeta {
  revision: number;
  updatedAt: number;
  schemaVersion: number;
  payloadBytes: number;
  sha256: string;
  deviceName: string;
  clientPlatform: 'android' | 'web' | 'unknown';
  hasPrev: boolean;
  prevRevision: number | null;
  prevUpdatedAt: number | null;
}

export type MetaResult =
  | { kind: 'found'; meta: CloudSyncMeta }
  | { kind: 'not_found' }
  | { kind: 'error'; status: number; code?: string; message: string };

export type SnapshotResult<T = Record<string, unknown>> =
  | { kind: 'found'; meta: CloudSyncMeta; snapshot: T }
  | { kind: 'not_found' }
  | { kind: 'error'; status: number; code?: string; message: string };

export type PushResult<T = Record<string, unknown>> =
  | { kind: 'ok'; meta: CloudSyncMeta }
  | { kind: 'conflict'; meta: CloudSyncMeta | null; snapshot: T | null }
  | { kind: 'error'; status: number; code?: string; message: string };

export type RollbackResult<T = Record<string, unknown>> =
  | { kind: 'ok'; meta: CloudSyncMeta; snapshot: T }
  | { kind: 'no_previous' }
  | { kind: 'conflict'; meta: CloudSyncMeta | null }
  | { kind: 'error'; status: number; code?: string; message: string };

export interface SyncTransport {
  isConfigured(): boolean;
  getMeta(syncCode: string): Promise<MetaResult>;
  getSnapshot<T = Record<string, unknown>>(syncCode: string): Promise<SnapshotResult<T>>;
  putSnapshot<T = Record<string, unknown>>(
    syncCode: string,
    baseRevision: number,
    snapshot: T,
    force?: boolean,
  ): Promise<PushResult<T>>;
  rollback<T = Record<string, unknown>>(
    syncCode: string,
    expectedRevision?: number,
  ): Promise<RollbackResult<T>>;
}

/** 浏览器/系统信息压缩为可见 ASCII 设备名（<=64 字符）。 */
export function getWebDeviceName(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iOS'
          : 'Web';
  return `${browser} / ${os}`.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64) || 'Web';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMeta(raw: unknown): CloudSyncMeta {
  const src = isRecord(raw) ? raw : {};
  const int = (v: unknown, fb = 0): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fb;
  return {
    revision: int(src.revision),
    updatedAt: int(src.updatedAt),
    schemaVersion: int(src.schemaVersion),
    payloadBytes: int(src.payloadBytes),
    sha256: typeof src.sha256 === 'string' ? src.sha256 : '',
    deviceName: typeof src.deviceName === 'string' ? src.deviceName : '',
    clientPlatform:
      src.clientPlatform === 'android' || src.clientPlatform === 'web' ? src.clientPlatform : 'unknown',
    hasPrev: src.hasPrev === true,
    prevRevision:
      typeof src.prevRevision === 'number' && Number.isFinite(src.prevRevision)
        ? Math.trunc(src.prevRevision)
        : null,
    prevUpdatedAt:
      typeof src.prevUpdatedAt === 'number' && Number.isFinite(src.prevUpdatedAt)
        ? Math.trunc(src.prevUpdatedAt)
        : null,
  };
}

export class WordDrillSyncClient implements SyncTransport {
  private readonly baseUrl: string;
  private readonly deviceName: string;

  constructor(baseUrl = DEFAULT_SYNC_BASE_URL, deviceName = getWebDeviceName()) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.deviceName =
      deviceName.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64) || 'Web';
  }

  isConfigured(): boolean {
    return this.baseUrl.startsWith('https://') || this.baseUrl.startsWith('http://');
  }

  private async request(
    syncCode: string,
    method: 'GET' | 'PUT' | 'POST',
    endpoint: 'meta' | 'snapshot' | 'rollback',
    payload?: unknown,
  ): Promise<
    | { ok: true; status: number; data: Record<string, unknown> }
    | { ok: false; status: number; code?: string; message: string; data?: Record<string, unknown> }
  > {
    const code = normalizeSyncCode(syncCode);
    if (!code) {
      return { ok: false, status: 0, code: 'INVALID_SYNC_CODE', message: '同步码格式不正确，请核对后重试' };
    }
    if (!this.isConfigured()) {
      return { ok: false, status: 0, message: '云同步服务尚未配置' };
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${code}`,
      'X-WordDrill-Client': 'web',
      'X-WordDrill-Device': this.deviceName,
    };

    let body: string | undefined;
    if (payload !== undefined) {
      body = JSON.stringify(payload);
      const byteLength = new TextEncoder().encode(body).byteLength;
      if (byteLength > MAX_SYNC_PAYLOAD_BYTES) {
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: '同步数据超过 5 MiB 上限，无法上传',
        };
      }
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/sync/${endpoint}`, {
        method,
        headers,
        body,
        cache: 'no-store',
        signal: controller.signal,
      });
      const text = await res.text();
      let data: Record<string, unknown> = {};
      try {
        const parsed: unknown = text ? JSON.parse(text) : {};
        if (isRecord(parsed)) data = parsed;
      } catch {
        /* 非 JSON 响应按空对象处理 */
      }
      if (res.ok) return { ok: true, status: res.status, data };
      return {
        ok: false,
        status: res.status,
        code: typeof data.error === 'string' ? data.error : undefined,
        message: typeof data.message === 'string' && data.message ? data.message : httpError(res.status, typeof data.error === 'string' ? data.error : undefined),
        data,
      };
    } catch (err) {
      const name = isRecord(err) && typeof err.name === 'string' ? err.name : '';
      const msg =
        name === 'AbortError'
          ? '同步请求超时，请检查网络后重试'
          : '网络连接失败，请检查网络后重试';
      return { ok: false, status: 0, message: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async getMeta(syncCode: string): Promise<MetaResult> {
    const res = await this.request(syncCode, 'GET', 'meta');
    if (res.ok) return { kind: 'found', meta: parseMeta(res.data) };
    if (res.status === 404 && res.code === 'VAULT_NOT_FOUND') return { kind: 'not_found' };
    return { kind: 'error', status: res.status, code: res.code, message: res.message };
  }

  async getSnapshot<T = Record<string, unknown>>(syncCode: string): Promise<SnapshotResult<T>> {
    const res = await this.request(syncCode, 'GET', 'snapshot');
    if (res.ok) {
      return {
        kind: 'found',
        meta: parseMeta(res.data.meta),
        snapshot: (isRecord(res.data.snapshot) ? res.data.snapshot : {}) as T,
      };
    }
    if (res.status === 404 && res.code === 'VAULT_NOT_FOUND') return { kind: 'not_found' };
    return { kind: 'error', status: res.status, code: res.code, message: res.message };
  }

  async putSnapshot<T = Record<string, unknown>>(
    syncCode: string,
    baseRevision: number,
    snapshot: T,
    force = false,
  ): Promise<PushResult<T>> {
    const res = await this.request(syncCode, 'PUT', 'snapshot', { baseRevision, force, snapshot });
    if (res.ok) return { kind: 'ok', meta: parseMeta(res.data.meta) };
    if (res.status === 409) {
      const data = res.data ?? {};
      return {
        kind: 'conflict',
        meta: isRecord(data.meta) ? parseMeta(data.meta) : null,
        snapshot: isRecord(data.snapshot) ? (data.snapshot as T) : null,
      };
    }
    return { kind: 'error', status: res.status, code: res.code, message: res.message };
  }

  async rollback<T = Record<string, unknown>>(
    syncCode: string,
    expectedRevision?: number,
  ): Promise<RollbackResult<T>> {
    const payload = expectedRevision && expectedRevision > 0 ? { expectedRevision } : {};
    const res = await this.request(syncCode, 'POST', 'rollback', payload);
    if (res.ok) {
      return {
        kind: 'ok',
        meta: parseMeta(res.data.meta),
        snapshot: (isRecord(res.data.snapshot) ? res.data.snapshot : {}) as T,
      };
    }
    if (res.status === 404 && res.code === 'NO_PREVIOUS_SNAPSHOT') return { kind: 'no_previous' };
    if (res.status === 409) {
      const data = res.data ?? {};
      return { kind: 'conflict', meta: isRecord(data.meta) ? parseMeta(data.meta) : null };
    }
    return { kind: 'error', status: res.status, code: res.code, message: res.message };
  }
}

function httpError(status: number, code?: string): string {
  if (status === 400 && code === 'INVALID_BODY') return '同步请求格式无效，请稍后重试';
  if (status === 401) return '同步码无效，请核对后重试';
  if (status === 404 && code === 'VAULT_NOT_FOUND') return '云端暂无数据';
  if (status === 404) return '云同步接口路径异常，请检查服务配置';
  if (status === 409) return '云端版本已变化，请重试';
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') return '同步数据超过 5 MiB 上限，无法上传';
  if (status >= 500) return '云同步服务暂时不可用，请稍后重试';
  return `同步请求失败（${status}）`;
}

/** 服务端错误码 -> 中文提示。 */
export function syncErrorText(status: number, code?: string): string {
  return httpError(status, code);
}
