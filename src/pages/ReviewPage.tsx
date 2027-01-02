import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  GlassCard,
  PillBadge,
  SectionHeader,
  SettingDivider,
  SettingRow,
  TabHeader,
} from '../components/ui';
import { Icon } from '../components/icons';
import CustomQuizSheet from '../components/CustomQuizSheet';
import { ACHIEVEMENTS } from '../domain/achievements';
import { DAY_MS } from '../domain/scheduler';
import { PRACTICE_MODE_META, modeNeedsTts, type PracticeMode } from '../domain/models';
import { checkAchievements, useAppState } from '../data/store';
import {
  masteryStats,
  mistakeCount,
  reviewForecast,
  starredCount,
  studySummary,
} from '../data/selectors';
import { launchPractice } from '../practice/launch';
import './review.css';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const;

function forecastLabel(now: number, index: number): string {
  if (index === 0) return '今天';
  if (index === 1) return '明天';
  return `周${WEEKDAYS[new Date(now + index * DAY_MS).getDay()]}`;
}

export default function ReviewPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const { settings } = state;
  const [quizOpen, setQuizOpen] = useState(false);

  const books = useMemo(
    () =>
      [...state.books].sort(
        (a, b) => Number(b.builtin) - Number(a.builtin) || a.id - b.id,
      ),
    [state.books],
  );
  const selectedBook =
    books.find((b) => b.id === settings.selectedBookId) ?? books[0] ?? null;
  const bookId = selectedBook?.id ?? 0;
  const isBuiltin = selectedBook?.builtin ?? true;

  const summary = useMemo(
    () => studySummary(state, 7, settings.dailyGoal, bookId || undefined),
    [state, settings.dailyGoal, bookId],
  );
  const mastery = useMemo(
    () => masteryStats(state, bookId || undefined),
    [state, bookId],
  );
  const mistakeCnt = useMemo(
    () => mistakeCount(state, bookId || undefined),
    [state, bookId],
  );
  const starredCnt = useMemo(
    () => starredCount(state, bookId || undefined),
    [state, bookId],
  );
  const blockedCnt = useMemo(
    () =>
      state.words.filter((w) => w.bookId === bookId && w.blocked).length,
    [state.words, bookId],
  );
  const now = Date.now();
  const forecast = useMemo(
    () => reviewForecast(state, 7, now, bookId || undefined),
    [state, bookId, now],
  );
  const forecastTotal = forecast.reduce((sum, n) => sum + n, 0);
  const forecastMax = Math.max(1, ...forecast);

  const unlockedCount = state.achievements.length;

  useEffect(() => {
    void checkAchievements().catch(() => {
      /* 静默检查失败不阻塞复习页 */
    });
  }, [state.practiceLog.length, state.daily.length, state.words.length]);

  const m = mastery;
  const masteredPercent = m.total > 0 ? Math.floor((m.mastered * 100) / m.total) : 0;
  const segments = [
    { key: 'mastered', label: '已掌握', count: m.mastered, color: 'var(--correct)' },
    { key: 'familiar', label: '较熟', count: m.familiar, color: 'var(--cyan)' },
    { key: 'learning', label: '学习中', count: m.learning, color: 'var(--brand)' },
    { key: 'fresh', label: '新词', count: m.fresh, color: 'var(--text-hint)' },
  ] as const;
  const legend = [
    { label: `已掌握 ${m.mastered}`, color: 'var(--correct)', key: 'mastered' },
    { label: `较熟 ${m.familiar}`, color: 'var(--cyan)', key: 'familiar' },
    { label: `学习中 ${m.learning}`, color: 'var(--brand)', key: 'learning' },
    // 与「已学过」口径一致：Lv.0 但已答错（有练习记录）的词计入「学习中」，新词仅包含未学词。
    { label: `新词 ${m.fresh}`, color: 'var(--text-hint)', key: 'fresh' },
  ] as const;

  const modeUsable = (mode: PracticeMode): boolean =>
    (!modeNeedsTts(mode) || settings.ttsEnabled) &&
    (isBuiltin || (mode !== 'EX_SPELL' && mode !== 'FORM'));
  const reviewMode: PracticeMode = modeUsable(state.selectedMode)
    ? state.selectedMode
    : 'EN_ZH';

  const handleStartReview = () => {
    if (!selectedBook || summary.dueReview <= 0) return;
    launchPractice(navigate, {
      type: 'dueReview',
      bookId: selectedBook.id,
      mode: reviewMode,
    });
  };

  return (
    <div className="page review-page">
      <div className="page-inner review-inner">
        <TabHeader
          title="复习"
          trailing={
            <div className="review-header__actions">
              <button
                type="button"
                className="review-quiz-btn"
                onClick={() => setQuizOpen(true)}
              >
                <Icon name="tune" size={14} aria-hidden />
                筛选组卷
              </button>
              <PillBadge tone="glass" icon="book" className="review-book-badge">
                <span className="review-book-badge__name">
                  {selectedBook?.name ?? '当前词库'}
                </span>
              </PillBadge>
            </div>
          }
        />

        <div className="review-grid">
          {/* ============================ Left column ============================ */}
          <div className="review-col review-col--left">
            {/* Due review */}
            <GlassCard className="review-due">
              <div className="review-due__top">
                <div className="review-due__info">
                  <span className="review-due__label">
                    <Icon name="schedule" size={15} aria-hidden />
                    今日待复习
                  </span>
                  <div className="review-due__number-row">
                    <span
                      className="review-due__number"
                      aria-label={`今日待复习 ${summary.dueReview} 词`}
                    >
                      {summary.dueReview}
                    </span>
                    <span className="review-due__unit">词</span>
                  </div>
                </div>
                <Button
                  className="review-due__cta"
                  icon={summary.dueReview > 0 ? 'navReview' : undefined}
                  onClick={handleStartReview}
                  disabled={summary.dueReview <= 0 || !selectedBook}
                >
                  {summary.dueReview > 0 ? '立即复习' : '暂无到期'}
                </Button>
              </div>
              <p className="review-due__hint">
                {summary.dueReview > 0
                  ? `按「${PRACTICE_MODE_META[reviewMode].label}」模式开始，答对后按 SM-2 间隔自动安排下次复习。`
                  : '暂无到期复习。可以先去练习新词，或用「筛选组卷」挑一组词巩固。'}
              </p>
            </GlassCard>

            {/* Mastery distribution */}
            <GlassCard className="review-mastery">
              <div className="review-mastery__head">
                <span className="review-mastery__title">
                  掌握度分布
                  <span className="review-mastery__total">共 {m.total} 词</span>
                </span>
                <span
                  className="review-mastery__pct"
                  title={`已掌握 ${m.mastered} / ${m.total} 词`}
                >
                  已掌握 {masteredPercent}%
                </span>
              </div>

              <div
                className="review-mastery__bar"
                role="img"
                aria-label={`掌握度分布：已掌握 ${m.mastered} 词，较熟 ${m.familiar} 词，学习中 ${m.learning} 词，新词 ${m.fresh} 词`}
                title={`已掌握 ${m.mastered} · 较熟 ${m.familiar} · 学习中 ${m.learning} · 新词 ${m.fresh}`}
              >
                {segments.map((seg) => {
                  const pct = m.total > 0 ? (seg.count / m.total) * 100 : 0;
                  if (pct <= 0) return null;
                  return (
                    <span
                      key={seg.key}
                      className={`review-mastery__seg review-mastery__seg--${seg.key}`}
                      style={{ width: `${pct}%`, background: seg.color }}
                    />
                  );
                })}
              </div>

              <ul className="review-legend" aria-label="掌握度图例">
                {legend.map((item) => (
                  <li key={item.key} className="review-legend__pill">
                    <span
                      className="review-legend__dot"
                      style={{ background: item.color }}
                      aria-hidden
                    />
                    <span className="review-legend__text">{item.label}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>

            {/* 7-day review forecast (handoff: 近 7 天复习预测) */}
            <GlassCard className="review-forecast">
              <div className="review-forecast__head">
                <span className="review-forecast__title">
                  <Icon name="event" size={15} aria-hidden />
                  未来 7 天复习量
                </span>
                <span className="review-forecast__caption">
                  {forecastTotal > 0 ? `共 ${forecastTotal} 词到期` : '暂无到期'}
                </span>
              </div>
              <div
                className="review-forecast__chart"
                role="img"
                aria-label={`未来 7 天复习量：${forecast
                  .map((n, i) => `${forecastLabel(now, i)} ${n} 词`)
                  .join('，')}`}
              >
                {forecast.map((count, i) => {
                  const height = count > 0 ? Math.max(10, Math.round((count / forecastMax) * 100)) : 4;
                  return (
                    <div className="review-forecast__col" key={i} aria-hidden>
                      <span className="review-forecast__count">{count > 0 ? count : ''}</span>
                      <div className="review-forecast__track">
                        <span
                          className={`review-forecast__bar${i === 0 ? ' is-today' : ''}${
                            count === 0 ? ' is-empty' : ''
                          }`}
                          style={{ height: `${height}%` }}
                        />
                      </div>
                      <span className={`review-forecast__day${i === 0 ? ' is-today' : ''}`}>
                        {forecastLabel(now, i)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          </div>

          {/* ============================ Right column ============================ */}
          <div className="review-col review-col--right">
            <section className="review-section" aria-labelledby="review-section-books">
              <SectionHeader
                title={<span id="review-section-books">复习与词库</span>}
                caption="错题、已学、星标与屏蔽"
              />
              <GlassCard className="review-list">
                <SettingRow
                  icon="errorOutline"
                  tone="wrong"
                  title="错题本"
                  subtitle="排序、导出 CSV、重练错题"
                  trailingText={`${mistakeCnt} 词`}
                  trailingBadge
                  trailingBadgeTone="wrong"
                  showChevron
                  onClick={() => navigate('/mistakes')}
                />
                <SettingDivider />
                <SettingRow
                  icon="history"
                  tone="brand"
                  title="已学过"
                  subtitle="掌握度分层与进度回看"
                  showChevron
                  onClick={() => navigate('/learned')}
                />
                <SettingDivider />
                <SettingRow
                  icon="starFilled"
                  tone="star"
                  title="星标词汇"
                  subtitle="重点收藏的单词"
                  trailingText={`${starredCnt} 词`}
                  trailingBadge
                  trailingBadgeTone="warm"
                  showChevron
                  onClick={() => navigate('/starred')}
                />
                <SettingDivider />
                <SettingRow
                  icon="visibility"
                  tone="neutral"
                  title="已屏蔽单词"
                  subtitle="手动屏蔽的词（不含「太简单」已掌握词）"
                  trailingText={`${blockedCnt} 词`}
                  trailingBadge
                  trailingBadgeTone="neutral"
                  showChevron
                  onClick={() => navigate('/blocked')}
                />
              </GlassCard>
            </section>

            <section className="review-section" aria-labelledby="review-section-stats">
              <SectionHeader
                title={<span id="review-section-stats">统计与挑战</span>}
                caption="报告、成就与词汇量"
              />
              <GlassCard className="review-list">
                <SettingRow
                  icon="assessment"
                  tone="violet"
                  title="学习报告"
                  subtitle="打卡热力图、7 天曲线与分享图"
                  trailingText={`累计 ${summary.totalAnswered} 题`}
                  showChevron
                  onClick={() => navigate('/report')}
                />
                <SettingDivider />
                <SettingRow
                  icon="grade"
                  tone="warm"
                  title="成就徽章"
                  subtitle="连续打卡、掌握词数、秒答解锁"
                  trailingText={`${unlockedCount} / ${ACHIEVEMENTS.length}`}
                  trailingBadge
                  trailingBadgeTone="warm"
                  showChevron
                  onClick={() => navigate('/achievements')}
                />
                <SettingDivider />
                <SettingRow
                  icon="checkCircle"
                  tone="cyan"
                  title="词汇量自测"
                  subtitle="抽样 30 词快速估算词汇量"
                  showChevron
                  onClick={() => navigate('/vocab-test')}
                />
              </GlassCard>
            </section>
          </div>
        </div>
      </div>

      <CustomQuizSheet open={quizOpen} onClose={() => setQuizOpen(false)} />
    </div>
  );
}
