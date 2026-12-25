/**
 * ReportPage 图表组件（纯 CSS/SVG，无图表库依赖）：
 * - 柱状图：近 7 天练习量 / 未来 7 天到期复习
 * - 热力图：近 180 天打卡
 * 均提供 role="img" 摘要 + 视觉隐藏的明细列表，键盘/读屏可理解。
 */

import type { DailyStat } from '../../domain';

export interface BarChartProps {
  values: number[];
  /** 轴下短标签，如 "12-19" / "今" / "+1"。 */
  labels: string[];
  /** 完整标签，用于读屏明细，如 "2026-12-19" / "今天"。 */
  fullLabels: string[];
  tone: 'brand' | 'cyan';
  unit: string;
  ariaLabel: string;
  caption: string;
  max?: number;
}

export function BarChart({ values, labels, fullLabels, tone, unit, ariaLabel, caption, max }: BarChartProps) {
  const peak = Math.max(1, max ?? 0, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const count = Math.max(1, values.length);
  return (
    <figure className="chart-figure">
      <div
        className="chart"
        role="img"
        aria-label={ariaLabel}
        style={{ ['--chart-cols' as string]: String(count) }}
      >
        {values.map((value, i) => {
          const pct = Math.max(0, Math.min(100, (value / peak) * 100));
          return (
            <div className="chart__col" key={`${fullLabels[i] ?? i}-${i}`}>
              <span className="chart__value tabular">{value}</span>
              <div className="chart__track" aria-hidden>
                <div
                  className={`chart__fill chart__fill--${tone}`}
                  style={{ height: `${pct}%`, minHeight: value > 0 ? 4 : 0 }}
                />
              </div>
              <span className="chart__label">{labels[i] ?? ''}</span>
            </div>
          );
        })}
      </div>
      <figcaption className="sr-only">
        <p>
          {caption}，合计 {total} {unit}。
        </p>
        <ul>
          {values.map((value, i) => (
            <li key={`${fullLabels[i] ?? i}-${i}`}>
              {fullLabels[i] ?? `第 ${i + 1} 项`}：{value} {unit}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

/* -------------------------------------------------------------------------- */
/* 热力图                                                                      */
/* -------------------------------------------------------------------------- */

function heatLevel(answered: number): 0 | 1 | 2 | 3 {
  if (answered <= 0) return 0;
  if (answered < 10) return 1;
  if (answered < 30) return 2;
  return 3;
}

export function Heatmap({ days, ariaLabel }: { days: DailyStat[]; ariaLabel: string }) {
  if (days.length === 0) {
    return <p className="chart-empty">暂无打卡数据</p>;
  }
  const rows = 7;
  const cols = Math.max(1, Math.ceil(days.length / rows));
  const colW = 1;
  const rowH = 1;
  const gap = 0.2;
  const activeDays = days.reduce((n, d) => n + (d.answered > 0 ? 1 : 0), 0);
  const totalAnswered = days.reduce((n, d) => n + d.answered, 0);
  return (
    <figure className="heatmap-figure">
      <div className="heatmap-scroll">
        <svg
          className="heatmap"
          viewBox={`-0.12 -0.12 ${cols * colW + 0.12} ${rows * rowH + 0.12}`}
          role="img"
          aria-label={ariaLabel}
          preserveAspectRatio="xMinYMin meet"
        >
          {days.map((stat, idx) => {
            const col = Math.floor(idx / rows);
            const row = idx % rows;
            const level = heatLevel(stat.answered);
            return (
              <rect
                key={stat.date}
                x={col * colW}
                y={row * rowH}
                width={colW - gap}
                height={rowH - gap}
                rx={0.16}
                className={`heatmap__cell heatmap__cell--${level}`}
              >
                <title>{`${stat.date} · ${stat.answered > 0 ? `答题 ${stat.answered} 词` : '未练习'}`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <div className="heatmap-legend">
        <span className="heatmap-legend__summary">
          <span className="tabular">{activeDays}</span> 天打卡 · 累计答题{' '}
          <span className="tabular">{totalAnswered}</span> 词
        </span>
        <span className="heatmap-legend__scale" aria-hidden>
          <span>少</span>
          <i className="heatmap__key heatmap__cell--0" />
          <i className="heatmap__key heatmap__cell--1" />
          <i className="heatmap__key heatmap__cell--2" />
          <i className="heatmap__key heatmap__cell--3" />
          <span>多</span>
        </span>
      </div>
      <figcaption className="sr-only">
        近 180 天打卡热力图：共打卡 {activeDays} 天，累计答题 {totalAnswered} 词。色块从浅到深分别表示未练习、1–9
        词、10–29 词、30 词及以上。
      </figcaption>
    </figure>
  );
}
