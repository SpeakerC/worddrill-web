import {
  useId,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon, type IconName } from './icons';

/* -------------------------------------------------------------------------- */
/* Tone helper                                                                */
/* -------------------------------------------------------------------------- */

export type Tone = 'brand' | 'violet' | 'cyan' | 'mint' | 'warm' | 'neutral' | 'wrong' | 'star' | 'correct';

export const toneClass = (tone: Tone) => `tone-${tone}`;

/* -------------------------------------------------------------------------- */
/* GlassCard                                                                  */
/* -------------------------------------------------------------------------- */

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  padded?: boolean;
  soft?: boolean;
  small?: boolean;
  children?: ReactNode;
}

export function GlassCard({
  interactive,
  padded,
  soft,
  small,
  className = '',
  children,
  onClick,
  ...rest
}: GlassCardProps) {
  const clickable = interactive || Boolean(onClick);
  return (
    <div
      {...rest}
      className={`glass-card${clickable ? ' glass-card--interactive' : ''}${padded ? ' glass-card--padded' : ''}${
        soft ? ' glass-card--soft' : ''
      }${small ? ' glass-card--sm' : ''} ${className}`}
      onClick={onClick}
      role={clickable && !rest.role ? 'button' : rest.role}
      tabIndex={clickable && rest.tabIndex === undefined ? 0 : rest.tabIndex}
      onKeyDown={(e) => {
        rest.onKeyDown?.(e);
        if (clickable && !rest.onKeyDown && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).click();
        }
      }}
    >
      {children}
    </div>
  );
}

export function HeroGradientCard({
  children,
  className = '',
  compact,
  style,
}: {
  children?: ReactNode;
  className?: string;
  compact?: boolean;
  style?: CSSProperties;
}) {
  return (
    <div className={`hero-card${compact ? ' hero-card--compact' : ''} ${className}`} style={style}>
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Badges, chips                                                              */
/* -------------------------------------------------------------------------- */

export type PillTone =
  | 'brand'
  | 'brand-solid'
  | 'neutral'
  | 'warm'
  | 'correct'
  | 'wrong'
  | 'mint'
  | 'violet'
  | 'cyan'
  | 'hero'
  | 'glass';

export function PillBadge({
  children,
  tone = 'neutral',
  icon,
  large,
  className = '',
  title,
}: {
  children: ReactNode;
  tone?: PillTone;
  icon?: IconName;
  large?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`pill-badge${large ? ' pill-badge--lg' : ''} ${className}`}
      data-tone={tone}
      title={title}
    >
      {icon ? <Icon name={icon} size={14} aria-hidden /> : null}
      {children}
    </span>
  );
}

export function PillChoiceChip({
  selected,
  label,
  onClick,
  icon,
  small,
  disabled,
  className = '',
  title,
}: {
  selected: boolean;
  label: ReactNode;
  onClick: () => void;
  icon?: IconName;
  small?: boolean;
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`chip${selected ? ' is-selected' : ''}${small ? ' chip--sm' : ''} ${className}`}
      onClick={onClick}
      aria-pressed={selected}
      disabled={disabled}
      title={title}
    >
      {icon ? <Icon name={icon} size={14} aria-hidden /> : null}
      {label}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger' | 'soft';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  children?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  icon,
  iconRight,
  loading,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      className={`btn btn--${variant}${size === 'sm' ? ' btn--sm' : size === 'lg' ? ' btn--lg' : ''}${
        block ? ' btn--block' : ''
      } ${className}`}
    >
      {loading ? <span className="btn__spinner" aria-hidden /> : icon ? <Icon name={icon} size={17} aria-hidden /> : null}
      {children}
      {iconRight ? <Icon name={iconRight} size={17} aria-hidden /> : null}
    </button>
  );
}

