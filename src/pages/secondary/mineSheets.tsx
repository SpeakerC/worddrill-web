/**
 * MinePage 弹层集合：学习设置 / 语音提醒 / 备份快照 / 配色外观 / 帮助与关于。
 * 每个弹层都使用共享 `BottomSheet` / `AppConfirmSheet` / `AppTextSheet`，
 * 天然支持 ESC、遮罩点击、焦点 trap 与键盘操作。
 */

import { useMemo, useState } from 'react';
import {
  AppConfirmSheet,
  AppTextSheet,
  BottomSheet,
  SheetActionRow,
  SheetOptionCard,
} from '../../components/BottomSheet';
import { Button, PillBadge, Switch, TextField } from '../../components/ui';
import {
  GOAL_PRESETS,
  KNOWN_BEHAVIOR_META,
  QUOTA_RANGE,
  REMINDER_HOURS,
  SPEECH_RATES,
  SETTINGS_DEFAULTS,
  THEME_MODES,
  THEME_MODE_META,
  COLOR_PRESETS,
  COLOR_PRESET_META,
  type ColorSchemePreset,
  type KnownBehavior,
  type ThemeMode,
} from '../../domain';
import {
  clearPracticeLog,
  clearSnapshots,
  exportBackup,
  getAppState,
  refreshSnapshotMeta,
  restoreLatestSnapshot,
  setAutoBackupEnabled,
  setColorPalette,
  setDailyGoal,
  setExam,
  setKnownBehavior,
  setQuotas,
  setReminder,
  setSpeechRate,
  setThemeMode,
  setNotice,
  takeSnapshotNow,
  useAppState,
} from '../../data/store';
import { downloadText } from '../../data/backup';
import { maybeNotifyReminder, scheduleReminderCheck } from '../../data/reminder';
import {
  ABOUT_FALLBACK,
  HELP_BODY,
  LEGACY_APP_URL,
  LICENSE_FALLBACK,
  PRIVACY_FALLBACK,
  WEB_ABOUT_NOTE,
  WEB_ABOUT_ROWS,
  compactDateStamp,
  daysUntilExam,
  examDateFromDays,
  formatDateTime,
  formatSpeechRate,
  palettePreview,
  parseAboutText,
  type MineDocs,
} from './texts';

export type MineSheetType =
  | 'goal'
  | 'quota'
  | 'exam'
  | 'knownBehavior'
  | 'rate'
  | 'reminderHour'
  | 'palette'
  | 'theme'
  | 'backup'
  | 'backupRestoreConfirm'
  | 'backupClearConfirm'
  | 'clearLogConfirm'
  | 'help'
  | 'privacy'
  | 'license'
  | 'about'
  | 'ttsDiagnose';

export interface MineSheetsProps {
  sheet: MineSheetType | null;
  setSheet: (next: MineSheetType | null) => void;
  docs: MineDocs | null;
  ttsDiag: string;
}

const GOAL_DESCRIPTIONS: Record<number, string> = {
  15: '轻松保持手感，零压力',
  30: '推荐日常标准节奏',
  50: '稳步提升词汇覆盖',
  80: '备考冲刺高强度练习',
  120: '极限全速刷词冲刺',
};

function goalDescription(goal: number): string {
  return GOAL_DESCRIPTIONS[goal] ?? '自定义每日目标';
}

