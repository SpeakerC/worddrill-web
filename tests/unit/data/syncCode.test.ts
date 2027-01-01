import { describe, expect, it } from 'vitest';
import {
  SYNC_ALPHABET,
  generateSyncCode,
  maskSyncCode,
  normalizeSyncCode,
} from '../../../src/data/sync/syncCode';

describe('云同步码（对齐 Android SyncCode.kt）', () => {
  it('normalize：去除空白/连字符、转大写并格式化为 5 组 4 位', () => {
    expect(normalizeSyncCode('wd-abcd-efgh-jklm-npqr-stuv')).toBe('WD-ABCD-EFGH-JKLM-NPQR-STUV');
    expect(normalizeSyncCode('  WDABCDEFGHJKLMNPQRSTUV  ')).toBe('WD-ABCD-EFGH-JKLM-NPQR-STUV');
  });

  it('normalize：拒绝非法字符、长度错误、弱重复与 0/O/1/I', () => {
    expect(normalizeSyncCode('')).toBeNull();
    expect(normalizeSyncCode('WD-ABCD-EFGH-JKLM-NPQR-STU')).toBeNull();
    expect(normalizeSyncCode('WD-ABCD-EFGH-JKLM-NPQR-STUVW')).toBeNull();
    expect(normalizeSyncCode('WD-ABCD-EFGH-JKLM-NPQR-STU0')).toBeNull();
    expect(normalizeSyncCode('WD-ABCD-EFGH-JKLM-NPQR-STUI')).toBeNull();
    expect(normalizeSyncCode('WD-AAAA-AAAA-AAAA-AAAA-AAAA')).toBeNull(); // 去重后仅 1 个字符
    expect(normalizeSyncCode('WD-AAAA-BBBB-AAAA-BBBB-AAAA')).toBeNull(); // 仅 2 个字符
    expect(normalizeSyncCode('WD-AAAA-BBBB-CCCC-AAAA-BBBB')).toBeNull(); // 仅 3 个
  });

  it('normalize：恰好 6 个不同字符通过（边界）', () => {
    // 载荷 20 字符，使用 A/B/C/D/E/F 六种字符
    expect(normalizeSyncCode('WD-ABCDEF-ABCDEF-ABCDEF-AB')).toBe('WD-ABCD-EFAB-CDEF-ABCD-EFAB');
  });

  it('generate：100-bit 随机码始终合法且不重复', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = generateSyncCode();
      expect(normalizeSyncCode(code)).toBe(code);
      expect(code).toMatch(/^WD(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/);
      expect(code.replace(/-/g, '').slice(2).length).toBe(20);
      for (const ch of code.replace(/-/g, '').slice(2)) expect(SYNC_ALPHABET.includes(ch)).toBe(true);
      seen.add(code);
    }
    expect(seen.size).toBe(200);
  });

  it('mask：仅显示首尾两组；非法码显示占位', () => {
    expect(maskSyncCode('WD-ABCD-EFGH-JKLM-NPQR-STUV')).toBe('WD-ABCD-••••-••••-••••-STUV');
    expect(maskSyncCode('not-a-code')).toBe('WD-••••');
  });
});
