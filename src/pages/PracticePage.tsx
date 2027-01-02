import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  EmptyState,
  GlassCard,
  HeroGradientCard,
  PillBadge,
  PillChoiceChip,
  ProgressRing,
  SectionHeader,
  Switch,
  TabHeader,
  TextField,
} from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import {
  COLLOCATION_CATEGORIES,
  COLLOCATION_CATEGORY_META,
  COUNT_PRESETS,
  CHOICE_MODES,
  FEATURED_MODES,
  PHRASE_MODES,
  PHRASE_SCOPES,
  PHRASE_SCOPE_META,
  PHRASE_STATUS_FILTERS,
  PHRASE_STATUS_FILTER_META,
  PRACTICE_ORDERS,
  PRACTICE_MODES,
  PRACTICE_MODE_GROUPS,
  PRACTICE_MODE_GROUP_META,
  PRACTICE_MODE_META,
  PRACTICE_ORDER_META,
  SPELL_MODES,
  dailyPackTotal,
  emptyDailyPack,
  isPhraseMode,
  modeNeedsTts,
  type CollocationCategory,
  type CollocationEntry,
  type PhraseGroup,
  type PhraseScope,
  type PhraseStatusFilter,
  type PracticeMode,
  type PracticeModeGroup,
  type PracticeOrder,
} from '../domain/models';
import { computePhraseFilterCounts } from '../domain/specialPractice';
import { getSpecialPracticeData, loadCollocations } from '../data/assets';
import { ensurePhraseProgressLoaded, getPhraseProgressMap } from '../data/phraseStore';
import { DAY_MS } from '../domain/scheduler';
import { useAppState, selectBook, selectMode, updateSettings } from '../data/store';
import { bookWordCount, dailyPack, letterCounts, masteryStats, studySummary } from '../data/selectors';
import { launchPractice } from '../practice/launch';
import { FeaturedModesSheet } from '../components/FeaturedModesSheet';
import { AppDownloadButton } from '../components/AppDownloadButton';
import { LEGACY_APP_URL } from './secondary/texts';
import './practice.css';

const MODE_GROUP_ITEMS: Record<PracticeModeGroup, PracticeMode[]> = {
  FEATURED: FEATURED_MODES,
  CHOICE: CHOICE_MODES,
  SPELL: SPELL_MODES,
  PHRASE: PHRASE_MODES,
  ALL: PRACTICE_MODES,
};

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function digitsOnly(value: string, maxLen: number): string {
  return value.replace(/\D/g, '').slice(0, maxLen);
}

function parsePositiveInt(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) ? n : null;
}

interface ModeCardProps {
  mode: PracticeMode;
  selected: boolean;
  disabled: boolean;
  disabledReason: string | null;
  onSelect: () => void;
}

function ModeCard({ mode, selected, disabled, disabledReason, onSelect }: ModeCardProps) {
  const meta = PRACTICE_MODE_META[mode];
  const hint = disabled && disabledReason ? disabledReason : meta.shortHint;
  return (
    <button
      type="button"
      className={`practice-mode-card${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${meta.label}${disabled ? `（不可用：${disabledReason ?? '当前不可选'}）` : ''}：${
        disabled ? disabledReason ?? '' : meta.shortHint
      }`}
      title={hint}
    >
      <span className="practice-mode-card__top">
        <span className="practice-mode-card__icon">
          <Icon name={meta.icon as IconName} size={17} aria-hidden />
        </span>
        {selected ? (
          <span className="practice-mode-card__check">
            <Icon name="checkCircle" size={18} aria-hidden />
          </span>
        ) : null}
      </span>
      <span className="practice-mode-card__body">
        <span className="practice-mode-card__title">{meta.label}</span>
        <span className="practice-mode-card__hint">{hint}</span>
      </span>
    </button>
  );
}

function TipItem({ children }: { children: ReactNode }) {
  return <li className="practice-tip__item">{children}</li>;
}

