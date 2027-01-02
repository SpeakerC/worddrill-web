import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCollocationQuizItems,
  buildPhraseFlashcardItems,
  computePhraseFilterCounts,
  createSeededRandom,
  parseCollocations,
  parsePhraseGroups,
} from '../../../src/domain';
import { __resetDbForTests } from '../../../src/data/idb';
import {
  __resetPhraseStoreForTests,
  recordPhraseAnswer,
  restorePhraseSnapshot,
  setPhraseStarred,
  getPhraseProgressMap,
} from '../../../src/data/phraseStore';
import {
  __resetNextStoreForTests,
  mergeNextDataPayloads,
  recordNextAttempt,
  undoNextAttempt,
  removeNextMistake,
  restoreNextMistake,
  getNextStoreSnapshot,
} from '../../../src/data/nextStore';

const DATA_DIR = path.resolve(process.cwd(), 'public', 'data');

describe('collocations & phrase flashcards', () => {
  const collocations = parseCollocations(
    fs.readFileSync(path.join(DATA_DIR, 'collocations.json'), 'utf8'),
  );
  const groups = parsePhraseGroups(
    fs.readFileSync(path.join(DATA_DIR, 'phrase_groups.json'), 'utf8'),
  );

  it('loads real collocations.json cleanly and generates valid 4-option items', () => {
    expect(collocations.length).toBeGreaterThan(20);
    const items = buildCollocationQuizItems(collocations, 8, 'ALL', {
      random: createSeededRandom(9),
    });
    expect(items).toHaveLength(8);
    for (const item of items) {
      expect(item.mode).toBe('COLLOCATION');
      expect(item.options).toHaveLength(4);
      expect(item.options[item.correctOption]).toBe(item.answer);
      expect(item.phraseKey).toBeTruthy();
      expect(item.word.id).toBeLessThan(0);
    }
  });

  it('builds phrase flashcards and computes filter counts', () => {
    const counts = computePhraseFilterCounts(collocations, groups, 'ALL', 'ALL');
    expect(counts.total).toBeGreaterThan(collocations.length);
    const cards = buildPhraseFlashcardItems(collocations, groups, 6, 'ALL', 'ALL', {
      random: createSeededRandom(3),
    });
    expect(cards).toHaveLength(6);
    expect(cards.every((c) => c.flashcard && c.mode === 'PHRASE_FLASHCARD')).toBe(true);
  });
});

describe('phraseStore & nextStore', () => {
  beforeEach(async () => {
    await __resetDbForTests({ memory: true });
    __resetPhraseStoreForTests();
    __resetNextStoreForTests();
  });

  it('records, stars, and restores phrase progress', async () => {
    const snap = await recordPhraseAnswer('col_1', 'collocation', 'VERB', false, 100);
    expect(getPhraseProgressMap().get('col_1')?.wrongCount).toBe(1);
    await setPhraseStarred('col_1', 'collocation', 'VERB', true);
    expect(getPhraseProgressMap().get('col_1')?.starred).toBe(true);
    await restorePhraseSnapshot(snap);
    expect(getPhraseProgressMap().has('col_1')).toBe(false);
  });

  it('records, undoes, removes and restores Next progress & mistakes', async () => {
    const { previous } = await recordNextAttempt(
      {
        id: 'att_1',
        sessionId: 'sess_1',
        mode: 'TODAY',
        senseId: 's_1',
        kind: 'MEANING',
        correct: false,
        day: '2027-01-02',
        timeMs: 1000,
        choice: 'wrong',
        elapsedMs: 420,
      },
      'LEVEL_UP',
      false,
    );
    expect(previous).toBeNull();
    expect(getNextStoreSnapshot().progress.get('s_1')?.mistakeActive).toBe(true);

    const removed = await removeNextMistake('s_1');
    expect(removed?.mistakeActive).toBe(true);
    expect(getNextStoreSnapshot().progress.get('s_1')?.mistakeActive).toBe(false);

    await restoreNextMistake(removed!);
    expect(getNextStoreSnapshot().progress.get('s_1')?.mistakeActive).toBe(true);

    await undoNextAttempt('att_1', 's_1', null);
    expect(getNextStoreSnapshot().progress.has('s_1')).toBe(false);
  });

  it('merges nextData payloads by updatedAt / earliest favorite / attempt dedup', () => {
    const merged = mergeNextDataPayloads(
      {
        progress: [{ senseId: 's1', level: 2, dueDay: '2027-01-03', scheduledDay: '2027-01-02', mistakeActive: false, streak: 0, lastKind: 'FLASH', updatedAt: 200 }],
        favorites: [{ wordId: 'w1', createdAt: 500 }],
        attempts: [{ id: 'a1', sessionId: 's', mode: 'TODAY', senseId: 's1', kind: 'FLASH', correct: true, day: '2027-01-02', timeMs: 200, choice: 'know', elapsedMs: 100 }],
      },
      {
        progress: [{ senseId: 's1', level: 5, dueDay: '2027-01-10', scheduledDay: '2027-01-02', mistakeActive: false, streak: 0, lastKind: 'MEANING', updatedAt: 500 }],
        favorites: [{ wordId: 'w1', createdAt: 200 }],
        attempts: [
          { id: 'a1', sessionId: 's', mode: 'TODAY', senseId: 's1', kind: 'FLASH', correct: true, day: '2027-01-02', timeMs: 200, choice: 'know', elapsedMs: 100 },
          { id: 'a2', sessionId: 's', mode: 'TODAY', senseId: 's1', kind: 'MEANING', correct: true, day: '2027-01-02', timeMs: 500, choice: 'def', elapsedMs: 300 },
        ],
      },
    );
    expect(merged?.progress[0]?.level).toBe(5);
    expect(merged?.favorites[0]?.createdAt).toBe(200);
    expect(merged?.attempts).toHaveLength(2);
  });
});
