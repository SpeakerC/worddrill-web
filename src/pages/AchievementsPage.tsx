import { useEffect, useMemo } from 'react';
import {
  EmptyState,
  GlassCard,
  HeroGradientCard,
  PillBadge,
  ProgressBar,
  ProgressRing,
  SectionHeader,
  SubScreenTopBar,
} from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import {
  Achievements,
  type AchievementMetric,
} from '../domain';
import { checkAchievements, setNotice, useAppState } from '../data/store';
import { achievementSnapshot, achievementState } from '../data/selectors';
import { formatDateStamp, safePercent } from './secondary/texts';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

/** 成就 key → 设计系统图标（与 Android `AchievementsScreen` 图标映射一致）。 */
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

const METRIC_UNIT: Record<AchievementMetric, string> = {
  PRACTICED_WORDS: '词',
  STREAK: '天',
  MASTERED_WORDS: '词',
  FAST_CORRECT: '题',
};

export default function AchievementsPage() {
  const state = useAppState();
  const goBack = useGoBack('/review');

  useEffect(() => {
    let alive = true;
    void checkAchievements()
      .then((newly) => {
        if (alive && newly.length > 0) setNotice(`新解锁 ${newly.length} 枚成就徽章`);
      })
      .catch(() => {
        /* 成就检查失败不阻塞展示；已有解锁记录仍会显示 */
      });
    return () => {
      alive = false;
    };
  }, []);

  const items = useMemo(() => achievementState(state), [state]);
  const snapshot = useMemo(() => achievementSnapshot(state), [state]);
  const unlockedCount = items.reduce((n, it) => n + (it.unlockedAt > 0 ? 1 : 0), 0);
  const total = items.length;
  const pct = safePercent(unlockedCount, total);

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar title="成就徽章" subtitle="答完题自动判定 · 解锁后不会重复计入" onBack={goBack} />

        <HeroGradientCard className="ach-hero">
          <div className="ach-hero__row">
            <div className="ach-hero__main">
              <p className="hero-card__eyebrow">已获得</p>
              <p className="ach-hero__value">
                <span className="tabular">{unlockedCount}</span>
                <span className="ach-hero__slash"> / </span>
                <span className="tabular">{total}</span>
              </p>
              <p className="hero-card__sub ach-hero__sub">答完题自动判定，解锁后不会重复计入</p>
            </div>
            <ProgressRing
              value={unlockedCount / Math.max(1, total)}
              size={76}
              stroke={6}
              label={<span className="tabular">{pct}%</span>}
              ariaLabel={`成就完成度 ${pct}%，已解锁 ${unlockedCount} / ${total}`}
            />
          </div>
          <div
            className="ach-hero__bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label={`成就进度：${unlockedCount} / ${total}`}
          >
            <div className="ach-hero__bar-fill" style={{ width: `${Math.max(2, pct)}%` }} />
          </div>
        </HeroGradientCard>

        <SectionHeader
          title="全部徽章"
          caption={`共 ${total} 枚 · 已解锁 ${unlockedCount}`}
          className="ach-section-head"
        />

        {items.length === 0 ? (
          <GlassCard padded>
            <EmptyState icon="grade" title="暂无成就数据" description="完成练习后会自动解锁徽章，先去练几题吧。" />
          </GlassCard>
        ) : (
          <ul className="ach-grid" aria-label={`成就徽章列表，共 ${total} 枚，已解锁 ${unlockedCount} 枚`}>
            {items.map(({ def, unlockedAt }) => {
              const unlocked = unlockedAt > 0;
              const progress = unlocked ? 1 : Achievements.progressOf(def, snapshot);
              const curVal = Achievements.valueOf(def.metric, snapshot);
              const unit = METRIC_UNIT[def.metric] ?? '';
              const icon = ACHIEVEMENT_ICONS[def.key] ?? 'grade';
              const remain = Math.max(0, def.target - curVal);
              return (
                <li key={def.key}>
                  <GlassCard className={`ach-card${unlocked ? ' is-unlocked' : ''}`}>
                    <div className="ach-card__head">
                      <span className={`ach-card__icon${unlocked ? ' is-unlocked' : ''}`} aria-hidden>
                        <Icon name={icon} size={26} aria-hidden />
                      </span>
                      <div className="ach-card__body">
                        <h3 className="ach-card__title">{def.title}</h3>
                        <p className="ach-card__detail">{def.detail}</p>
                      </div>
                    </div>
                    <ProgressBar
                      value={progress}
                      label={`${def.title}：${unlocked ? '已解锁' : `${curVal} / ${def.target}`}`}
                    />
                    <div className="ach-card__foot">
                      <PillBadge
                        tone={unlocked ? 'correct' : 'neutral'}
                        icon={unlocked ? 'checkCircle' : undefined}
                      >
                        {unlocked ? `解锁于 ${formatDateStamp(unlockedAt)}` : `${curVal} / ${def.target} ${unit}`}
                      </PillBadge>
                      <span className="ach-card__hint">
                        {unlocked ? '已解锁 · 已计入成就墙' : `还差 ${remain} ${unit}`}
                      </span>
                    </div>
                  </GlassCard>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}