export default function PracticePage() {
  const state = useAppState();
  const navigate = useNavigate();
  const { settings } = state;

  /* ------------------------------------------------------------------ */
  /* Derived data                                                        */
  /* ------------------------------------------------------------------ */

  const books = useMemo(
    () =>
      [...state.books]
        .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.id - b.id)
        .map((book) => ({ ...book, wordCount: bookWordCount(state, book.id) })),
    [state],
  );

  const selectedBook = books.find((b) => b.id === settings.selectedBookId) ?? books[0] ?? null;
  const bookId = selectedBook?.id ?? 0;
  const isBuiltin = selectedBook ? selectedBook.builtin : true;

  const summary = useMemo(
    () => studySummary(state, 7, settings.dailyGoal, bookId || undefined),
    [state, settings.dailyGoal, bookId],
  );
  const mastery = useMemo(
    () => masteryStats(state, bookId || undefined),
    [state, bookId],
  );
  const pack = useMemo(
    () =>
      bookId > 0
        ? dailyPack(
            state,
            bookId,
            settings.newQuota,
            settings.reviewQuota,
            settings.mistakeQuota,
            Date.now(),
            settings.keepMistakesPermanently,
          )
        : emptyDailyPack(),
    [
      state,
      bookId,
      settings.newQuota,
      settings.reviewQuota,
      settings.mistakeQuota,
      settings.keepMistakesPermanently,
    ],
  );
  const packTotal = dailyPackTotal(pack);

  /* ------------------------------------------------------------------ */
  /* Local UI state                                                      */
  /* ------------------------------------------------------------------ */

  const [selectedGroup, setSelectedGroup] = useState<PracticeModeGroup>(() =>
    (settings.featuredModes.length > 0 ? settings.featuredModes : FEATURED_MODES).includes(state.selectedMode)
      ? 'FEATURED'
      : 'ALL',
  );
const PRACTICE_COUNT_STORAGE_KEY = 'worddrill-web-practice-count';

