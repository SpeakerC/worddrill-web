/**
 * 大词库回归：使用真实内置词库（约 8.4k 词）验证：
 *  - Confuse.Pool 构建一次即可复用；形近检索不出现 O(n²) 全表比较；
 *  - 优化后的形近判定与逐对 DL 朴素公式结果完全一致；
 *  - 12 种题型在大词库下都能稳定产出合法题目；
 *  - 同一 seed 的 MIXED 构建完全可复现。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRACTICE_MODE_META, createSeededRandom, createWord, type Word } from './models';
import {
  Pool,
  areConfusable,
  damerauLevenshtein,
  hasConfusablePartner,
  isValidWord,
  normalizeWord,
  pickConfusablePartners,
  pickDistractors,
  sameFamily,
} from './confusable';
import { QuizEngine } from './quizEngine';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(HERE, '../../public/data');

interface RawWord {
  w?: string;
  pos?: string;
  m?: string;
  us?: string;
  uk?: string;
  ex?: string;
  ph?: string;
}

function loadWords(file: string, bookId: number, idBase: number): Word[] {
  const raw = JSON.parse(readFileSync(resolve(DATA_DIR, file), 'utf8')) as RawWord[];
  return raw.map((r, i) =>
    createWord({
      id: idBase + i,
      bookId,
      ord: i + 1,
      word: String(r.w ?? ''),
      pos: String(r.pos ?? ''),
      meaning: String(r.m ?? ''),
      example: String(r.ex ?? ''),
      phoneticUs: String(r.us ?? ''),
      phoneticUk: String(r.uk ?? ''),
      phrases: String(r.ph ?? ''),
    }),
  );
}

function commonSuffix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i += 1;
  return i;
}

/** Naive reference used to verify the optimized predicate (1:1 Kotlin formula). */
function naiveAreConfusable(a: Word, b: Word): boolean {
  if (a.id === b.id) return false;
  const na = normalizeWord(a.word);
  const nb = normalizeWord(b.word);
  if (na === nb || !isValidWord(a.word) || !isValidWord(b.word)) return false;
  const la = na.length;
  const lb = nb.length;
  if (la < 3 || lb < 3 || Math.abs(la - lb) > 2) return false;
  if (sameFamily(na, nb)) return false;
  const dl = damerauLevenshtein(na, nb);
  if (dl === 1) return true;
  if (dl === 2 && Math.min(la, lb) >= 4) return na[0] === nb[0] || commonSuffix(na, nb) >= 2;
  return false;
}

