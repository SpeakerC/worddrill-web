import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { meaningWithPos, type Word } from '../domain/models';
import { Button, FrostedCircleButton, PillBadge } from './ui';
import { Icon } from './icons';
import { MarkdownView } from './MarkdownView';

/* -------------------------------------------------------------------------- */
/* BottomSheet                                                                */
/* -------------------------------------------------------------------------- */

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  maxWidth?: number;
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  trailing,
  children,
  footer,
  ariaLabel,
  maxWidth,
}: BottomSheetProps) {
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const titleId = useId();
  const closeLabel = '关闭';

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      setClosing(false);
      onClose();
    }, 170);
  }, [closing, onClose]);

  useEffect(() => {
    if (!open) {
      setClosing(false);
      if (closeTimer.current) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      return;
    }
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    const prevPadding = document.body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const autofocus = panel.querySelector<HTMLElement>('[data-autofocus]');
      if (autofocus) autofocus.focus();
      else panel.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (nodes.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPadding;
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!open) return null;

  const labelledBy = title ? titleId : undefined;

  return createPortal(
    <div
      className={`sheet-overlay${closing ? ' is-closing' : ''}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={!title ? ariaLabel : undefined}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        style={maxWidth ? { maxWidth } : undefined}
      >
        <div className="sheet-handle" aria-hidden />
        {title || subtitle || trailing ? (
          <div className="sheet-head">
            <div className="sheet-head__title-wrap">
              {title ? (
                <h2 id={titleId} className="sheet-head__title">
                  {title}
                </h2>
              ) : null}
              {subtitle ? <p className="sheet-head__subtitle">{subtitle}</p> : null}
            </div>
            <div className="sheet-head__trailing">
              {trailing}
              <button type="button" className="sheet-close" onClick={requestClose} aria-label={closeLabel}>
                <Icon name="close" size={17} aria-hidden />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="sheet-close"
            onClick={requestClose}
            aria-label={closeLabel}
            style={{ position: 'absolute', top: 14, right: 14, zIndex: 2 }}
          >
            <Icon name="close" size={17} aria-hidden />
          </button>
        )}
        <div className="sheet-body">{children}</div>
        {footer ? <div className="sheet-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Sheet building blocks                                                       */
/* -------------------------------------------------------------------------- */

export function SheetOptionCard({
  title,
  subtitle,
  selected,
  onClick,
  leading,
  destructive,
  className = '',
}: {
  title: string;
  subtitle?: string;
  selected: boolean;
  onClick: () => void;
  leading?: ReactNode;
  destructive?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`sheet-option${selected ? ' is-selected' : ''}${destructive ? ' is-destructive' : ''} ${className}`}
      onClick={onClick}
      aria-pressed={selected}
    >
      {leading ? <span className="sheet-option__leading">{leading}</span> : null}
      <span className="sheet-option__body">
        <span className="sheet-option__title">{title}</span>
        {subtitle ? <span className="sheet-option__subtitle">{subtitle}</span> : null}
      </span>
      {selected ? <Icon name="checkCircle" size={20} className="sheet-option__check" aria-hidden /> : null}
    </button>
  );
}

export function SheetActionRow({
  confirmLabel,
  onConfirm,
  dismissLabel = '取消',
  onDismiss,
  confirmEnabled = true,
  destructive = false,
  loading = false,
  confirmIcon,
}: {
  confirmLabel: string;
  onConfirm: () => void;
  dismissLabel?: string | null;
  onDismiss?: (() => void) | null;
  confirmEnabled?: boolean;
  destructive?: boolean;
  loading?: boolean;
  confirmIcon?: Parameters<typeof Button>[0]['icon'];
}) {
  return (
    <div className="sheet-actions">
      {dismissLabel && onDismiss ? (
        <Button variant="outline" onClick={onDismiss} type="button">
          {dismissLabel}
        </Button>
      ) : null}
      <Button
        variant={destructive ? 'danger' : 'primary'}
        onClick={onConfirm}
        disabled={!confirmEnabled}
        loading={loading}
        icon={confirmIcon}
        type="button"
      >
        {confirmLabel}
      </Button>
    </div>
  );
}

export function AppConfirmSheet({
  open,
  onClose,
  title,
  message,
  confirmLabel,
  onConfirm,
  dismissLabel = '取消',
  destructive = false,
  extra,
  loading,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  dismissLabel?: string;
  destructive?: boolean;
  extra?: ReactNode;
  loading?: boolean;
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <SheetActionRow
          dismissLabel={dismissLabel}
          onDismiss={onClose}
          confirmLabel={confirmLabel}
          onConfirm={onConfirm}
          destructive={destructive}
          loading={loading}
        />
      }
    >
      <div className="sheet-message">{message}</div>
      {extra}
    </BottomSheet>
  );
}

export function AppTextSheet({
  open,
  onClose,
  title,
  subtitle,
  body,
  closeLabel = '关闭',
  markdown = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  body: string;
  closeLabel?: string;
  /** 为 true 时按安全 Markdown 渲染（隐私政策 / 开源许可）；默认纯文本。 */
  markdown?: boolean;
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={<SheetActionRow dismissLabel={null} onDismiss={null} confirmLabel={closeLabel} onConfirm={onClose} />}
    >
      {markdown ? (
        <MarkdownView source={body} className="sheet-text-body" />
      ) : (
        <div className="sheet-text-body">{body}</div>
      )}
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* WordNoteDialog                                                             */
/* -------------------------------------------------------------------------- */

const NOTE_TEMPLATES = ['词根词缀：', '熟词僻义：', '易错点：', '谐音助记：'];

export function WordNoteDialog({
  open,
  word,
  initialNote,
  onClose,
  onSave,
}: {
  open: boolean;
  word: Word | null;
  initialNote: string;
  onClose: () => void;
  onSave: (note: string) => void;
}) {
  const [text, setText] = useState(initialNote);

  useEffect(() => {
    if (open) setText(initialNote);
  }, [open, initialNote, word?.id]);

  if (!word) return null;

  const appendTemplate = (tag: string) => {
    if (text.includes(tag)) return;
    setText((prev) => (prev.trim() ? `${prev}\n${tag}` : tag));
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`${word.word} · 助记笔记`}
      subtitle={meaningWithPos(word)}
      trailing={
        text.trim() ? (
          <button type="button" className="link-btn link-btn--danger" onClick={() => onSave('')}>
            清空
          </button>
        ) : null
      }
      footer={
        <SheetActionRow
          dismissLabel="取消"
          onDismiss={onClose}
          confirmLabel="保存笔记"
          confirmIcon="save"
          onConfirm={() => onSave(text)}
        />
      }
    >
      <div className="chip-scroll" aria-label="笔记模板">
        {NOTE_TEMPLATES.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip chip--sm"
            onClick={() => appendTemplate(tag)}
            aria-label={`插入模板 ${tag.replace('：', '')}`}
          >
            + {tag.replace('：', '')}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field__label">个人笔记 / 助记（最多 300 字）</span>
        <textarea
          className="field__control"
          data-autofocus
          value={text}
          maxLength={300}
          rows={5}
          placeholder="写下词根词缀、熟词僻义、谐音或易错提醒…"
          onChange={(e) => setText(e.target.value.slice(0, 300))}
        />
        <span className="field__hint">笔记保存在本机，可在词库详情与练习反馈中随时查看。</span>
      </label>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span className="field__hint">{text.length} / 300</span>
        <PillBadge tone="warm" icon="note">
          仅在本地保存
        </PillBadge>
      </div>
    </BottomSheet>
  );
}

/* Re-export for convenience */
export { FrostedCircleButton };