function quotaToNumber(text: string, fallback: number): number {
  const parsed = Number.parseInt(text.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(QUOTA_RANGE.max, Math.max(QUOTA_RANGE.min, parsed));
}

export function MineSheets({ sheet, setSheet, docs, ttsDiag }: MineSheetsProps) {
  const state = useAppState();
  const settings = state.settings;
  const close = () => setSheet(null);

  /* ------------------------------- 每日目标 ------------------------------- */
  if (sheet === 'goal') {
    const custom = !GOAL_PRESETS.includes(settings.dailyGoal as (typeof GOAL_PRESETS)[number]);
    const goals = custom ? [...GOAL_PRESETS, settings.dailyGoal] : [...GOAL_PRESETS];
    return (
      <BottomSheet
        open
        onClose={close}
        title="设置每日目标"
        subtitle="决定首页环形进度条与每日打卡完成标准"
        footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel="关闭" onConfirm={close} />}
      >
        {goals.map((goal) => (
          <SheetOptionCard
            key={goal}
            title={`${goal} 词 / 天`}
            subtitle={goalDescription(goal)}
            selected={goal === settings.dailyGoal}
            onClick={() => {
              setDailyGoal(goal);
              setNotice(`每日目标已设为 ${goal} 词`);
              close();
            }}
          />
        ))}
      </BottomSheet>
    );
  }

  /* ------------------------------ 学习包题量 ------------------------------ */
  if (sheet === 'quota') {
    return <QuotaSheet onClose={close} />;
  }

  /* ------------------------------- 考试倒计时 ------------------------------ */
  if (sheet === 'exam') {
    return <ExamSheet onClose={close} />;
  }

  /* -------------------------- “会 / 记得”处理方式 ------------------------- */
  if (sheet === 'knownBehavior') {
    const options: KnownBehavior[] = ['ENTER_REVIEW', 'FLASHCARD_DIRECT_MASTER', 'ALL_DIRECT_MASTER'];
    return (
      <BottomSheet
        open
        onClose={close}
        title="“会 / 记得”处理方式"
        subtitle="选择答对或闪卡右滑「记得」后，单词如何进入复习系统"
      >
        {options.map((behavior) => (
          <SheetOptionCard
            key={behavior}
            title={KNOWN_BEHAVIOR_META[behavior].label}
            subtitle={KNOWN_BEHAVIOR_META[behavior].subtitle}
            selected={settings.knownBehavior === behavior}
            onClick={() => {
              setKnownBehavior(behavior);
              setNotice(`已切换为「${KNOWN_BEHAVIOR_META[behavior].short}」`);
              close();
            }}
          />
        ))}
      </BottomSheet>
    );
  }

  /* --------------------------------- 语速 --------------------------------- */
  if (sheet === 'rate') {
    return (
      <BottomSheet
        open
        onClose={close}
        title="朗读语速"
        subtitle="调节浏览器语音播报速率，支持美式 / 英式发音"
      >
        {SPEECH_RATES.map((rate) => (
          <SheetOptionCard
            key={rate}
            title={`${formatSpeechRate(rate)}× 语速`}
            subtitle={
              rate < 0.9 ? '偏慢清晰，适合跟读与听写磨细节' : rate <= 1.05 ? '标准自然语速' : '紧凑提速，适合快刷过词'
            }
            selected={Math.abs(rate - settings.speechRate) < 0.01}
            onClick={() => {
              setSpeechRate(rate);
              setNotice(`语速已设为 ${formatSpeechRate(rate)}×`);
              close();
            }}
          />
        ))}
      </BottomSheet>
    );
  }

  /* ----------------------------- 每日复习提醒时间 --------------------------- */
  if (sheet === 'reminderHour') {
    return (
      <BottomSheet
        open
        onClose={close}
        title="每日复习提醒时间"
        subtitle="将在选定整点检查到期复习并推送浏览器通知（需保持页面或 PWA 打开）"
      >
        {REMINDER_HOURS.map((hour) => (
          <SheetOptionCard
            key={hour}
            title={`每天 ${hour}:00`}
            selected={hour === settings.reminderHour}
            onClick={() => {
              setReminder(true, hour);
              try {
                scheduleReminderCheck();
                maybeNotifyReminder(getAppState());
              } catch {
                /* 提醒调度失败不影响设置保存 */
              }
              setNotice(`提醒时间已改为每天 ${hour}:00`);
              close();
            }}
          />
        ))}
      </BottomSheet>
    );
  }

  /* ------------------------------- 配色方案 ------------------------------- */
  if (sheet === 'palette') {
    return <PaletteSheet settings={settings} onClose={close} />;
  }

  /* ------------------------------- 深浅外观 ------------------------------- */
  if (sheet === 'theme') {
    return (
      <BottomSheet
        open
        onClose={close}
        title="主题外观"
        subtitle="切换浅色、深色或跟随系统外观"
        footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel="关闭" onConfirm={close} />}
      >
        {THEME_MODES.map((mode: ThemeMode) => (
          <SheetOptionCard
            key={mode}
            title={THEME_MODE_META[mode].label}
            subtitle={THEME_MODE_META[mode].subtitle}
            selected={settings.themeMode === mode}
            onClick={() => {
              setThemeMode(mode);
              setNotice(`外观已切换为「${THEME_MODE_META[mode].label}」`);
              close();
            }}
          />
        ))}
      </BottomSheet>
    );
  }

  /* --------------------------- 自动备份与快照管理 --------------------------- */
  if (sheet === 'backup') {
    return (
      <BackupSheet
        snapshotCount={state.snapshotCount}
        snapshotLastAt={state.snapshotLastAt}
        autoBackupEnabled={settings.autoBackupEnabled}
        intervalHours={settings.backupIntervalHours}
        onClose={close}
        onRestore={() => setSheet('backupRestoreConfirm')}
        onClear={() => setSheet('backupClearConfirm')}
      />
    );
  }

  if (sheet === 'backupRestoreConfirm') {
    return <BackupRestoreConfirmSheet snapshotLastAt={state.snapshotLastAt} onClose={() => setSheet('backup')} onDone={close} />;
  }

  if (sheet === 'backupClearConfirm') {
    return <BackupClearConfirmSheet onClose={() => setSheet('backup')} onDone={close} />;
  }

  /* ----------------------------- 清空练习记录确认 --------------------------- */
  if (sheet === 'clearLogConfirm') {
    return <ClearLogConfirmSheet onClose={close} />;
  }

  /* ------------------------------- 帮助与文档 ------------------------------ */
  if (sheet === 'help') {
    return (
      <AppTextSheet
        open
        onClose={close}
        title="使用帮助"
        subtitle="WordDrill 功能、快捷键与 Web 版说明"
        body={HELP_BODY}
      />
    );
  }

  if (sheet === 'privacy') {
    return (
      <AppTextSheet
        open
        onClose={close}
        title="隐私政策"
        subtitle="Web / PWA 版 · 数据保存在本机，不收集个人信息"
        body={docs?.privacyMd?.trim() || PRIVACY_FALLBACK}
        markdown
      />
    );
  }

  if (sheet === 'license') {
    return (
      <AppTextSheet
        open
        onClose={close}
        title="开放源代码许可"
        subtitle="GNU General Public License v3.0 · Web 版组件与字体"
        body={docs?.licenseMd?.trim() || LICENSE_FALLBACK}
        markdown
      />
    );
  }

  /* --------------------------------- 关于 --------------------------------- */
  if (sheet === 'about') {
    return <AboutSheet docs={docs} onClose={close} onOpenDoc={(type) => setSheet(type)} />;
  }

  /* ------------------------------- 发音诊断 ------------------------------- */
  if (sheet === 'ttsDiagnose') {
    return (
      <AppTextSheet
        open
        onClose={close}
        title="发音诊断"
        subtitle="浏览器语音合成与朗读环境检测"
        body={ttsDiag || '正在检测浏览器语音环境…'}
      />
    );
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* 学习包题量                                                                  */
/* -------------------------------------------------------------------------- */

function QuotaSheet({ onClose }: { onClose: () => void }) {
  const { settings } = useAppState();
  const [review, setReview] = useState(String(settings.reviewQuota));
  const [mistake, setMistake] = useState(String(settings.mistakeQuota));
  const [fresh, setFresh] = useState(String(settings.newQuota));

  const digits = (v: string, setter: (s: string) => void) => setter(v.replace(/\D/g, '').slice(0, 3));

  const save = () => {
    const reviewQuota = quotaToNumber(review, SETTINGS_DEFAULTS.reviewQuota);
    const mistakeQuota = quotaToNumber(mistake, SETTINGS_DEFAULTS.mistakeQuota);
    const newQuota = quotaToNumber(fresh, SETTINGS_DEFAULTS.newQuota);
    setQuotas(newQuota, reviewQuota, mistakeQuota);
    setNotice(`学习包配额已保存：复习 ${reviewQuota} / 错题 ${mistakeQuota} / 新词 ${newQuota}`);
    onClose();
  };

  return (
    <BottomSheet
      open
      onClose={onClose}
      title="每日学习包题量"
      subtitle="自定义到期复习、错题巩固与新词的单日抽取配额"
      footer={
        <SheetActionRow
          dismissLabel="取消"
          onDismiss={onClose}
          confirmLabel="保存配额"
          confirmIcon="save"
          onConfirm={save}
        />
      }
    >
      <TextField
        label="到期复习配额"
        value={review}
        onChange={(v) => digits(v, setReview)}
        inputMode="numeric"
        placeholder="30"
        hint="每项范围 0–100；填 0 表示该类型不纳入每日学习包。"
        autoFocus
      />
      <TextField
        label="错题配额"
        value={mistake}
        onChange={(v) => digits(v, setMistake)}
        inputMode="numeric"
        placeholder="10"
        hint="优先抽取错得最多、最该复习的单词。"
      />
      <TextField
        label="新词配额"
        value={fresh}
        onChange={(v) => digits(v, setFresh)}
        inputMode="numeric"
        placeholder="20"
        hint="按当前词库顺序抽取未练习过的新词。"
      />
      <p className="mine-sheet-note">
        当前配额：复习 {settings.reviewQuota} · 错题 {settings.mistakeQuota} · 新词 {settings.newQuota}
      </p>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 考试倒计时                                                                  */
/* -------------------------------------------------------------------------- */

function ExamSheet({ onClose }: { onClose: () => void }) {
  const { settings } = useAppState();
  const [name, setName] = useState(settings.examName);
  const [days, setDays] = useState(() =>
    settings.examDate > Date.now() ? String(Math.max(1, daysUntilExam(settings.examDate))) : '30',
  );

  const save = () => {
    const parsedDays = Number.parseInt(days.trim(), 10);
    const n = Number.isFinite(parsedDays) ? parsedDays : 0;
    if (n <= 0) {
      setExam('', 0);
      setNotice('已清除考试倒计时');
    } else {
      const safeDays = Math.min(3650, Math.max(1, n));
      const trimmed = name.trim().slice(0, 24);
      setExam(trimmed, examDateFromDays(safeDays));
      setNotice(`已设置考试倒计时：${trimmed || '考试'}（${safeDays} 天）`);
    }
    onClose();
  };

  return (
    <BottomSheet
      open
      onClose={onClose}
      title="考试倒计时"
      subtitle="设置考试节点，首页将自动计算剩余天数与每日建议词量"
      footer={
        <SheetActionRow
          dismissLabel="取消"
          onDismiss={onClose}
          confirmLabel="保存设置"
          confirmIcon="save"
          onConfirm={save}
        />
      }
    >
      <TextField
        label="考试名称（如 高考 / 四级）"
        value={name}
        onChange={(v) => setName(v.slice(0, 24))}
        placeholder="高考"
        maxLength={24}
        autoFocus
        hint="留空时显示为「已设置」。"
      />
      <TextField
        label="距离考试天数（填 0 表示清除）"
        value={days}
        onChange={(v) => setDays(v.replace(/\D/g, '').slice(0, 4))}
        inputMode="numeric"
        placeholder="30"
        hint="从今天本地零点起计算；保存后首页展示倒计时与每日建议词量。"
      />
      {settings.examDate > 0 ? (
        <p className="mine-sheet-note">
          当前设置：{settings.examName.trim() || '未命名考试'} · {formatDateTime(settings.examDate).slice(0, 10)}
          {daysUntilExam(settings.examDate) >= 0 ? `（还有 ${daysUntilExam(settings.examDate)} 天）` : '（已过）'}
        </p>
      ) : null}
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 配色方案                                                                    */
/* -------------------------------------------------------------------------- */

function PaletteSheet({
  settings,
  onClose,
}: {
  settings: ReturnType<typeof useAppState>['settings'];
  onClose: () => void;
}) {
  const dark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  return (
    <BottomSheet
      open
      onClose={onClose}
      title="配色方案"
      subtitle="切换实时预览，明暗模式均已适配"
      footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel="完成" onConfirm={onClose} />}
    >
      {COLOR_PRESETS.map((preset: ColorSchemePreset) => {
        const preview = palettePreview(preset, dark);
        return (
          <SheetOptionCard
            key={preset}
            title={COLOR_PRESET_META[preset].label}
            subtitle={COLOR_PRESET_META[preset].subtitle}
            selected={preset === settings.colorPalette}
            onClick={() => {
              setColorPalette(preset);
              setNotice(`配色已切换为「${COLOR_PRESET_META[preset].label}」`);
            }}
            leading={
              <span
                className="palette-swatch"
                style={{ background: `linear-gradient(135deg, ${preview.heroBg}, ${preview.heroDeep})` }}
                aria-hidden
              >
                <span className="palette-swatch__dot" style={{ background: preview.brand }} />
              </span>
            }
          />
        );
      })}
      <p className="mine-sheet-note">切换后立即生效并自动保存；深浅外观可在「深浅外观」中单独设置。</p>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 自动备份与快照                                                              */
/* -------------------------------------------------------------------------- */

function BackupSheet({
  snapshotCount,
  snapshotLastAt,
  autoBackupEnabled,
  intervalHours,
  onClose,
  onRestore,
  onClear,
}: {
  snapshotCount: number;
  snapshotLastAt: number;
  autoBackupEnabled: boolean;
  intervalHours: number;
  onClose: () => void;
  onRestore: () => void;
  onClear: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const lastStr = formatDateTime(snapshotLastAt);

  const snapshotNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await takeSnapshotNow();
      await refreshSnapshotMeta();
      setNotice(ok ? '已保存本地快照' : '快照失败：当前环境无法保存');
      if (ok) onClose();
    } catch (err) {
      setNotice(`快照失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open
      onClose={onClose}
      title="自动备份管理"
      subtitle={`最近快照：${lastStr}（共 ${snapshotCount} 份）`}
      footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel="关闭" onConfirm={onClose} />}
    >
      <div className="sheet-inline-field">
        <div className="sheet-inline-field__body">
          <span className="sheet-inline-field__title">启用自动备份</span>
          <span className="sheet-inline-field__sub">
            {intervalHours > 0
              ? `按间隔自动保留本地轻量进度快照（每 ${intervalHours} 小时检查一次）`
              : '当前间隔为 0：仅在手动点击时保存快照'}
          </span>
        </div>
        <Switch
          checked={autoBackupEnabled}
          onChange={(v) => {
            setAutoBackupEnabled(v);
            setNotice(v ? '已开启自动备份' : '已关闭自动备份');
          }}
          label="启用自动备份"
        />
      </div>
      <SheetOptionCard
        title={busy ? '正在保存快照…' : '立即存一份快照'}
        subtitle="保存当前词库进度、星标与助记笔记到本地"
        selected={false}
        onClick={() => void snapshotNow()}
      />
      <SheetOptionCard
        title="从最近自动备份恢复"
        subtitle={
          snapshotCount > 0
            ? `将用 ${lastStr} 的快照覆盖当前学习状态`
            : '暂无可用自动备份'
        }
        selected={false}
        onClick={onRestore}
      />
      <SheetOptionCard
        title="清除备份缓存"
        subtitle="仅删除历史自动备份快照，不影响当前数据"
        selected={false}
        destructive
        onClick={onClear}
      />
      <p className="mine-sheet-note">
        快照保存在本机 IndexedDB 的 meta 记录中，不会上传到网络；清除浏览器站点数据会同时清空快照。
      </p>
    </BottomSheet>
  );
}

function BackupRestoreConfirmSheet({
  snapshotLastAt,
  onClose,
  onDone,
}: {
  snapshotLastAt: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const msg = await restoreLatestSnapshot();
      await refreshSnapshotMeta();
      if (msg) setNotice(`已覆盖恢复：${msg}`);
      else setNotice('暂无可用自动备份');
      onDone();
    } catch (err) {
      setNotice(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppConfirmSheet
      open
      onClose={onClose}
      title="从最近自动备份恢复？"
      message={`将用最近一份快照（${formatDateTime(snapshotLastAt)}）覆盖当前学习状态：词库进度、星标、错题与助记笔记都会回到快照时的状态。`}
      confirmLabel="覆盖恢复"
      destructive
      loading={busy}
      onConfirm={() => void confirm()}
    />
  );
}

function BackupClearConfirmSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearSnapshots();
      await refreshSnapshotMeta();
      setNotice('已清除全部备份快照');
      onDone();
    } catch (err) {
      setNotice(`清除失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppConfirmSheet
      open
      onClose={onClose}
      title="清除备份缓存？"
      message="仅删除历史自动备份快照，不影响当前词库与学习数据。清除后无法再从快照恢复，但可随时重新手动保存。"
      confirmLabel="清除缓存"
      destructive
      loading={busy}
      onConfirm={() => void confirm()}
    />
  );
}

function ClearLogConfirmSheet({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearPracticeLog();
      setNotice('已清空练习记录');
      onClose();
    } catch (err) {
      setNotice(`清空失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppConfirmSheet
      open
      onClose={onClose}
      title="清空练习记录？"
      message="清空后，所有单词的练习次数与最近练习时间将清零（每日学习包会重新抽取新词）；星标、错题、复习排期、打卡统计与成就保留。此操作不可撤销，建议先导出一份 JSON 备份。"
      confirmLabel="确认清空"
      destructive
      loading={busy}
      onConfirm={() => void confirm()}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* 关于                                                                        */
/* -------------------------------------------------------------------------- */

function AboutSheet({
  docs,
  onClose,
  onOpenDoc,
}: {
  docs: MineDocs | null;
  onClose: () => void;
  onOpenDoc: (type: 'license' | 'privacy') => void;
}) {
  const info = useMemo(
    () => (docs?.aboutText?.trim() ? parseAboutText(docs.aboutText) : ABOUT_FALLBACK),
    [docs?.aboutText],
  );
  // Android about.txt 中“架构 / 数据”两行带 Android 平台描述，Web 版以 Web 信息行替代。
  const androidRows = info.rows.filter((r) => r.label !== '数据' && r.label !== '架构');
  const note = info.note ? `${info.note}\n\n${WEB_ABOUT_NOTE}` : WEB_ABOUT_NOTE;

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={`${info.name} ${info.version}`}
      subtitle={info.summary || '看单词、记释义、练拼写、听发音'}
      trailing={<PillBadge tone="brand">Web 重构版</PillBadge>}
      footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel="关闭" onConfirm={onClose} />}
    >
      <div className="about-card">
        {info.developer ? (
          <div className="about-row">
            <span className="about-row__label">开发者</span>
            <span className="about-row__value">{info.developer}</span>
          </div>
        ) : null}
        {androidRows.map((row, i) => (
          <div key={`about-${row.label}-${i}`} className="about-row">
            {row.label ? <span className="about-row__label">{row.label}</span> : null}
            <span className="about-row__value">{row.value}</span>
          </div>
        ))}
        {WEB_ABOUT_ROWS.map((row) => (
          <div key={`web-${row.label}`} className="about-row">
            <span className="about-row__label">{row.label}</span>
            <span className="about-row__value">{row.value}</span>
          </div>
        ))}
      </div>
      <p className="about-note">{note}</p>
      <div className="about-links">
        <a className="btn btn--outline btn--sm" href={LEGACY_APP_URL}>
          访问旧版（v3.0）
        </a>
        <Button variant="outline" size="sm" icon="lock" onClick={() => onOpenDoc('privacy')}>
          隐私政策
        </Button>
        <Button variant="outline" size="sm" icon="description" onClick={() => onOpenDoc('license')}>
          开放源代码许可
        </Button>
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 导出 / 备份辅助（供 MinePage 复用）                                          */
/* -------------------------------------------------------------------------- */

export async function performExportBackup(): Promise<boolean> {
  try {
    const json = await exportBackup();
    const ok = downloadText(`worddrill-backup-${compactDateStamp()}.json`, json, 'application/json');
    setNotice(ok ? '备份已导出' : '导出失败：当前环境不支持文件下载');
    return ok;
  } catch (err) {
    setNotice(`导出失败：${err instanceof Error ? err.message : '未知错误'}`);
    return false;
  }
}
