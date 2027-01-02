/**
 * WordDrill Next 品牌标识与「我的」头部 ChatGPT 风格模式切换下拉（对齐 Android `ModeSwitcher.kt` v2.1.1+）。
 */

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { AppMode } from '../domain';
import { Icon } from './icons';
import '../pages/next/next.css';

export function NextBrandIcon({ size = 15 }: { size?: number }) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ width: size, height: size, minWidth: size, minHeight: size, flexShrink: 0, display: 'block' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#818CF8" />
        </linearGradient>
      </defs>
      <path
        d="M8.2 3.8L13.5 12L8.2 20.2L2.9 12Z"
        stroke={`url(#${gradId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8.2" cy="12" r="2" fill="#38BDF8" />
      <path
        d="M15.2 5.8L21.1 12L15.2 18.2"
        stroke={`url(#${gradId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NextBrandPill({ text = 'NEXT' }: { text?: string }) {
  return (
    <span className="next-pill">
      <NextBrandIcon size={13} />
      <span>{text}</span>
    </span>
  );
}

export interface AppModeDropdownProps {
  currentMode: AppMode;
  englishUi?: boolean;
  onSelectMode: (mode: AppMode) => void;
}

function StandardModeSchematic() {
  return (
    <div className="mode-schematic mode-schematic--standard" aria-hidden="true">
      <div className="mode-schematic__bar mode-schematic__bar--accent" />
      <div className="mode-schematic__bar mode-schematic__bar--muted" />
      <div className="mode-schematic__grid">
        <span className="mode-schematic__cell is-hi"><i /></span>
        <span className="mode-schematic__cell"><i /></span>
        <span className="mode-schematic__cell"><i /></span>
        <span className="mode-schematic__cell"><i /></span>
      </div>
    </div>
  );
}

function NextModeSchematic() {
  return (
    <div className="mode-schematic mode-schematic--next" aria-hidden="true">
      <div className="mode-schematic__next-head">
        <NextBrandIcon size={12} />
        <span className="mode-schematic__next-word" />
      </div>
      <div className="mode-schematic__next-line">
        <span className="mode-schematic__seg-dim" />
        <span className="mode-schematic__seg-cyan" />
      </div>
      <div className="mode-schematic__next-line">
        <span className="mode-schematic__seg-dim" style={{ width: '78%' }} />
      </div>
      <div className="mode-schematic__bars">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span
            key={i}
            className={`mode-schematic__lvl${i < 3 ? ' is-cyan' : i < 5 ? ' is-indigo' : ''}`}
          />
        ))}
      </div>
    </div>
  );
}

