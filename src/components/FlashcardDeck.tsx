/**
 * 闪卡手势卡片区（对齐 Android `FlashcardDeck.kt`）。
 *
 * - 点击 / 空格翻面（3D rotateY 翻转，正面 ←→ 背面）；
 * - 左右拖拽：阈值 105px，跟手位移 + 倾斜（±12°），右滑「记得」绿标、左滑「忘了」红标；
 *   松手超过阈值即飞出（±460px，190ms），否则回弹；
 * - 底部三键：忘了 (左滑) / 翻面 (正面) / 记得 (右滑)；
 * - 正面：词性 + 口音徽章、有助记标记、单词 36px、音标、朗读发音、太简单（首次）、手势提示；
 * - 背面：单词 + 音标 + 发音、中文释义、固定搭配、例句、助记笔记、形近易混对比折叠卡；
 * - 遵循 prefers-reduced-motion；不劫持按钮点击（按钮区域不触发翻面 / 拖拽）。
 */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ACCENT_META,
  exampleEn,
  exampleZh,
  hasExample,
  hasPhrase,
  meaningWithPos,
  phraseEn,
  phraseZh,
  wordPhonetic,
  type Accent,
  type QuizItem,
} from '../domain';
import { ConfusableComparisonCard, WordNoteBanner } from './ExtraCards';
import { Icon } from './icons';
import { PillBadge } from './ui';

export const SWIPE_THRESHOLD_PX = 105;
export const FLING_DISTANCE_PX = 460;
const TILT_DIVISOR = 28;
const MAX_TILT_DEG = 12;

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

type DragPhase = 'idle' | 'dragging' | 'settling' | 'flying';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

interface FlashcardCardProps {
  item: QuizItem;
  flipped: boolean;
  accent: Accent;
  onFlip: () => void;
  onSwipeResult: (remembered: boolean) => void;
  onSpeak: (text: string) => void;
  onMarkKnown: () => void;
  onEditNote: () => void;
  /** 从下一张撤销回到本张时，从左滑入（对齐 Android rc4 撤销回弹动效）。 */
  undoReturn?: boolean;
}

