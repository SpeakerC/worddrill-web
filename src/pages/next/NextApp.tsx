/**
 * WordDrill Next · 独立 4-Tab 学习空间（对齐 Android v2.1.0–v2.2.6）。
 *
 * - 练习（Practice）：今日学习/到期复习/7 大专项/CEFR 胶囊/题量选择/义项进度条；
 * - 复习（Review）：0–7 级分布条、30 天热力图、错题/收藏/最近作答子视图与撤销删除；
 * - 词库（Library）：仅词头搜索与高亮、CEFR 筛选、双词库切换、多义徽章与详情弹层；
 * - 我的（Mine）：头部下拉切换回标准模式、Next 偏好设置、全局 CEFR 筛选、云同步与引导重看。
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BottomSheet } from '../../components/BottomSheet';
import { AppDownloadButton } from '../../components/AppDownloadButton';
import { AppModeDropdownTrigger, NextBrandIcon, NextBrandPill } from '../../components/ModeSwitcher';
import { Icon } from '../../components/icons';
import {
  GlassCard,
  PillBadge,
  PillChoiceChip,
  SectionHeader,
  SettingDivider,
  SettingRow,
  Spinner,
  SubScreenTopBar,
  Switch,
  TabHeader,
} from '../../components/ui';
import {
  getCachedNextCatalog,
  loadNextCatalog,
  loadNextMeta,
} from '../../data/assets';
import {
  clearNextMistakes,
  computeNextDayCounts,
  ensureNextStoreLoaded,
  removeNextMistake,
  restoreNextMistake,
  setNextManualLevel,
  toggleNextFavorite,
  useNextStore,
} from '../../data/nextStore';
import {
  setAppMode,
  setKeepMistakesPermanently,
  setNextEnglishUi,
  setNextFlashMastery,
  setNextMeaningCefrLevels,
  setNextOnboardingDone,
  setNextResponseTimerEnabled,
  setNextSelectedBook,
  setNextSessionSize,
  setNextSkipMastered,
  setNotice,
  setThemeMode,
  useAppState,
} from '../../data/store';
import { getCloudSyncManager } from '../../data/sync/cloudSync';
import { speak } from '../../data/tts';
import {
  APP_VERSION,
  NEXT_BOOK_IDS,
  NEXT_CEFR_LEVELS,
  NEXT_SESSION_SIZE_OPTIONS,
  NextDays,
  NextPlanner,
  NextScheduler,
  type NextBookId,
  type NextCard,
  type NextCatalog,
  type NextCefrLevel,
  type NextLexiconMeta,
  type NextPracticeMode,
  type NextProgress,
  type NextWord,
  type ThemeMode,
} from '../../domain';
import { CloudSyncSheet } from '../secondary/CloudSyncSheet';
import { NextLinkedDefinition } from './NextLinkedDefinition';
import { NextOnboardingSheet } from './NextOnboardingSheet';
import { NextSessionScreen } from './NextSessionScreen';
import { nextBookLabel, nextKindLabel, nextModeLabel, nextText } from './nextI18n';
import './next.css';

type NextTab = 'PRACTICE' | 'REVIEW' | 'LIBRARY' | 'MINE';
type ReviewSubView = 'OVERVIEW' | 'LEARNED' | 'MISTAKES' | 'FAVORITES' | 'HISTORY';
type LearnedFilter = 'ALL' | 'LEARNING' | 'MASTERED' | 'MISTAKES';

const CEFR_DESCRIPTIONS: Record<NextCefrLevel, { zh: string; en: string }> = {
  A1: { zh: '入门基础词汇', en: 'Beginner core' },
  A2: { zh: '日常交流词汇', en: 'Elementary daily' },
  B1: { zh: '进阶阅读词汇', en: 'Intermediate' },
  B2: { zh: '高中/四级高频', en: 'Upper-intermediate' },
  C1: { zh: '高级学术词汇', en: 'Advanced academic' },
  C2: { zh: '精通拓展词汇', en: 'Proficiency' },
};

interface ActiveSession {
  mode: NextPracticeMode;
  cards: NextCard[];
}

function highlightMatch(word: string, query: string) {
  const q = query.trim();
  if (!q) return word;
  const idx = word.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return word;
  return (
    <>
      {word.slice(0, idx)}
      <span className="next-highlight">{word.slice(idx, idx + q.length)}</span>
      {word.slice(idx + q.length)}
    </>
  );
}

export default function NextApp() {
  const appState = useAppState();
  const location = useLocation();
  const navigate = useNavigate();
  const settings = appState.settings;
  const en = settings.nextEnglishUi;
  const bookId: NextBookId = settings.nextSelectedBook;
  const otherBookId: NextBookId = bookId === 'gaokao_3500' ? 'cet4' : 'gaokao_3500';
  const nextStore = useNextStore();
  const cloudManager = useMemo(() => getCloudSyncManager(), []);
  const cloudState = useSyncExternalStore(
    cloudManager.subscribe,
    cloudManager.getState,
    cloudManager.getState,
  );

  const tab: NextTab = useMemo(() => {
    const p = location.pathname.toLowerCase();
    if (p.startsWith('/next/review')) return 'REVIEW';
    if (p.startsWith('/next/library')) return 'LIBRARY';
    if (p.startsWith('/next/mine')) return 'MINE';
    return 'PRACTICE';
  }, [location.pathname]);

  const setTab = useCallback(
    (next: NextTab) => {
      navigate(`/next/${next.toLowerCase()}`);
    },
    [navigate],
  );

  const [reviewSub, setReviewSub] = useState<ReviewSubView>('OVERVIEW');
  const [catalog, setCatalog] = useState<NextCatalog | null>(() => getCachedNextCatalog(bookId));
  const [secondaryCatalog, setSecondaryCatalog] = useState<NextCatalog | null>(() =>
    getCachedNextCatalog(otherBookId),
  );
  const [meta, setMeta] = useState<NextLexiconMeta | null>(null);
  const [loading, setLoading] = useState(!getCachedNextCatalog(bookId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [detailWord, setDetailWord] = useState<NextWord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [libCefr, setLibCefr] = useState<NextCefrLevel | 'ALL'>('ALL');
  const [libLimit, setLibLimit] = useState(120);
  const [learnedFilter, setLearnedFilter] = useState<LearnedFilter>('ALL');
  const [mistakeQuery, setMistakeQuery] = useState('');
  const [cefrSheetOpen, setCefrSheetOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(!settings.nextOnboardingDone);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [undoMistake, setUndoMistake] = useState<{ label: string; prev: NextProgress } | null>(null);

  // 确保路由反映会话态（供 AppShell 隐藏侧栏与底栏）
  useEffect(() => {
    if (activeSession && location.pathname !== '/next/session') {
      navigate('/next/session', { replace: false });
    } else if (!activeSession && location.pathname === '/next/session') {
      navigate('/next/practice', { replace: true });
    }
  }, [activeSession, location.pathname, navigate]);

  // 加载 store、metadata 与主词库；主词库就绪后再在后台静默预热副词库，避免弱网抢带宽
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    const cached = getCachedNextCatalog(bookId);
    if (cached) {
      setCatalog(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    void ensureNextStoreLoaded();
    void loadNextMeta()
      .then((m) => {
        if (!cancelled) setMeta(m);
      })
      .catch(() => {
        /* meta 失败不影响主词库使用 */
      });

    const preloadSecondary = () => {
      if (cancelled) return;
      void loadNextCatalog(otherBookId)
        .then((c) => {
          if (!cancelled) setSecondaryCatalog(c);
        })
        .catch(() => {
          /* 副词库预热失败不影响当前词库 */
        });
    };

    void loadNextCatalog(bookId)
      .then((c) => {
        if (!cancelled) {
          setCatalog(c);
          setLoading(false);
          window.setTimeout(preloadSecondary, 200);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '加载 Next 词库失败');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, otherBookId]);

  const today = useMemo(() => NextDays.todayIso(), []);
  const activeCefrSet = useMemo(
    () => new Set<NextCefrLevel>(settings.nextMeaningCefrLevels),
    [settings.nextMeaningCefrLevels],
  );

  const planner = useMemo(() => {
    if (!catalog) return null;
    return new NextPlanner(catalog, {
      skipMastered: settings.nextSkipMastered,
      cefrLevels: activeCefrSet,
    });
  }, [catalog, settings.nextSkipMastered, activeCefrSet]);

  const stats = useMemo(() => {
    if (!catalog || !planner) {
      return {
        dueCount: 0,
        newCount: 0,
        mistakeCount: 0,
        masteredCount: 0,
        learningCount: 0,
        totalSenses: 0,
        nextDueDay: null as string | null,
        levelBuckets: [0, 0, 0, 0, 0, 0, 0, 0],
      };
    }
    const dueCount = planner.due(nextStore.progress, today).length;
    const newCount = planner.newSenses(nextStore.progress).length;
    const mistakeCount = planner.mistakes(nextStore.progress).length;
    const nextDueDay = planner.nextDueDay(nextStore.progress);
    const levelBuckets = [0, 0, 0, 0, 0, 0, 0, 0];
    let masteredCount = 0;
    let learningCount = 0;
    for (const s of catalog.senses) {
      const lv = nextStore.progress.get(s.id)?.level ?? 0;
      const safe = Math.max(0, Math.min(7, lv));
      levelBuckets[safe] = (levelBuckets[safe] ?? 0) + 1;
      if (safe === NextScheduler.masteredLevel) masteredCount++;
      else if (nextStore.progress.has(s.id)) learningCount++;
    }
    return {
      dueCount,
      newCount,
      mistakeCount,
      masteredCount,
      learningCount,
      totalSenses: catalog.senses.length,
      nextDueDay,
      levelBuckets,
    };
  }, [catalog, nextStore.progress, planner, today]);

  const heatDays = useMemo(() => {
    // 依赖 nextStore.version 确保答题后热力图即时刷新
    void nextStore.version;
    return computeNextDayCounts(today, 180);
  }, [nextStore.version, today]);

  const activityStats = useMemo(() => {
    const todayTotal = heatDays[heatDays.length - 1]?.total ?? 0;
    let activeDays = 0;
    let totalCount = 0;
    for (const d of heatDays) {
      totalCount += d.total;
      if (d.total > 0) activeDays += 1;
    }
    let streakDays = 0;
    for (let i = heatDays.length - 1; i >= 0; i -= 1) {
      if ((heatDays[i]?.total ?? 0) > 0) streakDays += 1;
      else break;
    }
    const cutoff = Date.now() - 7 * 86_400_000;
    let weekTotal = 0;
    let weekObjective = 0;
    let weekCorrect = 0;
    for (const a of nextStore.attempts) {
      if (a.timeMs >= cutoff) {
        weekTotal += 1;
        if (a.kind !== 'FLASH') {
          weekObjective += 1;
          if (a.correct) weekCorrect += 1;
        }
      }
    }
    const weekAccuracyPercent = weekObjective > 0 ? Math.round((weekCorrect * 100) / weekObjective) : 0;
    return { todayTotal, activeDays, totalCount, streakDays, weekTotal, weekAccuracyPercent };
  }, [heatDays, nextStore.attempts]);

  const startSession = useCallback(
    (mode: NextPracticeMode, opts?: { onlySenseId?: string; onlySenseIds?: string[] }) => {
      if (!planner || !catalog) return;
      let cards: NextCard[];
      if (opts?.onlySenseIds && opts.onlySenseIds.length > 0) {
        const picked: NextCard[] = [];
        for (const sid of opts.onlySenseIds) {
          const list = planner.plan('MISTAKES', nextStore.progress, today, {
            onlySenseId: sid,
            limit: 1,
          });
          if (list[0]) picked.push(list[0]);
        }
        cards = picked;
      } else {
        cards = planner.plan(mode, nextStore.progress, today, {
          onlySenseId: opts?.onlySenseId ?? null,
          limit: settings.nextSessionSize,
        });
      }
      if (cards.length === 0) {
        setNotice(nextText(en, '当前条件下没有可练条目', 'No matching items to drill right now'));
        return;
      }
      setActiveSession({ mode, cards });
    },
    [catalog, en, nextStore.progress, planner, settings.nextSessionSize, today],
  );

  const libraryAllFiltered = useMemo(() => {
    if (!catalog) return [];
    const base = searchQuery.trim() ? catalog.search(searchQuery) : catalog.words;
    return libCefr === 'ALL'
      ? base
      : base.filter((w) => w.cefrLevel.trim().toUpperCase() === libCefr);
  }, [catalog, libCefr, searchQuery]);

  const libraryResults = useMemo(
    () => libraryAllFiltered.slice(0, libLimit),
    [libraryAllFiltered, libLimit],
  );

  useEffect(() => {
    setLibLimit(120);
  }, [bookId, libCefr, searchQuery]);

  const mistakeSenses = useMemo(
    () => (planner ? planner.mistakes(nextStore.progress) : []),
    [nextStore.progress, planner],
  );

  const filteredMistakeSenses = useMemo(() => {
    const q = mistakeQuery.trim().toLowerCase();
    if (!q) return mistakeSenses;
    return mistakeSenses.filter(
      (s) => s.word.toLowerCase().includes(q) || s.definitionZh.toLowerCase().includes(q),
    );
  }, [mistakeQuery, mistakeSenses]);

  const learnedSenses = useMemo(() => {
    if (!catalog) return [];
    const out: Array<{ sense: (typeof catalog.senses)[number]; prog: NextProgress }> = [];
    for (const s of catalog.senses) {
      const prog = nextStore.progress.get(s.id);
      if (!prog) continue;
      if (learnedFilter === 'LEARNING' && prog.level >= NextScheduler.masteredLevel) continue;
      if (learnedFilter === 'MASTERED' && prog.level < NextScheduler.masteredLevel) continue;
      if (
        learnedFilter === 'MISTAKES' &&
        !mistakeSenses.some((m) => m.id === s.id)
      ) {
        continue;
      }
      out.push({ sense: s, prog });
    }
    return out.sort((a, b) => b.prog.updatedAt - a.prog.updatedAt);
  }, [catalog, learnedFilter, mistakeSenses, nextStore.progress]);

  const favoriteWords = useMemo(() => {
    const out: NextWord[] = [];
    for (const wid of nextStore.favorites.keys()) {
      const hit = catalog?.wordsById.get(wid) ?? secondaryCatalog?.wordsById.get(wid);
      if (hit) out.push(hit);
    }
    return out;
  }, [catalog, nextStore.favorites, secondaryCatalog]);

  const recentAttempts = useMemo(() => {
    return [...nextStore.attempts]
      .sort((a, b) => b.timeMs - a.timeMs)
      .slice(0, 60);
  }, [nextStore.attempts]);

  const handleRemoveMistake = useCallback(
    async (senseId: string, label: string) => {
      const prev = await removeNextMistake(senseId);
      if (prev) setUndoMistake({ label, prev });
    },
    [],
  );

  const handleToggleCefrSetting = useCallback(
    (lv: NextCefrLevel) => {
      const cur = settings.nextMeaningCefrLevels;
      const next = cur.includes(lv) ? cur.filter((x) => x !== lv) : [...cur, lv].sort();
      setNextMeaningCefrLevels(next);
    },
    [settings.nextMeaningCefrLevels],
  );

  /* -------------------------- 活跃会话全屏渲染 -------------------------- */
  if (activeSession) {
    return (
      <>
        <NextSessionScreen
          mode={activeSession.mode}
          cards={activeSession.cards}
          primaryCatalog={catalog}
          secondaryCatalog={secondaryCatalog}
          englishUi={en}
          accent={settings.accent}
          speechRate={settings.speechRate}
          ttsEnabled={settings.ttsEnabled}
          flashMastery={settings.nextFlashMastery}
          keepMistakesPermanently={settings.keepMistakesPermanently}
          responseTimerEnabled={settings.nextResponseTimerEnabled}
          onWordLookup={(w) => setDetailWord(w)}
          onRetryMistakes={(ids) => startSession('MISTAKES', { onlySenseIds: ids })}
          onExit={() => setActiveSession(null)}
        />
        <NextWordDetailSheet
          word={detailWord}
          en={en}
          accent={settings.accent}
          speechRate={settings.speechRate}
          progress={nextStore.progress}
          favorites={nextStore.favorites}
          primaryCatalog={catalog}
          secondaryCatalog={secondaryCatalog}
          onClose={() => setDetailWord(null)}
          onLookup={(w) => setDetailWord(w)}
        />
      </>
    );
  }

  /* -------------------------- 加载 / 错误态 -------------------------- */
  if (loading) {
    return (
      <div className="boot-splash" role="status">
        <Spinner />
        <p style={{ marginTop: 12, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
          {nextText(en, '正在载入 Next 英英词库…', 'Loading Next EN-EN lexicon…')}
        </p>
        <p style={{ marginTop: 4, fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 320, lineHeight: 1.55 }}>
          {nextText(
            en,
            '首次进入需下载约 1 MB 当前词库，后续会自动离线缓存，副词库将在后台静默预热。',
            'First visit downloads ~1 MB for the active book and caches it offline; the second book preloads quietly.',
          )}
        </p>
        <div className="next-load-actions">
          <button
            type="button"
            className="sub-action"
            onClick={() => {
              window.location.hash = '#/mine';
              setAppMode('STANDARD');
            }}
          >
            {nextText(en, '切回标准模式', 'Back to Standard')}
          </button>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="boot-splash" role="alert">
        <GlassCard padded style={{ maxWidth: 420, textAlign: 'center' }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>
            {nextText(en, 'Next 词库加载失败', 'Failed to load Next lexicon')}
          </h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>{loadError}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button type="button" className="sub-action" onClick={() => { window.location.hash = '#/mine'; setAppMode('STANDARD'); }}>
              {nextText(en, '切回标准模式', 'Back to Standard')}
            </button>
            <button type="button" className="next-btn-primary" onClick={() => window.location.reload()}>
              {nextText(en, '重试', 'Retry')}
            </button>
          </div>
        </GlassCard>
      </div>
    );
  }

  const masteredPct = stats.totalSenses > 0 ? (stats.masteredCount / stats.totalSenses) * 100 : 0;
  const masteredPctInt = Math.floor(masteredPct);
  const learningPct = stats.totalSenses > 0 ? (stats.learningCount / stats.totalSenses) * 100 : 0;
  const learnedCount = stats.masteredCount + stats.learningCount;
  const learnedPctInt = stats.totalSenses > 0 ? Math.floor((learnedCount * 100) / stats.totalSenses) : 0;
  const unseenCount = Math.max(0, stats.totalSenses - learnedCount);

  return (
    <div className="page">
      <div className={`page-inner next-page-inner next-page-inner--${tab.toLowerCase()}`}>
        {/* ======================== PRACTICE（共享 AppShell + 桌面双栏） ======================== */}
        {tab === 'PRACTICE' ? (
          <>
            <TabHeader
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>{nextText(en, '单词练习', 'Practice')}</span>
                  <NextBrandPill text="NEXT" />
                </span>
              }
              subtitle={
                <>
                  <span className="tab-page-header__sub-dot" aria-hidden />
                  <span>{nextBookLabel(bookId, en)}</span>
                  {catalog ? (
                    <>
                      {' · '}
                      <span className="tabular">{catalog.words.length}</span>{' '}
                      {nextText(en, '词', catalog.words.length === 1 ? 'word' : 'words')}
                    </>
                  ) : null}
                </>
              }
              trailing={
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <PillBadge tone="warm" icon="achStreak7" title={nextText(en, `连续 ${activityStats.streakDays} 天打卡`, `${activityStats.streakDays}-day streak`)}>
                    {nextText(en, `连续 ${activityStats.streakDays} 天`, `${activityStats.streakDays}d`)}
                  </PillBadge>
                  <button
                    type="button"
                    className="next-top-mode-badge"
                    onClick={() => {
                      window.location.hash = '#/mine';
                      setAppMode('STANDARD');
                    }}
                    title={nextText(en, '切回标准模式', 'Switch back to Standard mode')}
                  >
                    <NextBrandIcon size={13} />
                    <span>{nextText(en, '切回标准', 'Standard')}</span>
                  </button>
                  <AppDownloadButton englishUi={en} compact />
                </div>
              }
            />

            <div className="next-two-col next-two-col--practice">
              {/* 左栏：Hero + 词库 + 题量 + 近 7 天概况 */}
              <div className="next-col">
                <section className="next-hero">
                  <div className="next-hero__top">
                    <span className="next-hero__label">{nextText(en, '词义进度', 'Sense Progress')}</span>
                    <span className="next-hero__pct-pill">
                      {nextText(en, `已掌握 ${masteredPctInt}%`, `${masteredPctInt}% Mastered`)}
                    </span>
                  </div>

                  <div className="next-hero__metric">
                    <span className="next-hero__num">{learnedCount}</span>
                    <span className="next-hero__of">
                      {nextText(
                        en,
                        `/ ${stats.totalSenses} 义项已学 (${learnedPctInt}%)`,
                        `/ ${stats.totalSenses} senses learned (${learnedPctInt}%)`,
                      )}
                    </span>
                  </div>

                  <div className="next-sense-bar" aria-hidden="true">
                    <div className="next-sense-bar__seg" style={{ width: `${masteredPct}%`, background: '#16a374' }} />
                    <div className="next-sense-bar__seg" style={{ width: `${learningPct}%`, background: '#38bdf8' }} />
                  </div>

                  <div className="next-hero__legend">
                    <span className="next-legend-item">
                      <span className="next-legend-dot" style={{ background: '#16a374' }} />
                      {nextText(en, `已掌握 ${stats.masteredCount}`, `Mastered ${stats.masteredCount}`)}
                    </span>
                    <span className="next-legend-item">
                      <span className="next-legend-dot" style={{ background: '#38bdf8' }} />
                      {nextText(en, `学习中 ${stats.learningCount}`, `Learning ${stats.learningCount}`)}
                    </span>
                    <span className="next-legend-item">
                      <span className="next-legend-dot" style={{ background: 'rgba(255,255,255,0.38)' }} />
                      {nextText(en, `未学习 ${unseenCount}`, `Unseen ${unseenCount}`)}
                    </span>
                  </div>

                  <div className="next-hero__divider" />

                  <div className="next-hero__foot">
                    <div className="next-hero__stats">
                      <span>{nextText(en, `今日已练 ${activityStats.todayTotal}`, `Today ${activityStats.todayTotal}`)}</span>
                      <span>{nextText(en, `待复习 ${stats.dueCount}`, `Due ${stats.dueCount}`)}</span>
                      <span>{nextText(en, `错题 ${stats.mistakeCount}`, `Mistakes ${stats.mistakeCount}`)}</span>
                    </div>
                    <div className="next-hero__actions">
                      <button
                        type="button"
                        className="next-btn-cyan"
                        onClick={() => startSession('TODAY')}
                      >
                        {nextText(
                          en,
                          `开始今日学习 (${settings.nextSessionSize})`,
                          `Start Today (${settings.nextSessionSize})`,
                        )}
                      </button>
                      <button
                        type="button"
                        className="next-btn-ghost"
                        disabled={stats.dueCount === 0}
                        onClick={() => startSession('DUE')}
                      >
                        {nextText(en, `仅复习 (${stats.dueCount})`, `Due (${stats.dueCount})`)}
                      </button>
                    </div>
                  </div>
                </section>

                <div>
                  <SectionHeader
                    title={nextText(en, '词库与难度', 'Book & Level')}
                    caption={`${NEXT_BOOK_IDS.length} ${nextText(en, '本', 'books')}`}
                  />
                  <div className="next-chip-strip next-chip-strip--wrap" role="group" aria-label={nextText(en, '选择词库', 'Select book')}>
                    {NEXT_BOOK_IDS.map((id) => {
                      const selected = bookId === id;
                      const suffix = selected && catalog ? ` · ${catalog.words.length}` : '';
                      return (
                        <PillChoiceChip
                          key={id}
                          selected={selected}
                          label={`${nextBookLabel(id, en)}${suffix}`}
                          onClick={() => setNextSelectedBook(id)}
                        />
                      );
                    })}
                    <button
                      type="button"
                      className={`next-cefr-trigger${settings.nextMeaningCefrLevels.length > 0 ? ' is-active' : ''}`}
                      onClick={() => setCefrSheetOpen(true)}
                    >
                      <Icon name="filter" size={14} aria-hidden />
                      <span>
                        {settings.nextMeaningCefrLevels.length > 0
                          ? `CEFR · ${settings.nextMeaningCefrLevels.join('/')}`
                          : nextText(en, 'CEFR 全部', 'CEFR All')}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="next-size-row">
                  <span className="next-size-row__label">{nextText(en, '每次题数', 'Session Size')}</span>
                  <div className="next-size-row__chips">
                    {NEXT_SESSION_SIZE_OPTIONS.map((sz) => (
                      <PillChoiceChip
                        key={sz}
                        selected={settings.nextSessionSize === sz}
                        label={nextText(en, `${sz}题`, `${sz}`)}
                        onClick={() => setNextSessionSize(sz)}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="next-feature-row"
                  onClick={() => {
                    setReviewSub('OVERVIEW');
                    setTab('REVIEW');
                  }}
                >
                  <div>
                    <div className="next-feature-row__title">{nextText(en, '近 7 天学习概况', '7-Day Overview')}</div>
                    <div className="next-feature-row__sub">
                      {nextText(
                        en,
                        `共练 ${activityStats.weekTotal} 次 · 客观题正确率 ${activityStats.weekAccuracyPercent}% · 学习中 ${stats.learningCount} 义项`,
                        `${activityStats.weekTotal} drills · ${activityStats.weekAccuracyPercent}% accuracy · ${stats.learningCount} learning`,
                      )}
                    </div>
                  </div>
                  <Icon name="chevronRight" size={18} style={{ color: 'var(--text-hint)' }} aria-hidden />
                </button>
              </div>

              {/* 右栏：专项练习 2 列网格 + 短语专项 */}
              <div className="next-col">
                <SectionHeader
                  title={nextText(en, '专项练习', 'Focused Drills')}
                  caption={nextText(en, '7 项英英沉浸训练', '7 EN-EN drills')}
                />

                <div className="next-grid">
                  {(
                    [
                      {
                        mode: 'SPECIAL_FLASH',
                        icon: 'flashcard',
                        tone: 'brand',
                        sub: nextText(en, '点击翻面 · 查看释义与多义', 'Tap to flip · view all senses'),
                      },
                      {
                        mode: 'SPECIAL_MEANING',
                        icon: 'translate',
                        tone: 'cyan',
                        sub: nextText(en, '例句语境 · 四选一英英辨析', 'Context sentence · 4-way EN quiz'),
                      },
                      {
                        mode: 'SPECIAL_LISTEN_MEANING',
                        icon: 'volumeUp',
                        tone: 'mint',
                        sub: nextText(en, '听英文发音 · 选英文释义', 'Hear word · pick EN meaning'),
                      },
                      {
                        mode: 'SPECIAL_LISTEN_WORD',
                        icon: 'graphicEq',
                        tone: 'warn',
                        sub: nextText(en, '听英文释义 · 选对应单词', 'Hear meaning · pick word'),
                      },
                      {
                        mode: 'SPECIAL_CLOZE_CHOICE',
                        icon: 'note',
                        tone: 'brand',
                        sub: nextText(en, '语境挖空 · 词形匹配四选一', 'Fill blank · 4-way word quiz'),
                      },
                      {
                        mode: 'SPECIAL_CLOZE_SPELL',
                        icon: 'description',
                        tone: 'cyan',
                        sub: nextText(en, '语境挖空 · 拼写实际词形', 'Fill blank · spell exact form'),
                      },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.mode}
                      type="button"
                      className="next-drill-card"
                      onClick={() => startSession(d.mode)}
                    >
                      <div className="next-drill-card__top">
                        <span className="next-icon-tile next-icon-tile--unified" aria-hidden="true">
                          <Icon name={d.icon} size={17} aria-hidden />
                        </span>
                      </div>
                      <div>
                        <div className="next-drill-card__title">{nextModeLabel(d.mode, en)}</div>
                        <div className="next-drill-card__sub">{d.sub}</div>
                      </div>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="next-feature-row"
                  onClick={() => startSession('SPECIAL_PHRASE')}
                >
                  <div className="next-feature-row__left">
                    <span className="next-icon-tile next-icon-tile--unified" aria-hidden="true">
                      <Icon name="sparkle" size={17} aria-hidden />
                    </span>
                    <div>
                      <div className="next-feature-row__title">{nextText(en, '短语专项', 'Phrases Drill')}</div>
                      <div className="next-feature-row__sub">
                        {nextText(en, '语块搭配 · 例句与英英释义辨析', 'Chunks & idioms · EN meaning quiz')}
                      </div>
                    </div>
                  </div>
                  <Icon name="chevronRight" size={18} style={{ color: 'var(--text-hint)' }} aria-hidden />
                </button>
              </div>
            </div>
          </>
        ) : null}

        {/* ======================== REVIEW（共享 AppShell + 桌面双栏） ======================== */}
        {tab === 'REVIEW' ? (
          reviewSub === 'OVERVIEW' ? (
            <>
              <TabHeader
                title={nextText(en, '复习', 'Review')}
                subtitle={
                  <>
                    <span className="tab-page-header__sub-dot" aria-hidden />
                    <span>{nextBookLabel(bookId, en)}</span>
                  </>
                }
                trailing={
                  <PillBadge tone="glass" icon="book">
                    {nextBookLabel(bookId, en)}
                  </PillBadge>
                }
              />

              <div className="next-two-col next-two-col--review">
                <div className="next-col">
                  <section className="next-hero">
                    <div className="next-hero__eyebrow">{nextText(en, '到期义项复习', 'Due Sense Review')}</div>
                    <div className="next-hero__row" style={{ alignItems: 'center' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="next-hero__title">
                          {nextText(en, `${stats.dueCount} 项待复习`, `${stats.dueCount} due`)}
                        </div>
                        <p className="next-hero__sub">
                          {stats.dueCount > 0
                            ? nextText(en, '按到期先后安排，同日答错降一级', 'Ordered by due date · wrong drops 1 level')
                            : stats.nextDueDay
                              ? nextText(en, `全部复习完成 · 下次到期 ${stats.nextDueDay}`, `All caught up · next due ${stats.nextDueDay}`)
                              : nextText(en, '完成练习后将自动安排 0–7 级复习', 'Complete drills to schedule 0–7 spaced review')}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="next-btn-cyan"
                        disabled={stats.dueCount === 0}
                        onClick={() => startSession('DUE')}
                      >
                        {nextText(en, '开始复习', 'Review')}
                      </button>
                    </div>
                  </section>

                  <GlassCard padded>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                      <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {nextText(en, '掌握等级分布（0–7 级）', 'Mastery Levels (L0–L7)')}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--mint)' }}>
                        {nextText(en, `7 级已掌握 ${stats.masteredCount}`, `Mastered (L7) ${stats.masteredCount}`)}
                      </span>
                    </div>
                    <div className="next-levels-grid">
                      {stats.levelBuckets.map((count, lv) => (
                        <div
                          key={lv}
                          className={`next-level-tile${lv === NextScheduler.masteredLevel ? ' is-mastered' : ''}`}
                        >
                          <div className="next-level-tile__num">{count}</div>
                          <div className="next-level-tile__lv">L{lv}</div>
                        </div>
                      ))}
                    </div>
                  </GlassCard>

                  <div>
                    <SectionHeader
                      title={nextText(en, '近半年打卡热力图', '6-Month Activity Heatmap')}
                      caption={nextText(
                        en,
                        `活跃 ${activityStats.activeDays} 天`,
                        `${activityStats.activeDays} ${activityStats.activeDays === 1 ? 'active day' : 'active days'}`,
                      )}
                    />
                    <GlassCard padded>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {nextText(
                            en,
                            `连续 ${activityStats.streakDays} 天 · 共 ${activityStats.totalCount} 项`,
                            `${activityStats.streakDays}d streak · ${activityStats.totalCount} drills`,
                          )}
                        </span>
                        <div className="next-gh-legend">
                          <span>{nextText(en, '少', 'Less')}</span>
                          <span className="next-gh-cell" />
                          <span className="next-gh-cell lvl-1" />
                          <span className="next-gh-cell lvl-2" />
                          <span className="next-gh-cell lvl-3" />
                          <span>{nextText(en, '多', 'More')}</span>
                        </div>
                      </div>
                      <div className="next-gh-heatmap-wrap" style={{ overflowX: 'auto' }}>
                        <div className="next-gh-heatmap" role="img" aria-label={nextText(en, '近半年学习热力图', '6-month activity heatmap')}>
                          {heatDays.map((d) => {
                            const lvl =
                              d.total === 0 ? 0 : d.total < 10 ? 1 : d.total < 30 ? 2 : 3;
                            return (
                              <div
                                key={d.day}
                                className={`next-gh-cell${lvl > 0 ? ` lvl-${lvl}` : ''}`}
                                title={`${d.day}: ${d.total}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </GlassCard>
                  </div>
                </div>

                <div className="next-col">
                  <SectionHeader
                    title={nextText(en, '复习与词库', 'Review & Lists')}
                    caption={nextText(en, '错题、已学、星标与记录', 'Mistakes, learned & stars')}
                  />
                  <GlassCard className="next-setting-list">
                    <SettingRow
                      icon="errorOutline"
                      tone="wrong"
                      title={nextText(en, '错题本', 'Mistakes')}
                      subtitle={
                        settings.keepMistakesPermanently
                          ? nextText(en, '重练、手动移除与清空（永久保留）', 'Retry, remove & clear (permanent)')
                          : nextText(en, '重练、手动移除与清空', 'Retry, remove & clear')
                      }
                      trailingText={nextText(en, `${mistakeSenses.length} 项`, `${mistakeSenses.length}`)}
                      trailingBadge
                      trailingBadgeTone="wrong"
                      showChevron
                      onClick={() => setReviewSub('MISTAKES')}
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="history"
                      tone="brand"
                      title={nextText(en, '已学过', 'Learned')}
                      subtitle={nextText(en, '0–7 级分层与进度回看', 'Review L0–L7 mastery tiers')}
                      trailingText={nextText(en, `${learnedCount} 项`, `${learnedCount}`)}
                      showChevron
                      onClick={() => setReviewSub('LEARNED')}
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="starFilled"
                      tone="star"
                      title={nextText(en, '星标词汇', 'Starred')}
                      subtitle={nextText(en, '重点收藏的单词', 'Your bookmarked words')}
                      trailingText={nextText(en, `${favoriteWords.length} 词`, `${favoriteWords.length}`)}
                      trailingBadge
                      trailingBadgeTone="warm"
                      showChevron
                      onClick={() => setReviewSub('FAVORITES')}
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="schedule"
                      tone="cyan"
                      title={nextText(en, '最近作答', 'Recent History')}
                      subtitle={nextText(en, '查看近期练习记录与耗时', 'Inspect recent drills and timing')}
                      trailingText={`${recentAttempts.length}`}
                      showChevron
                      onClick={() => setReviewSub('HISTORY')}
                    />
                  </GlassCard>
                </div>
              </div>
            </>
          ) : (
            <>
              <SubScreenTopBar
                title={
                  reviewSub === 'LEARNED'
                    ? nextText(en, '已学过', 'Learned')
                    : reviewSub === 'MISTAKES'
                      ? nextText(en, '错题本', 'Mistakes')
                      : reviewSub === 'FAVORITES'
                        ? nextText(en, '星标词汇', 'Starred')
                        : nextText(en, '最近作答', 'History')
                }
                subtitle={nextBookLabel(bookId, en)}
                onBack={() => setReviewSub('OVERVIEW')}
              />

              {reviewSub === 'LEARNED' ? (
                <>
                  <div className="next-chip-strip">
                    {(
                      [
                        { id: 'ALL', label: nextText(en, '全部', 'All') },
                        { id: 'LEARNING', label: nextText(en, '学习中', 'Learning') },
                        { id: 'MASTERED', label: nextText(en, '已掌握 L7', 'Mastered L7') },
                        { id: 'MISTAKES', label: nextText(en, '错题', 'Mistakes') },
                      ] as const
                    ).map((f) => (
                      <PillChoiceChip
                        key={f.id}
                        selected={learnedFilter === f.id}
                        label={f.label}
                        onClick={() => setLearnedFilter(f.id)}
                      />
                    ))}
                  </div>
                  {learnedSenses.length === 0 ? (
                    <GlassCard padded style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                      {nextText(en, '当前筛选下暂无已学义项', 'No matching learned senses yet')}
                    </GlassCard>
                  ) : (
                    learnedSenses.slice(0, 120).map(({ sense: s, prog }) => {
                      const w = catalog?.wordsById.get(s.wordId) ?? null;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className="next-word-row"
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                          onClick={() => w && setDetailWord(w)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{s.word}</span>
                              {s.partOfSpeech ? <span className="next-badge">{s.partOfSpeech}</span> : null}
                            </div>
                            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {s.definitionZh}
                            </div>
                          </div>
                          <span className={`next-badge${prog.level >= 7 ? '' : ' next-badge--multi'}`}>
                            {prog.level >= 7 ? 'L7 ✓' : `L${prog.level}`}
                          </span>
                        </button>
                      );
                    })
                  )}
                </>
              ) : null}

              {reviewSub === 'MISTAKES' ? (
                <>
                  {undoMistake ? (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        borderRadius: 14,
                        background: 'var(--glass-card)',
                        border: '1px solid #38bdf8',
                      }}
                    >
                      <span>
                        {nextText(en, `已移出「${undoMistake.label}」`, `Removed "${undoMistake.label}"`)}
                      </span>
                      <button
                        type="button"
                        className="sub-action"
                        onClick={() => {
                          const target = undoMistake.prev;
                          setUndoMistake(null);
                          void restoreNextMistake(target);
                        }}
                      >
                        {nextText(en, '撤销', 'Undo')}
                      </button>
                    </div>
                  ) : null}
                  <div className="next-search-box">
                    <span className="next-search-box__icon" aria-hidden="true">
                      <Icon name="search" size={18} aria-hidden />
                    </span>
                    <input
                      type="search"
                      className="next-search-box__input"
                      value={mistakeQuery}
                      onChange={(e) => setMistakeQuery(e.target.value)}
                      placeholder={nextText(en, '筛选错题单词或释义…', 'Filter mistakes…')}
                    />
                    {mistakeQuery ? (
                      <button
                        type="button"
                        className="next-search-box__clear"
                        onClick={() => setMistakeQuery('')}
                        aria-label={nextText(en, '清除', 'Clear')}
                      >
                        <Icon name="close" size={16} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                  {mistakeSenses.length > 0 ? (
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="sub-action"
                        onClick={() =>
                          void clearNextMistakes(mistakeSenses.map((s) => s.id)).then(() =>
                            setNotice(nextText(en, '已清空错题', 'Mistakes cleared')),
                          )
                        }
                      >
                        {nextText(en, '清空', 'Clear')}
                      </button>
                      <button
                        type="button"
                        className="next-btn-cyan"
                        onClick={() => startSession('MISTAKES')}
                      >
                        {nextText(en, '练习错题', 'Practice Mistakes')}
                      </button>
                    </div>
                  ) : null}
                  {filteredMistakeSenses.length === 0 ? (
                    <GlassCard padded style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                      {nextText(en, '暂无错题，保持下去！', 'No active mistakes!')}
                    </GlassCard>
                  ) : (
                    filteredMistakeSenses.map((s) => {
                      const prog = nextStore.progress.get(s.id);
                      const w = catalog?.wordsById.get(s.wordId) ?? null;
                      return (
                        <div
                          key={s.id}
                          className="next-word-row"
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }} onClick={() => w && setDetailWord(w)}>
                            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{s.word}</span>
                              {s.partOfSpeech ? <span className="next-badge">{s.partOfSpeech}</span> : null}
                            </div>
                            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {s.definitionZh} · L{prog?.level ?? 0} ·{' '}
                              {nextText(en, `连对 ${prog?.streak ?? 0}`, `Streak ${prog?.streak ?? 0}`)}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="sub-action"
                            onClick={() => void handleRemoveMistake(s.id, s.word)}
                          >
                            {nextText(en, '移出', 'Remove')}
                          </button>
                        </div>
                      );
                    })
                  )}
                </>
              ) : null}

              {reviewSub === 'FAVORITES' ? (
                favoriteWords.length === 0 ? (
                  <GlassCard padded style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                    {nextText(en, '暂无收藏单词', 'No favorited words yet')}
                  </GlassCard>
                ) : (
                  favoriteWords.map((w) => (
                    <div
                      key={w.id}
                      className="next-word-row"
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                      onClick={() => setDetailWord(w)}
                    >
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 700 }}>{w.word}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {w.senses[0]?.definitionZh}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sub-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleNextFavorite(w.id);
                        }}
                      >
                        {nextText(en, '取消收藏', 'Unstar')}
                      </button>
                    </div>
                  ))
                )
              ) : null}

              {reviewSub === 'HISTORY' ? (
                recentAttempts.length === 0 ? (
                  <GlassCard padded style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                    {nextText(en, '暂无学习记录', 'No attempts yet')}
                  </GlassCard>
                ) : (
                  recentAttempts.map((a) => {
                    const s = catalog?.sensesById.get(a.senseId) ?? secondaryCatalog?.sensesById.get(a.senseId);
                    return (
                      <div
                        key={a.id}
                        className="next-word-row"
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                      >
                        <div>
                          <div style={{ fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{s?.word ?? a.senseId}</span>
                            <span className="next-badge">{nextKindLabel(a.kind, en)}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {a.day} · {(a.elapsedMs / 1000).toFixed(1)}s
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: a.correct ? 'var(--mint)' : 'var(--wrong)',
                          }}
                        >
                          {a.correct ? nextText(en, '正确', 'OK') : nextText(en, '错', 'Miss')}
                        </span>
                      </div>
                    );
                  })
                )
              ) : null}
            </>
          )
        ) : null}

        {/* ======================== LIBRARY（共享 AppShell + 桌面 3 列卡片） ======================== */}
        {tab === 'LIBRARY' ? (
          <>
            <TabHeader
              title={nextText(en, '词库', 'Library')}
              subtitle={
                <>
                  <span className="tab-page-header__sub-dot" aria-hidden />
                  <span>{nextBookLabel(bookId, en)}</span>
                  {' · '}
                  <span className="tabular">{libraryAllFiltered.length}</span>{' '}
                  {nextText(en, '词', libraryAllFiltered.length === 1 ? 'word' : 'words')}
                </>
              }
              trailing={
                <PillBadge tone="glass" icon="book">
                  {nextText(
                    en,
                    `${libraryAllFiltered.length} 词`,
                    `${libraryAllFiltered.length} ${libraryAllFiltered.length === 1 ? 'word' : 'words'}`,
                  )}
                </PillBadge>
              }
            />

            <div className="next-chip-strip next-chip-strip--wrap">
              {NEXT_BOOK_IDS.map((id) => (
                <PillChoiceChip
                  key={id}
                  selected={bookId === id}
                  label={nextBookLabel(id, en)}
                  onClick={() => setNextSelectedBook(id)}
                />
              ))}
            </div>

            <div className="next-search-box">
              <span className="next-search-box__icon" aria-hidden="true">
                <Icon name="search" size={18} aria-hidden />
              </span>
              <input
                type="search"
                className="next-search-box__input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={nextText(en, '搜索英文词头或词形…', 'Search word or form…')}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="next-search-box__clear"
                  onClick={() => setSearchQuery('')}
                  aria-label={nextText(en, '清除', 'Clear')}
                >
                  <Icon name="close" size={16} aria-hidden />
                </button>
              ) : null}
            </div>

            <div className="next-chip-strip">
              {(['ALL', ...NEXT_CEFR_LEVELS] as const).map((lv) => (
                <PillChoiceChip
                  key={lv}
                  selected={libCefr === lv}
                  label={lv === 'ALL' ? nextText(en, '全部', 'All') : lv}
                  onClick={() => setLibCefr(lv)}
                />
              ))}
              <button
                type="button"
                className={`next-cefr-trigger${settings.nextMeaningCefrLevels.length > 0 ? ' is-active' : ''}`}
                onClick={() => setCefrSheetOpen(true)}
              >
                <Icon name="filter" size={14} aria-hidden />
                <span>
                  {settings.nextMeaningCefrLevels.length > 0
                    ? `CEFR · ${settings.nextMeaningCefrLevels.join('/')}`
                    : 'CEFR'}
                </span>
              </button>
            </div>

            <div className="next-lib-grid">
              {libraryResults.map((w) => {
                const isFav = nextStore.favorites.has(w.id);
                const hasRare = w.senses.some((s) => s.senseType === 'rare');
                const ipa =
                  settings.accent === 'UK'
                    ? w.phoneticUk || w.phoneticUs
                    : w.phoneticUs || w.phoneticUk;
                return (
                  <div
                    key={w.id}
                    role="button"
                    tabIndex={0}
                    className="next-word-card"
                    onClick={() => setDetailWord(w)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDetailWord(w);
                      }
                    }}
                  >
                    <div className="next-word-card__head">
                      <div className="next-word-card__main">
                        <span className="next-word-card__word">{highlightMatch(w.word, searchQuery)}</span>
                        {ipa ? <span className="next-word-card__ipa">{ipa}</span> : null}
                      </div>
                      <button
                        type="button"
                        className={`next-word-card__star${isFav ? ' is-starred' : ''}`}
                        aria-label={isFav ? nextText(en, '取消星标', 'Unstar') : nextText(en, '添加星标', 'Star')}
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleNextFavorite(w.id);
                        }}
                      >
                        <Icon name={isFav ? 'starFilled' : 'starOutline'} size={17} aria-hidden />
                      </button>
                    </div>
                    <div className="next-word-card__def">
                      {w.senses[0]?.definitionEn || w.senses[0]?.definitionZh}
                    </div>
                    <div className="next-word-card__badges">
                      {w.cefrLevel ? <span className="next-badge">{w.cefrLevel}</span> : null}
                      {w.senses[0]?.partOfSpeech ? (
                        <span className="next-badge">{w.senses[0].partOfSpeech}</span>
                      ) : null}
                      {hasRare ? (
                        <span className="next-badge next-badge--rare">{nextText(en, '僻义', 'Rare')}</span>
                      ) : null}
                      {w.senses.length > 1 ? (
                        <span className="next-badge next-badge--multi">
                          {w.senses.length} {nextText(en, '义项', 'senses')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            {libraryResults.length < libraryAllFiltered.length ? (
              <button
                type="button"
                className="next-feature-row"
                style={{ justifyContent: 'center', fontWeight: 700 }}
                onClick={() => setLibLimit((n) => n + 120)}
              >
                {nextText(
                  en,
                  `加载更多（已显示 ${libraryResults.length} / ${libraryAllFiltered.length}）`,
                  `Load more (${libraryResults.length} / ${libraryAllFiltered.length})`,
                )}
              </button>
            ) : (
              <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-hint)', padding: '6px 0' }}>
                {nextText(
                  en,
                  `已显示全部 ${libraryAllFiltered.length} 词`,
                  `Showing all ${libraryAllFiltered.length} ${libraryAllFiltered.length === 1 ? 'word' : 'words'}`,
                )}
              </div>
            )}
          </>
        ) : null}

        {/* ======================== MINE（共享 AppShell + MineScreen.kt Hero + 桌面双栏） ======================== */}
        {tab === 'MINE' ? (
          <>
            <TabHeader
              title={nextText(en, '我的', 'Mine')}
              subtitle={
                <>
                  <span className="tab-page-header__sub-dot" aria-hidden />
                  <span>{nextText(en, '本机离线保存 · 数据只在此设备', 'Local offline storage · stays on this device')}</span>
                </>
              }
              trailing={
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AppModeDropdownTrigger
                    currentMode={settings.appMode}
                    englishUi={en}
                    onSelectMode={(mode) => {
                      if (mode === 'STANDARD' && typeof window !== 'undefined') {
                        window.location.hash = '#/mine';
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

            <section className="next-hero">
              <div className="next-hero__top">
                <span className="next-hero__label">{nextText(en, 'Next 今日已练', 'Next Drilled Today')}</span>
                <span className="next-hero__pct-pill">
                  {nextText(en, `连续 ${activityStats.streakDays} 天打卡`, `${activityStats.streakDays}d streak`)}
                </span>
              </div>
              <div className="next-hero__metric">
                <span className="next-hero__num">{activityStats.todayTotal}</span>
                <span className="next-hero__of">
                  {nextText(
                    en,
                    `项 · 待复习 ${stats.dueCount} 项 · 已掌握 L7 ${stats.masteredCount}`,
                    `drills · ${stats.dueCount} due · ${stats.masteredCount} L7 mastered`,
                  )}
                </span>
              </div>
            </section>

            <div className="next-two-col next-two-col--mine">
              <div className="next-col">
                <div>
                  <SectionHeader
                    title={nextText(en, 'Next 学习设置', 'Next Preferences')}
                    caption={nextText(en, '语言 · 掌握 · 难度', 'UI · mastery · CEFR')}
                  />
                  <GlassCard className="next-setting-list">
                    <SettingRow
                      icon="translate"
                      tone="cyan"
                      title={nextText(en, '全英文界面', 'Full English UI')}
                      subtitle={nextText(en, '仅影响 Next 模式，保存在本机', 'Next mode only · local')}
                      trailing={
                        <Switch checked={en} onChange={setNextEnglishUi} label="Full English UI" />
                      }
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="checkCircle"
                      tone="mint"
                      title={nextText(en, '跳过已掌握义项 (L7)', 'Skip Mastered Senses (L7)')}
                      subtitle={nextText(en, '参与云同步', 'Synced across devices')}
                      trailing={
                        <Switch checked={settings.nextSkipMastered} onChange={setNextSkipMastered} label="Skip mastered" />
                      }
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="speed"
                      tone="brand"
                      title={nextText(en, '答题计时器', 'Response Timer')}
                      subtitle={nextText(en, '练习顶栏显示本轮单题秒数', 'Show elapsed seconds in session header')}
                      trailing={
                        <Switch
                          checked={settings.nextResponseTimerEnabled}
                          onChange={setNextResponseTimerEnabled}
                          label="Response timer"
                        />
                      }
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="errorOutline"
                      tone="wrong"
                      title={nextText(en, '错题永久保留', 'Keep Mistakes Permanently')}
                      subtitle={nextText(en, '与标准模式共享该偏好', 'Shared with Standard mode')}
                      trailing={
                        <Switch
                          checked={settings.keepMistakesPermanently}
                          onChange={setKeepMistakesPermanently}
                          label="Keep mistakes permanently"
                        />
                      }
                    />
                    <div className="next-full-divider" aria-hidden="true" />
                    <div className="next-setting-inline">
                      <div className="next-setting-inline__title">
                        {nextText(en, '闪卡点「认识」行为', 'Flashcard "Know" Action')}
                      </div>
                      <div className="next-seg-group">
                        {(['LEVEL_UP', 'MASTERED'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className={`next-seg-btn${settings.nextFlashMastery === opt ? ' is-active' : ''}`}
                            onClick={() => setNextFlashMastery(opt)}
                          >
                            {opt === 'LEVEL_UP'
                              ? nextText(en, '升一级 (+1)', 'Level Up (+1)')
                              : nextText(en, '直接掌握 (L7)', 'Mark L7')}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="next-full-divider" aria-hidden="true" />
                    <SettingRow
                      icon="filter"
                      tone="cyan"
                      title={nextText(en, '全局 CEFR 难度筛选弹层', 'CEFR Difficulty Filter')}
                      subtitle={
                        settings.nextMeaningCefrLevels.length > 0
                          ? settings.nextMeaningCefrLevels.join(' · ')
                          : nextText(en, '全部难度级别', 'All levels')
                      }
                      showChevron
                      onClick={() => setCefrSheetOpen(true)}
                    />
                  </GlassCard>
                </div>
              </div>

              <div className="next-col">
                <div>
                  <SectionHeader
                    title={nextText(en, '外观与数据', 'Appearance & Sync')}
                    caption={nextText(en, '深浅主题 · 云同步 · 引导', 'Theme · sync · guide')}
                  />
                  <GlassCard className="next-setting-list">
                    <div className="next-setting-inline">
                      <div className="next-setting-inline__title">
                        {nextText(en, '外观模式', 'Theme Mode')}
                      </div>
                      <div className="next-theme-seg">
                        {(['SYSTEM', 'LIGHT', 'DARK'] as ThemeMode[]).map((tm) => (
                          <button
                            key={tm}
                            type="button"
                            className={`next-seg-btn${settings.themeMode === tm ? ' is-active' : ''}`}
                            onClick={() => setThemeMode(tm)}
                          >
                            {tm === 'SYSTEM'
                              ? nextText(en, '跟随系统', 'Auto')
                              : tm === 'LIGHT'
                                ? nextText(en, '浅色', 'Light')
                                : nextText(en, '深色', 'Dark')}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="next-full-divider" aria-hidden="true" />
                    <SettingRow
                      icon="cloudUpload"
                      tone="brand"
                      title={nextText(en, '云同步', 'Cloud Sync')}
                      subtitle={
                        cloudState.syncCode
                          ? `${cloudState.maskedCode ?? 'WD-••••'}`
                          : nextText(en, '未绑定 · 与 Android 互通', 'Not linked · Android compatible')
                      }
                      showChevron
                      onClick={() => setCloudOpen(true)}
                    />
                    <SettingDivider />
                    <SettingRow
                      icon="helpOutline"
                      tone="violet"
                      title={nextText(en, '重新查看 Next 引导', 'Replay Next Onboarding')}
                      subtitle={nextText(en, '重新配置双词库、难度与界面偏好', 'Revisit Next mode setup guide')}
                      showChevron
                      onClick={() => setOnboardingOpen(true)}
                    />
                  </GlassCard>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>

      <NextWordDetailSheet
        word={detailWord}
        en={en}
        accent={settings.accent}
        speechRate={settings.speechRate}
        progress={nextStore.progress}
        favorites={nextStore.favorites}
        primaryCatalog={catalog}
        secondaryCatalog={secondaryCatalog}
        onClose={() => setDetailWord(null)}
        onLookup={(w) => setDetailWord(w)}
      />

      <NextOnboardingSheet
        open={onboardingOpen}
        initialFlashMastery={settings.nextFlashMastery}
        initialSkipMastered={settings.nextSkipMastered}
        initialCefrLevels={settings.nextMeaningCefrLevels}
        initialEnglishUi={settings.nextEnglishUi}
        cefrCounts={meta?.cefrCounts ?? null}
        onSkip={() => {
          setNextOnboardingDone(true);
          setOnboardingOpen(false);
        }}
        onComplete={(opts) => {
          setNextFlashMastery(opts.flashMastery);
          setNextSkipMastered(opts.skipMastered);
          setNextMeaningCefrLevels(opts.cefrLevels);
          setNextEnglishUi(opts.englishUi);
          setNextOnboardingDone(true);
          setOnboardingOpen(false);
        }}
      />

      <BottomSheet
        open={cefrSheetOpen}
        onClose={() => setCefrSheetOpen(false)}
        title={nextText(en, 'CEFR 难度筛选', 'CEFR Level Filter')}
        subtitle={nextText(
          en,
          '留空表示覆盖全部等级；仅筛选英英释义题与练习池。',
          'Leave empty for all levels; applies to Next drills.',
        )}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className={`next-cefr-row${settings.nextMeaningCefrLevels.length === 0 ? ' is-selected' : ''}`}
            onClick={() => setNextMeaningCefrLevels([])}
          >
            <div>
              <div style={{ fontWeight: 700 }}>{nextText(en, '全部等级', 'All Levels')}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {nextText(en, '不限制词条 CEFR 难度', 'Include every CEFR level')}
              </div>
            </div>
            {settings.nextMeaningCefrLevels.length === 0 ? (
              <Icon name="checkCircle" size={18} aria-hidden />
            ) : null}
          </button>
          {NEXT_CEFR_LEVELS.map((lv) => {
            const active = settings.nextMeaningCefrLevels.includes(lv);
            const cnt = meta?.cefrCounts?.[lv];
            return (
              <button
                key={lv}
                type="button"
                className={`next-cefr-row${active ? ' is-selected' : ''}`}
                onClick={() => handleToggleCefrSetting(lv)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>
                    {lv} {cnt !== undefined ? `· ${cnt}` : ''}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {nextText(en, CEFR_DESCRIPTIONS[lv].zh, CEFR_DESCRIPTIONS[lv].en)}
                  </div>
                </div>
                {active ? <Icon name="checkCircle" size={18} aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      <CloudSyncSheet
        open={cloudOpen}
        manager={cloudManager}
        state={cloudState}
        englishUi={en}
        onClose={() => setCloudOpen(false)}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 单词详情弹层（支持跨词库点词跳转、手动等级、收藏、TTS）                         */
/* -------------------------------------------------------------------------- */

function NextWordDetailSheet({
  word,
  en,
  accent,
  speechRate,
  progress,
  favorites,
  primaryCatalog,
  secondaryCatalog,
  onClose,
  onLookup,
}: {
  word: NextWord | null;
  en: boolean;
  accent: 'US' | 'UK';
  speechRate: number;
  progress: ReadonlyMap<string, NextProgress>;
  favorites: ReadonlyMap<string, number>;
  primaryCatalog: NextCatalog | null;
  secondaryCatalog: NextCatalog | null;
  onClose: () => void;
  onLookup: (w: NextWord) => void;
}) {
  if (!word) return null;
  const isFav = favorites.has(word.id);
  const ipa = accent === 'UK' ? word.phoneticUk || word.phoneticUs : word.phoneticUs || word.phoneticUk;

  return (
    <BottomSheet
      open={true}
      onClose={onClose}
      title={word.word}
      subtitle={[ipa, word.cefrLevel].filter(Boolean).join(' · ') || undefined}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="sub-action"
            onClick={() =>
              speak(word.word, { accent, rate: speechRate, force: true, onError: (m) => setNotice(m) })
            }
          >
            <Icon name="volumeUp" size={14} aria-hidden /> {nextText(en, '朗读', 'Speak')}
          </button>
          <button
            type="button"
            className="sub-action"
            onClick={() => void toggleNextFavorite(word.id)}
          >
            <Icon name={isFav ? 'starFilled' : 'starOutline'} size={14} aria-hidden />{' '}
            {isFav ? nextText(en, '已收藏', 'Starred') : nextText(en, '收藏', 'Star')}
          </button>
        </div>

        {word.senses.map((s) => {
          const prog = progress.get(s.id);
          const lv = prog?.level ?? 0;
          return (
            <div
              key={s.id}
              style={{
                padding: 12,
                borderRadius: 14,
                background: 'var(--glass-soft)',
                border: '1px solid var(--glass-stroke)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {s.partOfSpeech ? <span className="next-badge">{s.partOfSpeech}</span> : null}
                  {s.senseType === 'rare' ? (
                    <span className="next-badge next-badge--rare">
                      {nextText(en, '僻义', 'Rare')}
                    </span>
                  ) : null}
                </div>
                <select
                  aria-label="Mastery level"
                  value={lv}
                  onChange={(e) => void setNextManualLevel(s.id, Number(e.target.value))}
                  style={{
                    borderRadius: 8,
                    border: '1px solid var(--glass-stroke)',
                    background: 'var(--glass-card)',
                    color: 'var(--text-primary)',
                    fontSize: 12,
                    padding: '2px 6px',
                  }}
                >
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n === 7 ? 'L7 ✓' : `L${n}`}
                    </option>
                  ))}
                </select>
              </div>
              {s.definitionEn ? (
                <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5 }}>
                  <NextLinkedDefinition
                    text={s.definitionEn}
                    primaryCatalog={primaryCatalog}
                    secondaryCatalog={secondaryCatalog}
                    excludeWord={word.word}
                    onWordClick={onLookup}
                  />
                </div>
              ) : null}
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{s.definitionZh}</div>
              {s.examples[0] ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <div>{s.examples[0].en}</div>
                  <div>{s.examples[0].zh}</div>
                </div>
              ) : null}
            </div>
          );
        })}

        {word.phrases.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              {nextText(en, '高频短语', 'Phrases')}
            </div>
            {word.phrases.map((p) => (
              <div
                key={p.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--glass-soft)',
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontWeight: 700 }}>{p.en}</div>
                {p.definitionEn ? <div>{p.definitionEn}</div> : null}
                <div style={{ color: 'var(--text-secondary)' }}>{p.definitionZh}</div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </BottomSheet>
  );
}
