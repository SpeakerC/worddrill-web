import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from 'react';
import {
  HeroGradientCard,
  GlassCard,
  PillBadge,
  SectionHeader,
  SettingDivider,
  SettingRow,
  Switch,
  TabHeader,
} from '../components/ui';
import { Icon } from '../components/icons';
import { AppConfirmSheet } from '../components/BottomSheet';
import { AppModeDropdownTrigger } from '../components/ModeSwitcher';
import {
  ACCENTS,
  ACCENT_META,
  APP_VERSION,
  COLOR_PRESET_META,
  KNOWN_BEHAVIOR_META,
  THEME_MODE_META,
} from '../domain';
import {
  getAppState,
  importBackup,
  setKeepMistakesPermanently,
  replaceFromBackup,
  refreshSnapshotMeta,
  setAccent,
  setAppMode,
  setNotice,
  setReminder,
  setSelfRatingEnabled,
  setTtsEnabled,
  setVaryDistractors,
  setRevealOptionMeanings,
  useAppState,
} from '../data/store';
import { studySummary } from '../data/selectors';
import { refreshVoices, speak, ttsDiagnose } from '../data/tts';
import { ensureReminderPermission, maybeNotifyReminder, scheduleReminderCheck } from '../data/reminder';
import { isStandalone, promptInstall } from '../pwa';
import { MineSheets, performExportBackup, type MineSheetType } from './secondary/mineSheets';
import { CloudSyncSheet } from './secondary/CloudSyncSheet';
import { getCloudSyncManager } from '../data/sync/cloudSync';
import {
  daysUntilExam,
  formatDateTime,
  formatSpeechRate,
  LEGACY_APP_URL,
  loadMineDocs,
  type MineDocs,
} from './secondary/texts';
import './mine.css';

