/**
 * WordDrill Next · 调度与规划引擎（1:1 移植 Android `domain/next/NextStudyEngine.kt` v2.2.6）。
 */

import { shuffled, type RandomFn } from '../models';
import type { NextCatalog } from './nextCatalog';
import {
  hasEnglishDefinition,
  isRareSense,
  parseNextCefrLevel,
  type NextAttempt,
  type NextCard,
  type NextCefrLevel,
  type NextFlashMastery,
  type NextKind,
  type NextPracticeMode,
  type NextProgress,
  type NextQuestion,
  type NextSense,
} from './nextModels';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export const NextDays = {
  todayIso(nowMs: number = Date.now()): string {
    const d = new Date(nowMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  addDays(isoDay: string, days: number): string {
    const parts = isoDay.split('-').map((p) => Number(p));
    const y = parts[0] ?? 1970;
    const m = (parts[1] ?? 1) - 1;
    const day = parts[2] ?? 1;
    const d = new Date(y, m, day);
    d.setDate(d.getDate() + days);
    const ny = d.getFullYear();
    const nm = String(d.getMonth() + 1).padStart(2, '0');
    const nd = String(d.getDate()).padStart(2, '0');
    return `${ny}-${nm}-${nd}`;
  },

  recentDays(todayIso: string, count: number): string[] {
    const safe = Math.max(0, Math.trunc(count));
    const out: string[] = [];
    for (let i = 0; i < safe; i++) {
      out.push(NextDays.addDays(todayIso, i + 1 - safe));
    }
    return out;
  },
};

export const NextScheduler = {
  intervals: [1, 1, 2, 4, 7, 15, 30, 60] as const,
  masteredLevel: 7,

  setLevel(
    state: NextProgress,
    level: number,
    today: string,
    nowMs: number = Date.now(),
  ): NextProgress {
    const clamped = Math.max(0, Math.min(NextScheduler.masteredLevel, Math.trunc(level)));
    const interval = NextScheduler.intervals[clamped] ?? 60;
    return {
      ...state,
      level: clamped,
      // L7 已掌握不再排期（对齐 Android bf61d3f）
      dueDay: clamped === NextScheduler.masteredLevel ? null : NextDays.addDays(today, interval),
      scheduledDay: today,
      updatedAt: nowMs,
    };
  },

  after(
    current: NextProgress,
    attempt: NextAttempt,
    flashMastery: NextFlashMastery = 'LEVEL_UP',
    keepMistakesPermanently: boolean = false,
  ): NextProgress {
    const next = Math.min(NextScheduler.masteredLevel, current.level + 1);
    const base: NextProgress = {
      ...current,
      lastKind: attempt.kind,
      updatedAt: attempt.timeMs,
    };
    if (attempt.kind === 'PHRASE') return base;
    if (attempt.kind === 'FLASH' && attempt.correct) {
      const targetLevel = flashMastery === 'MASTERED' ? NextScheduler.masteredLevel : next;
      return NextScheduler.setLevel(base, targetLevel, attempt.day, attempt.timeMs);
    }

    let state: NextProgress;
    if (attempt.kind === 'FLASH') {
      state = base;
    } else if (!attempt.correct) {
      state = { ...base, mistakeActive: true, streak: 0 };
    } else if (!base.mistakeActive) {
      state = base;
    } else if (keepMistakesPermanently) {
      state = { ...base, streak: Math.min(2, base.streak + 1) };
    } else if (base.streak === 0) {
      state = { ...base, streak: 1 };
    } else {
      state = { ...base, mistakeActive: false, streak: 0 };
    }

    if (attempt.mode !== 'TODAY' && attempt.mode !== 'DUE') return state;
    const scheduled = state.scheduledDay === attempt.day;
    if (attempt.correct) {
      return scheduled ? state : NextScheduler.setLevel(state, next, attempt.day, attempt.timeMs);
    }
    return {
      ...state,
      level: scheduled ? Math.max(0, state.level - 1) : 0,
      dueDay: NextDays.addDays(attempt.day, 1),
      scheduledDay: attempt.day,
    };
  },
};

export interface NextPlannerOptions {
  random?: RandomFn;
  skipMastered?: boolean;
  cefrLevels?: ReadonlySet<NextCefrLevel> | readonly NextCefrLevel[];
}

export class NextPlanner {
  private readonly catalog: NextCatalog;
  private readonly random: RandomFn;
  private readonly skipMastered: boolean;
  private readonly cefrLevels: Set<NextCefrLevel>;

  constructor(catalog: NextCatalog, options: NextPlannerOptions = {}) {
    this.catalog = catalog;
    this.random = options.random ?? Math.random;
    this.skipMastered = options.skipMastered ?? false;
    this.cefrLevels = new Set(options.cefrLevels ?? []);
  }

  private matchesCefr(sense: NextSense, activeCefr: Set<NextCefrLevel>): boolean {
    if (activeCefr.size === 0) return true;
    const word = this.catalog.wordsById.get(sense.wordId);
    const level = parseNextCefrLevel(word?.cefrLevel);
    return level !== null && activeCefr.has(level);
  }

  private eligible(
    states: ReadonlyMap<string, NextProgress>,
    activeCefr: Set<NextCefrLevel> = this.cefrLevels,
  ): NextSense[] {
    return this.catalog.orderedSenses.filter((sense) => {
      if (this.skipMastered && states.get(sense.id)?.level === NextScheduler.masteredLevel) {
        return false;
      }
      return this.matchesCefr(sense, activeCefr);
    });
  }

  private dueFrom(
    states: ReadonlyMap<string, NextProgress>,
    today: string,
    candidates: NextSense[],
  ): NextSense[] {
    return candidates
      .filter((sense) => {
        const prog = states.get(sense.id);
        return (
          prog !== undefined &&
          prog.level !== NextScheduler.masteredLevel &&
          prog.dueDay !== null &&
          prog.dueDay <= today
        );
      })
      .sort((a, b) => {
        const da = states.get(a.id)?.dueDay ?? '';
        const db = states.get(b.id)?.dueDay ?? '';
        return da < db ? -1 : da > db ? 1 : 0;
      });
  }

  private newFrom(states: ReadonlyMap<string, NextProgress>, candidates: NextSense[]): NextSense[] {
    return candidates.filter((sense) => {
      const prog = states.get(sense.id);
      return !prog || (prog.dueDay === null && prog.level !== NextScheduler.masteredLevel);
    });
  }

  due(states: ReadonlyMap<string, NextProgress>, today: string): NextSense[] {
    return this.dueFrom(states, today, this.eligible(states));
  }

  newSenses(states: ReadonlyMap<string, NextProgress>): NextSense[] {
    return this.newFrom(states, this.eligible(states));
  }

  nextDueDay(states: ReadonlyMap<string, NextProgress>): string | null {
    let min: string | null = null;
    for (const sense of this.eligible(states)) {
      const prog = states.get(sense.id);
      if (!prog || prog.level === NextScheduler.masteredLevel || !prog.dueDay) continue;
      if (min === null || prog.dueDay < min) min = prog.dueDay;
    }
    return min;
  }

  mistakes(states: ReadonlyMap<string, NextProgress>): NextSense[] {
    return this.catalog.orderedSenses.filter((sense) => states.get(sense.id)?.mistakeActive === true);
  }

  practiceMistakes(states: ReadonlyMap<string, NextProgress>): NextSense[] {
    return this.eligible(states, new Set()).filter(
      (sense) => states.get(sense.id)?.mistakeActive === true,
    );
  }

  plan(
    mode: NextPracticeMode,
    states: ReadonlyMap<string, NextProgress>,
    today: string,
    options: {
      onlySenseId?: string | null;
      limit?: number;
      cefrLevels?: ReadonlySet<NextCefrLevel> | readonly NextCefrLevel[];
    } = {},
  ): NextCard[] {
    const limit = Math.max(0, options.limit ?? 10);
    if (limit === 0) return [];
    const overrideCefr = options.cefrLevels ? new Set(options.cefrLevels) : new Set<NextCefrLevel>();
    const activeCefr = overrideCefr.size > 0 ? overrideCefr : this.cefrLevels;

    if (mode === 'SPECIAL_PHRASE') {
      const eligiblePhrases = this.catalog.definablePhrases.filter(({ word }) => {
        if (activeCefr.size === 0) return true;
        const lv = parseNextCefrLevel(word.cefrLevel);
        return lv !== null && activeCefr.has(lv);
      });
      const cards: NextCard[] = [];
      for (const { word, phrase } of shuffled(eligiblePhrases, this.random)) {
        if (cards.length >= limit) break;
        const question = this.catalog.generatePhraseQuestion(word, phrase, this.random);
        const sense = word.senses[0];
        if (!question || !sense) continue;
        cards.push({
          sense,
          word,
          kind: 'PHRASE',
          question,
          choices: shuffled(question.options, this.random),
          attemptId: makeId(),
        });
      }
      return cards;
    }

    let pool: NextSense[];
    switch (mode) {
      case 'TODAY': {
        const elig = this.eligible(states, activeCefr);
        pool = [...this.dueFrom(states, today, elig), ...this.newFrom(states, elig)];
        break;
      }
      case 'DUE':
        pool = this.dueFrom(states, today, this.eligible(states, activeCefr));
        break;
      case 'SPECIAL_FLASH':
        pool = shuffled(this.eligible(states, activeCefr), this.random);
        break;
      case 'SPECIAL_MEANING':
      case 'SPECIAL_LISTEN_MEANING':
      case 'SPECIAL_LISTEN_WORD':
        pool = shuffled(
          this.eligible(states, activeCefr).filter((s) => hasEnglishDefinition(s)),
          this.random,
        );
        break;
      case 'SPECIAL_CLOZE_CHOICE':
      case 'SPECIAL_CLOZE_SPELL':
        pool = shuffled(
          this.eligible(states, activeCefr).filter(
            (s) => hasEnglishDefinition(s) && s.examples.length > 0,
          ),
          this.random,
        );
        break;
      case 'MISTAKES':
        pool = options.onlySenseId
          ? this.mistakes(states).filter((s) => s.id === options.onlySenseId)
          : this.practiceMistakes(states);
        break;
    }

    const cards: NextCard[] = [];
    let meanings = 0;
    let flashes = 0;
    for (const sense of pool) {
      if (cards.length >= limit) break;
      const word = this.catalog.wordsById.get(sense.wordId);
      if (!word) continue;

      const preferMeaning =
        mode === 'SPECIAL_FLASH'
          ? false
          : mode === 'SPECIAL_MEANING' || mode === 'MISTAKES'
            ? true
            : meanings <= flashes || (isRareSense(sense) && !states.get(sense.id)?.dueDay);

      let question: NextQuestion | null = null;
      let kind: NextKind;
      if (mode === 'SPECIAL_LISTEN_MEANING') {
        question = this.catalog.generateListenMeaningQuestion(sense, this.random);
        if (!question) continue;
        kind = 'LISTEN_MEANING';
      } else if (mode === 'SPECIAL_LISTEN_WORD') {
        question = this.catalog.generateListenWordQuestion(sense, this.random);
        if (!question) continue;
        kind = 'LISTEN_WORD';
      } else if (mode === 'SPECIAL_CLOZE_CHOICE') {
        question = this.catalog.generateClozeChoiceQuestion(sense, this.random);
        if (!question) continue;
        kind = 'CLOZE_CHOICE';
      } else if (mode === 'SPECIAL_CLOZE_SPELL') {
        question = this.catalog.generateClozeSpellQuestion(sense);
        if (!question) continue;
        kind = 'CLOZE_SPELL';
      } else if (mode === 'SPECIAL_MEANING') {
        question = this.catalog.generateMeaningQuestion(sense, this.random);
        if (!question) continue;
        kind = 'MEANING';
      } else {
        if (preferMeaning) {
          question = this.catalog.generateMeaningQuestion(sense, this.random);
        }
        if (question === null) {
          kind = 'FLASH';
          flashes++;
        } else {
          kind = 'MEANING';
          meanings++;
        }
      }

      cards.push({
        sense,
        word,
        kind,
        question,
        choices: question ? shuffled(question.options, this.random) : [],
        attemptId: makeId(),
      });
    }
    return cards;
  }
}
