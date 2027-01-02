/**
 * WordDrill Web · 领域模型
 * 与 Android v2.0.0-rc3 保持语义一致；Web 端使用 string union 替代 Kotlin enum，
 * 序列化/IndexedDB/备份格式更直观。字段名采用 camelCase，与数据库表一一对应。
 */

export const EXAMPLE_SEP = '||';
export const PHRASE_SEP = '=';

/* ------------------------------------------------------------------ */
/* 外形与设置                                                          */
/* ------------------------------------------------------------------ */

export const ACCENTS = ['US', 'UK'] as const;
export type Accent = (typeof ACCENTS)[number];
export const ACCENT_META: Record<Accent, { label: string }> = {
  US: { label: '美式' },
  UK: { label: '英式' },
};

export const THEME_MODES = ['SYSTEM', 'LIGHT', 'DARK'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export const THEME_MODE_META: Record<ThemeMode, { label: string; subtitle: string }> = {
  SYSTEM: { label: '跟随系统', subtitle: '随系统自动切换日间与夜间' },
  LIGHT: { label: '浅色', subtitle: '通透柔和浅色玻璃质感' },
  DARK: { label: '深色', subtitle: '护眼深邃暗夜质感' },
};

export const COLOR_PRESETS = [
  'INDIGO_MIST',
  'AZURE_SKY',
  'FOREST_JADE',
  'CORAL_SUNSET',
  'VIOLET_AURORA',
] as const;
export type ColorSchemePreset = (typeof COLOR_PRESETS)[number];
export const COLOR_PRESET_META: Record<
  ColorSchemePreset,
  { label: string; subtitle: string }
> = {
  INDIGO_MIST: { label: '墨蓝澄雾', subtitle: '经典克制 · 深夜靛蓝' },
  AZURE_SKY: { label: '晴空钴蓝', subtitle: '明朗清透 · 活力晴空' },
  FOREST_JADE: { label: '松烟翠青', subtitle: '自然森系 · 专注护眼' },
  CORAL_SUNSET: { label: '珊瑚暮橘', subtitle: '温暖明快 · 热烈元气' },
  VIOLET_AURORA: { label: '极光靛紫', subtitle: '摩登灵动 · 魅影星夜' },
};

export const KNOWN_BEHAVIORS = [
  'ENTER_REVIEW',
  'FLASHCARD_DIRECT_MASTER',
  'ALL_DIRECT_MASTER',
] as const;
export type KnownBehavior = (typeof KNOWN_BEHAVIORS)[number];
export const KNOWN_BEHAVIOR_META: Record<
  KnownBehavior,
  { label: string; subtitle: string; short: string }
> = {
  ENTER_REVIEW: {
    label: '进入复习系统（默认）',
    subtitle: '按间隔重复排期，后续定期巩固复习',
    short: '进复习',
  },
  FLASHCARD_DIRECT_MASTER: {
    label: '仅闪卡「记得」标已掌握',
    subtitle: '闪卡右滑直接标为已掌握，其余模式正常复习',
    short: '闪卡已掌握',
  },
  ALL_DIRECT_MASTER: {
    label: '所有模式答对直接标已掌握',
    subtitle: '任意题型答对均标为已掌握，不再重复抽取',
    short: '全部已掌握',
  },
};

/* ------------------------------------------------------------------ */
/* 练习模式                                                             */
/* ------------------------------------------------------------------ */

export type PracticeModeGroup = 'FEATURED' | 'CHOICE' | 'SPELL' | 'PHRASE' | 'ALL';
export const PRACTICE_MODE_GROUPS: PracticeModeGroup[] = [
  'FEATURED',
  'CHOICE',
  'SPELL',
  'PHRASE',
  'ALL',
];
export const PRACTICE_MODE_GROUP_META: Record<PracticeModeGroup, { label: string }> = {
  FEATURED: { label: '精选' },
  CHOICE: { label: '词义选择' },
  SPELL: { label: '拼写听力' },
  PHRASE: { label: '词组搭配' },
  ALL: { label: '全部' },
};

export const PRACTICE_MODE_META = {
  FLASHCARD: {
    label: '闪卡快刷',
    subtitle: '点卡翻面看释义例句，左滑忘 / 右滑过',
    shortHint: '点卡翻面 · 左滑忘右滑过',
    group: 'FEATURED',
    needsTts: false,
    icon: 'flashcard',
  },
  CONFUSABLE: {
    label: '易混词辨析',
    subtitle: '看中文释义，从 4 个形近易混词中选出正确英文；答错弹出双词对比',
    shortHint: '双词对比 · 专克形近词',
    group: 'CHOICE',
    needsTts: false,
    icon: 'compare',
  },
  PHRASE_DISTINCTION: {
    label: '词组辨析',
    subtitle: '同根易混短语 4 选 1，答后展开全组对比',
    shortHint: '同族短语 · 语境辨析',
    group: 'PHRASE',
    needsTts: false,
    icon: 'book',
  },
  COLLOCATION: {
    label: '固定搭配',
    subtitle: '例句挖空选介词/关键词 4 选 1，答后高亮完整搭配与用法',
    shortHint: '语境挖空 · 高频搭配',
    group: 'PHRASE',
    needsTts: false,
    icon: 'sparkle',
  },
  PHRASE_FLASHCARD: {
    label: '词组快刷',
    subtitle: '点卡翻面看释义例句与对比，支持英→中 / 中→英手势快刷',
    shortHint: '手势快刷 · 词组搭配',
    group: 'PHRASE',
    needsTts: false,
    icon: 'flashcard',
  },
  RARE_MEANING: {
    label: '熟词僻义',
    subtitle: '结合例句专考高频熟词的不常见释义',
    shortHint: '语境选义 · 熟词僻义',
    group: 'CHOICE',
    needsTts: false,
    icon: 'grade',
  },
  EN_ZH: {
    label: '英译汉',
    subtitle: '看英文，从四个中文释义中选',
    shortHint: '看英文 · 选中文释义',
    group: 'CHOICE',
    needsTts: false,
    icon: 'translate',
  },
  ZH_EN: {
    label: '汉译英',
    subtitle: '看中文，从四个英文单词中选',
    shortHint: '看中文 · 选英文单词',
    group: 'CHOICE',
    needsTts: false,
    icon: 'shuffle',
  },
  ZH_EN_SPELL: {
    label: '单词默写',
    subtitle: '看中文，自己拼写英文',
    shortHint: '看中文 · 拼写英文',
    group: 'SPELL',
    needsTts: false,
    icon: 'description',
  },
  LISTEN_SPELL: {
    label: '听音拼写',
    subtitle: '听发音，自己拼出英文单词',
    shortHint: '听发音 · 拼写单词',
    group: 'SPELL',
    needsTts: true,
    icon: 'graphicEq',
  },
  LISTEN_ZH: {
    label: '听音选义',
    subtitle: '听发音，从四个中文释义中选',
    shortHint: '听发音 · 选中文释义',
    group: 'CHOICE',
    needsTts: true,
    icon: 'volumeUp',
  },
  EX_SPELL: {
    label: '例句填词',
    subtitle: '看中文句意，把例句里挖掉的词填上',
    shortHint: '读语境 · 例句填空',
    group: 'SPELL',
    needsTts: false,
    icon: 'sparkle',
  },
  FORM: {
    label: '词形变化',
    subtitle: '填过去式，或常见名词的复数',
    shortHint: '变时态 · 练单复数',
    group: 'SPELL',
    needsTts: false,
    icon: 'tune',
  },
  MIXED: {
    label: '混合题型',
    subtitle: '多种题型混着来，同一个词固定对应同一题型',
    shortHint: '多题型 · 综合训练',
    group: 'FEATURED',
    needsTts: false,
    icon: 'menu',
  },
} as const;

export type PracticeMode = keyof typeof PRACTICE_MODE_META;
/** 与 Android enum 声明顺序一致。 */
export const PRACTICE_MODES: PracticeMode[] = [
  'FLASHCARD',
  'CONFUSABLE',
  'PHRASE_DISTINCTION',
  'COLLOCATION',
  'PHRASE_FLASHCARD',
  'RARE_MEANING',
  'EN_ZH',
  'ZH_EN',
  'ZH_EN_SPELL',
  'LISTEN_SPELL',
  'LISTEN_ZH',
  'EX_SPELL',
  'FORM',
  'MIXED',
];

export const FEATURED_MODES: PracticeMode[] = [
  'FLASHCARD',
  'CONFUSABLE',
  'PHRASE_DISTINCTION',
  'RARE_MEANING',
  'EN_ZH',
  'ZH_EN_SPELL',
];
export const CHOICE_MODES: PracticeMode[] = [
  'EN_ZH',
  'ZH_EN',
  'LISTEN_ZH',
  'CONFUSABLE',
  'RARE_MEANING',
];
export const PHRASE_MODES: PracticeMode[] = [
  'COLLOCATION',
  'PHRASE_FLASHCARD',
  'PHRASE_DISTINCTION',
];
export const SPELL_MODES: PracticeMode[] = [
  'ZH_EN_SPELL',
  'LISTEN_SPELL',
  'EX_SPELL',
  'FORM',
];

export function isPhraseMode(mode: PracticeMode): boolean {
  return mode === 'COLLOCATION' || mode === 'PHRASE_FLASHCARD' || mode === 'PHRASE_DISTINCTION';
}

export function isFlashcardLikeMode(mode: PracticeMode): boolean {
  return mode === 'FLASHCARD' || mode === 'PHRASE_FLASHCARD';
}

export function modeNeedsTts(mode: PracticeMode): boolean {
  return PRACTICE_MODE_META[mode].needsTts;
}

/* ------------------------------------------------------------------ */
/* 固定搭配 & 词组进度（对齐 Android rc7）                              */
/* ------------------------------------------------------------------ */

export const COLLOCATION_CATEGORIES = ['ALL', 'VERB', 'ADJ', 'PREP', 'NOUN'] as const;
export type CollocationCategory = (typeof COLLOCATION_CATEGORIES)[number];
export const COLLOCATION_CATEGORY_META: Record<CollocationCategory, { code: string; label: string }> = {
  ALL: { code: 'all', label: '全部分类' },
  VERB: { code: 'verb', label: '动词搭配' },
  ADJ: { code: 'adj', label: '形容词搭配' },
  PREP: { code: 'prep', label: '介词短语' },
  NOUN: { code: 'noun', label: '名词与结构' },
};

export function collocationCategoryFromCode(code: string): CollocationCategory {
  const norm = code.trim().toLowerCase();
  for (const cat of COLLOCATION_CATEGORIES) {
    if (COLLOCATION_CATEGORY_META[cat].code === norm) return cat;
  }
  return 'ALL';
}

export const PHRASE_SCOPES = ['ALL', 'COLLOCATION', 'PHRASE_GROUP'] as const;
export type PhraseScope = (typeof PHRASE_SCOPES)[number];
export const PHRASE_SCOPE_META: Record<PhraseScope, { label: string }> = {
  ALL: { label: '全部' },
  COLLOCATION: { label: '固定搭配' },
  PHRASE_GROUP: { label: '同根词组' },
};

export const PHRASE_STATUS_FILTERS = ['ALL', 'MISTAKES', 'STARRED'] as const;
export type PhraseStatusFilter = (typeof PHRASE_STATUS_FILTERS)[number];
export const PHRASE_STATUS_FILTER_META: Record<PhraseStatusFilter, { label: string }> = {
  ALL: { label: '全部' },
  MISTAKES: { label: '仅错题' },
  STARRED: { label: '仅收藏' },
};

export interface CollocationEntry {
  id: string;
  category: CollocationCategory;
  en: string;
  zh: string;
  blank: string;
  distractors: string[];
  exEn: string;
  exZh: string;
  tip: string;
}

export interface PhraseProgressRow {
  phraseKey: string;
  kind: string;
  category: string;
  correctCount: number;
  wrongCount: number;
  streak: number;
  starred: boolean;
  lastAt: number;
}

export function isPhraseActiveMistake(
  progress: Pick<PhraseProgressRow, 'wrongCount' | 'streak'> | undefined | null,
  keepPermanently: boolean,
): boolean {
  if (!progress) return false;
  return progress.wrongCount > 0 && (keepPermanently || progress.streak < 2);
}

export interface PhraseFilterCounts {
  total: number;
  mistakes: number;
  starred: number;
  byCategory: Record<CollocationCategory, number>;
}

/* ------------------------------------------------------------------ */
/* 筛选与统计枚举                                                       */
/* ------------------------------------------------------------------ */

export const WORD_FILTERS = ['ALL', 'STARRED', 'MISTAKES', 'BLOCKED', 'LEARNED'] as const;
export type WordFilter = (typeof WORD_FILTERS)[number];

export const QUIZ_SOURCE_SCOPES = [
  'UNLEARNED',
  'STARRED',
  'MISTAKES_ALL',
  'MISTAKES_7D',
  'DIFFICULT',
  'WITH_NOTE',
  'ALL',
] as const;
export type QuizSourceScope = (typeof QUIZ_SOURCE_SCOPES)[number];
export const QUIZ_SOURCE_SCOPE_META: Record<QuizSourceScope, { label: string }> = {
  UNLEARNED: { label: '仅未学新词' },
  STARRED: { label: '仅星标' },
  MISTAKES_ALL: { label: '全部错题' },
  MISTAKES_7D: { label: '近 7 天错题' },
  DIFFICULT: { label: '低熟练难词' },
  WITH_NOTE: { label: '带助记笔记' },
  ALL: { label: '整本词库' },
};

/** 出题顺序（对齐 Android `PracticeOrder`，rc5 新增）。 */
export const PRACTICE_ORDERS = ['SHUFFLE', 'BOOK', 'ALPHABET'] as const;
export type PracticeOrder = (typeof PRACTICE_ORDERS)[number];
export const PRACTICE_ORDER_META: Record<PracticeOrder, { label: string }> = {
  SHUFFLE: { label: '随机' },
  BOOK: { label: '词库序' },
  ALPHABET: { label: '字母 A→Z' },
};

export const MISTAKE_SORTS = ['RECENT', 'WRONG', 'DUE', 'ALPHABET'] as const;
export type MistakeSort = (typeof MISTAKE_SORTS)[number];
export const MISTAKE_SORT_META: Record<MistakeSort, { label: string }> = {
  RECENT: { label: '最近错的' },
  WRONG: { label: '错得最多' },
  DUE: { label: '最该复习' },
  ALPHABET: { label: '按字母' },
};

export const CSV_FORMATS = ['REVIEW', 'PRACTICE_EN', 'PRACTICE_ZH'] as const;
export type CsvFormat = (typeof CSV_FORMATS)[number];
export const CSV_FORMAT_META: Record<CsvFormat, { label: string }> = {
  REVIEW: { label: '复习版：英文、词性、释义、复习提示' },
  PRACTICE_EN: { label: '练习版：只保留英文' },
  PRACTICE_ZH: { label: '练习版：只保留中文释义' },
};

export const LEARNED_SCOPES = ['ALL', 'LEARNING', 'MASTERED', 'WEAK'] as const;
export type LearnedScope = (typeof LEARNED_SCOPES)[number];
export const LEARNED_SCOPE_META: Record<LearnedScope, { label: string }> = {
  ALL: { label: '全部' },
  LEARNING: { label: '还没掌握' },
  MASTERED: { label: '已掌握' },
  WEAK: { label: '易忘' },
};

export const REVIEW_RATINGS = ['KNOW', 'FUZZY', 'FORGOT'] as const;
export type ReviewRating = (typeof REVIEW_RATINGS)[number];
export const REVIEW_RATING_META: Record<ReviewRating, { label: string }> = {
  KNOW: { label: '认识' },
  FUZZY: { label: '模糊' },
  FORGOT: { label: '忘了' },
};

/* ------------------------------------------------------------------ */
/* 核心对象                                                             */
/* ------------------------------------------------------------------ */

export interface Word {
  id: number;
  bookId: number;
  ord: number;
  word: string;
  pos: string;
  meaning: string;
  starred: boolean;
  blocked: boolean;
  known: boolean;
  example: string;
  phoneticUs: string;
  phoneticUk: string;
  phrases: string;
  note: string;
  createdAt: number;
}

/** 便于测试与合成词构造；默认值对齐 Android data class。 */
export function createWord(
  input: Pick<Word, 'id' | 'bookId' | 'ord' | 'word' | 'pos' | 'meaning'> &
    Partial<Omit<Word, 'id' | 'bookId' | 'ord' | 'word' | 'pos' | 'meaning'>>,
): Word {
  return {
    starred: false,
    blocked: false,
    known: false,
    example: '',
    phoneticUs: '',
    phoneticUk: '',
    phrases: '',
    note: '',
    createdAt: 0,
    ...input,
  };
}

export function meaningWithPos(word: Pick<Word, 'pos' | 'meaning'>): string {
  return word.pos.trim() ? `${word.pos} ${word.meaning}` : word.meaning;
}

export function exampleEn(word: Pick<Word, 'example'>): string {
  return word.example.split(EXAMPLE_SEP)[0]?.trim() ?? '';
}

export function exampleZh(word: Pick<Word, 'example'>): string {
  const i = word.example.indexOf(EXAMPLE_SEP);
  return i >= 0 ? word.example.slice(i + EXAMPLE_SEP.length).trim() : '';
}

export function hasExample(word: Pick<Word, 'example'>): boolean {
  return exampleEn(word).length > 0;
}

export function phraseEn(word: Pick<Word, 'phrases'>): string {
  return word.phrases.split(PHRASE_SEP)[0]?.trim() ?? '';
}

export function phraseZh(word: Pick<Word, 'phrases'>): string {
  const i = word.phrases.indexOf(PHRASE_SEP);
  return i >= 0 ? word.phrases.slice(i + PHRASE_SEP.length).trim() : '';
}

export function hasPhrase(word: Pick<Word, 'phrases'>): boolean {
  return phraseEn(word).length > 0;
}

export function wordPhonetic(word: Pick<Word, 'phoneticUs' | 'phoneticUk'>, accent: Accent): string {
  return accent === 'UK'
    ? word.phoneticUk || word.phoneticUs
    : word.phoneticUs || word.phoneticUk;
}

export interface Book {
  id: number;
  name: string;
  builtin: boolean;
  wordCount: number;
}

/** words 表：含 blocked 的行也被保留；统计时排除 blocked。 */
export interface WordRow extends Word {}

/** books 表。 */
export interface BookRow {
  id: number;
  name: string;
  builtin: boolean;
  createdAt: number;
}

/** mistakes 表（PK wordId）。 */
export interface MistakeRow {
  wordId: number;
  mode: string;
  wrong: number;
  lastAt: number;
  streak: number;
}

/** practice_log 表（PK wordId）。 */
export interface PracticeLogRow {
  wordId: number;
  times: number;
  lastAt: number;
}

/** daily 表（PK date YYYY-MM-DD）。 */
export interface DailyRow {
  date: string;
  answered: number;
  correct: number;
}

/** review 表（PK wordId）。 */
export interface ReviewRow {
  wordId: number;
  level: number;
  dueAt: number;
  lastAt: number;
  lapses: number;
  ease: number;
}

/** practice_event 表。 */
export interface PracticeEventRow {
  id: number;
  wordId: number;
  mode: PracticeMode;
  correct: boolean;
  elapsedMs: number;
  at: number;
}

/** achievements 表（PK key）。 */
export interface AchievementRow {
  key: string;
  unlockedAt: number;
}

/** meta 表：seed 版本、自增序号、自动备份快照等。 */
export interface MetaRow {
  key: string;
  value: unknown;
}

/* ------------------------------------------------------------------ */
/* 统计与展示 DTO                                                       */
/* ------------------------------------------------------------------ */

export interface DailyStat {
  date: string;
  answered: number;
  correct: number;
  accuracy: number;
}
export function dailyStat(date: string, answered: number, correct: number): DailyStat {
  return { date, answered, correct, accuracy: answered <= 0 ? 0 : Math.floor((correct * 100) / answered) };
}

export interface StudySummary {
  todayAnswered: number;
  dailyGoal: number;
  streak: number;
  totalAnswered: number;
  totalCorrect: number;
  dueReview: number;
  days: DailyStat[];
}

export interface MistakeItem {
  word: Word;
  wrongCount: number;
  mode: string;
  lastAt: number;
  streak: number;
  level: number;
  dueAt: number;
  lapses: number;
}

export interface WordProgress {
  times: number;
  lastAt: number;
  level: number;
  dueAt: number;
  lapses: number;
  wrong: number;
  lastMode: string;
  streak: number;
}

export interface ModeStat {
  mode: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface ReviewForecastDay {
  date: string;
  count: number;
}

export interface DailyPack {
  due: number[];
  mistakes: number[];
  fresh: number[];
}
export function emptyDailyPack(): DailyPack {
  return { due: [], mistakes: [], fresh: [] };
}
export function dailyPackWordIds(pack: DailyPack): number[] {
  return [...pack.due, ...pack.mistakes, ...pack.fresh];
}
export function dailyPackTotal(pack: DailyPack): number {
  return pack.due.length + pack.mistakes.length + pack.fresh.length;
}

export interface LearnedStats {
  learned: number;
  total: number;
  learning: number;
  mastered: number;
  weak: number;
}

export interface MasteryStats {
  total: number;
  fresh: number;
  learning: number;
  familiar: number;
  mastered: number;
  untouched: number;
}
export function emptyMasteryStats(): MasteryStats {
  return { total: 0, fresh: 0, learning: 0, familiar: 0, mastered: 0, untouched: 0 };
}

export interface ImportResult {
  bookId: number;
  added: number;
  skipped: number;
}

export interface CustomQuizFilter {
  bookId: number;
  source: QuizSourceScope;
  excludeKnown: boolean;
  posFilter: string;
  order: PracticeOrder;
  limit: number;
}

export interface AnswerRecord {
  wordId: number;
  word: string;
  meaning: string;
  answer: string;
  userAnswer: string;
  correct: boolean;
  elapsedMs: number;
}

/* ------------------------------------------------------------------ */
/* 设置                                                                 */
/* ------------------------------------------------------------------ */

export interface SettingsSnapshot {
  dailyGoal: number;
  ttsEnabled: boolean;
  smartParseUrl: string;
  reminderEnabled: boolean;
  reminderHour: number;
  selectedBookId: number;
  accent: Accent;
  speechRate: number;
  selfRatingEnabled: boolean;
  newQuota: number;
  reviewQuota: number;
  mistakeQuota: number;
  examName: string;
  examDate: number;
  varyDistractors: boolean;
  revealOptionMeanings: boolean;
  themeMode: ThemeMode;
  colorPalette: ColorSchemePreset;
  autoBackupEnabled: boolean;
  backupIntervalHours: number;
  backupKeepCount: number;
  knownBehavior: KnownBehavior;
  /** 错题永远存在错题本：开启后除人为删除（移出 / 清空）外，错题不会离开错题本（默认 false：按规则自动移出）。 */
  keepMistakesPermanently: boolean;
  /** 首页/练习页出题顺序（rc5）。 */
  practiceOrder: PracticeOrder;
  /** 首页「精选」模式自定义列表（rc5）。 */
  featuredModes: PracticeMode[];
  /** 跨端可同步偏好的最近修改时间（毫秒；LWW 合并用；0 表示旧数据/未记录）。 */
  settingsUpdatedAt: number;
  /** 应用模式（标准模式 / Next 模式，对齐 Android v2.1+）。 */
  appMode: 'STANDARD' | 'NEXT';
  /** Next 当前选中的词库（本地设备偏好）。 */
  nextSelectedBook: 'gaokao_3500' | 'cet4';
  /** Next 闪卡点「认识」的行为（可同步）。 */
  nextFlashMastery: 'LEVEL_UP' | 'MASTERED';
  /** Next 跳过已掌握 L7 义项（可同步）。 */
  nextSkipMastered: boolean;
  /** Next 全局 CEFR 筛选（本地设备偏好；空数组表示全部等级）。 */
  nextMeaningCefrLevels: Array<'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'>;
  /** Next 首次引导是否已完成（本地设备偏好）。 */
  nextOnboardingDone: boolean;
  /** Next 全英文界面开关（本地设备偏好）。 */
  nextEnglishUi: boolean;
  /** Next 答题计时器开关（本地设备偏好）。 */
  nextResponseTimerEnabled: boolean;
  /** Next 单次练习题量（本地设备偏好）。 */
  nextSessionSize: number;
}

export const SMART_PARSE_URL =
  'https://api.zzlltt.xyz/api/smart-parse,https://worddrill-ai.netlify.app/api/smart-parse';

export const SETTINGS_DEFAULTS: SettingsSnapshot = {
  dailyGoal: 30,
  ttsEnabled: true,
  smartParseUrl: SMART_PARSE_URL,
  reminderEnabled: false,
  reminderHour: 20,
  selectedBookId: -1,
  accent: 'US',
  speechRate: 1.0,
  selfRatingEnabled: false,
  newQuota: 20,
  reviewQuota: 30,
  mistakeQuota: 10,
  examName: '',
  examDate: 0,
  varyDistractors: true,
  revealOptionMeanings: false,
  themeMode: 'SYSTEM',
  colorPalette: 'INDIGO_MIST',
  autoBackupEnabled: true,
  backupIntervalHours: 6,
  backupKeepCount: 3,
  knownBehavior: 'ENTER_REVIEW',
  keepMistakesPermanently: false,
  practiceOrder: 'SHUFFLE',
  featuredModes: [...FEATURED_MODES],
  settingsUpdatedAt: 0,
  appMode: 'STANDARD',
  nextSelectedBook: 'gaokao_3500',
  nextFlashMastery: 'LEVEL_UP',
  nextSkipMastered: false,
  nextMeaningCefrLevels: [],
  nextOnboardingDone: false,
  nextEnglishUi: false,
  nextResponseTimerEnabled: false,
  nextSessionSize: 10,
};

/**
 * 参与云同步的设置字段（对齐 Android `SettingsStore.exportSyncableJson` v2.1+）。
 * 不含设备本地项：ttsEnabled / speechRate / smartParseUrl / reminder* / selectedBookId / autoBackup* / appMode / nextSelectedBook / nextMeaningCefrLevels / nextOnboardingDone / nextEnglishUi / nextResponseTimerEnabled / nextSessionSize。
 */
export const SYNCABLE_SETTING_KEYS = [
  'dailyGoal',
  'newQuota',
  'reviewQuota',
  'mistakeQuota',
  'examName',
  'examDate',
  'accent',
  'selfRatingEnabled',
  'varyDistractors',
  'revealOptionMeanings',
  'themeMode',
  'colorPalette',
  'knownBehavior',
  'practiceOrder',
  'featuredModes',
  'keepMistakesPermanently',
  'nextFlashMastery',
  'nextSkipMastered',
] as const satisfies readonly (keyof SettingsSnapshot)[];

export type SyncableSettingKey = (typeof SYNCABLE_SETTING_KEYS)[number];

export const SPEECH_RATES = [0.75, 1.0, 1.25] as const;
export const QUOTA_RANGE = { min: 0, max: 100 } as const;
export const GOAL_RANGE = { min: 5, max: 200 } as const;
export const GOAL_PRESETS = [15, 30, 50, 80, 120] as const;
export const COUNT_PRESETS = [10, 20, 30, 50] as const;
export const LIMIT_PRESETS = [10, 20, 30, 50, 100] as const;
export const REMINDER_HOURS = [8, 12, 18, 20, 21, 22] as const;
export const BACKUP_RANGE = { minKeep: 1, maxKeep: 50, maxIntervalHours: 168 } as const;
export const APP_VERSION = '2.2.6';
export const APP_NAME = 'WordDrill 单词练习';

/* ------------------------------------------------------------------ */
/* 练习题目 · 词组辨析 / 熟词僻义数据                                   */
/* ------------------------------------------------------------------ */

/**
 * 单道练习题（对应 Android `QuizItem`）。
 * 所有字段必填，便于 UI 层无空值判断；构造请优先使用 `makeQuizItem`。
 * 注意：默认值对齐 Android data class（options 为空、correctOption=-1、
 * mode=EN_ZH、可空字段为 null）。
 */
export interface QuizItem {
  word: Word;
  prompt: string;
  answer: string;
  options: string[];
  correctOption: number;
  spell: boolean;
  mode: PracticeMode;
  accept: string[];
  longPrompt: boolean;
  firstTime: boolean;
  optionMeanings: string[];
  optionWords: Word[];
  flashcard: boolean;
  confusablePartner: Word | null;
  phraseGroup: PhraseGroup | null;
  phraseAnswer: PhraseEntry | null;
  phraseKey: string | null;
  phraseKind: string | null;
  collocation: CollocationEntry | null;
  phraseStarred: boolean;
  rareEntry: RareMeaningEntry | null;
}

export type QuizItemExtra = Partial<Omit<QuizItem, 'word' | 'prompt' | 'answer'>>;

/**
 * 构造 `QuizItem`：`makeQuizItem(word, prompt, answer, extra?)`。
 * 未提供的字段填入 Android data class 默认值（options 为空、correctOption=-1、
 * mode=EN_ZH、可空字段为 null 等）。
 */
export function makeQuizItem(
  word: Word,
  prompt: string,
  answer: string,
  extra: QuizItemExtra = {},
): QuizItem {
  return {
    options: [],
    correctOption: -1,
    spell: false,
    mode: 'EN_ZH',
    accept: [],
    longPrompt: false,
    firstTime: false,
    optionMeanings: [],
    optionWords: [],
    flashcard: false,
    confusablePartner: null,
    phraseGroup: null,
    phraseAnswer: null,
    phraseKey: null,
    phraseKind: null,
    collocation: null,
    phraseStarred: false,
    rareEntry: null,
    ...extra,
    word,
    prompt,
    answer,
  };
}

/** 词组辨析条目（JSON 字段 en/zh/exEn/exZh）。 */
export interface PhraseEntry {
  en: string;
  zh: string;
  exEn: string;
  exZh: string;
}

/** 同根词组（head 如 "turn"，items 至少 4 条）。 */
export interface PhraseGroup {
  head: string;
  items: PhraseEntry[];
}

/** 熟词僻义条目；`rareWithPos` 为 `rarePos + rareZh`（rarePos 为空时即 rareZh）。 */
export interface RareMeaningEntry {
  word: string;
  common: string;
  rarePos: string;
  rareZh: string;
  exEn: string;
  exZh: string;
  rareWithPos: string;
}

/** 依据 rarePos/rareZh 计算 rareWithPos（与 Android 计算属性一致）。 */
export function rareWithPosOf(entry: Pick<RareMeaningEntry, 'rarePos' | 'rareZh'>): string {
  const pos = (entry.rarePos ?? '').trim();
  return pos ? `${pos} ${entry.rareZh}` : entry.rareZh;
}

/** 构造 `RareMeaningEntry`，自动计算 rareWithPos。 */
export function createRareMeaningEntry(
  input: Omit<RareMeaningEntry, 'rareWithPos'> & { rareWithPos?: string },
): RareMeaningEntry {
  return {
    ...input,
    rareWithPos: input.rareWithPos ?? rareWithPosOf(input),
  };
}

/** 词表解析/导入条目（对应 Android `VocabEntry`）。 */
export interface VocabEntry {
  word: string;
  pos: string;
  meaning: string;
}

/* ------------------------------------------------------------------ */
/* 随机数工具（可注入，测试可复现）                                      */
/* ------------------------------------------------------------------ */

/** 可注入随机源：返回 [0, 1) 的浮点数；默认 `Math.random`。 */
export type RandomFn = () => number;

/**
 * 确定性 PRNG（mulberry32）。同一 seed 在任意平台产生相同序列，
 * 用于测试与「混合题型」等需要可复现行为的场景。
 */
export function createSeededRandom(seed: number): RandomFn {
  let state = Math.floor(seed) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `createSeededRandom` 的旧名别名（保留向后兼容）。 */
export const createSeededRng = createSeededRandom;

/** 原地 Fisher–Yates 洗牌（Kotlin `MutableList.shuffle(random)` 语义）。 */
export function shuffleInPlace<T>(items: T[], random: RandomFn = Math.random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/** 返回洗牌后的新数组（Kotlin `List.shuffled(random)` 语义）。 */
export function shuffled<T>(items: readonly T[], random: RandomFn = Math.random): T[] {
  return shuffleInPlace(items.slice(), random);
}
