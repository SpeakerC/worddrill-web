import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BottomSheet } from '../components/BottomSheet';
import {
  Button,
  GlassCard,
  HeroGradientCard,
  SectionHeader,
  SubScreenTopBar,
} from '../components/ui';
import { Icon } from '../components/icons';
import {
  PRACTICE_MODE_META,
  type PracticeMode,
} from '../domain';
import { setNotice, useAppState } from '../data/store';
import {
  averageElapsedMs,
  dailyStats,
  modeStats as selectModeStats,
  reviewForecast,
  studySummary,
  topWrongWords,
} from '../data/selectors';
import { downloadBlob, renderShareCard, shareBlob } from '../data/shareCard';
import { BarChart, Heatmap } from './secondary/reportCharts';
import { compactMinuteStamp, safePercent } from './secondary/texts';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

interface PreviewState {
  url: string;
  blob: Blob;
  name: string;
}

function modeLabel(mode: string): string {
  return PRACTICE_MODE_META[mode as PracticeMode]?.label ?? mode;
}

export default function ReportPage() {
  const state = useAppState();
  const settings = state.settings;
  const navigate = useNavigate();
  const goBack = useGoBack('/review');

  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [acting, setActing] = useState<'save' | 'share' | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  // 关闭/切换预览或卸载时释放 Blob URL，避免内存泄漏。
  useEffect(() => {
    return () => {
      if (preview) {
        try {
          URL.revokeObjectURL(preview.url);
        } catch {
          /* ignore */
        }
      }
    };
  }, [preview]);

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, settings.selectedBookId]);
  const bookId = book?.id ?? 0;
  const bookArg = bookId > 0 ? bookId : null;

  const summary = useMemo(
    () => studySummary(state, 7, settings.dailyGoal, bookArg, Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, bookArg, settings.dailyGoal],
  );
  const forecast = useMemo(
    () => reviewForecast(state, 7, Date.now(), bookArg),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, bookArg],
  );
  const heatmap = useMemo(() => dailyStats(state, 180), [state]);
  const modeList = useMemo(() => selectModeStats(state, 30), [state]);
  const avgMs = useMemo(() => averageElapsedMs(state, 30), [state]);
  const topWrong = useMemo(() => topWrongWords(state, bookArg, 6), [state, bookArg]);

  const accuracy = safePercent(summary.totalCorrect, summary.totalAnswered);
  const avgSec = avgMs > 0 ? (avgMs / 1000).toFixed(1) : null;

  const practiceValues = summary.days.map((d) => d.answered);
  const practiceLabels = summary.days.map((d) => d.date.slice(5));
  const practiceFull = summary.days.map((d) => d.date);
  const practicePeak = Math.max(0, ...practiceValues);
  const practiceTotal = practiceValues.reduce((a, b) => a + b, 0);
  const practiceAria =
    practiceTotal === 0
      ? '近 7 天练习量柱状图：暂无练习记录'
      : `近 7 天练习量柱状图：${summary.days
          .map((d) => `${d.date.slice(5)} ${d.answered} 词`)
          .join('，')}；最高 ${practicePeak} 词`;

  const forecastLabels = forecast.map((_, i) => (i === 0 ? '今' : `+${i}`));
  const forecastFull = forecast.map((_, i) => (i === 0 ? '今天' : `第 ${i} 天`));
  const forecastTotal = forecast.reduce((a, b) => a + b, 0);
  const forecastAria = `未来 7 天到期复习预测柱状图：${forecast
    .map((v, i) => `${forecastFull[i]} ${v} 词`)
    .join('，')}；合计 ${forecastTotal} 词`;

  const activeDays = heatmap.reduce((n, d) => n + (d.answered > 0 ? 1 : 0), 0);
  const heatTotal = heatmap.reduce((n, d) => n + d.answered, 0);
  const heatAria = `近 180 天打卡热力图：共打卡 ${activeDays} 天，累计答题 ${heatTotal} 词。色块越深表示当日答题越多。`;

  const handleShare = useCallback(async () => {
    if (shareBusy) return;
    setShareBusy(true);
    try {
      const acc = safePercent(summary.totalCorrect, summary.totalAnswered);
      const blob = await renderShareCard({
        title: `连续 ${summary.streak} 天`,
        subtitle: `今日 ${summary.todayAnswered}/${summary.dailyGoal} 词`,
        lines: [
          `#累计答题 ${summary.totalAnswered} 题`,
          `总正确率 ${acc}%`,
          `今日待复习 ${summary.dueReview} 词`,
        ],
      });
      const url = URL.createObjectURL(blob);
      setPreview({ url, blob, name: `worddrill-${compactMinuteStamp()}.png` });
      setShareOpen(true);
    } catch (err) {
      setNotice(`生成分享图失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setShareBusy(false);
    }
  }, [shareBusy, summary]);

  const shareText = `我在 WordDrill 连续打卡 ${summary.streak} 天：今日 ${summary.todayAnswered}/${summary.dailyGoal} 词，累计答题 ${summary.totalAnswered} 题，总正确率 ${accuracy}%！`;

  const handleSaveImage = useCallback(async () => {
    if (!preview || acting) return;
    setActing('save');
    try {
      const ok = downloadBlob(preview.blob, preview.name);
      setNotice(ok ? '打卡图已保存' : '保存失败：当前环境不支持文件下载');
    } catch (err) {
      setNotice(`保存失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setActing(null);
    }
  }, [acting, preview]);

  const handleShareImage = useCallback(async () => {
    if (!preview || acting) return;
    setActing('share');
    try {
      const outcome = await shareBlob(preview.blob, preview.name, shareText);
      if (outcome === 'shared') setNotice('已调起系统分享');
      else if (outcome === 'downloaded') setNotice('当前浏览器不支持系统分享，已改为下载图片');
      else if (outcome === 'cancelled') setNotice('已取消分享');
      else setNotice('保存失败：当前环境不支持下载或系统分享');
    } catch (err) {
      setNotice(`分享失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setActing(null);
    }
  }, [acting, preview, shareText]);

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar
          title="学习报告"
          subtitle={book ? `当前词库：${book.name}` : '全部词库'}
          onBack={goBack}
        />

        <HeroGradientCard className="report-hero">
          <div className="report-hero__grid">
            <div className="report-hero__stat">
              <p className="hero-card__eyebrow">连续打卡</p>
              <p className="report-hero__value">
                <span className="tabular">{summary.streak}</span>{' '}
                <span className="report-hero__unit">天</span>
              </p>
            </div>
            <div className="report-hero__stat">
              <p className="hero-card__eyebrow">今日进度</p>
              <p className="report-hero__value">
                <span className="tabular">{summary.todayAnswered}</span>
                <span className="report-hero__unit tabular">/{summary.dailyGoal}</span>
              </p>
            </div>
            <div className="report-hero__stat">
              <p className="hero-card__eyebrow">累计答题</p>
              <p className="report-hero__value">
                <span className="tabular">{summary.totalAnswered}</span>{' '}
                <span className="report-hero__unit">题</span>
              </p>
            </div>
          </div>
          <p className="report-hero__meta">
            累计正确率 <span className="tabular">{accuracy}%</span> · 近 30 天平均反应{' '}
            <span className="tabular">{avgSec ?? '—'}</span>
            {avgSec ? ' 秒/题' : '（暂无计时数据）'}
          </p>
        </HeroGradientCard>

        <div className="report-grid">
          <section className="report-panel" aria-labelledby="report-practice-title">
            <SectionHeader
              title={<span id="report-practice-title">近 7 天练习量</span>}
              caption={`合计 ${practiceTotal} 题`}
            />
            <GlassCard className="report-chart-card">
              <BarChart
                values={practiceValues}
                labels={practiceLabels}
                fullLabels={practiceFull}
                tone="brand"
                unit="题"
                caption="近 7 天每日答题量"
                ariaLabel={practiceAria}
                max={Math.max(1, practicePeak)}
              />
            </GlassCard>
          </section>

          <section className="report-panel" aria-labelledby="report-forecast-title">
            <SectionHeader
              title={<span id="report-forecast-title">未来 7 天到期复习</span>}
              caption={`待复习合计 ${forecastTotal} 词`}
            />
            <GlassCard className="report-chart-card">
              <BarChart
                values={forecast}
                labels={forecastLabels}
                fullLabels={forecastFull}
                tone="brand"
                unit="词"
                caption="未来 7 天每日到期复习词数"
                ariaLabel={forecastAria}
                max={Math.max(1, ...forecast)}
              />
            </GlassCard>
          </section>

          <section className="report-panel report-panel--wide" aria-labelledby="report-heat-title">
            <SectionHeader
              title={<span id="report-heat-title">近半年打卡热力图</span>}
              caption={`最近 180 天 · 打卡 ${activeDays} 天`}
            />
            <GlassCard className="report-chart-card report-heat-card">
              <Heatmap days={heatmap} ariaLabel={heatAria} />
            </GlassCard>
          </section>

          {modeList.length > 0 ? (
            <section
              className={`report-panel${topWrong.length === 0 ? ' report-panel--wide' : ''}`}
              aria-labelledby="report-mode-title"
            >
              <SectionHeader
                title={<span id="report-mode-title">分题型正确率</span>}
                caption="近 30 天"
              />
              <GlassCard className="report-chart-card">
                <ul className="report-mode-list" aria-label="分题型正确率列表">
                  {modeList.map((st) => (
                    <li key={st.mode} className="report-mode-row">
                      <div className="report-mode-row__head">
                        <span className="report-mode-row__label">{modeLabel(st.mode)}</span>
                        <span className="report-mode-row__value tabular">
                          {st.accuracy}%{' '}
                          <span className="report-mode-row__frac">
                            ({st.correct}/{st.total})
                          </span>
                        </span>
                      </div>
                      <div
                        className="report-mode-row__track"
                        role="img"
                        aria-label={`${modeLabel(st.mode)} 正确率 ${st.accuracy}%，${st.correct} / ${st.total}`}
                      >
                        <div
                          className="report-mode-row__fill"
                          style={{ width: `${Math.max(2, Math.min(100, st.accuracy))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </GlassCard>
            </section>
          ) : null}

          {topWrong.length > 0 ? (
            <section
              className={`report-panel${modeList.length === 0 ? ' report-panel--wide' : ''}`}
              aria-labelledby="report-wrong-title"
            >
              <SectionHeader
                title={<span id="report-wrong-title">最该复习的词</span>}
                action={
                  <button type="button" className="link-btn" onClick={() => navigate('/mistakes')}>
                    查看错题本
                    <Icon name="chevronRight" size={14} aria-hidden />
                  </button>
                }
              />
              <GlassCard className="report-chart-card">
                <ul className="report-wrong-list" aria-label="最该复习的错题">
                  {topWrong.map((item) => (
                    <li key={item.word.id} className="report-wrong-row">
                      <span className="report-wrong-row__body">
                        <span className="report-wrong-row__word">{item.word.word}</span>
                        <span className="report-wrong-row__meaning">{item.word.meaning}</span>
                      </span>
                      <span className="report-wrong-row__count">
                        错 <span className="tabular">{item.wrongCount}</span> 次
                      </span>
                    </li>
                  ))}
                </ul>
              </GlassCard>
            </section>
          ) : null}
        </div>

        <div className="list-cta">
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block list-cta__btn"
            onClick={() => void handleShare()}
            disabled={shareBusy}
          >
            {shareBusy ? <span className="btn__spinner" aria-hidden /> : <Icon name="sparkle" size={18} aria-hidden />}
            {shareBusy ? '正在生成打卡图…' : '分享打卡图'}
          </button>
        </div>
      </div>

      <BottomSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="分享打卡图"
        subtitle="1080 × 1080 PNG · 可保存到相册或调用系统分享"
        footer={
          <div className="sheet-actions">
            <Button
              variant="outline"
              icon="cloudDownload"
              loading={acting === 'save'}
              disabled={!preview || (acting !== null && acting !== 'save')}
              onClick={() => void handleSaveImage()}
            >
              保存图片
            </Button>
            <Button
              variant="primary"
              icon="sparkle"
              loading={acting === 'share'}
              disabled={!preview || (acting !== null && acting !== 'share')}
              onClick={() => void handleShareImage()}
            >
              分享
            </Button>
          </div>
        }
      >
        {preview ? (
          <div className="share-preview">
            <img
              src={preview.url}
              alt={`WordDrill 打卡分享图：连续 ${summary.streak} 天，今日 ${summary.todayAnswered}/${summary.dailyGoal} 词，累计答题 ${summary.totalAnswered} 题`}
              width={1080}
              height={1080}
            />
            <p className="share-preview__hint">
              手机端也可长按图片保存；若系统分享不可用，会回退为下载 PNG 文件。
            </p>
          </div>
        ) : (
          <p className="chart-empty">正在生成打卡图…</p>
        )}
      </BottomSheet>
    </div>
  );
}
