/**
 * 用户设置持久化（localStorage）。
 *
 * - 存储键固定 `worddrill-web-settings-v2`，值为「裸设置对象 JSON」（无包装层），
 *   以便 `index.html` 的内联主题引导脚本直接读取 `themeMode` / `colorPalette` 防闪烁。
 * - 读取时做完整 sanitize/clamp，兼容旧版本、缺失字段、非法值（迁移安全）。
 * - 所有 DOM 访问均做 SSR/测试环境兜底。
 */

import {
  ACCENTS,
  BACKUP_RANGE,
  COLOR_PRESETS,
  GOAL_RANGE,
  KNOWN_BEHAVIORS,
  PRACTICE_MODES,
  PRACTICE_ORDERS,
  QUOTA_RANGE,
  SETTINGS_DEFAULTS,
  SMART_PARSE_URL,
  SPEECH_RATES,
  THEME_MODES,
  APP_MODES,
  NEXT_BOOK_IDS,
  NEXT_CEFR_LEVELS,
  NEXT_FLASH_MASTERIES,
  NEXT_SESSION_SIZE_RANGE,
  type Accent,
  type AppMode,
  type ColorSchemePreset,
  type KnownBehavior,
  type NextBookId,
  type NextCefrLevel,
  type NextFlashMastery,
  type PracticeMode,
  type PracticeOrder,
  type SettingsSnapshot,
  type ThemeMode,
} from '../domain';

export const SETTINGS_STORAGE_KEY = 'worddrill-web-settings-v2';

const STORAGE_KEY = SETTINGS_STORAGE_KEY;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = toFiniteNumber(value);
  if (n === null) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** 语速只允许 0.75 / 1.0 / 1.25；与 Android 一致：不在容差 ±0.01 内则回退 1.0。 */
function pickSpeechRate(value: unknown): number {
  const n = toFiniteNumber(value);
  if (n === null) return 1.0;
  for (const rate of SPEECH_RATES) {
    if (Math.abs(rate - n) < 0.01) return rate;
  }
  return 1.0;
}

/**
 * 把任意来源的对象清洗成合法 `SettingsSnapshot`。
 * @param raw  待清洗对象（localStorage 解析结果 / 设置 patch 合并结果）。
 * @param base 非法/缺失字段的回退来源；默认 `SETTINGS_DEFAULTS`。
 */
export function sanitizeSettings(raw: unknown, base: SettingsSnapshot = SETTINGS_DEFAULTS): SettingsSnapshot {
  const src = isRecord(raw) ? raw : {};
  const accent = pickEnum<Accent>(src.accent, ACCENTS, base.accent);
  const themeMode = pickEnum<ThemeMode>(src.themeMode, THEME_MODES, base.themeMode);
  const colorPalette = pickEnum<ColorSchemePreset>(src.colorPalette, COLOR_PRESETS, base.colorPalette);
  const knownBehavior = pickEnum<KnownBehavior>(src.knownBehavior, KNOWN_BEHAVIORS, base.knownBehavior);
  const practiceOrder = pickEnum<PracticeOrder>(src.practiceOrder, PRACTICE_ORDERS, base.practiceOrder);
  let featuredModes: PracticeMode[] = [...base.featuredModes];
  if (Array.isArray(src.featuredModes)) {
    const picked: PracticeMode[] = [];
    for (const value of src.featuredModes) {
      if (typeof value === 'string' && (PRACTICE_MODES as string[]).includes(value) && !picked.includes(value as PracticeMode)) {
        picked.push(value as PracticeMode);
      }
    }
    if (picked.length > 0) featuredModes = picked;
  }

  const rawParseUrl = pickString(src.smartParseUrl, base.smartParseUrl).trim();
  const smartParseUrl = rawParseUrl.length > 0 ? rawParseUrl : SMART_PARSE_URL;

  const rawBookId = toFiniteNumber(src.selectedBookId);
  const selectedBookId = rawBookId === null ? base.selectedBookId : Math.round(rawBookId);

  const rawExamDate = toFiniteNumber(src.examDate);
  const examDate = rawExamDate === null ? base.examDate : Math.max(0, Math.round(rawExamDate));

  return {
    dailyGoal: clampInt(src.dailyGoal, GOAL_RANGE.min, GOAL_RANGE.max, base.dailyGoal),
    ttsEnabled: pickBool(src.ttsEnabled, base.ttsEnabled),
    smartParseUrl,
    reminderEnabled: pickBool(src.reminderEnabled, base.reminderEnabled),
    reminderHour: clampInt(src.reminderHour, 0, 23, base.reminderHour),
    selectedBookId,
    accent,
    speechRate: pickSpeechRate(src.speechRate),
    selfRatingEnabled: pickBool(src.selfRatingEnabled, base.selfRatingEnabled),
    newQuota: clampInt(src.newQuota, QUOTA_RANGE.min, QUOTA_RANGE.max, base.newQuota),
    reviewQuota: clampInt(src.reviewQuota, QUOTA_RANGE.min, QUOTA_RANGE.max, base.reviewQuota),
    mistakeQuota: clampInt(src.mistakeQuota, QUOTA_RANGE.min, QUOTA_RANGE.max, base.mistakeQuota),
    examName: pickString(src.examName, base.examName).trim(),
    examDate,
    varyDistractors: pickBool(src.varyDistractors, base.varyDistractors),
    revealOptionMeanings: pickBool(src.revealOptionMeanings, base.revealOptionMeanings),
    themeMode,
    colorPalette,
    autoBackupEnabled: pickBool(src.autoBackupEnabled, base.autoBackupEnabled),
    backupIntervalHours: clampInt(
      src.backupIntervalHours,
      0,
      BACKUP_RANGE.maxIntervalHours,
      base.backupIntervalHours,
    ),
    backupKeepCount: clampInt(
      src.backupKeepCount,
      BACKUP_RANGE.minKeep,
      BACKUP_RANGE.maxKeep,
      base.backupKeepCount,
    ),
    knownBehavior,
    keepMistakesPermanently: pickBool(src.keepMistakesPermanently, base.keepMistakesPermanently),
    practiceOrder,
    featuredModes,
    settingsUpdatedAt: Math.max(0, Math.round(toFiniteNumber(src.settingsUpdatedAt) ?? base.settingsUpdatedAt)),
    appMode: pickEnum<AppMode>(src.appMode, APP_MODES, base.appMode),
    nextSelectedBook: pickEnum<NextBookId>(src.nextSelectedBook, NEXT_BOOK_IDS, base.nextSelectedBook),
    nextFlashMastery: pickEnum<NextFlashMastery>(src.nextFlashMastery, NEXT_FLASH_MASTERIES, base.nextFlashMastery),
    nextSkipMastered: pickBool(src.nextSkipMastered, base.nextSkipMastered),
    nextMeaningCefrLevels: (() => {
      if (Array.isArray(src.nextMeaningCefrLevels)) {
        const picked: NextCefrLevel[] = [];
        for (const item of src.nextMeaningCefrLevels) {
          const code = typeof item === 'string' ? item.trim().toUpperCase() : '';
          if ((NEXT_CEFR_LEVELS as readonly string[]).includes(code) && !picked.includes(code as NextCefrLevel)) {
            picked.push(code as NextCefrLevel);
          }
        }
        return picked;
      }
      return [...base.nextMeaningCefrLevels];
    })(),
    nextOnboardingDone: pickBool(src.nextOnboardingDone, base.nextOnboardingDone),
    nextEnglishUi: pickBool(src.nextEnglishUi, base.nextEnglishUi),
    nextResponseTimerEnabled: pickBool(src.nextResponseTimerEnabled, base.nextResponseTimerEnabled),
    nextSessionSize: clampInt(
      src.nextSessionSize,
      NEXT_SESSION_SIZE_RANGE.min,
      NEXT_SESSION_SIZE_RANGE.max,
      base.nextSessionSize,
    ),
  };
}

