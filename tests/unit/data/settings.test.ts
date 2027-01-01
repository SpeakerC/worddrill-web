import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../../src/domain';
import { sanitizeSettings } from '../../../src/data/settings';

describe('settings · keepMistakesPermanently', () => {
  it('defaults to false (preserve auto-remove behavior) and accepts booleans only', () => {
    expect(SETTINGS_DEFAULTS.keepMistakesPermanently).toBe(false);
    expect(sanitizeSettings({}).keepMistakesPermanently).toBe(false);
    expect(sanitizeSettings({ keepMistakesPermanently: true }).keepMistakesPermanently).toBe(true);
    expect(sanitizeSettings({ keepMistakesPermanently: false }).keepMistakesPermanently).toBe(false);
    expect(sanitizeSettings({ keepMistakesPermanently: 'yes' }).keepMistakesPermanently).toBe(false);
    expect(sanitizeSettings({ keepMistakesPermanently: 1 }).keepMistakesPermanently).toBe(false);
    expect(sanitizeSettings({ keepMistakesPermanently: null }).keepMistakesPermanently).toBe(false);
  });

  it('missing field falls back to base (legacy settings / backup settings migrate safely)', () => {
    const base = { ...SETTINGS_DEFAULTS, keepMistakesPermanently: true };
    expect(sanitizeSettings({ dailyGoal: 40 }, base).keepMistakesPermanently).toBe(true);
    expect(sanitizeSettings({ dailyGoal: 40 }, base).dailyGoal).toBe(40);
    expect(sanitizeSettings({ keepMistakesPermanently: false }, base).keepMistakesPermanently).toBe(false);
  });
});