export function AppModeDropdownTrigger({
  currentMode,
  englishUi = false,
  onSelectMode,
}: AppModeDropdownProps) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>(undefined);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isNext = currentMode === 'NEXT';
  const t = (zh: string, en: string) => (englishUi ? en : zh);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 8;
      const margin = 12;
      const isCompact = vw < 640;
      const menuW = Math.min(360, vw - 32);
      const rawRight = Math.max(margin, Math.round(vw - rect.right));
      const clampedRight = Math.min(rawRight, Math.max(margin, Math.round(vw - menuW - margin)));
      const horizStyle: CSSProperties = isCompact
        ? { left: 16, right: 16, width: 'auto' }
        : { left: 'auto', right: clampedRight, width: menuW };
      const spaceBelow = vh - rect.bottom - gap - margin;
      const spaceAbove = rect.top - gap - margin;
      if (spaceBelow >= 260 || spaceBelow >= spaceAbove) {
        const top = Math.max(margin, Math.round(rect.bottom + gap));
        setMenuStyle({
          ...horizStyle,
          top,
          bottom: 'auto',
          maxHeight: Math.max(180, Math.round(vh - top - margin)),
        });
      } else {
        const bottom = Math.max(margin, Math.round(vh - rect.top + gap));
        setMenuStyle({
          ...horizStyle,
          top: 'auto',
          bottom,
          maxHeight: Math.max(180, Math.round(vh - bottom - margin)),
        });
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const choose = (mode: AppMode) => {
    setOpen(false);
    if (mode !== currentMode) onSelectMode(mode);
  };

  return (
    <div className="mode-switcher">
      <button
        ref={triggerRef}
        type="button"
        className={`mode-switcher__trigger${isNext ? ' is-next' : ''}${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('切换学习模式', 'Switch learning mode')}
        onClick={() => setOpen((v) => !v)}
      >
        {isNext ? <NextBrandIcon size={14} /> : <span className="mode-switcher__dot" aria-hidden />}
        <span>{isNext ? t('Next 模式', 'Next Mode') : t('标准模式', 'Standard')}</span>
        <span className={`mode-switcher__arrow${open ? ' is-open' : ''}`} aria-hidden>
          <Icon name="chevronRight" size={14} style={{ transform: 'rotate(90deg)' }} />
        </span>
      </button>

      {open ? (
        <>
          <div className="mode-switcher__backdrop" onClick={() => setOpen(false)} />
          <div
            className="mode-switcher__menu"
            style={menuStyle}
            role="listbox"
            aria-label={t('选择学习模式', 'Choose learning mode')}
          >
            <p className="mode-switcher__intro">
              {t(
                '标准模式与 Next 模式数据完全隔离、随时可切回，云同步会同时保留两端进度。',
                'Standard and Next keep isolated progress data. Switch anytime; Cloud Sync preserves both.',
              )}
            </p>

            <button
              type="button"
              role="option"
              aria-selected={currentMode === 'STANDARD'}
              className={`mode-switcher__option${currentMode === 'STANDARD' ? ' is-selected' : ''}`}
              onClick={() => choose('STANDARD')}
            >
              <div className="mode-switcher__opt-row">
                <StandardModeSchematic />
                <div className="mode-switcher__opt-copy">
                  <div className="mode-switcher__opt-head">
                    <span className="mode-switcher__opt-title">
                      <span className="mode-switcher__dot" aria-hidden />
                      {t('标准模式', 'Standard Mode')}
                    </span>
                    {currentMode === 'STANDARD' ? (
                      <Icon name="checkCircle" size={16} aria-hidden />
                    ) : null}
                  </div>
                  <p className="mode-switcher__opt-desc">
                    {t(
                      '经典中英双解词库与 14 种题型，涵盖易混词、熟词僻义、固定搭配、词组快刷与自定义词库导入。',
                      'Classic EN-ZH books with 14 drill modes, confusables, collocations, phrase flashcards, and custom imports.',
                    )}
                  </p>
                  <div className="mode-switcher__opt-tags">
                    <span className="mode-switcher__tag">{t('14 种题型', '14 drills')}</span>
                    <span className="mode-switcher__tag">{t('自建词库', 'Custom books')}</span>
                  </div>
                </div>
              </div>
            </button>

            <button
              type="button"
              role="option"
              aria-selected={currentMode === 'NEXT'}
              className={`mode-switcher__option is-next${currentMode === 'NEXT' ? ' is-selected' : ''}`}
              onClick={() => choose('NEXT')}
            >
              <div className="mode-switcher__opt-row">
                <NextModeSchematic />
                <div className="mode-switcher__opt-copy">
                  <div className="mode-switcher__opt-head">
                    <span className="mode-switcher__opt-title">
                      <NextBrandIcon size={16} />
                      {t('Next 模式', 'Next Mode')}
                    </span>
                    {currentMode === 'NEXT' ? (
                      <Icon name="checkCircle" size={16} aria-hidden />
                    ) : null}
                  </div>
                  <p className="mode-switcher__opt-desc">
                    {t(
                      '沉浸式英英释义学习空间，双词库 5694 独立词条、义项 0–7 级掌握度、跨词库点词查询、听力/填空/短语专项与全英文界面。',
                      'Immersive English-to-English workspace with 0–7 sense mastery, cross-book word lookup, listening/cloze/phrase drills, and full EN UI.',
                    )}
                  </p>
                  <div className="mode-switcher__opt-tags">
                    <span className="mode-switcher__tag">{t('英英释义', 'EN-EN')}</span>
                    <span className="mode-switcher__tag">{t('0–7 级义项', 'L0–L7 senses')}</span>
                    <span className="mode-switcher__tag">{t('CEFR 筛选', 'CEFR filter')}</span>
                  </div>
                </div>
              </div>
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