/** 安全访问 localStorage（隐私模式/SSR/测试环境无 localStorage 时返回 null）。 */
function getLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** 从 localStorage 读取并清洗设置；任何异常回退默认值。 */
export function loadSettings(): SettingsSnapshot {
  const storage = getLocalStorage();
  if (!storage) return { ...SETTINGS_DEFAULTS };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...SETTINGS_DEFAULTS };
    const parsed: unknown = JSON.parse(raw);
    return sanitizeSettings(parsed, SETTINGS_DEFAULTS);
  } catch {
    return { ...SETTINGS_DEFAULTS };
  }
}

/** 保存设置（裸对象 JSON）。成功返回 true；localStorage 不可用/配额满返回 false。 */
export function saveSettings(settings: SettingsSnapshot): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** 启动早期（React 挂载前）读取主题配置，避免明暗/配色闪烁。 */
export function readEarlyTheme(): { themeMode: ThemeMode; colorPalette: ColorSchemePreset } {
  const s = loadSettings();
  return { themeMode: s.themeMode, colorPalette: s.colorPalette };
}

/** 将 SYSTEM 解析为实际明暗；非浏览器环境默认 light。 */
export function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'DARK') return 'dark';
  if (mode === 'LIGHT') return 'light';
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    /* ignore */
  }
  return 'light';
}

/**
 * 把主题属性写到 `<html>`（`data-theme` + `data-palette`，与 tokens.css 对齐）。
 * 安全处理 SSR；非浏览器环境为 no-op。
 */
export function applyThemeSettings(themeMode: ThemeMode, colorPalette: ColorSchemePreset): void {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const root = document.documentElement;
    const effective = resolveEffectiveTheme(themeMode);
    root.setAttribute('data-theme', effective);
    root.setAttribute('data-palette', colorPalette);
    root.style.colorScheme = effective;
  } catch {
    /* ignore */
  }
}

/** 兼容别名：从已保存设置读取主题并应用到文档。 */
export function applyStoredTheme(): void {
  const { themeMode, colorPalette } = readEarlyTheme();
  applyThemeSettings(themeMode, colorPalette);
}

/** 把 `smartParseUrl` 配置拆成候选地址列表（与 Android `SettingsStore.smartParseUrls()` 一致）。 */
export function parseSmartParseUrls(raw: string | null | undefined): string[] {
  return String(raw ?? '')
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith('http'));
}

/** 从设置读取智能解析候选地址。 */
export function getSmartParseUrls(
  settings: Pick<SettingsSnapshot, 'smartParseUrl'> = loadSettings(),
): string[] {
  return parseSmartParseUrls(settings.smartParseUrl);
}
