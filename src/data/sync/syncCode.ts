/**
 * WordDrill 云同步码（v1 协议，对齐 Android `SyncCode.kt` 与 `WEB_INTEGRATION.md` §2）。
 *
 * 字符表 32 字符（剔除 0/O/1/I）；标准格式 `WD-XXXX-XXXX-XXXX-XXXX-XXXX`；
 * 20 字符载荷去重后至少 6 个不同字符；原始码仅作为 Bearer Token 传给服务端。
 */

export const SYNC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SYNC_PATTERN = /^WD[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$/;
const MIN_DISTINCT_CHARS = 6;

/** 规范化同步码：去空白/连字符、转大写、校验格式与熵；失败返回 null。 */
export function normalizeSyncCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw).replace(/[\s-]+/g, '').toUpperCase();
  if (!SYNC_PATTERN.test(cleaned)) return null;
  const body = cleaned.slice(2);
  if (new Set(body).size < MIN_DISTINCT_CHARS) return null;
  return `WD-${body.match(/.{4}/g)!.join('-')}`;
}

/** 生成 100-bit 高熵同步码；256 是 32 的整数倍，`bytes[i] & 31` 无模偏差。 */
export function generateSyncCode(): string {
  const bytes = new Uint8Array(20);
  for (;;) {
    globalThis.crypto.getRandomValues(bytes);
    let body = '';
    for (let i = 0; i < 20; i++) body += SYNC_ALPHABET[bytes[i]! & 31];
    if (new Set(body).size >= MIN_DISTINCT_CHARS) {
      return `WD-${body.match(/.{4}/g)!.join('-')}`;
    }
  }
}

/** 界面脱敏：`WD-XXXX-••••-••••-••••-XXXX`（仅首尾两组可见）。 */
export function maskSyncCode(canonical: string): string {
  const normalized = normalizeSyncCode(canonical);
  if (!normalized) return 'WD-••••';
  const parts = normalized.split('-');
  return `WD-${parts[1]}-••••-••••-••••-${parts[5]}`;
}
