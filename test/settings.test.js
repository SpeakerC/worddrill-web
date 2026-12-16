import { test } from 'node:test';
import assert from 'node:assert';

import * as settings from '../public/js/settings.js';

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

function withStorage(fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const old = globalThis.localStorage;
  const storage = fakeStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  try {
    return fn(storage);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', { value: old, configurable: true });
    else delete globalThis.localStorage;
  }
}

test('设置默认值：目标、配额、自评、口音、语速、提醒', () => {
  withStorage(() => {
    assert.equal(settings.dailyGoal(), 30);
    assert.equal(settings.quickCount(), 50);
    assert.equal(settings.ttsEnabled(), true);
    assert.equal(settings.selfRatingEnabled(), false);
    assert.deepEqual(settings.dailyQuotas(), { new: 20, review: 30, mistake: 10 });
    assert.equal(settings.accent(), 'US');
    assert.equal(settings.speechRate(), 1);
    assert.equal(settings.reminderEnabled(), false);
    assert.equal(settings.reminderHour(), 20);
    assert.equal(settings.examDate(), 0);
    assert.equal(settings.examDaysLeft(), 0);
    assert.equal(settings.exampleAiEnabled(), false);
  });
});

test('设置范围收敛并写回 localStorage', () => {
  withStorage((storage) => {
    assert.equal(settings.setDailyGoal(1000), 200);
    assert.equal(settings.setDailyGoal(1), 5);
    assert.equal(settings.setQuickCount(999), 200);
    assert.equal(settings.setQuickCount(1), 5);

    const quotas = settings.setDailyQuotas({ new: 999, review: -5, mistake: 40 });
    assert.deepEqual(quotas, { new: 100, review: 0, mistake: 40 });

    assert.equal(settings.setAccent('uk'), 'UK');
    assert.equal(settings.setSpeechRate(1.3), 1);
    assert.equal(settings.setSpeechRate('0.75'), 0.75);
    assert.equal(settings.setReminderHour(99), 23);
    assert.equal(settings.setReminderHour(-1), 0);

    assert.equal(storage.getItem('worddrill.accent'), 'UK');
    assert.equal(storage.getItem('worddrill.quotaNew'), '100');
    assert.equal(storage.getItem('worddrill.quotaReview'), '0');
    assert.equal(storage.getItem('worddrill.speechRate'), '0.75');
  });
});

test('考试倒计时：设置名称与天数，到期后归零，填 0 清除', () => {
  withStorage(() => {
    const target = Date.now() + 10 * 86400000;
    const saved = settings.setExam('四级', target);
    assert.equal(saved.name, '四级');
    assert.equal(settings.examName(), '四级');
    assert.equal(settings.examDaysLeft(Date.now()), 10);

    assert.equal(settings.examDaysLeft(target + 1000), 0);
    const cleared = settings.setExam('', 0);
    assert.deepEqual(cleared, { name: '', date: 0 });
    assert.equal(settings.examDate(), 0);
  });
});

test('开关类设置可以切换并读回', () => {
  withStorage(() => {
    settings.setSelfRatingEnabled(true);
    settings.setExampleAiEnabled(true);
    settings.setReminderEnabled(true);
    settings.setTtsEnabled(false);
    settings.setSmartParseEnabled(true);
    settings.setRevealOptionMeanings(true);
    settings.setVaryDistractors(false);
    assert.equal(settings.selfRatingEnabled(), true);
    assert.equal(settings.exampleAiEnabled(), true);
    assert.equal(settings.reminderEnabled(), true);
    assert.equal(settings.ttsEnabled(), false);
    assert.equal(settings.smartParseEnabled(), true);
    assert.equal(settings.revealOptionMeanings(), true);
    assert.equal(settings.varyDistractors(), false);
  });
});