export function FrostedCircleButton({
  icon,
  label,
  onClick,
  active,
  tone = 'default',
  disabled,
  className = '',
  big,
  title,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  active?: boolean;
  tone?: 'default' | 'brand' | 'star' | 'wrong';
  disabled?: boolean;
  className?: string;
  big?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-btn${active ? ' is-active' : ''}${tone !== 'default' ? ` icon-btn--${tone}` : ''}${
        big ? ' icon-btn--lg' : ''
      } ${className}`}
      onClick={onClick}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
    >
      <Icon name={icon} size={20} aria-hidden />
    </button>
  );
}

export function IconTile({
  icon,
  tone = 'brand',
  size = 40,
  radius = 13,
  className = '',
}: {
  icon: IconName;
  tone?: Tone;
  size?: number;
  radius?: number;
  className?: string;
}) {
  return (
    <span
      className={`${toneClass(tone)} ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        display: 'grid',
        placeItems: 'center',
        background: 'var(--tone-bg)',
        color: 'var(--tone-fg)',
        flex: 'none',
      }}
      aria-hidden
    >
      <Icon name={icon} size={Math.round(size * 0.5)} aria-hidden />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Headers                                                                    */
/* -------------------------------------------------------------------------- */

export function SectionHeader({
  title,
  caption,
  action,
  className = '',
}: {
  title: ReactNode;
  caption?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`section-header ${className}`}>
      <h2 className="section-header__title">{title}</h2>
      {action ?? (caption ? <span className="section-header__caption">{caption}</span> : null)}
    </div>
  );
}

export function SubScreenTopBar({
  title,
  subtitle,
  onBack,
  trailing,
  backLabel = '返回',
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onBack: () => void;
  trailing?: ReactNode;
  backLabel?: string;
}) {
  return (
    <header className="top-bar">
      <FrostedCircleButton icon="arrowBack" label={backLabel} onClick={onBack} />
      <div className="top-bar__title-wrap">
        <h1 className="top-bar__title">{title}</h1>
        {subtitle ? <p className="top-bar__sub">{subtitle}</p> : null}
      </div>
      {trailing ? <div className="top-bar__trailing">{trailing}</div> : null}
    </header>
  );
}

