import { useEffect, useMemo, useState } from 'react';
import {
  FEATURED_MODES,
  PRACTICE_MODES,
  PRACTICE_MODE_META,
  type PracticeMode,
} from '../domain/models';
import { BottomSheet, SheetActionRow } from './BottomSheet';
import { Icon } from './icons';

export interface FeaturedModesSheetProps {
  open: boolean;
  current: readonly PracticeMode[];
  onClose: () => void;
  onSave: (modes: PracticeMode[]) => void;
}

/**
 * 首页「精选」模式自定义弹窗（对齐 Android rc5 `FeaturedModesSheet`）：
 * 至少保留 1 个、最多全部 12 个；支持上移/下移调整顺序、移除/添加与恢复默认。
 */
export function FeaturedModesSheet({ open, current, onClose, onSave }: FeaturedModesSheetProps) {
  const [selected, setSelected] = useState<PracticeMode[]>([...current]);

  useEffect(() => {
    if (open) setSelected(current.length > 0 ? [...current] : [...FEATURED_MODES]);
  }, [open, current]);

  const unselected = useMemo(() => PRACTICE_MODES.filter((m) => !selected.includes(m)), [selected]);

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = selected.slice();
    const tmp = next[index]!;
    next[index] = next[target]!;
    next[target] = tmp;
    setSelected(next);
  };

  const remove = (mode: PracticeMode) => {
    if (selected.length <= 1) return;
    setSelected(selected.filter((m) => m !== mode));
  };

  const add = (mode: PracticeMode) => {
    if (!selected.includes(mode)) setSelected([...selected, mode]);
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="自定义精选模式"
      subtitle="至少保留 1 个 · 可调整首页精选网格展示顺序"
      trailing={
        <button
          type="button"
          className="link-btn featured-editor__reset"
          onClick={() => setSelected([...FEATURED_MODES])}
        >
          恢复默认
        </button>
      }
      footer={
        <SheetActionRow
          dismissLabel="取消"
          onDismiss={onClose}
          confirmLabel={`保存 (${selected.length})`}
          confirmEnabled={selected.length > 0}
          onConfirm={() => {
            onSave(selected.slice());
            onClose();
          }}
        />
      }
    >
      <div className="featured-editor">
        <div className="featured-editor__label">已选精选（{selected.length}）</div>
        <div className="featured-editor__list">
          {selected.map((mode, index) => {
            const meta = PRACTICE_MODE_META[mode];
            return (
              <div key={mode} className="featured-editor__row is-selected">
                <span className="featured-editor__index" aria-hidden>
                  {index + 1}
                </span>
                <span className="featured-editor__body">
                  <span className="featured-editor__title">{meta.label}</span>
                  <span className="featured-editor__hint">{meta.shortHint}</span>
                </span>
                <span className="featured-editor__actions">
                  <button
                    type="button"
                    className="featured-editor__mini"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label={`上移 ${meta.label}`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="featured-editor__mini"
                    onClick={() => move(index, 1)}
                    disabled={index === selected.length - 1}
                    aria-label={`下移 ${meta.label}`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="featured-editor__mini is-danger"
                    onClick={() => remove(mode)}
                    disabled={selected.length <= 1}
                    aria-label={`移除 ${meta.label}`}
                  >
                    移除
                  </button>
                </span>
              </div>
            );
          })}
        </div>

        {unselected.length > 0 ? (
          <>
            <div className="featured-editor__label">点击添加到精选（{unselected.length}）</div>
            <div className="featured-editor__list">
              {unselected.map((mode) => {
                const meta = PRACTICE_MODE_META[mode];
                return (
                  <button
                    key={mode}
                    type="button"
                    className="featured-editor__row is-addable"
                    onClick={() => add(mode)}
                    aria-label={`添加 ${meta.label} 到精选`}
                  >
                    <span className="featured-editor__body">
                      <span className="featured-editor__title">{meta.label}</span>
                      <span className="featured-editor__hint">{meta.shortHint}</span>
                    </span>
                    <Icon name="chevronRight" size={16} aria-hidden />
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </BottomSheet>
  );
}

export default FeaturedModesSheet;
