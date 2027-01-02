import type { ReactNode } from 'react';
import { GlassCard, PillBadge } from '../../components/ui';
import { Icon, type IconName } from '../../components/icons';
import { meaningWithPos, type Word } from '../../domain';

/** 次级词表通用词卡：单词 + 词性释义 + 元信息 + 右侧操作。 */
export function WordRow({
  word,
  meta,
  action,
  onClick,
  showStar = true,
  showKnownBadge = true,
}: {
  word: Word;
  meta?: ReactNode;
  action?: ReactNode;
  onClick?: () => void;
  showStar?: boolean;
  showKnownBadge?: boolean;
}) {
  return (
    <GlassCard className={`sec-word-card${word.blocked ? ' is-blocked' : ''}`}>
      <div
        className="sec-word-card__main"
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        style={onClick ? { cursor: 'pointer' } : undefined}
        onClick={onClick}
        onKeyDown={
          onClick
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
      >
        <div className="sec-word-card__title-row">
          <span className="sec-word-card__word">{word.word}</span>
          {showStar && word.starred ? (
            <>
              <span className="sr-only">已加星标</span>
              <Icon name="starFilled" size={13} className="sec-word-card__star" aria-hidden />
            </>
          ) : null}
          {showKnownBadge && word.known ? <PillBadge tone="mint">已掌握</PillBadge> : null}
          {word.blocked ? <PillBadge tone="neutral">已屏蔽</PillBadge> : null}
        </div>
        <p className="sec-word-card__meaning">{meaningWithPos(word)}</p>
        {meta ? <p className="sec-word-card__meta">{meta}</p> : null}
      </div>
      {action ? <div className="sec-word-card__actions">{action}</div> : null}
    </GlassCard>
  );
}

/** 词卡右侧的小操作按钮（移出 / 屏蔽 / 恢复 / 取消星标）。 */
export function RowActionButton({
  label,
  onClick,
  tone = 'default',
  icon,
  ariaLabel,
  disabled,
}: {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'brand' | 'danger' | 'mint';
  icon?: IconName;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`sec-mini-btn sec-mini-btn--${tone}`}
      onClick={onClick}
      aria-label={ariaLabel ?? label}
      disabled={disabled}
    >
      {icon ? <Icon name={icon} size={14} aria-hidden /> : null}
      {label}
    </button>
  );
}

/** 列表底部悬浮玻璃主按钮（移动端悬浮于 Dock 上方，桌面端贴底）。 */
export function ListCta({
  label,
  icon = 'navPractice',
  onClick,
  disabled,
}: {
  label: string;
  icon?: IconName;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="list-cta">
      <button type="button" className="btn btn--primary btn--lg btn--block list-cta__btn" onClick={onClick} disabled={disabled}>
        <Icon name={icon} size={18} aria-hidden />
        {label}
      </button>
    </div>
  );
}