export function TabHeader({
  title,
  subtitle,
  trailing,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <header className="tab-page-header">
      <div className="min-w-0">
        <h1 className="tab-page-header__title">{title}</h1>
        {subtitle ? <div className="tab-page-header__sub">{subtitle}</div> : null}
      </div>
      {trailing ? <div className="tab-page-header__actions">{trailing}</div> : null}
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/* Setting rows & switch                                                      */
/* -------------------------------------------------------------------------- */

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

export function SettingRow({
  icon,
  tone = 'brand',
  title,
  subtitle,
  trailingText,
  trailingBadge,
  trailingBadgeTone = 'brand',
  showChevron,
  onClick,
  href,
  external,
  ariaLabel,
  trailing,
  danger,
  className = '',
}: {
  icon: IconName;
  tone?: Tone;
  title: string;
  subtitle?: ReactNode;
  trailingText?: ReactNode;
  trailingBadge?: boolean;
  trailingBadgeTone?: PillTone;
  showChevron?: boolean;
  onClick?: () => void;
  /** 传 href 时渲染为链接行（用于旧版入口等站内/站外跳转）。 */
  href?: string;
  external?: boolean;
  ariaLabel?: string;
  trailing?: ReactNode;
  danger?: boolean;
  className?: string;
}) {
  const content = (
    <>
      <span className={`setting-row__icon ${toneClass(tone)}`}>
        <Icon name={icon} size={20} aria-hidden />
      </span>
      <span className="setting-row__body">
        <span className="setting-row__title" style={danger ? { color: 'var(--wrong)' } : undefined}>
          {title}
        </span>
        {subtitle ? <span className="setting-row__subtitle">{subtitle}</span> : null}
      </span>
      {trailingText !== undefined && trailingText !== null ? (
        <span className="setting-row__trailing">
          {trailingBadge ? (
            <PillBadge tone={trailingBadgeTone}>{trailingText}</PillBadge>
          ) : (
            <span className="setting-row__trailing-text">{trailingText}</span>
          )}
        </span>
      ) : null}
      {trailing ? <span className="setting-row__trailing">{trailing}</span> : null}
      {!trailing && showChevron && (onClick || href) ? (
        <Icon name="chevronRight" size={18} className="setting-row__chevron" aria-hidden />
      ) : null}
    </>
  );

  if (href) {
    return (
      <a
        className={`setting-row ${className}`}
        href={href}
        aria-label={ariaLabel}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
      >
        {content}
      </a>
    );
  }
  if (onClick && !trailing) {
    return (
      <button type="button" className={`setting-row ${className}`} onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className={`setting-row ${className}`}>{content}</div>;
}

export function SettingDivider() {
  return <div className="setting-divider" role="presentation" />;
}

/* -------------------------------------------------------------------------- */
/* Fields                                                                     */
/* -------------------------------------------------------------------------- */

export interface TextFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: ReactNode;
  error?: string | null;
  type?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode'];
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  className?: string;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  ariaLabel?: string;
  autoComplete?: string;
  spellCheck?: boolean;
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'search' | 'send';
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  type = 'text',
  inputMode,
  multiline,
  rows = 3,
  maxLength,
  disabled,
  autoFocus,
  id,
  className = '',
  onKeyDown,
  ariaLabel,
  autoComplete,
  spellCheck,
  enterKeyHint,
}: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const describedBy = hint || error ? `${fieldId}-desc` : undefined;
  const common = {
    id: fieldId,
    value,
    placeholder,
    disabled,
    autoFocus,
    maxLength,
    'aria-label': ariaLabel,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
    className: 'field__control',
    spellCheck,
    autoComplete,
  };
  return (
    <div className={`field ${className}`}>
      {label ? (
        <label htmlFor={fieldId} className="field__label">
          {label}
        </label>
      ) : null}
      {multiline ? (
        <textarea
          {...(common as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          rows={rows}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...(common as InputHTMLAttributes<HTMLInputElement>)}
          type={type}
          inputMode={inputMode}
          enterKeyHint={enterKeyHint}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown as (e: ReactKeyboardEvent<HTMLInputElement>) => void}
        />
      )}
      {hint || error ? (
        <div id={describedBy} className={error ? 'field__error' : 'field__hint'} role={error ? 'alert' : undefined}>
          {error ?? hint}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Feedback primitives                                                        */
/* -------------------------------------------------------------------------- */

export function ProgressBar({
  value,
  label,
  thick,
  className = '',
}: {
  value: number;
  label?: string;
  thick?: boolean;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      className={`progress-bar${thick ? ' progress-bar--thick' : ''} ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      <div className="progress-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 56,
  stroke = 5,
  label,
  ariaLabel,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: ReactNode;
  ariaLabel?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <div
      className="progress-ring"
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel ?? `进度 ${Math.round(clamped * 100)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="progress-ring__track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="progress-ring__value"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
        />
      </svg>
      {label ? <span className="progress-ring__label">{label}</span> : null}
    </div>
  );
}

export function Spinner({ small, ariaLabel = '加载中' }: { small?: boolean; ariaLabel?: string }) {
  return <span className={`spinner${small ? ' spinner--sm' : ''}`} role="status" aria-label={ariaLabel} />;
}

export function EmptyState({
  icon = 'book',
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={26} aria-hidden />
      </span>
      <h3 className="empty-state__title">{title}</h3>
      {description ? <p className="empty-state__desc">{description}</p> : null}
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}

export function Toast({
  message,
  icon = 'checkCircle',
  aboveSheet,
}: {
  message: string;
  icon?: IconName;
  aboveSheet?: boolean;
}) {
  return (
    <div className={`toast${aboveSheet ? ' toast--above-sheet' : ''}`} role="status" aria-live="polite">
      <Icon name={icon} size={16} className="toast__icon" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function BootSplash({
  phase,
  progress,
}: {
  phase?: string;
  progress?: number;
}) {
  return (
    <div className="boot-splash" role="status" aria-live="polite">
      <Icon name="logo" size={72} className="boot-splash__logo" aria-hidden />
      <div>
        <h1 className="boot-splash__title">WordDrill 单词练习</h1>
        <p className="boot-splash__sub" style={{ marginTop: 6 }}>
          离线优先 · 轻量克制 · 14 种题型互补
        </p>
      </div>
      {typeof progress === 'number' ? (
        <div className="boot-splash__track" aria-hidden>
          <div className="boot-splash__fill" style={{ width: `${Math.max(4, Math.min(100, progress))}%` }} />
        </div>
      ) : null}
      <div className="boot-splash__phase">{phase ?? '正在准备词库…'}</div>
    </div>
  );
}
