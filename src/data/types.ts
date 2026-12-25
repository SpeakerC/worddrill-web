/**
 * WordDrill Web · 数据层类型契约（docs/architecture.md §4.1）。
 *
 * `DataTables` 是 8 张核心表的纯内存镜像（与 Android SQLite 表一一对应），
 * 所有 selector 只读该结构；`AppState` 是 store 暴露给 UI 的单一可变真相。
 */

import type {
  AchievementRow,
  BookRow,
  DailyRow,
  MistakeRow,
  PracticeEventRow,
  PracticeLogRow,
  PracticeMode,
  ReviewRow,
  SettingsSnapshot,
  Word,
} from '../domain';

/** 8 张核心表的内存镜像；数组顺序不是查询契约（selectors 会自行排序）。 */
export interface DataTables {
  books: BookRow[];
  words: Word[];
  mistakes: MistakeRow[];
  practiceLog: PracticeLogRow[];
  daily: DailyRow[];
  review: ReviewRow[];
  practiceEvents: PracticeEventRow[];
  achievements: AchievementRow[];
}

/** 一次性 Toast 通知；`id` 单调递增，供 UI 去重/避免过期定时器误清。 */
export interface Notice {
  id: number;
  message: string;
}

/** store 暴露的完整状态。 */
export interface AppState extends DataTables {
  ready: boolean;
  booting: boolean;
  /** 启动阶段描述文案（显示于 BootSplash）。 */
  bootPhase: string;
  /** 启动进度 0..100（显示于 BootSplash）。 */
  bootProgress: number;
  error: string | null;
  settings: SettingsSnapshot;
  selectedMode: PracticeMode;
  libraryQuery: string;
  notice: Notice | null;
  snapshotCount: number;
  snapshotLastAt: number;
  renames: Record<string, string>;
}

/**
 * 闪卡连续撤销用的精确快照（对应 Android `ReviewRepository.WordProgressSnapshot`）：
 * 记录答题/标记掌握前 5 张表的相关行，`restoreSnapshot` 可无损回滚。
 */
export interface WordProgressSnapshot {
  wordId: number;
  wasKnown: boolean;
  review: ReviewRow | null;
  mistake: MistakeRow | null;
  practiceLog: PracticeLogRow | null;
  daily: DailyRow | null;
  dailyDate: string;
  eventId: number | null;
}

/** 自动备份快照条目（存入 meta `auto_backup`）。 */
export interface AutoBackupItem {
  at: number;
  json: string;
}

/** meta `auto_backup` 结构。 */
export interface AutoBackupMeta {
  lastAt: number;
  items: AutoBackupItem[];
}

/** 存储后端来源。 */
export type StorageBackend = 'indexeddb' | 'memory';

/** 空表集合（用于初始状态与测试）。 */
export function emptyDataTables(): DataTables {
  return {
    books: [],
    words: [],
    mistakes: [],
    practiceLog: [],
    daily: [],
    review: [],
    practiceEvents: [],
    achievements: [],
  };
}