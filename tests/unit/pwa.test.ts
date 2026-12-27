import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from '../../src/pwa';

describe('PWA chunk 错误识别（发版后旧 chunk 404 自动恢复）', () => {
  it('matches Vite / browser dynamic import and CSS preload failures', () => {
    expect(isChunkLoadError('Unable to preload CSS for https://x/assets/ReviewPage-ezC7PgoG.css')).toBe(true);
    expect(isChunkLoadError('Failed to fetch dynamically imported module: https://x/assets/ReviewPage-DQunNHWL.js')).toBe(true);
    expect(isChunkLoadError('Importing a module script failed.')).toBe(true);
    expect(isChunkLoadError('error loading dynamically imported module')).toBe(true);
    expect(isChunkLoadError('Loading chunk ReviewPage failed.')).toBe(true);
    expect(isChunkLoadError('Loading CSS chunk ReviewPage failed.')).toBe(true);
    expect(isChunkLoadError('ChunkLoadError: Loading chunk 12 failed')).toBe(true);
  });

  it('ignores unrelated runtime errors', () => {
    expect(isChunkLoadError('Cannot read properties of undefined (reading foo)')).toBe(false);
    expect(isChunkLoadError('TypeError: fetch failed')).toBe(false);
    expect(isChunkLoadError('')).toBe(false);
  });
});