describe('large word bank (~8.4k words)', () => {
  const w3500 = loadWords('words3500.json', 1, 1);
  const wCet4 = loadWords('words_cet4.json', 2, 10001);
  const all = [...w3500, ...wCet4];

  it('loads the real word banks', () => {
    expect(w3500.length).toBeGreaterThan(3500);
    expect(wCet4.length).toBeGreaterThan(4000);
    expect(all.length).toBeGreaterThan(8000);
    expect(new Set(all.map((w) => w.id)).size).toBe(all.length);
  });

  it('optimized areConfusable matches the naive DL formula across the bank', () => {
    const pool = new Pool(all);
    let checked = 0;
    let positives = 0;
    // Deterministic sample: every 60th target x all near candidates + some far pairs.
    for (let idx = 0; idx < all.length; idx += 60) {
      const target = all[idx]!;
      const entry = pool.entryOf(target)!;
      for (const candidate of pool.nearValidEntries(entry)) {
        const got = areConfusable(target, candidate.word);
        const want = naiveAreConfusable(target, candidate.word);
        if (got !== want) {
          throw new Error(`confusable mismatch: ${target.word} vs ${candidate.word.word} got=${got} want=${want}`);
        }
        checked += 1;
        if (want) positives += 1;
      }
      for (let k = 0; k < 10; k++) {
        const candidate = all[(idx * 37 + k * 101) % all.length]!;
        const got = areConfusable(target, candidate);
        const want = naiveAreConfusable(target, candidate);
        if (got !== want) {
          throw new Error(`far mismatch: ${target.word} vs ${candidate.word} got=${got} want=${want}`);
        }
        checked += 1;
        if (want) positives += 1;
      }
    }
    expect(checked).toBeGreaterThan(50_000);
    expect(positives).toBeGreaterThan(100);
  }, 30_000);

  it('Pool indexes once and answers partner/distractor queries quickly', () => {
    const pool = new Pool(all);
    expect(pool.entries).toHaveLength(all.length);
    // Spot checks on real words (sorted by DL/ortho; partner selection is bounded).
    for (const idx of [0, 100, 500, 1000, 2000, 3000, 4000, 6000, 8000]) {
      const word = all[idx]!;
      const partners = pickConfusablePartners(word, pool, 3);
      expect(partners.length).toBeLessThanOrEqual(3);
      for (const p of partners) {
        expect(p.id).not.toBe(word.id);
        expect(areConfusable(word, p)).toBe(true);
      }
      // Sorted by DL asc, then ortho desc (cannot easily assert ord tie here).
      for (let i = 1; i < partners.length; i++) {
        const prevDl = damerauLevenshtein(normalizeWord(word.word), normalizeWord(partners[i - 1]!.word));
        const curDl = damerauLevenshtein(normalizeWord(word.word), normalizeWord(partners[i]!.word));
        expect(prevDl).toBeLessThanOrEqual(curDl);
      }
      const dist = pickDistractors(word, pool, 'EN_ZH', 3, createSeededRandom(idx + 1), true);
      expect(dist.length).toBeLessThanOrEqual(3);
      for (const d of dist) {
        expect(d.id).not.toBe(word.id);
        expect(isValidWord(d.word)).toBe(true);
      }
    }
  }, 30_000);

  it('hasConfusablePartner over the whole bank finishes in reasonable time', () => {
    const pool = new Pool(all);
    const started = performance.now();
    const pairs: Word[] = [];
    for (const word of all) {
      if (hasConfusablePartner(word, pool)) pairs.push(word);
    }
    const elapsed = performance.now() - started;
    // Real result: a large share of the bank has at least one confusable partner.
    expect(pairs.length).toBeGreaterThan(1000);
    expect(pairs.length).toBeLessThan(all.length);
    // The indexed scan takes ~1.5-2s on a dev laptop; allow generous headroom.
    expect(elapsed).toBeLessThan(15_000);

    // Cross-check a sample against the full partner search (exact same boolean).
    for (let i = 0; i < pairs.length; i += Math.ceil(pairs.length / 50)) {
      const word = pairs[i]!;
      expect(pickConfusablePartners(word, pool, 1).length).toBe(1);
      expect(hasConfusablePartner(word, pool)).toBe(true);
    }
  }, 45_000);

  it('builds CONFUSABLE, MIXED and EN_ZH sessions from the full bank', () => {
    const pool = new Pool(all);
    const confusable = QuizEngine.build(all, all, 10, 'CONFUSABLE', createSeededRandom(1));
    expect(confusable).toHaveLength(10);
    for (const item of confusable) {
      expect(item.mode).toBe('CONFUSABLE');
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      expect(item.options[item.correctOption]).toBe(item.answer);
      expect(item.confusablePartner).not.toBeNull();
      expect(areConfusable(item.word, item.confusablePartner!)).toBe(true);
    }

    const mixedA = QuizEngine.build(all, all, 20, 'MIXED', createSeededRandom(2));
    const mixedB = QuizEngine.build(all, all, 20, 'MIXED', createSeededRandom(2));
    expect(mixedA).toHaveLength(20);
    // Same seed -> same selection, modes and option text.
    expect(mixedB.map((it) => [it.word.id, it.mode, it.options])).toEqual(
      mixedA.map((it) => [it.word.id, it.mode, it.options]),
    );
    for (const item of mixedA) {
      expect(item.mode).toBe(QuizEngine.pickMixed(item.word, true, true));
      expect(item.mode).not.toBe('MIXED');
      if (item.mode === 'LISTEN_SPELL' || item.mode === 'LISTEN_ZH') {
        expect(PRACTICE_MODE_META[item.mode].needsTts).toBe(true);
      }
      if (item.spell) expect(item.options).toEqual([]);
      else {
        expect(item.options).toHaveLength(4);
        expect(new Set(item.options).size).toBe(4);
        expect(item.options[item.correctOption]).toBe(item.answer);
      }
    }

    const enZh = QuizEngine.build(all, all, 10, 'EN_ZH', createSeededRandom(3));
    expect(enZh).toHaveLength(10);
    for (const item of enZh) {
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      expect(item.answer).toBe(item.options[item.correctOption]);
    }
  }, 45_000);

  it('reuses a Pool instance across repeated partner/distractor lookups', () => {
    const pool = new Pool(all);
    const sample = [all[10]!, all[200]!, all[2000]!, all[5000]!, all[8000]!];
    const started = performance.now();
    for (let round = 0; round < 3; round++) {
      for (const word of sample) {
        expect(hasConfusablePartner(word, pool)).toBe(
          pickConfusablePartners(word, pool, 1).length > 0,
        );
        pickDistractors(word, pool, 'ZH_EN', 3, createSeededRandom(round + 1), true);
        pickDistractors(word, pool, 'EN_ZH', 3, createSeededRandom(round + 1), true);
      }
    }
    // 30 queries on a prebuilt pool: should stay well under a few seconds.
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 30_000);
});
