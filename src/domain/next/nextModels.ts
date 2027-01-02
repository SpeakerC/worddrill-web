/**
 * WordDrill Next · 领域模型（对齐 Android `domain/next/NextModels.kt` v2.2.6）。
 */

export const APP_MODES = ['STANDARD', 'NEXT'] as const;
export type AppMode = (typeof APP_MODES)[number];

export const NEXT_BOOK_IDS = ['gaokao_3500', 'cet4'] as const;
export type NextBookId = (typeof NEXT_BOOK_IDS)[number];

export const NEXT_BOOK_META: Record<
  NextBookId,
  { id: NextBookId; labelZh: string; labelEn: string; shortZh: string; shortEn: string }
> = {
  gaokao_3500: {
    id: 'gaokao_3500',
    labelZh: '高中 3500 词',
    labelEn: 'Gaokao 3500',
    shortZh: '高中 3500',
    shortEn: 'Gaokao 3500',
  },
  cet4: {
    id: 'cet4',
    labelZh: '大学英语四级',
    labelEn: 'CET-4',
    shortZh: '四级 CET-4',
    shortEn: 'CET-4',
  },
};

export function normalizeNextBookId(id: string | null | undefined): NextBookId {
  return id === 'cet4' ? 'cet4' : 'gaokao_3500';
}

export const NEXT_CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type NextCefrLevel = (typeof NEXT_CEFR_LEVELS)[number];

export function parseNextCefrLevel(raw: string | null | undefined): NextCefrLevel | null {
  const code = String(raw ?? '').trim().toUpperCase();
  return (NEXT_CEFR_LEVELS as readonly string[]).includes(code) ? (code as NextCefrLevel) : null;
}

export const NEXT_FLASH_MASTERIES = ['LEVEL_UP', 'MASTERED'] as const;
export type NextFlashMastery = (typeof NEXT_FLASH_MASTERIES)[number];

export const NEXT_KINDS = [
  'FLASH',
  'MEANING',
  'LISTEN_MEANING',
  'LISTEN_WORD',
  'CLOZE_CHOICE',
  'CLOZE_SPELL',
  'PHRASE',
] as const;
export type NextKind = (typeof NEXT_KINDS)[number];

export const NEXT_PRACTICE_MODES = [
  'TODAY',
  'DUE',
  'SPECIAL_FLASH',
  'SPECIAL_MEANING',
  'SPECIAL_LISTEN_MEANING',
  'SPECIAL_LISTEN_WORD',
  'SPECIAL_CLOZE_CHOICE',
  'SPECIAL_CLOZE_SPELL',
  'SPECIAL_PHRASE',
  'MISTAKES',
] as const;
export type NextPracticeMode = (typeof NEXT_PRACTICE_MODES)[number];

export interface NextExample {
  id: string;
  en: string;
  zh: string;
}

export interface NextPhrase {
  id: string;
  en: string;
  definitionEn: string;
  definitionZh: string;
  exampleEn: string;
  exampleZh: string;
}

export interface NextSense {
  id: string;
  wordId: string;
  word: string;
  partOfSpeech: string;
  senseType: string;
  definitionEn: string | null;
  definitionZh: string;
  notDefinableInEn: boolean;
  usageNote: string;
  examples: NextExample[];
}

export function isRareSense(sense: Pick<NextSense, 'senseType'>): boolean {
  return sense.senseType === 'rare';
}

export function hasEnglishDefinition(
  sense: Pick<NextSense, 'definitionEn' | 'notDefinableInEn'>,
): boolean {
  return Boolean(sense.definitionEn && sense.definitionEn.trim().length > 0 && !sense.notDefinableInEn);
}

export interface NextWord {
  id: string;
  lemmaId: string;
  word: string;
  phoneticUs: string;
  phoneticUk: string;
  senses: NextSense[];
  phrases: NextPhrase[];
  forms: string[];
  cefrLevel: string;
  frequencyBand: number;
}

export interface NextQuestion {
  id: string;
  senseId: string;
  prompt: string;
  target: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  promptTranslation: string;
}

export interface NextCard {
  sense: NextSense;
  word: NextWord;
  kind: NextKind;
  question: NextQuestion | null;
  choices: string[];
  attemptId: string;
}

export interface NextProgress {
  senseId: string;
  level: number;
  dueDay: string | null;
  scheduledDay: string | null;
  mistakeActive: boolean;
  streak: number;
  lastKind: string | null;
  updatedAt: number;
}

export function emptyNextProgress(senseId: string): NextProgress {
  return {
    senseId,
    level: 0,
    dueDay: null,
    scheduledDay: null,
    mistakeActive: false,
    streak: 0,
    lastKind: null,
    updatedAt: 0,
  };
}

export interface NextFavoriteRow {
  wordId: string;
  createdAt: number;
}

export interface NextDayCount {
  day: string;
  total: number;
  objective: number;
  correct: number;
}

export interface NextAttempt {
  id: string;
  sessionId: string;
  mode: NextPracticeMode;
  senseId: string;
  kind: NextKind;
  correct: boolean;
  day: string;
  timeMs: number;
  choice: string | null;
  elapsedMs: number;
}

export interface NextDataPayload {
  progress: NextProgress[];
  favorites: NextFavoriteRow[];
  attempts: NextAttempt[];
}

export interface NextLexiconMeta {
  version: number;
  cefrCounts: Record<NextCefrLevel, number>;
  totalUniqueWords: number;
  books: Record<
    NextBookId,
    { words: number; senses: number; phrases: number; bytes: number; gzipBytes: number }
  >;
}

export const DEFAULT_NEXT_SESSION_SIZE = 10;
export const NEXT_SESSION_SIZE_OPTIONS = [10, 15, 20, 30, 50] as const;
export const NEXT_SESSION_SIZE_RANGE = { min: 5, max: 100 } as const;