export default function MinePage() {
  const state = useAppState();
  const settings = state.settings;

  const [sheet, setSheet] = useState<MineSheetType | null>(null);
  const [docs, setDocs] = useState<MineDocs | null>(null);
  const [ttsDiag, setTtsDiag] = useState('');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const cloudManager = useMemo(() => getCloudSyncManager(), []);
  const cloudState = useSyncExternalStore(
    cloudManager.subscribe,
    cloudManager.getState,
    cloudManager.getState,
  );
  const [confirmReplace, setConfirmReplace] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importModeRef = useRef<'merge' | 'replace'>('merge');
  const mountedRef = useRef(true);

  const bookId = useMemo(() => {
    const selected = state.books.find((b) => b.id === settings.selectedBookId);
    return selected?.id ?? state.books[0]?.id ?? 0;
  }, [state.books, settings.selectedBookId]);

  const summary = useMemo(
    () => studySummary(state, 7, settings.dailyGoal, bookId > 0 ? bookId : undefined),
    [state, settings.dailyGoal, bookId],
  );

  useEffect(() => {
    mountedRef.current = true;
    void loadMineDocs().then((d) => {
      if (mountedRef.current) setDocs(d);
    });
    void refreshSnapshotMeta().catch(() => {
      /* 快照元信息刷新失败不影响页面 */
    });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const goalPct = settings.dailyGoal > 0 ? Math.min(1, Math.max(0, summary.todayAnswered / settings.dailyGoal)) : 0;

  /* ------------------------------ 提醒开关 ------------------------------ */
  const handleReminderToggle = useCallback(
    async (enabled: boolean) => {
      if (reminderBusy) return;
      if (!enabled) {
        setReminder(false, settings.reminderHour);
        setNotice('已关闭每日复习提醒');
        return;
      }
      setReminderBusy(true);
      try {
        const granted = await ensureReminderPermission();
        if (!granted) {
          setReminder(false, settings.reminderHour);
          setNotice('未获得通知权限或当前浏览器不支持通知，无法开启提醒');
          return;
        }
        setReminder(true, settings.reminderHour);
        try {
          scheduleReminderCheck();
          maybeNotifyReminder(getAppState());
        } catch {
          /* 调度失败不阻塞设置保存；页面打开期间会继续检查 */
        }
        if (mountedRef.current) {
          setNotice(`已开启每日复习提醒（每天 ${settings.reminderHour}:00 检查）`);
        }
      } catch (err) {
        setReminder(false, settings.reminderHour);
        setNotice(`开启提醒失败：${err instanceof Error ? err.message : '未知错误'}`);
      } finally {
        if (mountedRef.current) setReminderBusy(false);
      }
    },
    [reminderBusy, settings.reminderHour],
  );

  /* ------------------------------ 发音诊断 ------------------------------ */
  const handleDiagnose = useCallback(() => {
    try {
      refreshVoices();
      speak('abandon', {
        accent: settings.accent,
        rate: settings.speechRate,
        force: true,
        onError: (msg) => setNotice(msg),
      });
    } catch {
      /* 无语音环境时由诊断文案说明 */
    }
    setTtsDiag(ttsDiagnose(settings));
    setSheet('ttsDiagnose');
  }, [settings]);

  /* ------------------------------ 备份导出/导入 ------------------------------ */
  const handleExport = useCallback(async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      await performExportBackup();
    } finally {
      if (mountedRef.current) setBackupBusy(false);
    }
  }, [backupBusy]);

  const handleImportFile = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || backupBusy) return;
    const mode = importModeRef.current;
    importModeRef.current = 'merge';
    // 审计 F-22：限制备份文件大小，避免误选超大文件导致页面卡顿/内存占用过高。
    if (file.size > 10 * 1024 * 1024) {
      setNotice('备份文件过大（超过 10 MB），请确认是否选择了正确的 JSON 备份文件');
      return;
    }
    setBackupBusy(true);
    try {
      const text = await file.text();
      const summaryText = mode === 'replace' ? await replaceFromBackup(text) : await importBackup(text);
      setNotice(summaryText || (mode === 'replace' ? '备份已覆盖恢复' : '备份已导入'));
    } catch (err) {
      setNotice(`导入失败：${err instanceof Error ? err.message : '文件格式不正确或已损坏'}`);
    } finally {
      if (mountedRef.current) setBackupBusy(false);
    }
  }, [backupBusy]);

  /* ------------------------------ PWA 安装 ------------------------------ */
  const handleInstall = useCallback(async () => {
    if (isStandalone()) {
      setNotice('已作为独立应用运行，无需重复安装');
      return;
    }
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') setNotice('已安装到桌面，可从桌面或应用列表直接打开');
      else if (outcome === 'dismissed') setNotice('已取消安装');
      else setNotice('当前浏览器未提供一键安装：请打开浏览器菜单 → 安装应用 / 添加到主屏幕');
    } catch {
      setNotice('当前浏览器未提供一键安装：请打开浏览器菜单 → 安装应用 / 添加到主屏幕');
    }
  }, []);

  /* ------------------------------ 错题永远存在错题本 ------------------------------ */
  const handleKeepMistakesForever = useCallback((enabled: boolean) => {
    setKeepMistakesPermanently(enabled);
    setNotice(enabled ? '已开启：错题将永远存在错题本中' : '已关闭：错题将在练会后自动移出');
  }, []);

  const examConfigured = settings.examDate > 0;
  const cloudStatusText = !cloudState.isConfigured
    ? '不可用'
    : !cloudState.syncCode
      ? '未开启'
      : cloudState.status === 'SYNCING'
        ? '同步中…'
        : cloudState.status === 'ERROR'
          ? '同步异常'
          : cloudState.dirty
            ? '待上传'
            : cloudState.lastSyncedAt > 0
              ? '已同步'
              : '已绑定';
  const cloudSubtitle = cloudState.syncCode
    ? `已绑定 ${cloudState.maskedCode ?? 'WD-••••'} · 点击管理云同步`
    : '无账号同步码 · 跨设备同步词库、复习与学习偏好';
  const examDays = examConfigured ? daysUntilExam(settings.examDate) : 0;
  const examName = settings.examName.trim() || '考试';
  const examSubtitle = !examConfigured
    ? '设置考试节点，自动计算剩余天数与每日建议'
    : examDays > 0
      ? `距「${examName}」还有 ${examDays} 天，可点击修改`
      : examDays === 0
        ? '今天考试 · 加油，可点击修改'
        : '考试日期已过，可点击重新设置';
  const reminderSubtitle = settings.reminderEnabled
    ? `每天 ${settings.reminderHour}:00 检查提醒 · 点击修改（需保持页面或 PWA 打开）`
    : '固定时间提醒到期复习（浏览器需保持页面或 PWA 打开）';
  const standalone = isStandalone();

  return (
    <div className="page mine-page">
      <div className="page-inner mine-inner">
        <TabHeader
          title="我的"
          subtitle={
            <>
              <span className="tab-page-header__sub-dot" />
              本机离线保存 · 数据只在此设备
            </>
          }
          trailing={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AppModeDropdownTrigger
                currentMode={settings.appMode}
                englishUi={settings.nextEnglishUi}
                onSelectMode={(mode) => {
                  if (mode === 'NEXT' && typeof window !== 'undefined') {
                    window.location.hash = '#/next/practice';
                  }
                  setAppMode(mode);
                }}
              />
              <PillBadge tone="glass" icon="lock" title={`WordDrill Web v${APP_VERSION}`}>
                v{APP_VERSION}
              </PillBadge>
            </div>
          }
        />

        <HeroGradientCard className="mine-hero">
          <div className="mine-hero__top">
            <div className="mine-hero__main">
              <p className="hero-card__eyebrow">今日已练</p>
              <p className="mine-hero__value">
                <span className="tabular">{summary.todayAnswered}</span>{' '}
                <span className="mine-hero__unit">词</span>
              </p>
            </div>
            <div className="mine-hero__side">
              <PillBadge tone="hero" icon="event">
                连续 {summary.streak} 天打卡
              </PillBadge>
              <span className="mine-hero__due">
                待复习 <span className="tabular">{summary.dueReview}</span> 词
              </span>
            </div>
          </div>
          <div className="mine-hero__goal">
            <div className="mine-hero__goal-head">
              <span>每日目标</span>
              <span className="tabular">
                {summary.todayAnswered} / {settings.dailyGoal} 词
              </span>
            </div>
            <div
              className="mine-hero__bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(goalPct * 100)}
              aria-label={`今日目标进度：已练 ${summary.todayAnswered} 词，目标 ${settings.dailyGoal} 词`}
            >
              <div className="mine-hero__bar-fill" style={{ width: `${Math.max(2, goalPct * 100)}%` }} />
            </div>
          </div>
        </HeroGradientCard>

        <div className="mine-sections">
          {/* ------------------------------ 学习设置 ------------------------------ */}
          <section className="mine-sec mine-sec--study" aria-labelledby="mine-study-title">
            <SectionHeader
              title={<span id="mine-study-title">学习设置</span>}
              caption="目标 · 判分 · 考试"
            />
            <GlassCard className="mine-card">
              <SettingRow
                icon="tune"
                tone="brand"
                title="每日目标"
                subtitle="决定打卡完成标准与首页进度"
                trailingText={`${settings.dailyGoal} 词`}
                showChevron
                onClick={() => setSheet('goal')}
              />
              <SettingDivider />
              <SettingRow
                icon="book"
                tone="violet"
                title="每日学习包题量"
                subtitle="到期复习 / 错题 / 新词单日配额"
                trailingText={`${settings.reviewQuota}/${settings.mistakeQuota}/${settings.newQuota}`}
                showChevron
                onClick={() => setSheet('quota')}
              />
              <SettingDivider />
              <SettingRow
                icon="event"
                tone="warm"
                title="考试倒计时"
                subtitle={examSubtitle}
                trailingText={examConfigured ? settings.examName.trim() || '已设置' : '未设置'}
                showChevron
                onClick={() => setSheet('exam')}
              />
              <SettingDivider />
              <SettingRow
                icon="checkCircle"
                tone="mint"
                title="“会 / 记得”处理方式"
                subtitle={KNOWN_BEHAVIOR_META[settings.knownBehavior].subtitle}
                trailingText={KNOWN_BEHAVIOR_META[settings.knownBehavior].short}
                showChevron
                onClick={() => setSheet('knownBehavior')}
              />
              <SettingDivider />
              <SettingRow
                icon="history"
                tone="warm"
                title="错题永远存在错题本"
                subtitle="开启后，除人为删除外，错题不会离开错题本"
                trailing={
                  <Switch
                    checked={settings.keepMistakesPermanently}
                    onChange={(v) => void handleKeepMistakesForever(v)}
                    label="错题永远存在错题本"
                  />
                }
              />
              <SettingDivider />
              <SettingRow
                icon="checkBadge"
                tone="cyan"
                title="答完题后自评"
                subtitle="认识 / 模糊 / 忘了调整复习排期"
                trailing={
                  <Switch
                    checked={settings.selfRatingEnabled}
                    onChange={(v) => {
                      setSelfRatingEnabled(v);
                      setNotice(v ? '已开启答完题后自评' : '已关闭答完题后自评');
                    }}
                    label="答完题后自评"
                  />
                }
              />
              <SettingDivider />
              <SettingRow
                icon="shuffle"
                tone="brand"
                title="干扰项变化"
                subtitle="每次从最像的几个词里重抽选项"
                trailing={
                  <Switch
                    checked={settings.varyDistractors}
                    onChange={(v) => {
                      setVaryDistractors(v);
                      setNotice(v ? '已开启干扰项变化' : '已关闭干扰项变化');
                    }}
                    label="干扰项变化"
                  />
                }
              />
              <SettingDivider />
              <SettingRow
                icon="translate"
                tone="mint"
                title="答对后显示选项释义"
                subtitle="汉译英答对后标出其余选项中文"
                trailing={
                  <Switch
                    checked={settings.revealOptionMeanings}
                    onChange={(v) => {
                      setRevealOptionMeanings(v);
                      setNotice(v ? '已开启答对后显示选项释义' : '已关闭答对后显示选项释义');
                    }}
                    label="答对后显示选项释义"
                  />
                }
              />
            </GlassCard>
          </section>

          {/* ------------------------------ 语音与提醒 ------------------------------ */}
          <section className="mine-sec mine-sec--voice" aria-labelledby="mine-voice-title">
            <SectionHeader
              title={<span id="mine-voice-title">语音与提醒</span>}
              caption="Web Speech · 浏览器通知"
            />
            <GlassCard className="mine-card">
              <SettingRow
                icon="volumeUp"
                tone="brand"
                title="单词朗读"
                subtitle="关闭后不出听力题（听音拼写 / 听音选义）"
                trailing={
                  <Switch
                    checked={settings.ttsEnabled}
                    onChange={(v) => {
                      setTtsEnabled(v);
                      setNotice(v ? '已开启单词朗读' : '已关闭单词朗读，听力题将不可用');
                    }}
                    label="单词朗读"
                  />
                }
              />
              <SettingDivider />
              <SettingRow
                icon="recordVoiceOver"
                tone="cyan"
                title="口音偏好"
                subtitle="影响朗读语音与音标显示"
                trailing={
                  <span className="seg-toggle" role="group" aria-label="口音偏好">
                    {ACCENTS.map((accent) => (
                      <button
                        key={accent}
                        type="button"
                        className={`seg-toggle__btn${settings.accent === accent ? ' is-selected' : ''}`}
                        aria-pressed={settings.accent === accent}
                        onClick={() => {
                          if (settings.accent === accent) return;
                          setAccent(accent);
                          setNotice(`口音已切换为${ACCENT_META[accent].label}`);
                        }}
                      >
                        {ACCENT_META[accent].label}
                      </button>
                    ))}
                  </span>
                }
              />
              <SettingDivider />
              <SettingRow
                icon="speed"
                tone="violet"
                title="语速"
                subtitle="0.75× / 1.0× / 1.25× 三档可调"
                trailingText={`${formatSpeechRate(settings.speechRate)}×`}
                showChevron
                onClick={() => setSheet('rate')}
              />
              <SettingDivider />
              <SettingRow
                icon="helpOutline"
                tone="neutral"
                title="测试与诊断发音"
                subtitle="播放「abandon」并查看浏览器语音环境"
                showChevron
                onClick={handleDiagnose}
              />
              <SettingDivider />
              <div className="setting-row mine-reminder-row">
                <span className="setting-row__icon tone-warm" aria-hidden>
                  <Icon name="notifications" size={20} aria-hidden />
                </span>
                <button
                  type="button"
                  className="setting-row__body mine-row-btn"
                  disabled={!settings.reminderEnabled}
                  onClick={() => setSheet('reminderHour')}
                  aria-label={settings.reminderEnabled ? '修改每日复习提醒时间' : undefined}
                >
                  <span className="setting-row__title">每日复习提醒</span>
                  <span className="setting-row__subtitle">{reminderSubtitle}</span>
                </button>
                {settings.reminderEnabled ? (
                  <Icon name="chevronRight" size={18} className="setting-row__chevron" aria-hidden />
                ) : null}
                <Switch
                  checked={settings.reminderEnabled}
                  onChange={(v) => void handleReminderToggle(v)}
                  label="每日复习提醒"
                  disabled={reminderBusy}
                />
              </div>
            </GlassCard>
            <p className="mine-sec__foot">
              语音由浏览器 Web Speech API 提供（推荐 Chrome / Edge）；提醒依赖浏览器通知，需保持页面或已安装的 PWA 打开。
            </p>
          </section>

          {/* ------------------------------ 数据与备份 ------------------------------ */}
          <section className="mine-sec mine-sec--data" aria-labelledby="mine-data-title">
            <SectionHeader
              title={<span id="mine-data-title">数据与备份</span>}
              caption="旧版 · JSON 备份 · 自动快照"
            />
            <GlassCard className="mine-card">
              <SettingRow
                icon="cloudUpload"
                tone="cyan"
                title="云同步"
                subtitle={cloudSubtitle}
                trailingText={cloudStatusText}
                trailingBadge={cloudState.syncCode ? cloudState.status === 'ERROR' : false}
                trailingBadgeTone="wrong"
                showChevron
                ariaLabel="管理云同步"
                onClick={() => {
                  setCloudOpen(true);
                  cloudManager.onForeground();
                }}
              />
              <SettingDivider />
              <SettingRow
                icon="history"
                tone="warm"
                title="访问旧版（保留旧数据）"
                subtitle="旧版 web-3.0 的记录仍保存在本机；新版数据独立，可随时切回继续使用"
                trailingText="旧版"
                showChevron
                href={LEGACY_APP_URL}
                ariaLabel="访问旧版 web-3.0（保留旧数据）"
              />
              <SettingDivider />
              <SettingRow
                icon="save"
                tone="mint"
                title="导出 JSON 备份"
                subtitle="自建词库、错题、星标、打卡、复习排期、成就与设置"
                showChevron
                onClick={() => void handleExport()}
              />
              <SettingDivider />
              <SettingRow
                icon="restore"
                tone="brand"
                title="导入 JSON 备份"
                subtitle="与现有数据合并，不覆盖已有词条（支持旧版 v2 备份）"
                showChevron
                onClick={() => {
                  importModeRef.current = 'merge';
                  fileInputRef.current?.click();
                }}
              />
              <SettingDivider />
              <SettingRow
                icon="restore"
                tone="warm"
                title="覆盖恢复 JSON 备份"
                subtitle="清空当前进度、成就与自建词库后按备份恢复（不可撤销）"
                showChevron
                onClick={() => setConfirmReplace(true)}
              />
              <SettingDivider />
              <SettingRow
                icon="backup"
                tone="mint"
                title="自动备份与快照"
                subtitle={`当前本地保留 ${state.snapshotCount} 份快照${
                  state.snapshotLastAt > 0 ? ` · 最近 ${formatDateTime(state.snapshotLastAt).slice(5)}` : ''
                }`}
                showChevron
                onClick={() => {
                  void refreshSnapshotMeta();
                  setSheet('backup');
                }}
              />
              <SettingDivider />
              <SettingRow
                icon="deleteSweep"
                tone="wrong"
                title="清空练习记录"
                subtitle="练习次数清零（学习包重抽新词），保留星标、错题与复习排期"
                showChevron
                onClick={() => setSheet('clearLogConfirm')}
              />
            </GlassCard>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="mine-file-input"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => void handleImportFile(e)}
            />
          </section>

          {/* -------------------------------- 更多 -------------------------------- */}
          <section className="mine-sec mine-sec--more" aria-labelledby="mine-more-title">
            <SectionHeader
              title={<span id="mine-more-title">更多</span>}
              caption="外观 · 安装 · 帮助"
            />
            <GlassCard className="mine-card">
              <SettingRow
                icon="palette"
                tone="brand"
                title="配色方案"
                subtitle={COLOR_PRESET_META[settings.colorPalette].subtitle}
                trailingText={COLOR_PRESET_META[settings.colorPalette].label}
                trailingBadge
                trailingBadgeTone="brand"
                showChevron
                onClick={() => setSheet('palette')}
              />
              <SettingDivider />
              <SettingRow
                icon="palette"
                tone="violet"
                title="深浅外观"
                subtitle={THEME_MODE_META[settings.themeMode].subtitle}
                trailingText={THEME_MODE_META[settings.themeMode].label}
                showChevron
                onClick={() => setSheet('theme')}
              />
              <SettingDivider />
              <SettingRow
                icon="systemUpdateAlt"
                tone="warm"
                title="安装到桌面（PWA）"
                subtitle={standalone ? '已作为独立应用运行 · 离线可用' : '离线可用 · 像 App 一样打开'}
                trailingText={standalone ? '已安装' : undefined}
                showChevron
                onClick={() => void handleInstall()}
              />
              <SettingDivider />
              <SettingRow
                icon="helpOutline"
                tone="cyan"
                title="使用帮助"
                subtitle="14 种题型、复习等级、快捷键与 Web 版说明"
                showChevron
                onClick={() => setSheet('help')}
              />
              <SettingDivider />
              <SettingRow
                icon="lock"
                tone="neutral"
                title="隐私政策"
                showChevron
                onClick={() => setSheet('privacy')}
              />
              <SettingDivider />
              <SettingRow
                icon="description"
                tone="neutral"
                title="开放源代码许可"
                showChevron
                onClick={() => setSheet('license')}
              />
              <SettingDivider />
              <SettingRow
                icon="infoOutline"
                tone="brand"
                title="关于"
                trailingText={`v${APP_VERSION}`}
                showChevron
                onClick={() => setSheet('about')}
              />
            </GlassCard>
      </section>

      <AppConfirmSheet
        open={confirmReplace}
        onClose={() => setConfirmReplace(false)}
        title="覆盖恢复 JSON 备份？"
        message="将先清空当前学习进度、成就与全部自建词库，再按所选备份文件恢复；内置词库与自动快照保留。此操作不可撤销，建议先导出一份当前备份。"
        confirmLabel="选择备份文件"
        destructive
        onConfirm={() => {
          setConfirmReplace(false);
          importModeRef.current = 'replace';
          fileInputRef.current?.click();
        }}
      />

        <GlassCard soft padded className="mine-webnote">
          <span className="mine-webnote__icon tone-brand" aria-hidden>
            <Icon name="infoOutline" size={18} aria-hidden />
          </span>
          <div className="mine-webnote__body">
            <p className="mine-webnote__title">Web 重构版说明</p>
            <p className="mine-webnote__text">
              v{APP_VERSION} · React + TypeScript + IndexedDB。发音由浏览器 Web Speech API 提供；每日提醒依赖浏览器通知（需保持页面或 PWA
              打开）；数据全部保存在本机浏览器，可导出 JSON 备份迁移。Android 版的 APK 更新、离线语音包与桌面小组件，在此版本中分别以
              PWA 安装、Web Speech 与浏览器通知替代。旧版 web-3.0 入口保留在「数据与备份 → 访问旧版」，旧版记录不会被新版覆盖。
            </p>
          </div>
        </GlassCard>
      </div>
      </div>

      <MineSheets sheet={sheet} setSheet={setSheet} docs={docs} ttsDiag={ttsDiag} />
      <CloudSyncSheet
        open={cloudOpen}
        onClose={() => setCloudOpen(false)}
        manager={cloudManager}
        state={cloudState}
      />
    </div>
  );
}
