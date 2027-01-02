/**
 * WordDrill Next · 独立 4-Tab 学习空间（对齐 Android v2.1.0–v2.2.6）。
 *
 * - 练习（Practice）：今日学习/到期复习/7 大专项/CEFR 胶囊/题量选择/义项进度条；
 * - 复习（Review）：0–7 级分布条、30 天热力图、错题/收藏/最近作答子视图与撤销删除；
 * - 词库（Library）：仅词头搜索与高亮、CEFR 筛选、双词库切换、多义徽章与详情弹层；
 * - 我的（Mine）：头部下拉切换回标准模式、Next 偏好设置、全局 CEFR 筛选、云同步与引导重看。
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { AppModeDropdownTrigger, NextBrandPill } from '../../components/ModeSwitcher';
import { Icon } from '../../components/icons';
import { GlassCard, Spinner, Switch } from '../../components/ui';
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
  useAppState,
} from '../../data/store';
import { getCloudSyncManager } from '../../data/sync/cloudSync';
import { speak } from '../../data/tts';
import {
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

function parseNextHashTab(): NextTab {
  if (typeof window === 'undefined') return 'PRACTICE';
  const h = window.location.hash.toLowerCase();
  if (h.startsWith('#/next/review')) return 'REVIEW';
  if (h.startsWith('#/next/library')) return 'LIBRARY';
  if (h.startsWith('#/next/mine')) return 'MINE';
  return 'PRACTICE';
}

  const [tab, setTab] = useState<NextTab>(parseNextHashTab);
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

  // URL Hash 同步：在 Next 模式下切换 Tab / 进入会话时更新 hash，避免停留在 #/mine
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetHash = activeSession
      ? '#/next/session'
      : `#/next/${tab.toLowerCase()}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [tab, activeSession]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onHash = () => {
      const h = window.location.hash.toLowerCase();
      if (!h.startsWith('#/next/')) return;
      if (h.startsWith('#/next/session')) return;
      setTab(parseNextHashTab());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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
    return computeNextDayCounts(today, 30);
  }, [nextStore.version, today]);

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
  const learningPct = stats.totalSenses > 0 ? (stats.learningCount / stats.totalSenses) * 100 : 0;

  return (
    <div className="next-shell">
      {/* 导航栏（桌面侧栏 / 移动底栏） */}
      <nav className="next-shell__nav" aria-label={nextText(en, 'Next 导航', 'Next navigation')}>
        {(
          [
            { id: 'PRACTICE', icon: 'navPractice', label: nextText(en, '练习', 'Practice') },
            { id: 'REVIEW', icon: 'navReview', label: nextText(en, '复习', 'Review') },
            { id: 'LIBRARY', icon: 'navLibrary', label: nextText(en, '词库', 'Library') },
            { id: 'MINE', icon: 'navMine', label: nextText(en, '我的', 'Mine') },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            className={`next-nav-btn${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <Icon name={item.icon} size={20} aria-hidden />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* 主内容 */}
      <main className="next-shell__main">
        {/* ======================== PRACTICE ======================== */}
        {tab === 'PRACTICE' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h1 style={{ fontSize: 22, fontWeight: 800 }}>WordDrill Next</h1>
                  <NextBrandPill text="EN-EN" />
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {nextBookLabel(bookId, en)} · {catalog?.words.length ?? 0}{' '}
                  {nextText(en, '词', 'words')} / {stats.totalSenses}{' '}
                  {nextText(en, '义项', 'senses')}
                </p>
              </div>
              <button
                type="button"
                className="next-badge"
                onClick={() => setCefrSheetOpen(true)}
              >
                {settings.nextMeaningCefrLevels.length > 0
                  ? `CEFR: ${settings.nextMeaningCefrLevels.join('·')}`
                  : nextText(en, 'CEFR: 全部', 'CEFR: All')}
              </button>
            </div>

            <div className="next-hero">
              <div className="next-hero__row">
                <div>
                  <div className="next-hero__eyebrow">{nextText(en, '今日推荐', 'Today')}</div>
                  <div className="next-hero__title">
                    {stats.dueCount} {nextText(en, '待复习', 'due')} · {stats.newCount}{' '}
                    {nextText(en, '新义项', 'new')}
                  </div>
                  <p className="next-hero__sub">
                    {stats.nextDueDay
                      ? nextText(en, `下次到期：${stats.nextDueDay}`, `Next due: ${stats.nextDueDay}`)
                      : nextText(en, '开始一轮英英沉浸学习吧', 'Start an immersive EN-EN session')}
                  </p>
                </div>
              </div>

              <div className="next-sense-bar" style={{ marginTop: 14 }}>
                <div className="next-sense-bar__seg" style={{ width: `${masteredPct}%`, background: '#10b981' }} />
                <div className="next-sense-bar__seg" style={{ width: `${learningPct}%`, background: '#38bdf8' }} />
              </div>
              <div style={{ fontSize: 11.5, color: 'rgba(186,230,253,0.8)', marginTop: 6 }}>
                {nextText(en, `已掌握 L7：${stats.masteredCount}`, `Mastered L7: ${stats.masteredCount}`)} ·{' '}
                {nextText(en, `学习中：${stats.learningCount}`, `Learning: ${stats.learningCount}`)} ·{' '}
                {nextText(en, `错题：${stats.mistakeCount}`, `Mistakes: ${stats.mistakeCount}`)}
              </div>

              <div className="next-hero__actions">
                <button
                  type="button"
                  className="next-btn-primary"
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
                  {nextText(en, `仅复习 (${stats.dueCount})`, `Review Due (${stats.dueCount})`)}
                </button>
              </div>
            </div>

            {/* 单次题量快捷选择 */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginRight: 4 }}>
                {nextText(en, '单次题量：', 'Session size:')}
              </span>
              {NEXT_SESSION_SIZE_OPTIONS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`practice-group-chip${settings.nextSessionSize === sz ? ' is-selected' : ''}`}
                  onClick={() => setNextSessionSize(sz)}
                >
                  {sz}
                </button>
              ))}
            </div>

            <div className="next-grid">
              {(
                [
                  { mode: 'SPECIAL_FLASH', sub: nextText(en, '英英释义翻转卡片', 'Flip cards with EN defs') },
                  { mode: 'SPECIAL_MEANING', sub: nextText(en, '语境例句 · 多义项区分', 'Context-driven EN meaning') },
                  { mode: 'SPECIAL_LISTEN_MEANING', sub: nextText(en, '听发音选英文释义', 'Hear word → pick EN def') },
                  { mode: 'SPECIAL_LISTEN_WORD', sub: nextText(en, '看英英释义听音选词', 'EN def + audio → word') },
                  { mode: 'SPECIAL_CLOZE_CHOICE', sub: nextText(en, '例句挖空 · 同词形干扰', 'Inflection-matched cloze') },
                  { mode: 'SPECIAL_CLOZE_SPELL', sub: nextText(en, '根据语境完整拼写', 'Type word in context') },
                  { mode: 'SPECIAL_PHRASE', sub: nextText(en, '高频短语英英辨析', 'Phrase EN-EN quiz') },
                  { mode: 'MISTAKES', sub: nextText(en, `当前错题 ${stats.mistakeCount} 条`, `${stats.mistakeCount} active mistakes`) },
                ] as const
              ).map((d) => (
                <button
                  key={d.mode}
                  type="button"
                  className="next-drill-card"
                  disabled={d.mode === 'MISTAKES' && stats.mistakeCount === 0}
                  style={{ opacity: d.mode === 'MISTAKES' && stats.mistakeCount === 0 ? 0.5 : 1 }}
                  onClick={() => startSession(d.mode)}
                >
                  <span className="next-drill-card__title">{nextModeLabel(d.mode, en)}</span>
                  <span className="next-drill-card__sub">{d.sub}</span>
                </button>
              ))}
            </div>
          </>
        ) : null}

        {/* ======================== REVIEW ======================== */}
        {tab === 'REVIEW' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>
                {nextText(en, 'Next 复习中心', 'Next Review')}
              </h1>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'OVERVIEW', label: nextText(en, '总览', 'Overview') },
                    { id: 'LEARNED', label: `${nextText(en, '已学', 'Learned')} ${stats.learningCount + stats.masteredCount}` },
                    { id: 'MISTAKES', label: `${nextText(en, '错题', 'Mistakes')} ${mistakeSenses.length}` },
                    { id: 'FAVORITES', label: `${nextText(en, '收藏', 'Favorites')} ${favoriteWords.length}` },
                    { id: 'HISTORY', label: nextText(en, '记录', 'History') },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`practice-group-chip${reviewSub === s.id ? ' is-selected' : ''}`}
                    onClick={() => setReviewSub(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {reviewSub === 'OVERVIEW' ? (
              <>
                <GlassCard padded>
                  <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 12 }}>
                    {nextText(en, '义项掌握等级分布 (L0–L7)', 'Sense Mastery Distribution (L0–L7)')}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {stats.levelBuckets.map((count, lv) => (
                      <div
                        key={lv}
                        style={{
                          padding: '10px',
                          borderRadius: 12,
                          background: 'var(--glass-soft)',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 700 }}>
                          {lv === 7 ? 'L7 ✓' : `L${lv}`}
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{count}</div>
                      </div>
                    ))}
                  </div>
                </GlassCard>

                <GlassCard padded>
                  <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 10 }}>
                    {nextText(en, '近 30 天学习热力图', '30-Day Activity Heatmap')}
                  </div>
                  <div className="next-gh-heatmap-wrap">
                    <div className="next-gh-heatmap" role="img" aria-label={nextText(en, '近 30 天学习热力图', '30-day activity heatmap')}>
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
                    <div className="next-gh-legend">
                      <span>{nextText(en, '少', 'Less')}</span>
                      <span className="next-gh-cell" />
                      <span className="next-gh-cell lvl-1" />
                      <span className="next-gh-cell lvl-2" />
                      <span className="next-gh-cell lvl-3" />
                      <span>{nextText(en, '多', 'More')}</span>
                    </div>
                  </div>
                </GlassCard>
              </>
            ) : null}

            {reviewSub === 'LEARNED' ? (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'ALL', label: nextText(en, '全部', 'All') },
                      { id: 'LEARNING', label: nextText(en, '学习中', 'Learning') },
                      { id: 'MASTERED', label: nextText(en, '已掌握 L7', 'Mastered L7') },
                      { id: 'MISTAKES', label: nextText(en, '错题', 'Mistakes') },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`practice-group-chip${learnedFilter === f.id ? ' is-selected' : ''}`}
                      onClick={() => setLearnedFilter(f.id)}
                    >
                      {f.label}
                    </button>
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
                      <GlassCard
                        key={s.id}
                        padded
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                        onClick={() => w && setDetailWord(w)}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 700 }}>
                            {s.word} <span className="next-badge">{s.partOfSpeech}</span>
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                            {s.definitionZh}
                          </div>
                        </div>
                        <span className={`next-badge${prog.level >= 7 ? '' : ' next-badge--multi'}`}>
                          {prog.level >= 7 ? 'L7 ✓' : `L${prog.level}`}
                        </span>
                      </GlassCard>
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
                      borderRadius: 12,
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
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  {mistakeSenses.length > 0 ? (
                    <>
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
                        className="next-btn-primary"
                        onClick={() => startSession('MISTAKES')}
                      >
                        {nextText(en, '练习错题', 'Practice Mistakes')}
                      </button>
                    </>
                  ) : null}
                </div>
                <input
                  type="search"
                  value={mistakeQuery}
                  onChange={(e) => setMistakeQuery(e.target.value)}
                  placeholder={nextText(en, '筛选错题单词或释义…', 'Filter mistakes…')}
                  style={{
                    width: '100%',
                    padding: '10px 13px',
                    borderRadius: 12,
                    border: '1px solid var(--glass-stroke)',
                    background: 'var(--glass-card)',
                    color: 'var(--text-primary)',
                    fontSize: 13.5,
                  }}
                />
                {filteredMistakeSenses.length === 0 ? (
                  <GlassCard padded style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                    {nextText(en, '暂无错题，保持下去！', 'No active mistakes!')}
                  </GlassCard>
                ) : (
                  filteredMistakeSenses.map((s) => {
                    const prog = nextStore.progress.get(s.id);
                    const w = catalog?.wordsById.get(s.wordId) ?? null;
                    return (
                      <GlassCard
                        key={s.id}
                        padded
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                      >
                        <div style={{ cursor: 'pointer' }} onClick={() => w && setDetailWord(w)}>
                          <div style={{ fontSize: 15, fontWeight: 700 }}>
                            {s.word} <span className="next-badge">{s.partOfSpeech}</span>
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                      </GlassCard>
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
                  <GlassCard
                    key={w.id}
                    padded
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                    onClick={() => setDetailWord(w)}
                  >
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{w.word}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                  </GlassCard>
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
                    <GlassCard
                      key={a.id}
                      padded
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                    >
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>
                          {s?.word ?? a.senseId}{' '}
                          <span className="next-badge">{nextKindLabel(a.kind, en)}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {a.day} · {(a.elapsedMs / 1000).toFixed(1)}s
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: a.correct ? '#10b981' : '#ef4444',
                        }}
                      >
                        {a.correct ? nextText(en, '正确', 'OK') : nextText(en, '错', 'Miss')}
                      </span>
                    </GlassCard>
                  );
                })
              )
            ) : null}
          </>
        ) : null}

        {/* ======================== LIBRARY ======================== */}
        {tab === 'LIBRARY' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>
                {nextText(en, 'Next 词库', 'Next Library')}
              </h1>
              <div style={{ display: 'flex', gap: 6 }}>
                {NEXT_BOOK_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`practice-group-chip${bookId === id ? ' is-selected' : ''}`}
                    onClick={() => setNextSelectedBook(id)}
                  >
                    {nextBookLabel(id, en)}
                  </button>
                ))}
              </div>
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={nextText(en, '按词头或词形搜索…', 'Search headword or form…')}
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 14,
                border: '1px solid var(--glass-stroke)',
                background: 'var(--glass-card)',
                color: 'var(--text-primary)',
                fontSize: 14,
              }}
            />

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['ALL', ...NEXT_CEFR_LEVELS] as const).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  className={`practice-group-chip${libCefr === lv ? ' is-selected' : ''}`}
                  onClick={() => setLibCefr(lv)}
                >
                  {lv === 'ALL' ? nextText(en, '全部', 'All') : lv}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {libraryResults.map((w) => (
                <GlassCard
                  key={w.id}
                  padded
                  style={{ cursor: 'pointer' }}
                  onClick={() => setDetailWord(w)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 700 }}>
                      {highlightMatch(w.word, searchQuery)}
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {w.cefrLevel ? <span className="next-badge">{w.cefrLevel}</span> : null}
                      {w.senses.length > 1 ? (
                        <span className="next-badge next-badge--multi">
                          {w.senses.length} {nextText(en, '义项', 'senses')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {w.senses[0]?.definitionEn || w.senses[0]?.definitionZh}
                  </div>
                </GlassCard>
              ))}
              {libraryResults.length < libraryAllFiltered.length ? (
                <button
                  type="button"
                  className="next-choice"
                  style={{ textAlign: 'center', fontWeight: 700 }}
                  onClick={() => setLibLimit((n) => n + 120)}
                >
                  {nextText(
                    en,
                    `加载更多（已显示 ${libraryResults.length} / ${libraryAllFiltered.length}）`,
                    `Load more (${libraryResults.length} / ${libraryAllFiltered.length})`,
                  )}
                </button>
              ) : (
                <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)', padding: '6px 0' }}>
                  {nextText(
                    en,
                    `已显示全部 ${libraryAllFiltered.length} 词`,
                    `Showing all ${libraryAllFiltered.length} words`,
                  )}
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* ======================== MINE ======================== */}
        {tab === 'MINE' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>
                {nextText(en, '我的 · Next', 'Mine · Next')}
              </h1>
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
            </div>

            <GlassCard padded style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    {nextText(en, '全英文界面', 'Full English UI')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {nextText(en, '仅影响 Next 模式，保存在本机', 'Next mode only · local')}
                  </div>
                </div>
                <Switch
                  checked={en}
                  onChange={setNextEnglishUi}
                  label="Full English UI"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    {nextText(en, '跳过已掌握义项 (L7)', 'Skip Mastered Senses (L7)')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {nextText(en, '参与云同步', 'Synced across devices')}
                  </div>
                </div>
                <Switch
                  checked={settings.nextSkipMastered}
                  onChange={setNextSkipMastered}
                  label="Skip mastered"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    {nextText(en, '答题计时器', 'Response Timer')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {nextText(en, '练习顶栏显示本轮单题秒数', 'Show elapsed seconds in session header')}
                  </div>
                </div>
                <Switch
                  checked={settings.nextResponseTimerEnabled}
                  onChange={setNextResponseTimerEnabled}
                  label="Response timer"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    {nextText(en, '错题永久保留', 'Keep Mistakes Permanently')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {nextText(en, '与标准模式共享该偏好', 'Shared with Standard mode')}
                  </div>
                </div>
                <Switch
                  checked={settings.keepMistakesPermanently}
                  onChange={setKeepMistakesPermanently}
                  label="Keep mistakes permanently"
                />
              </div>

              <div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
                  {nextText(en, '闪卡点「认识」行为', 'Flashcard "Know" Action')}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['LEVEL_UP', 'MASTERED'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`next-choice${settings.nextFlashMastery === opt ? ' is-correct' : ''}`}
                      style={{ textAlign: 'center', fontWeight: 600, padding: '9px 10px' }}
                      onClick={() => setNextFlashMastery(opt)}
                    >
                      {opt === 'LEVEL_UP'
                        ? nextText(en, '升一级 (+1)', 'Level Up (+1)')
                        : nextText(en, '直接掌握 (L7)', 'Mark L7')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
                  {nextText(en, '全局 CEFR 难度筛选', 'Global CEFR Filter')}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className={`practice-group-chip${settings.nextMeaningCefrLevels.length === 0 ? ' is-selected' : ''}`}
                    onClick={() => setNextMeaningCefrLevels([])}
                  >
                    {nextText(en, '全部', 'All')}
                  </button>
                  {NEXT_CEFR_LEVELS.map((lv) => {
                    const cnt = meta?.cefrCounts?.[lv];
                    const active = settings.nextMeaningCefrLevels.includes(lv);
                    return (
                      <button
                        key={lv}
                        type="button"
                        className={`practice-group-chip${active ? ' is-selected' : ''}`}
                        onClick={() => handleToggleCefrSetting(lv)}
                      >
                        {lv}
                        {cnt !== undefined ? ` (${cnt})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </GlassCard>

            <GlassCard padded style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="next-choice"
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                onClick={() => setCefrSheetOpen(true)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>
                    {nextText(en, '全局 CEFR 难度筛选弹层', 'CEFR Difficulty Filter')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {settings.nextMeaningCefrLevels.length > 0
                      ? settings.nextMeaningCefrLevels.join(' · ')
                      : nextText(en, '全部难度级别', 'All levels')}
                  </div>
                </div>
                <Icon name="chevronRight" size={16} aria-hidden />
              </button>

              <button
                type="button"
                className="next-choice"
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                onClick={() => setCloudOpen(true)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{nextText(en, '云同步', 'Cloud Sync')}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {cloudState.syncCode
                      ? `${cloudState.maskedCode ?? 'WD-••••'}`
                      : nextText(en, '未绑定 · 与 Android 互通', 'Not linked · Android compatible')}
                  </div>
                </div>
                <Icon name="chevronRight" size={16} aria-hidden />
              </button>

              <button
                type="button"
                className="next-choice"
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                onClick={() => setOnboardingOpen(true)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{nextText(en, '重新查看 Next 引导', 'Replay Next Onboarding')}</div>
                </div>
                <Icon name="chevronRight" size={16} aria-hidden />
              </button>
            </GlassCard>
          </>
        ) : null}
      </main>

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
