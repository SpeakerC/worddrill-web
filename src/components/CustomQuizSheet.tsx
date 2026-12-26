import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LIMIT_PRESETS,
  PRACTICE_ORDERS,
  PRACTICE_MODES,
  PRACTICE_MODE_META,
  PRACTICE_ORDER_META,
  QUIZ_SOURCE_SCOPES,
  QUIZ_SOURCE_SCOPE_META,
  modeNeedsTts,
  type PracticeMode,
  type PracticeOrder,
  type QuizSourceScope,
} from '../domain/models';
import { useAppState } from '../data/store';
import { filterQuizWordIds } from '../data/selectors';
import { launchPractice } from '../practice/launch';
import { BottomSheet, SheetActionRow } from './BottomSheet';
import { PillBadge, PillChoiceChip, Switch } from './ui';

const POS_OPTIONS: { key: string; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'n', label: '名词' },
  { key: 'v', label: '动词' },
  { key: 'adj', label: '形容词' },
  { key: 'adv', label: '副词' },
  { key: 'prep', label: '介词' },
];

/**
 * 快速筛选组卷底部卡片（对应 Android `CustomQuizSheet.kt`）：
 * 按词源范围、词性、题型、题量组合筛选，实时显示命中词数并一键开练。
 */
export default function CustomQuizSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const state = useAppState();
  const navigate = useNavigate();
  const { settings } = state;

  const selectedBook = useMemo(
    () => state.books.find((b) => b.id === settings.selectedBookId) ?? state.books[0] ?? null,
    [state.books, settings.selectedBookId],
  );
  const bookId = selectedBook?.id ?? 0;
  const isBuiltin = selectedBook?.builtin ?? true;

  const [source, setSource] = useState<QuizSourceScope>('UNLEARNED');
  const [posFilter, setPosFilter] = useState('');
  const [excludeKnown, setExcludeKnown] = useState(true);
  const [order, setOrder] = useState<PracticeOrder>(settings.practiceOrder ?? 'SHUFFLE');
  const [limit, setLimit] = useState(20);
  const [mode, setMode] = useState<PracticeMode>(state.selectedMode);

  // 打开时对齐当前选中的模式；若当前模式不可用则回退英译汉
  useEffect(() => {
    if (!open) return;
    const usable = (m: PracticeMode) =>
      (!modeNeedsTts(m) || settings.ttsEnabled) && (isBuiltin || (m !== 'EX_SPELL' && m !== 'FORM'));
    setMode((prev) => (usable(prev) ? prev : usable(state.selectedMode) ? state.selectedMode : 'EN_ZH'));
    setOrder(settings.practiceOrder ?? 'SHUFFLE');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.ttsEnabled, settings.practiceOrder, isBuiltin, state.selectedMode]);

  const availableModes = useMemo(
    () =>
      PRACTICE_MODES.filter(
        (m) =>
          m !== 'PHRASE_DISTINCTION' &&
          m !== 'RARE_MEANING' &&
          (!modeNeedsTts(m) || settings.ttsEnabled) &&
          (isBuiltin || (m !== 'EX_SPELL' && m !== 'FORM')),
      ),
    [settings.ttsEnabled, isBuiltin],
  );

  const matchedIds = useMemo(() => {
    if (!open || bookId <= 0) return [];
    return filterQuizWordIds(state, {
      bookId,
      source,
      excludeKnown,
      posFilter,
      order,
      limit,
    });
  }, [open, state, bookId, source, excludeKnown, posFilter, order, limit]);

  const targetIds = useMemo(() => matchedIds.slice(0, limit), [matchedIds, limit]);

  const start = () => {
    if (targetIds.length === 0) return;
    onClose();
    launchPractice(navigate, {
      type: 'specificWords',
      wordIds: targetIds,
      mode,
      preserveOrder: order !== 'SHUFFLE',
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="快速筛选组卷"
      subtitle={`词库：${selectedBook?.name ?? '核心词库'} · 多条件组合精准开练`}
      trailing={
        <PillBadge tone={matchedIds.length > 0 ? 'brand' : 'neutral'}>
          命中 {matchedIds.length} 词
        </PillBadge>
      }
      footer={
        <SheetActionRow
          dismissLabel="取消"
          onDismiss={onClose}
          confirmLabel={
            targetIds.length > 0 ? `立即开练（${targetIds.length} 词）` : '暂无匹配单词'
          }
          confirmEnabled={targetIds.length > 0}
          confirmIcon="navPractice"
          onConfirm={start}
        />
      }
    >
      <div className="quiz-sheet">
        <div className="quiz-sheet__group">
          <div className="sheet-section-label">词源范围</div>
          <div className="chip-row" role="group" aria-label="词源范围">
            {QUIZ_SOURCE_SCOPES.map((scope) => (
              <PillChoiceChip
                key={scope}
                small
                selected={source === scope}
                label={QUIZ_SOURCE_SCOPE_META[scope].label}
                onClick={() => setSource(scope)}
              />
            ))}
          </div>
        </div>

        <div className="quiz-sheet__group">
          <div className="sheet-section-label">词性限定</div>
          <div className="chip-scroll" role="group" aria-label="词性限定">
            {POS_OPTIONS.map((opt) => (
              <PillChoiceChip
                key={opt.key || 'all'}
                small
                selected={posFilter === opt.key}
                label={opt.label}
                onClick={() => setPosFilter(opt.key)}
              />
            ))}
          </div>
        </div>

        <div className="quiz-sheet__group">
          <div className="sheet-section-label">组卷题型</div>
          <div className="chip-scroll" role="group" aria-label="组卷题型">
            {availableModes.map((m) => (
              <PillChoiceChip
                key={m}
                small
                selected={mode === m}
                label={PRACTICE_MODE_META[m].label}
                onClick={() => setMode(m)}
              />
            ))}
          </div>
        </div>

        <div className="quiz-sheet__group">
          <div className="sheet-section-label">抽取题量</div>
          <div className="chip-scroll" role="group" aria-label="抽取题量">
            {LIMIT_PRESETS.map((cnt) => (
              <PillChoiceChip
                key={cnt}
                small
                selected={limit === cnt}
                label={`${cnt} 词`}
                onClick={() => setLimit(cnt)}
              />
            ))}
          </div>
        </div>

        <div className="quiz-sheet__switches">
          <div className="sheet-inline-field">
            <div>
              <div className="sheet-inline-field__title">排除已掌握单词</div>
              <div className="sheet-inline-field__sub">专注未掌握或待巩固词汇</div>
            </div>
            <Switch
              checked={excludeKnown}
              onChange={setExcludeKnown}
              label="排除已掌握单词"
            />
          </div>
          <div className="sheet-inline-field quiz-sheet__order">
            <div>
              <div className="sheet-inline-field__title">出题顺序</div>
              <div className="sheet-inline-field__sub">随机 / 词库序 / 字母 A→Z；非随机时保持给定顺序开练</div>
            </div>
            <div className="chip-row" role="group" aria-label="出题顺序">
              {PRACTICE_ORDERS.map((item) => (
                <PillChoiceChip
                  key={item}
                  small
                  selected={order === item}
                  label={PRACTICE_ORDER_META[item].label}
                  onClick={() => setOrder(item)}
                />
              ))}
            </div>
          </div>
        </div>

        <p className="quiz-sheet__hint">
          {matchedIds.length === 0
            ? '当前条件下没有匹配的单词，试试放宽词源范围、词性或关闭「排除已掌握」。'
            : matchedIds.length > limit
              ? `共命中 ${matchedIds.length} 词，本次将抽取其中 ${limit} 词按「${PRACTICE_MODE_META[mode].label}」练习。`
              : `共命中 ${matchedIds.length} 词，将按「${PRACTICE_MODE_META[mode].label}」练习。`}
        </p>
      </div>
    </BottomSheet>
  );
}