function readStoredCountText(): string {
  try {
    const raw = sessionStorage.getItem(PRACTICE_COUNT_STORAGE_KEY);
    if (raw && /^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      if (n >= 1 && n <= 200) return String(n);
    }
  } catch {
    /* ignore */
  }
  return '20';
}

  const [countText, setCountTextState] = useState<string>(readStoredCountText);
  const setCountText = (next: string) => {
    setCountTextState(next);
    try {
      if (/^\d+$/.test(next)) {
        sessionStorage.setItem(PRACTICE_COUNT_STORAGE_KEY, next);
      }
    } catch {
      /* ignore */
    }
  };
  const [showRange, setShowRange] = useState(false);
  const [startText, setStartText] = useState('');
  const [endText, setEndText] = useState('');
  const [allowRepeat, setAllowRepeat] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState<string | null>(null);
  const [collocationCategory, setCollocationCategory] = useState<CollocationCategory>('ALL');
  const [phraseScope, setPhraseScope] = useState<PhraseScope>('ALL');
  const [phraseStatusFilter, setPhraseStatusFilter] = useState<PhraseStatusFilter>('ALL');
  const [phraseData, setPhraseData] = useState<{
    collocations: CollocationEntry[];
    groups: PhraseGroup[];
    ready: boolean;
  }>({ collocations: [], groups: [], ready: false });
  const [showFeaturedEditor, setShowFeaturedEditor] = useState(false);
  const [showLegacyNotice, setShowLegacyNotice] = useState(() => {
    try {
      return localStorage.getItem('worddrill-web-legacy-notice') !== 'off';
    } catch {
      return true;
    }
  });

  const dismissLegacyNotice = () => {
    setShowLegacyNotice(false);
    try {
      localStorage.setItem('worddrill-web-legacy-notice', 'off');
    } catch {
      /* 隐私模式下写不进去，忽略 */
    }
  };

  const maxOrd = Math.max(1, selectedBook?.wordCount ?? 0);
  const selectedMode: PracticeMode = state.selectedMode;
  const modeMeta = PRACTICE_MODE_META[selectedMode];
  const modeNoTts = modeNeedsTts(selectedMode) && !settings.ttsEnabled;
  const modeNoRich = !isBuiltin && (selectedMode === 'EX_SPELL' || selectedMode === 'FORM');
  const modeUsable = !modeNoTts && !modeNoRich;
  const practiceOrder: PracticeOrder = settings.practiceOrder ?? 'SHUFFLE';
  const featuredModes = settings.featuredModes.length > 0 ? settings.featuredModes : FEATURED_MODES;
  const activeIsPhrase = isPhraseMode(selectedMode);

  useEffect(() => {
    if (!activeIsPhrase || phraseData.ready) return undefined;
    let cancelled = false;
    void Promise.all([
      loadCollocations(),
      getSpecialPracticeData(),
      ensurePhraseProgressLoaded(),
    ])
      .then(([collocations, special]) => {
        if (!cancelled) {
          setPhraseData({ collocations, groups: special.phraseGroups, ready: true });
        }
      })
      .catch(() => {
        /* 失败时保持默认 ALL 启动 */
      });
    return () => {
      cancelled = true;
    };
  }, [activeIsPhrase, phraseData.ready]);

  const phraseCounts = useMemo(() => {
    if (!activeIsPhrase || !phraseData.ready) return null;
    const effScope: PhraseScope =
      selectedMode === 'COLLOCATION'
        ? 'COLLOCATION'
        : selectedMode === 'PHRASE_DISTINCTION'
          ? 'PHRASE_GROUP'
          : phraseScope;
    const effCat: CollocationCategory =
      selectedMode === 'PHRASE_DISTINCTION' || effScope === 'PHRASE_GROUP'
        ? 'ALL'
        : collocationCategory;
    return computePhraseFilterCounts(
      phraseData.collocations,
      phraseData.groups,
      effScope,
      effCat,
      getPhraseProgressMap(),
      settings.keepMistakesPermanently,
    );
  }, [
    activeIsPhrase,
    collocationCategory,
    phraseData,
    phraseScope,
    selectedMode,
    settings.keepMistakesPermanently,
  ]);

  /* 字母序 A→Z 模式下统计各首字母可用词数（rc5）。 */
  const letterStats = useMemo(
    () =>
      practiceOrder === 'ALPHABET' && bookId > 0
        ? letterCounts(state, bookId, allowRepeat)
        : {},
    [practiceOrder, state, bookId, allowRepeat],
  );

  /* 当前模式因关闭朗读或切换自建词库而不可用时，自动回退到「英译汉」。 */
  useEffect(() => {
    if (!selectedBook || modeUsable) return;
    if (modeNoTts || modeNoRich) selectMode('EN_ZH');
  }, [selectedBook, modeUsable, modeNoTts, modeNoRich]);

  /* 切离字母序时清空字母选择；精选列表变更后若当前模式已不在精选内则回退到第一个精选。 */
  useEffect(() => {
    if (practiceOrder !== 'ALPHABET') setSelectedLetter(null);
  }, [practiceOrder]);
  useEffect(() => {
    if (selectedGroup !== 'FEATURED') return;
    if (featuredModes.includes(selectedMode)) return;
    const first = featuredModes[0];
    if (first) selectMode(first);
  }, [selectedGroup, featuredModes, selectedMode]);

  /* ------------------------------------------------------------------ */
  /* Computed controls                                                   */
  /* ------------------------------------------------------------------ */

  const currentCount = parsePositiveInt(countText);
  const effectiveCount = clamp(currentCount ?? 20, 1, 200);
  const hasRange =
    startText !== '' ||
    endText !== '' ||
    allowRepeat ||
    (practiceOrder === 'ALPHABET' && selectedLetter !== null) ||
    practiceOrder !== 'SHUFFLE';
  const hasCustomFilter = currentCount === null || !COUNT_PRESETS.includes(currentCount as (typeof COUNT_PRESETS)[number]) || hasRange;
  const rangeSelected = showRange || hasCustomFilter;

  const parsedStart = parsePositiveInt(startText);
  const parsedEnd = parsePositiveInt(endText);
  const rangeInvalid = parsedStart !== null && parsedEnd !== null && parsedStart > parsedEnd;
  const startClamped = clamp(parsedStart ?? 1, 1, maxOrd);
  const endClamped = clamp(parsedEnd ?? maxOrd, startClamped, maxOrd);
  const orderSuffix =
    practiceOrder === 'ALPHABET'
      ? ` · ${selectedLetter ? `字母 ${selectedLetter}` : 'A→Z'}`
      : practiceOrder === 'BOOK'
        ? ' · 词库序'
        : '';
  const rangeSuffix =
    startText !== '' || endText !== '' || allowRepeat
      ? ` · ${startText || '1'}–${endText || maxOrd}${allowRepeat ? ' · 可重复' : ''}`
      : '';
  const quickHint = `${modeMeta.shortHint}${orderSuffix}${rangeSuffix}`;

  const bookEmpty = !selectedBook || selectedBook.wordCount <= 0;
  const canStart = !bookEmpty && modeUsable && !rangeInvalid;
  const canStartPack = !bookEmpty && packTotal > 0 && modeUsable;

  /* Exam countdown: same rule as Android (ceil days remaining, suggested per-day). */
  const now = Date.now();
  const examActive = settings.examDate > now;
  const daysLeft = examActive ? Math.max(1, Math.ceil((settings.examDate - now) / DAY_MS)) : 0;
  const remainingMastery = Math.max(0, mastery.total - mastery.mastered);
  const suggestedPerDay = daysLeft > 0 ? Math.max(1, Math.ceil(remainingMastery / daysLeft)) : 0;

  const visibleModes =
    selectedGroup === 'FEATURED' ? featuredModes : MODE_GROUP_ITEMS[selectedGroup];
  const groupLabel = (group: PracticeModeGroup) =>
    group === 'ALL'
      ? `${PRACTICE_MODE_GROUP_META[group].label}(${PRACTICE_MODES.length})`
      : PRACTICE_MODE_GROUP_META[group].label;

  /* ------------------------------------------------------------------ */
  /* Handlers                                                            */
  /* ------------------------------------------------------------------ */

  const handleStartPack = () => {
    if (!selectedBook || !canStartPack) return;
    launchPractice(navigate, {
      type: 'dailyPack',
      bookId: selectedBook.id,
      mode: selectedMode,
    });
  };

  const handleStart = () => {
    if (!selectedBook || !canStart) return;
    launchPractice(navigate, {
      type: 'standard',
      bookId: selectedBook.id,
      mode: selectedMode,
      count: effectiveCount,
      startOrd: startClamped,
      endOrd: endClamped,
      allowRepeat,
      order: practiceOrder,
      startLetter: practiceOrder === 'ALPHABET' ? selectedLetter : null,
      collocationCategory: activeIsPhrase ? collocationCategory : 'ALL',
      phraseScope: activeIsPhrase ? phraseScope : 'ALL',
      phraseStatusFilter: activeIsPhrase ? phraseStatusFilter : 'ALL',
    });
  };

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  const header = (
    <TabHeader
      title="单词练习"
      subtitle={
        <>
          <span className="tab-page-header__sub-dot" aria-hidden />
          <span className="practice-header__book">{selectedBook?.name ?? '核心词库'}</span>
        </>
      }
      trailing={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <PillBadge tone="warm" icon="achStreak7" title={`连续 ${summary.streak} 天打卡`}>
            连续 {summary.streak} 天
          </PillBadge>
          <AppDownloadButton />
        </div>
      }
    />
  );

  if (!selectedBook) {
    return (
      <div className="page practice-page">
        <div className="page-inner practice-inner">
          {header}
          <EmptyState
            icon="book"
            title="还没有可用的词库"
            description="导入一份 Markdown 词表，或在词库管理中重新部署内置词库后，即可开始练习。"
            action={
              <div className="practice-empty-actions">
                <Button icon="cloudUpload" onClick={() => navigate('/import')}>
                  导入词表
                </Button>
                <Button variant="outline" icon="book" onClick={() => navigate('/library')}>
                  去词库管理
                </Button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page practice-page">
      <div className="page-inner practice-inner">
        {header}

        {showLegacyNotice ? (
          <GlassCard small className="legacy-notice" role="note" aria-label="旧版入口提示">
            <span className="legacy-notice__icon" aria-hidden>
              <Icon name="history" size={18} />
            </span>
            <div className="legacy-notice__body">
              <p className="legacy-notice__title">旧版记录还在，可随时切回</p>
              <p className="legacy-notice__text">新版使用独立数据，不会改动旧版进度。</p>
            </div>
            <a className="legacy-notice__link" href={LEGACY_APP_URL}>
              访问旧版
            </a>
            <button
              type="button"
              className="legacy-notice__close"
              onClick={dismissLegacyNotice}
              aria-label="关闭旧版提示（不再显示）"
            >
              <Icon name="close" size={16} aria-hidden />
            </button>
          </GlassCard>
        ) : null}

        <div className="practice-grid">
          {/* ============================ Left column ============================ */}
          <div className="practice-col practice-col--left">
            {examActive ? (
              <GlassCard small className="exam-bar" role="status">
                <span className="exam-bar__icon" aria-hidden>
                  <Icon name="event" size={16} />
                </span>
                <div className="exam-bar__body">
                  <span className="exam-bar__title">
                    {settings.examName.trim() || '考试倒计时'} · 还剩 <strong>{daysLeft}</strong> 天
                  </span>
                  <span className="exam-bar__sub">
                    待掌握 {remainingMastery} 词 · 建议每日 {suggestedPerDay} 词
                  </span>
                </div>
                <button
                  type="button"
                  className="link-btn link-btn--muted exam-bar__edit"
                  onClick={() => navigate('/mine')}
                  aria-label="调整考试倒计时设置"
                >
                  调整
                </button>
              </GlassCard>
            ) : null}

            <HeroGradientCard className="practice-hero">
              <div className="practice-hero__top">
                <div className="practice-hero__info">
                  <h2 className="hero-card__title practice-hero__title">今日学习包</h2>
                  {packTotal === 0 ? (
                    <p className="practice-hero__empty">今天没有新词，也没有到期复习</p>
                  ) : (
                    <div className="practice-hero__tags" aria-label="今日学习包构成">
                      <PillBadge tone="hero">待复习 {pack.due.length}</PillBadge>
                      <PillBadge tone="hero">错题 {pack.mistakes.length}</PillBadge>
                      <PillBadge tone="hero">新词 {pack.fresh.length}</PillBadge>
                    </div>
                  )}
                </div>
                <div className="practice-hero__ring">
                  <ProgressRing
                    value={summary.todayAnswered / Math.max(1, summary.dailyGoal)}
                    size={64}
                    stroke={5}
                    label={`${summary.todayAnswered}/${summary.dailyGoal}`}
                    ariaLabel={`今日已练 ${summary.todayAnswered} 题，目标 ${summary.dailyGoal} 题`}
                  />
                </div>
              </div>

              <div className="practice-hero__divider" role="presentation" />

              <div className="practice-hero__bottom">
                <span className="practice-hero__mastery">
                  <span className="practice-hero__dot" aria-hidden />
                  已掌握 {mastery.mastered} / {mastery.total}
                </span>
                <button
                  type="button"
                  className="practice-hero__cta"
                  onClick={handleStartPack}
                  disabled={!canStartPack}
                  aria-label={
                    packTotal > 0
                      ? `开始今日学习包，共 ${packTotal} 词`
                      : '今日学习包已完成'
                  }
                >
                  {packTotal > 0 ? `开始学习包 (${packTotal})` : '今日已完成'}
                </button>
              </div>
            </HeroGradientCard>

            {/* Book chips */}
            <div className="practice-books-block">
              <div className="practice-books-label">
                <span className="eyebrow">词库</span>
                <span className="practice-books-count">
                  {books.length === 1 && !books.some((b) => b.id === 2)
                    ? '1 本（内置加载中…）'
                    : `${books.length} 本`}
                </span>
              </div>
              <div className="practice-books" role="group" aria-label="选择词库">
                {books.map((book) => (
                  <PillChoiceChip
                    key={book.id}
                    selected={book.id === selectedBook.id}
                    label={`${book.name} · ${book.wordCount}`}
                    onClick={() => selectBook(book.id)}
                    title={`${book.name}（${book.wordCount} 词）${book.builtin ? ' · 内置' : ' · 自建'}`}
                    className="practice-book-chip"
                  />
                ))}
              </div>
            </div>

            {/* Quick start */}
            <GlassCard className="practice-quick">
              <div className="practice-quick__row">
                <div className="practice-quick__info">
                  <div className="practice-quick__title-row">
                    <span className="practice-quick__mode">{modeMeta.label}</span>
                    <PillBadge tone="brand">{effectiveCount}词</PillBadge>
                    {!isBuiltin ? (
                      <PillBadge tone="violet" className="practice-quick__custom">
                        自建词库
                      </PillBadge>
                    ) : null}
                  </div>
                  <p className="practice-quick__hint" title={quickHint}>
                    {quickHint}
                  </p>
                </div>
                <Button
                  className="practice-quick__start"
                  icon="navPractice"
                  onClick={handleStart}
                  disabled={!canStart}
                  aria-label={`开始练习：${modeMeta.label}，${effectiveCount} 词`}
                >
                  开始练习
                </Button>
              </div>
              {bookEmpty ? (
                <p className="practice-quick__warn" role="status">
                  <Icon name="infoOutline" size={14} aria-hidden />
                  当前词库暂无可练单词（可能已全部屏蔽或为空）。
                  <button type="button" className="link-btn" onClick={() => navigate('/import')}>
                    去导入词表
                  </button>
                </p>
              ) : !modeUsable ? (
                <p className="practice-quick__warn" role="status">
                  <Icon name="infoOutline" size={14} aria-hidden />
                  {modeNoTts ? '该模式需要开启单词朗读，请重新选择模式。' : '自建词库暂不支持该模式，请重新选择模式。'}
                </p>
              ) : null}
            </GlassCard>

            {/* rc7: 固定搭配 / 词组快刷筛选栏 */}
            {activeIsPhrase ? (
              <div className="practice-phrase-filters" role="group" aria-label="搭配与词组筛选">
                {selectedMode === 'PHRASE_FLASHCARD' ? (
                  <div className="practice-phrase-filters__row">
                    <span className="practice-phrase-filters__label">范围</span>
                    {PHRASE_SCOPES.map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        className={`practice-count-chip${phraseScope === sc ? ' is-selected' : ''}`}
                        aria-pressed={phraseScope === sc}
                        onClick={() => setPhraseScope(sc)}
                      >
                        {PHRASE_SCOPE_META[sc].label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {(selectedMode === 'COLLOCATION' ||
                  (selectedMode === 'PHRASE_FLASHCARD' && phraseScope !== 'PHRASE_GROUP')) ? (
                  <div className="practice-phrase-filters__row">
                    <span className="practice-phrase-filters__label">分类</span>
                    {COLLOCATION_CATEGORIES.map((cat) => {
                      const cnt = phraseCounts?.byCategory[cat];
                      return (
                        <button
                          key={cat}
                          type="button"
                          className={`practice-count-chip${collocationCategory === cat ? ' is-selected' : ''}`}
                          aria-pressed={collocationCategory === cat}
                          onClick={() => setCollocationCategory(cat)}
                        >
                          {COLLOCATION_CATEGORY_META[cat].label}
                          {cnt !== undefined ? ` (${cnt})` : ''}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <div className="practice-phrase-filters__row">
                  <span className="practice-phrase-filters__label">状态</span>
                  {PHRASE_STATUS_FILTERS.map((st) => {
                    const cnt =
                      !phraseCounts
                        ? undefined
                        : st === 'ALL'
                          ? phraseCounts.total
                          : st === 'MISTAKES'
                            ? phraseCounts.mistakes
                            : phraseCounts.starred;
                    return (
                      <button
                        key={st}
                        type="button"
                        className={`practice-count-chip${phraseStatusFilter === st ? ' is-selected' : ''}`}
                        aria-pressed={phraseStatusFilter === st}
                        onClick={() => setPhraseStatusFilter(st)}
                      >
                        {PHRASE_STATUS_FILTER_META[st].label}
                        {cnt !== undefined ? ` (${cnt})` : ''}
                      </button>
                    );
                  })}
                </div>
                {phraseCounts ? (
                  <div className="practice-phrase-filters__summary">
                    匹配总数 {phraseCounts.total} 项 · 错题 {phraseCounts.mistakes} · 收藏 {phraseCounts.starred}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Count presets + range toggle */}
            <div className="practice-counts" role="group" aria-label="每次练习题量">
              {COUNT_PRESETS.map((preset) => {
                const active = currentCount === preset && !showRange;
                return (
                  <button
                    key={preset}
                    type="button"
                    className={`practice-count-chip${active ? ' is-selected' : ''}`}
                    aria-pressed={currentCount === preset}
                    onClick={() => setCountText(String(preset))}
                  >
                    {preset}词
                  </button>
                );
              })}
              <button
                type="button"
                className={`practice-count-chip practice-count-chip--range${rangeSelected ? ' is-selected' : ''}`}
                aria-pressed={rangeSelected}
                aria-expanded={showRange}
                aria-controls="practice-range-panel"
                onClick={() => setShowRange((v) => !v)}
              >
                <Icon name="tune" size={13} aria-hidden />
                {showRange ? '收起' : '范围'}
              </button>
            </div>

            {showRange ? (
              <div id="practice-range-panel" className="practice-range">
                <GlassCard className="practice-range__card">
                  <TextField
                    id="practice-count-input"
                    label="自定义每次题量 (1–200)"
                    value={countText}
                    onChange={(v) => setCountText(digitsOnly(v, 3))}
                    inputMode="numeric"
                    placeholder="20"
                    autoComplete="off"
                    hint="可输入 1–200；超出范围按上限 200 计。"
                  />
                  <div className="practice-range__pair">
                    <TextField
                      id="practice-start-input"
                      label="起始 (1)"
                      value={startText}
                      onChange={(v) => setStartText(digitsOnly(v, 5))}
                      inputMode="numeric"
                      placeholder="1"
                      autoComplete="off"
                    />
                    <span className="practice-range__dash" aria-hidden>
                      —
                    </span>
                    <TextField
                      id="practice-end-input"
                      label={`结束 (${maxOrd})`}
                      value={endText}
                      onChange={(v) => setEndText(digitsOnly(v, 5))}
                      inputMode="numeric"
                      placeholder={String(maxOrd)}
                      autoComplete="off"
                    />
                  </div>
                  {rangeInvalid ? (
                    <p className="practice-quick__warn" role="alert" style={{ marginTop: 4 }}>
                      <Icon name="errorOutline" size={14} aria-hidden />
                      起始序号（{parsedStart}）不能大于结束序号（{parsedEnd}），请调整后再开始练习。
                    </p>
                  ) : null}
                  <div className="practice-order">
                    <span className="practice-order__label">出题顺序</span>
                    <div className="practice-order__chips" role="group" aria-label="出题顺序">
                      {PRACTICE_ORDERS.map((order) => {
                        const selected = practiceOrder === order;
                        return (
                          <button
                            key={order}
                            type="button"
                            className={`practice-count-chip practice-order__chip${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => updateSettings({ practiceOrder: order })}
                          >
                            {PRACTICE_ORDER_META[order].label}
                          </button>
                        );
                      })}
                    </div>
                    {practiceOrder !== 'SHUFFLE' &&
                    (selectedMode === 'PHRASE_DISTINCTION' || selectedMode === 'RARE_MEANING') ? (
                      <p className="practice-order__note">
                        提示：词组辨析与熟词僻义使用独立题库，暂不按词序 / 字母序抽取。
                      </p>
                    ) : null}
                    {practiceOrder === 'ALPHABET' ? (
                      <div className="practice-letter" aria-label="按首字母筛选">
                        <p className="practice-letter__hint">
                          {selectedLetter === null
                            ? '全部字母按 A→Z 顺序连续抽取'
                            : letterStats[selectedLetter] &&
                                letterStats[selectedLetter]!.available === 0 &&
                                !allowRepeat
                              ? `字母 ${selectedLetter} 已刷完（0 / ${letterStats[selectedLetter]!.total}），可开启重复抽取`
                              : `字母 ${selectedLetter} 开头 · 可用 ${
                                  letterStats[selectedLetter]?.available ?? 0
                                } / 共 ${letterStats[selectedLetter]?.total ?? 0} 词`}
                        </p>
                        <div className="practice-letter__row" role="group" aria-label="首字母 A 到 Z">
                          <button
                            type="button"
                            className={`practice-letter__chip${selectedLetter === null ? ' is-selected' : ''}`}
                            aria-pressed={selectedLetter === null}
                            onClick={() => setSelectedLetter(null)}
                          >
                            全部
                          </button>
                          {LETTERS.map((ch) => {
                            const stat = letterStats[ch];
                            const empty = stat !== undefined && stat.available === 0;
                            const selected = selectedLetter === ch;
                            return (
                              <button
                                key={ch}
                                type="button"
                                className={`practice-letter__chip${selected ? ' is-selected' : ''}${
                                  empty && !selected ? ' is-empty' : ''
                                }`}
                                aria-pressed={selected}
                                aria-label={`字母 ${ch}${stat ? `，可用 ${stat.available} / 共 ${stat.total} 词` : ''}`}
                                onClick={() => setSelectedLetter(selected ? null : ch)}
                              >
                                {ch}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="practice-range__switch-row">
                    <div className="practice-range__switch-copy">
                      <span className="practice-range__switch-title">重复抽取练过的单词</span>
                      <span className="practice-range__switch-sub">
                        留空表示整本词库（1–{maxOrd}）；开启后允许抽到已练过的词
                      </span>
                    </div>
                    <Switch
                      checked={allowRepeat}
                      onChange={setAllowRepeat}
                      label="重复抽取练过的单词"
                    />
                  </div>
                </GlassCard>
              </div>
            ) : null}
          </div>

          {/* ============================ Mode section ============================ */}
          <section className="practice-modes" aria-labelledby="practice-modes-title">
            <div className="practice-modes__head">
              <SectionHeader
                title={
                  <span id="practice-modes-title" className="practice-modes__heading">
                    <Icon name="tune" size={17} aria-hidden />
                    练习模式
                  </span>
                }
                caption={`当前 · ${modeMeta.label}`}
              />
              <button
                type="button"
                className="practice-featured-edit"
                onClick={() => setShowFeaturedEditor(true)}
              >
                编辑精选
              </button>
            </div>

            <div className="practice-groups" role="group" aria-label="模式分组">
              {PRACTICE_MODE_GROUPS.map((group) => {
                const active = selectedGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    className={`practice-group-chip${active ? ' is-selected' : ''}`}
                    aria-pressed={active}
                    onClick={() => setSelectedGroup(group)}
                  >
                    {groupLabel(group)}
                  </button>
                );
              })}
            </div>

            <div className="practice-mode-grid" role="group" aria-label="练习模式列表">
              {visibleModes.map((mode) => {
                const noTts = modeNeedsTts(mode) && !settings.ttsEnabled;
                const noRich = !isBuiltin && (mode === 'EX_SPELL' || mode === 'FORM');
                return (
                  <ModeCard
                    key={mode}
                    mode={mode}
                    selected={mode === selectedMode}
                    disabled={noTts || noRich}
                    disabledReason={
                      noTts ? '需开启单词朗读' : noRich ? '自建词库暂不支持' : null
                    }
                    onSelect={() => selectMode(mode)}
                  />
                );
              })}
            </div>

            <p className="practice-modes__foot">
              <Icon name="infoOutline" size={13} aria-hidden />
              点击模式卡片切换题型；灰色模式需开启单词朗读或使用内置词库。「固定搭配」「词组快刷」「词组辨析」「熟词僻义」独立题库不依赖当前词库。
            </p>
          </section>

          {/* ============================ Tip card ============================ */}
          <aside className="practice-tip glass-card glass-card--soft" aria-label="练习小贴士">
            <div className="practice-tip__head">
              <Icon name="sparkle" size={16} aria-hidden />
              <span>练习小贴士</span>
            </div>
            <ul className="practice-tip__list">
              <TipItem>
                <span className="practice-tip__keys">
                  <kbd>1</kbd>–<kbd>4</kbd> / <kbd>A</kbd>–<kbd>D</kbd>
                </span>
                选择答案，<kbd>Enter</kbd> 进入下一题。
              </TipItem>
              <TipItem>
                闪卡：<kbd>Space</kbd> 翻面，<kbd>←</kbd> 忘了，<kbd>→</kbd> 记得，<kbd>Ctrl</kbd>+
                <kbd>Z</kbd> 撤销。
              </TipItem>
              <TipItem>
                答错的词本轮会再练一次（闪卡除外）；练习中可随时点星标或写笔记。
              </TipItem>
            </ul>
          </aside>
        </div>
      </div>

      <FeaturedModesSheet
        open={showFeaturedEditor}
        current={featuredModes}
        onClose={() => setShowFeaturedEditor(false)}
        onSave={(next) => {
          updateSettings({ featuredModes: next });
          if (selectedGroup === 'FEATURED' && !next.includes(selectedMode)) {
            const first = next[0];
            if (first) selectMode(first);
          }
        }}
      />
    </div>
  );
}
