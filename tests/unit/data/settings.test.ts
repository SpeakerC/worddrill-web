import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../../src/domain';
import { sanitizeSettings } from '../../../src/data/settings';

describe('settings · keepMistakesForever', () => {
  it('defaults to false (preserve auto-remove behavior) and accepts booleans only', () => {
    expect(SETTINGS_DEFAULTS.keepMistakesForever).toBe(false);
    expect(sanitizeSettings({}).keepMistakesForever).toBe(false);
    expect(sanitizeSettings({ keepMistakesForever: true }).keepMistakesForever).toBe(true);
    expect(sanitizeSettings({ keepMistakesForever: false }).keepMistakesForever).toBe(false);
    expect(sanitizeSettings({ keepMistakesForever: 'yes' }).keepMistakesForever).toBe(false);
    expect(sanitizeSettings({ keepMistakesForever: 1 }).keepMistakesForever).toBe(false);
    expect(sanitizeSettings({ keepMistakesForever: null }).keepMistakesForever).toBe(false);
  });

  it('missing field falls back to base (legacy settings / backup settings migrate safely)', () => {
    const base = { ...SETTINGS_DEFAULTS, keepMistakesForever: true };
    expect(sanitizeSettings({ dailyGoal: 40 }, base).keepMistakesForever).toBe(true);
    expect(sanitizeSettings({ dailyGoal: 40 }, base).dailyGoal).toBe(40);
    expect(sanitizeSettings({ keepMistakesForever: false }, base).keepMistakesForever).toBe(false);
  });
});
