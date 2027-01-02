/**
 * 练习结算页（对齐 Android `ResultScreen.kt`）。
 *
 * - 正确率 Hero（共 N 题 / 答对 N 题 / 秒答 N 题）；
 * - 新解锁成就（仅新解锁的）；
 * - 本轮错题列表（按 wordId 去重；含你的作答与正确答案）；
 * - 底部：重练错题（有错题时）与完成。
 * 进入结算前控制器已等待全部写入并清空撤销栈，结算页不提供撤销。
 */

import { useEffect, useMemo, useState } from 'react';
import { QuizEngine, type AchievementDef, type AnswerRecord } from '../domain';
import { Icon, type IconName } from '../components/icons';
import { Button, GlassCard, HeroGradientCard, PillBadge, SectionHeader } from '../components/ui';

const ACHIEVEMENT_ICONS: Record<string, IconName> = {
  first_word: 'achFirst',
  words_100: 'achWords100',
  words_500: 'achWords500',
  streak_3: 'achStreak3',
  streak_7: 'achStreak7',
  streak_30: 'achStreak30',
  mastered_50: 'achMastered',
  fast_20: 'achFast',
};

function iconForAchievement(key: string): IconName {
  return ACHIEVEMENT_ICONS[key] ?? 'grade';
}

export interface ResultViewProps {
  records: AnswerRecord[];
  newlyUnlocked: AchievementDef[];
  modeLabel?: string | null;
  onRetryWrong: (wordIds: number[]) => void;
  onDone: () => void;
}