function FlashcardCard({
  item,
  flipped,
  accent,
  onFlip,
  onSwipeResult,
  onSpeak,
  onMarkKnown,
  onEditNote,
  undoReturn = false,
}: FlashcardCardProps) {
  const [dragX, setDragX] = useState(0);
  const [phase, setPhase] = useState<DragPhase>('idle');
  const [showConfusable, setShowConfusable] = useState(false);
  const dragRef = useRef<{ pointerId: number | null; startX: number; startY: number; active: boolean }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    active: false,
  });
  const dragXRef = useRef(0);
  const flyingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const onSwipeRef = useRef(onSwipeResult);
  onSwipeRef.current = onSwipeResult;

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!flyingRef.current) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        flyingRef.current = false;
        dragXRef.current = 0;
        setDragX(0);
        setPhase('idle');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const triggerSwipe = (remembered: boolean) => {
    if (flyingRef.current) return;
    flyingRef.current = true;
    clearTimer();
    const reduce = prefersReducedMotion();
    const target = remembered ? FLING_DISTANCE_PX : -FLING_DISTANCE_PX;
    dragXRef.current = target;
    setDragX(target);
    setPhase('flying');
    timerRef.current = window.setTimeout(
      () => {
        timerRef.current = null;
        onSwipeRef.current(remembered);
      },
      reduce ? 20 : 190,
    );
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (flyingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, a, [data-no-drag]')) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
    clearTimer();
    if (phase === 'settling') setPhase('idle');
    if (e.pointerType === 'mouse') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId || flyingRef.current) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dx) < 6) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        // 纵向滚动意图：放弃本次拖拽
        drag.pointerId = null;
        return;
      }
      drag.active = true;
      clearTimer();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      setPhase('dragging');
    }
    dragXRef.current = dx;
    setDragX(dx);
  };

  const finishPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;
    drag.pointerId = null;
    if (flyingRef.current) return;
    if (drag.active) {
      drag.active = false;
      const x = dragXRef.current;
      if (!cancelled && Math.abs(x) >= SWIPE_THRESHOLD_PX) {
        triggerSwipe(x > 0);
      } else {
        const reduce = prefersReducedMotion();
        dragXRef.current = 0;
        setDragX(0);
        setPhase('settling');
        timerRef.current = window.setTimeout(
          () => {
            timerRef.current = null;
            setPhase('idle');
          },
          reduce ? 20 : 250,
        );
      }
    } else if (!cancelled) {
      onFlip();
    }
  };

  const progress = clamp(dragX / SWIPE_THRESHOLD_PX, -1, 1);
  const rightAlpha = Math.max(0, progress);
  const leftAlpha = Math.max(0, -progress);
  const tilt = clamp(dragX / TILT_DIVISOR, -MAX_TILT_DEG, MAX_TILT_DEG);
  const dragStyle = {
    transform: `translate3d(${dragX}px, 0, 0) rotate(${tilt}deg)`,
  } as CSSProperties;

  const borderTone = rightAlpha > 0.12 ? 'correct' : leftAlpha > 0.12 ? 'wrong' : null;
  const borderStrength = borderTone ? clamp(0.35 + Math.max(rightAlpha, leftAlpha) * 0.65, 0, 1) : 0;
  const cardVars = {
    '--card-border': borderTone
      ? `color-mix(in srgb, var(--${borderTone}) ${Math.round(borderStrength * 100)}%, var(--glass-stroke))`
      : 'var(--glass-stroke)',
    '--card-border-width': borderTone ? '1.5px' : '1px',
  } as CSSProperties;

  const w = item.word;
  const ipa = wordPhonetic(w, accent);
  const accentLabel = ACCENT_META[accent].label;
  const hasNote = w.note.trim().length > 0;

  return (
    <div className="flashcard-card">
      <div
        className={`flashcard-stage${undoReturn ? ' is-undo-return' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        role="group"
        aria-label={`闪卡：${w.word}。点击卡片翻面，左右拖动或使用下方按钮作答`}
      >
        <div
          className={`flashcard-drag${phase === 'settling' ? ' is-settling' : ''}${
            phase === 'flying' ? ' is-flying' : ''
          }${flipped ? ' is-flipped' : ''}`}
          style={{ ...dragStyle, ...cardVars }}
          data-flashcard-card
        >
          <div className="flashcard-inner" style={{ transform: `rotateY(${flipped ? 180 : 0}deg)` }}>
            {/* ------------------------------ 正面 ------------------------------ */}
            <section
              className="flashcard-face flashcard-face--front"
              aria-hidden={flipped || undefined}
              inert={flipped}
            >
              <div className="flashcard-face__top">
                <div className="flashcard-face__badges">
                  {item.mode === 'PHRASE_FLASHCARD' ? (
                    <PillBadge tone="violet">
                      {item.collocation ? '固定搭配' : '词组辨析'}
                    </PillBadge>
                  ) : null}
                  {w.pos.trim() ? <PillBadge tone="neutral">{w.pos}</PillBadge> : null}
                  <PillBadge tone="brand">{accentLabel}</PillBadge>
                </div>
                {item.phraseStarred ? (
                  <PillBadge tone="warm" icon="starFilled">
                    已收藏
                  </PillBadge>
                ) : hasNote ? (
                  <PillBadge tone="warm" icon="note">
                    有助记
                  </PillBadge>
                ) : null}
              </div>

              <div className="flashcard-front__center">
                {item.mode === 'PHRASE_FLASHCARD' ? (
                  <span className="flashcard-phrase-tag">
                    {item.collocation ? `搭配分类 · ${item.collocation.category}` : '高频词组快刷'}
                  </span>
                ) : null}
                <div
                  className="flashcard-word"
                  lang="en"
                  style={item.mode === 'PHRASE_FLASHCARD' ? { fontSize: 'clamp(22px, 5vw, 30px)' } : undefined}
                >
                  {w.word}
                </div>
                {ipa ? <div className="flashcard-ipa">/{ipa}/</div> : null}
                <div className="flashcard-front__actions">
                  <button
                    type="button"
                    className="session-chip-btn session-chip-btn--brand"
                    onClick={() => onSpeak(w.word)}
                    aria-label={`朗读 ${w.word}`}
                  >
                    <Icon name="volumeUp" size={16} aria-hidden />
                    朗读发音
                  </button>
                  {item.firstTime ? (
                    <button
                      type="button"
                      className="session-chip-btn"
                      onClick={onMarkKnown}
                      title="标记为已掌握（计入「已学过」，不进入「已屏蔽单词」；本轮可撤销）"
                    >
                      太简单，不再练
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flashcard-front__hint">
                <span>轻点卡片翻面查看释义 · 左滑忘 / 右滑过</span>
                <span className="flashcard-kbd-hint" aria-hidden>
                  <kbd>Space</kbd> 翻面 <kbd>←</kbd> 忘了 <kbd>→</kbd> 记得
                </span>
              </div>
            </section>

            {/* ------------------------------ 背面 ------------------------------ */}
            <section
              className="flashcard-face flashcard-face--back"
              aria-hidden={!flipped || undefined}
              inert={!flipped}
            >
              <div className="flashcard-back__scroll">
              <div className="flashcard-back__head">
                <div className="flashcard-back__title">
                  <div className="flashcard-back__word" lang="en">
                    {w.word}
                  </div>
                  {ipa ? <div className="flashcard-ipa">/{ipa}/</div> : null}
                </div>
                <button
                  type="button"
                  className="session-chip-btn session-chip-btn--brand session-chip-btn--sm"
                  onClick={() => onSpeak(w.word)}
                  aria-label={`朗读 ${w.word}`}
                >
                  <Icon name="volumeUp" size={15} aria-hidden />
                  发音
                </button>
              </div>

              <div className="flashcard-divider" role="presentation" />

              <div className="flashcard-back__meaning">
                <div className="flashcard-label">中文释义</div>
                <div className="flashcard-meaning">{meaningWithPos(w)}</div>
              </div>

              {item.collocation?.tip ? (
                <PillBadge tone="brand" className="flashcard-phrase">
                  用法提示：{item.collocation.tip}
                </PillBadge>
              ) : hasPhrase(w) ? (
                <PillBadge tone="brand" className="flashcard-phrase">
                  固定搭配：{phraseEn(w)} {phraseZh(w)}
                </PillBadge>
              ) : null}

              {hasExample(w) ? (
                <div className="example-block">
                  <span className="example-block__bar" aria-hidden />
                  <div className="example-block__body">
                    <div className="example-block__en" lang="en">
                      {exampleEn(w)}
                    </div>
                    {exampleZh(w) ? <div className="example-block__zh">{exampleZh(w)}</div> : null}
                  </div>
                </div>
              ) : null}

              <WordNoteBanner note={w.note} onEdit={onEditNote} />

              {item.confusablePartner ? (
                <div className="flashcard-confusable">
                  <button
                    type="button"
                    className="flashcard-confusable__toggle"
                    onClick={() => setShowConfusable((v) => !v)}
                    aria-expanded={showConfusable}
                    aria-controls={`fc-confusable-${w.id}`}
                  >
                    <span className="flashcard-confusable__label">
                      <Icon name="compare" size={15} aria-hidden />
                      <span className="flashcard-confusable__text">
                        形近易混：{item.confusablePartner.word}（{item.confusablePartner.meaning}）
                      </span>
                    </span>
                    <span className="flashcard-confusable__action">
                      {showConfusable ? '收起' : '对比'}
                    </span>
                  </button>
                  {showConfusable ? (
                    <div id={`fc-confusable-${w.id}`}>
                      <ConfusableComparisonCard
                        target={w}
                        distractor={item.confusablePartner}
                        accent={accent}
                        onSpeak={onSpeak}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flashcard-back__hint">
                轻点空白处返回正面 · 点读 / 笔记 / 对比按钮不会翻面
              </div>
              </div>
            </section>
          </div>

          {/* 拖拽提示徽章 */}
          {rightAlpha > 0.08 ? (
            <span
              className="swipe-badge swipe-badge--keep"
              style={{ opacity: rightAlpha }}
              aria-hidden
            >
              <Icon name="checkCircle" size={15} aria-hidden />
              记得 · 下一张
            </span>
          ) : null}
          {leftAlpha > 0.08 ? (
            <span
              className="swipe-badge swipe-badge--forget"
              style={{ opacity: leftAlpha }}
              aria-hidden
            >
              <Icon name="close" size={15} aria-hidden />
              忘了 · 加入复习
            </span>
          ) : null}
        </div>
      </div>

      <div className="flashcard-controls">
        <button
          type="button"
          className="fc-btn fc-btn--forget"
          onClick={() => triggerSwipe(false)}
          disabled={phase === 'flying'}
          aria-label="忘了（左滑或按左方向键）"
        >
          忘了 (左滑)
        </button>
        <button
          type="button"
          className="fc-btn fc-btn--flip"
          onClick={onFlip}
          disabled={phase === 'flying'}
          aria-label={flipped ? '返回正面（按空格）' : '翻面查看释义（按空格）'}
          aria-pressed={flipped}
        >
          {flipped ? '正面' : '翻面'}
        </button>
        <button
          type="button"
          className="fc-btn fc-btn--keep"
          onClick={() => triggerSwipe(true)}
          disabled={phase === 'flying'}
          aria-label="记得（右滑或按右方向键）"
        >
          记得 (右滑)
        </button>
      </div>
    </div>
  );
}

export interface FlashcardDeckProps {
  item: QuizItem;
  currentIndex: number;
  flipped: boolean;
  accent: Accent;
  onFlip: () => void;
  onSwipeResult: (remembered: boolean) => void;
  onSpeak: (text: string) => void;
  onMarkKnown: () => void;
  onEditNote: () => void;
}

export function FlashcardDeck(props: FlashcardDeckProps) {
  const { item, currentIndex } = props;
  const prevIndexRef = useRef(currentIndex);
  const undoReturn = currentIndex < prevIndexRef.current;
  useEffect(() => {
    prevIndexRef.current = currentIndex;
  }, [currentIndex]);
  return (
    <div className="flashcard-deck">
      <FlashcardCard key={`${item.word.id}:${currentIndex}`} {...props} undoReturn={undoReturn} />
    </div>
  );
}

export default FlashcardDeck;