export function ResultView({ records, newlyUnlocked, modeLabel, onRetryWrong, onDone }: ResultViewProps) {
  const summary = useMemo(() => {
    const total = records.length;
    const correct = records.filter((r) => r.correct).length;
    const fast = records.filter((r) => QuizEngine.isFast(r.elapsedMs, r.correct)).length;
    const accuracy = total === 0 ? 0 : Math.round((correct * 100) / total);
    const seen = new Set<string>();
    const wrongRecords: AnswerRecord[] = [];
    for (const r of records) {
      const key = `${r.wordId}:${r.answer}`;
      if (r.correct || seen.has(key)) continue;
      seen.add(key);
      wrongRecords.push(r);
    }
    const retryableWrongIds = Array.from(
      new Set(wrongRecords.map((r) => r.wordId).filter((id) => id > 0)),
    );
    return { total, correct, fast, accuracy, wrongRecords, retryableWrongIds };
  }, [records]);

  const { total, correct, fast, accuracy, wrongRecords, retryableWrongIds } = summary;
  // 正确率数字滚动（rc4 动效；prefers-reduced-motion 下直接显示终值）。
  const [shownAccuracy, setShownAccuracy] = useState(accuracy);
  useEffect(() => {
    let reduce = false;
    try {
      reduce =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      /* ignore */
    }
    if (reduce || accuracy === 0) {
      setShownAccuracy(accuracy);
      return undefined;
    }
    setShownAccuracy(0);
    let raf = 0;
    const start = performance.now();
    const duration = 650;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        setShownAccuracy(accuracy);
        return;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      setShownAccuracy(Math.round(accuracy * eased));
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [accuracy]);
  const celebrate = accuracy >= 90 || newlyUnlocked.length > 0;
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(1, accuracy / 100)));
  const artTone = accuracy >= 90 ? '出色' : accuracy >= 70 ? '稳健' : accuracy >= 50 ? '进步' : '蓄力';
  const ringIcon: IconName = accuracy >= 90 ? 'grade' : accuracy >= 60 ? 'checkCircle' : 'refresh';

  return (
    <div className="result-view">
      <div className="result-view__scroll">
        <header className="result-header">
          <h1 className="result-title">练习结果</h1>
          <p className="result-subtitle">
            {modeLabel ? `${modeLabel} · ` : ''}
            本轮记录已保存，错题已计入复习计划。
          </p>
        </header>

        <HeroGradientCard className="result-hero">
          <div className="result-hero__main">
            <div className="result-hero__left">
              <div className="result-hero__eyebrow">本轮正确率</div>
              <div className="result-hero__value" aria-label={`本轮正确率 ${accuracy}%`}>
                {shownAccuracy}
                <span className="result-hero__unit">%</span>
              </div>
              <div className="result-hero__tags">
                <span className="result-tag">共 {total} 题</span>
                <span className="result-tag">答对 {correct} 题</span>
                <span className="result-tag">秒答 {fast} 题</span>
              </div>
            </div>
            <div className="result-hero__art" aria-hidden>
              <div className="result-hero__ring">
                <svg viewBox="0 0 112 112" focusable="false">
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="8"
                  />
                  <circle
                    className="result-hero__ring-value"
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.92)"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 56 56)"
                  />
                </svg>
                <span className="result-hero__art-icon">
                  <Icon name={ringIcon} size={30} aria-hidden />
                </span>
              </div>
              <span className="result-hero__art-label">{artTone}</span>
            </div>
            {celebrate ? <span className="result-hero__sparkles" aria-hidden /> : null}
          </div>
          <div className="result-hero__bar" aria-hidden>
            <span style={{ width: `${accuracy}%` }} />
          </div>
        </HeroGradientCard>

        {newlyUnlocked.length > 0 ? (
          <GlassCard className="result-achievements" padded>
            <div className="result-achievements__head">
              <PillBadge tone="warm" icon="grade">
                新解锁成就
              </PillBadge>
              <span className="result-achievements__count">+{newlyUnlocked.length}</span>
            </div>
            <ul className="result-achievements__list">
              {newlyUnlocked.map((ach) => (
                <li key={ach.key} className="result-achievement">
                  <span className="result-achievement__icon">
                    <Icon name={iconForAchievement(ach.key)} size={22} aria-hidden />
                  </span>
                  <span className="result-achievement__body">
                    <span className="result-achievement__title">{ach.title}</span>
                    <span className="result-achievement__detail">{ach.detail}</span>
                  </span>
                  <PillBadge tone="warm">已解锁</PillBadge>
                </li>
              ))}
            </ul>
          </GlassCard>
        ) : null}

        {total > 0 && wrongRecords.length === 0 ? (
          <GlassCard className="result-perfect" padded>
            <span className="result-perfect__icon" aria-hidden>
              <Icon name="checkBadge" size={30} />
            </span>
            <div className="result-perfect__body">
              <div className="result-perfect__title">全部答对</div>
              <div className="result-perfect__desc">本轮没有错题，保持这个节奏，下次继续。</div>
            </div>
          </GlassCard>
        ) : null}

        {total === 0 ? (
          <GlassCard className="result-perfect" padded>
            <span className="result-perfect__icon" aria-hidden>
              <Icon name="infoOutline" size={28} />
            </span>
            <div className="result-perfect__body">
              <div className="result-perfect__title">本轮没有作答记录</div>
              <div className="result-perfect__desc">
                标记为「太简单」的单词已直接标为掌握，不计入本轮答题统计。
              </div>
            </div>
          </GlassCard>
        ) : null}

        {wrongRecords.length > 0 ? (
          <section className="result-wrong" aria-label="本轮错题">
            <SectionHeader title="本轮错题" caption={`${wrongRecords.length} 词`} />
            <ul className="result-wrong-list">
              {wrongRecords.map((r) => (
                <li key={`${r.wordId}_${r.answer}`}>
                  <GlassCard className="result-wrong-card">
                    <div className="result-wrong-card__word" lang="en">
                      {r.word}
                    </div>
                    <div className="result-wrong-card__meaning">{r.meaning}</div>
                    <div className="result-wrong-card__answers">
                      <PillBadge tone="wrong" className="result-wrong-card__pill">
                        你的作答：{r.userAnswer || '—'}
                      </PillBadge>
                      <PillBadge tone="correct" className="result-wrong-card__pill">
                        正确：{r.answer}
                      </PillBadge>
                    </div>
                  </GlassCard>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <footer className="result-actions">
        {retryableWrongIds.length > 0 ? (
          <Button
            variant="outline"
            icon="refresh"
            onClick={() => onRetryWrong(retryableWrongIds)}
            className="result-actions__btn"
            title="重练本轮错题（词组辨析/熟词僻义使用独立题库，暂不支持按错题重练）"
          >
            重练错题
          </Button>
        ) : null}
        <Button
          variant="primary"
          onClick={onDone}
          className="result-actions__btn"
          iconRight="chevronRight"
        >
          完成
        </Button>
      </footer>
    </div>
  );
}

export default ResultView;
