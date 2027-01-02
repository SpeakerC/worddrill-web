import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppConfirmSheet,
  BottomSheet,
  SheetOptionCard,
  WordNoteDialog,
} from '../components/BottomSheet';
import {
  Button,
  EmptyState,
  PillBadge,
  PillChoiceChip,
  SubScreenTopBar,
} from '../components/ui';
import { Icon } from '../components/icons';
import {
  CSV_FORMATS,
  CSV_FORMAT_META,
  MISTAKE_SORTS,
  MISTAKE_SORT_META,
  exampleEn,
  exampleZh,
  meaningWithPos,
  wordPhonetic,
  type CsvFormat,
  type MistakeItem,
  type MistakeRow,
  type MistakeSort,
} from '../domain';
import {
  useAppState,
  clearMistakes,
  removeMistake,
  restoreMistake,
  setNote,
  setNotice,
} from '../data/store';
import { buildMistakesCsv, mistakes } from '../data/selectors';
import { downloadText } from '../data/backup';
import { speak } from '../data/tts';
import { launchPractice } from '../practice/launch';
import { ListCta, RowActionButton, WordRow } from './secondary/WordRow';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

type MistakeStatusFilter = 'ALL' | 'ACTIVE' | 'CONSOLIDATED';
const STATUS_FILTER_META: Record<MistakeStatusFilter, { label: string }> = {
  ALL: { label: '全部' },
  ACTIVE: { label: '待巩固' },
  CONSOLIDATED: { label: '已巩固' },
};

export default function MistakesPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/review');

  const [sort, setSort] = useState<MistakeSort>('RECENT');
  const [statusFilter, setStatusFilter] = useState<MistakeStatusFilter>('ALL');
  const [csvOpen, setCsvOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [detailItem, setDetailItem] = useState<MistakeItem | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [undoEntry, setUndoEntry] = useState<{ word: string; row: MistakeRow } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === state.settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, state.settings.selectedBookId]);
  const bookId = book?.id ?? 0;
  const keepForever = state.settings.keepMistakesPermanently;

  const items = useMemo(() => mistakes(state, bookId, sort), [state, bookId, sort]);

  const activeCount = useMemo(() => items.filter((it) => it.streak < 2).length, [items]);
  const consolidatedCount = items.length - activeCount;

  const visibleItems = useMemo(() => {
    if (statusFilter === 'ACTIVE') return items.filter((it) => it.streak < 2);
    if (statusFilter === 'CONSOLIDATED') return items.filter((it) => it.streak >= 2);
    return items;
  }, [items, statusFilter]);

  const handleRemove = useCallback(async (wordId: number, word: string) => {
    try {
      const prev = await removeMistake(wordId);
      if (prev) {
        if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
        setUndoEntry({ word, row: prev });
        undoTimerRef.current = window.setTimeout(() => {
          setUndoEntry(null);
          undoTimerRef.current = null;
        }, 5500);
      } else {
        setNotice(`已移出「${word}」`);
      }
    } catch (err) {
      setNotice(`移出失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

  const handleUndo = useCallback(async () => {
    if (!undoEntry) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const target = undoEntry;
    setUndoEntry(null);
    try {
      await restoreMistake(target.row);
      setNotice(`已恢复「${target.word}」`);
    } catch (err) {
      setNotice(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, [undoEntry]);

  const handleClear = useCallback(async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await clearMistakes(bookId);
      setNotice('已清空错题本');
      setClearOpen(false);
    } catch (err) {
      setNotice(`清空失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setClearing(false);
    }
  }, [bookId, clearing]);

  const handleExport = useCallback(
    (format: CsvFormat) => {
      setCsvOpen(false);
      try {
        const csv = buildMistakesCsv(state, bookId, format);
        const ok = downloadText('worddrill-mistakes.csv', csv, 'text/csv;charset=utf-8');
        if (ok) setNotice(`已导出 ${items.length} 个错题`);
        else setNotice('导出失败：当前环境不支持文件下载');
      } catch (err) {
        setNotice(`导出失败：${err instanceof Error ? err.message : '未知错误'}`);
      }
    },
    [bookId, items.length, state],
  );

  const handlePractice = useCallback(() => {
    if (visibleItems.length === 0) return;
    launchPractice(navigate, {
      type: 'specificWords',
      wordIds: visibleItems.map((item) => item.word.id),
      mode: 'EN_ZH',
    });
  }, [visibleItems, navigate]);

  const ctaLabel =
    statusFilter === 'ACTIVE'
      ? `练习待巩固 (${visibleItems.length})`
      : statusFilter === 'CONSOLIDATED'
        ? `重刷已巩固 (${visibleItems.length})`
        : `练习错题 (${visibleItems.length})`;

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar
          title={`错题本 (${items.length})`}
          subtitle={book ? `当前词库：${book.name}` : '按当前词库统计'}
          onBack={goBack}
          trailing={
            items.length > 0 ? (
              <>
                <button
                  type="button"
                  className="sub-action"
                  onClick={() => setCsvOpen(true)}
                  aria-label="导出错题 CSV"
                >
                  导出CSV
                </button>
                <button
                  type="button"
                  className="sub-action sub-action--danger"
                  onClick={() => setClearOpen(true)}
                  aria-label="清空错题本"
                >
                  清空
                </button>
              </>
            ) : null
          }
        />

        <div className="sec-toolbar">
          <div className="chip-row" role="group" aria-label="错题状态筛选">
            {(['ALL', 'ACTIVE', 'CONSOLIDATED'] as const).map((f) => {
              const count =
                f === 'ALL' ? items.length : f === 'ACTIVE' ? activeCount : consolidatedCount;
              return (
                <PillChoiceChip
                  key={f}
                  selected={statusFilter === f}
                  label={`${STATUS_FILTER_META[f].label} ${count}`}
                  onClick={() => setStatusFilter(f)}
                />
              );
            })}
          </div>
          <div className="chip-row" role="group" aria-label="错题排序方式">
            {MISTAKE_SORTS.map((option) => (
              <PillChoiceChip
                key={option}
                selected={sort === option}
                label={MISTAKE_SORT_META[option].label}
                onClick={() => setSort(option)}
              />
            ))}
          </div>
          {items.length > 0 ? (
            <span className="sec-toolbar__meta">
              {keepForever ? (
                <>
                  错题永久保留中 · <span className="tabular">{items.length}</span> 条
                </>
              ) : (
                <>
                  已连对 2 次自动移出 · <span className="tabular">{items.length}</span> 条
                </>
              )}
            </span>
          ) : null}
        </div>

        {undoEntry ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 14px',
              marginBottom: 12,
              borderRadius: 14,
              background: 'var(--glass-card)',
              border: '1px solid var(--brand)',
              fontSize: 13.5,
            }}
          >
            <span>已移出「{undoEntry.word}」</span>
            <button
              type="button"
              className="sub-action"
              style={{ color: 'var(--brand)', fontWeight: 700 }}
              onClick={() => void handleUndo()}
            >
              撤销
            </button>
          </div>
        ) : null}

        {visibleItems.length === 0 ? (
          <div className="sec-empty-wrap">
            <EmptyState
              icon="checkCircle"
              title={
                items.length === 0
                  ? '暂无错题'
                  : statusFilter === 'ACTIVE'
                    ? '所有错题均已巩固'
                    : '暂无已巩固错题'
              }
              description={
                items.length === 0
                  ? keepForever
                    ? '做错的单词会自动收进错题本；已开启「错题永远存在错题本」，除手动移出 / 清空外不会离开。'
                    : '做错的单词会自动收进错题本；连续答对 2 次，或点「移出」后就会从这里消失。'
                  : '切换筛选查看其他错题。'
              }
              action={
                items.length === 0 ? (
                  <Button variant="outline" icon="navPractice" onClick={() => navigate('/practice')}>
                    去练习
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => setStatusFilter('ALL')}>
                    查看全部
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            <ul className="sec-word-grid" aria-label={`错题列表，共 ${visibleItems.length} 条`}>
              {visibleItems.map((item) => (
                <li key={item.word.id}>
                  <WordRow
                    word={item.word}
                    onClick={() => setDetailItem(item)}
                    meta={
                      <>
                        错 <span className="tabular">{item.wrongCount}</span> 次 ·{' '}
                        {item.word.known
                          ? item.streak > 0
                            ? `已掌握（连对 ${item.streak} 次）`
                            : '已掌握'
                          : item.streak >= 2
                            ? `已练会（连对 ${item.streak} 次）`
                            : keepForever
                              ? `已连对 ${item.streak} 次`
                              : `已连对 ${item.streak}/2 次`}{' '}
                        · Lv.<span className="tabular">{item.level}</span>
                      </>
                    }
                    action={
                      <RowActionButton
                        label="移出"
                        onClick={() => void handleRemove(item.word.id, item.word.word)}
                        ariaLabel={`将 ${item.word.word} 移出错题本`}
                      />
                    }
                  />
                </li>
              ))}
            </ul>
            <ListCta label={ctaLabel} icon="navPractice" onClick={handlePractice} />
          </>
        )}
      </div>

      {/* 错题详情弹层（对齐 Android rc6 MistakesScreen detailItem） */}
      <BottomSheet
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        title={detailItem?.word.word ?? ''}
        subtitle={
          detailItem
            ? wordPhonetic(detailItem.word, state.settings.accent) || undefined
            : undefined
        }
      >
        {detailItem ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <PillBadge tone="wrong">错 {detailItem.wrongCount} 次</PillBadge>
              <PillBadge tone={detailItem.streak >= 2 ? 'mint' : 'brand'}>
                {detailItem.streak >= 2
                  ? `已巩固 · 连对 ${detailItem.streak} 次`
                  : `连对 ${detailItem.streak}${keepForever ? '' : '/2'} 次`}
              </PillBadge>
              <PillBadge tone="glass">Lv.{detailItem.level}</PillBadge>
              <button
                type="button"
                className="sub-action"
                onClick={() =>
                  speak(detailItem.word.word, {
                    accent: state.settings.accent,
                    rate: state.settings.speechRate,
                    force: true,
                    onError: (msg) => setNotice(msg),
                  })
                }
              >
                <Icon name="volumeUp" size={14} aria-hidden /> 朗读
              </button>
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              {meaningWithPos(detailItem.word)}
            </div>
            {exampleEn(detailItem.word) ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--glass-soft)',
                  fontSize: 13.5,
                  lineHeight: 1.55,
                }}
              >
                <div style={{ color: 'var(--text-primary)' }}>{exampleEn(detailItem.word)}</div>
                {exampleZh(detailItem.word) ? (
                  <div style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
                    {exampleZh(detailItem.word)}
                  </div>
                ) : null}
              </div>
            ) : null}
            {detailItem.word.note ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--brand-soft)',
                  fontSize: 13,
                  color: 'var(--text-primary)',
                }}
              >
                笔记：{detailItem.word.note}
              </div>
            ) : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
              <Button
                variant="outline"
                icon="note"
                onClick={() => setNoteOpen(true)}
              >
                {detailItem.word.note ? '编辑笔记' : '添加笔记'}
              </Button>
              <Button
                variant="outline"
                icon="deleteSweep"
                onClick={() => {
                  const target = detailItem;
                  setDetailItem(null);
                  void handleRemove(target.word.id, target.word.word);
                }}
              >
                移出错题本
              </Button>
              <Button
                icon="navPractice"
                onClick={() => {
                  const target = detailItem;
                  setDetailItem(null);
                  launchPractice(navigate, {
                    type: 'specificWords',
                    wordIds: [target.word.id],
                    mode: 'EN_ZH',
                  });
                }}
              >
                单练此词
              </Button>
            </div>
          </div>
        ) : null}
      </BottomSheet>

      <WordNoteDialog
        open={noteOpen && detailItem !== null}
        word={detailItem?.word ?? null}
        initialNote={detailItem?.word.note ?? ''}
        onClose={() => setNoteOpen(false)}
        onSave={async (note) => {
          if (!detailItem) return;
          const trimmed = note.trim();
          await setNote(detailItem.word.id, trimmed);
          setDetailItem({ ...detailItem, word: { ...detailItem.word, note: trimmed } });
          setNoteOpen(false);
          setNotice('已保存助记笔记');
        }}
      />

      <BottomSheet
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="导出 CSV 版式"
        subtitle="选择适合的表格字段格式；导出文件带 UTF-8 BOM，可直接用 Excel 打开"
      >
        {CSV_FORMATS.map((fmt) => (
          <SheetOptionCard
            key={fmt}
            title={CSV_FORMAT_META[fmt].label}
            subtitle={
              fmt === 'REVIEW'
                ? '适合打印或导入其他复习工具，含错次与连对提示'
                : fmt === 'PRACTICE_EN'
                  ? '只保留英文，适合听写 / 默写自测'
                  : '只保留中文释义，适合看中文回想英文'
            }
            selected={false}
            onClick={() => handleExport(fmt)}
          />
        ))}
      </BottomSheet>

      <AppConfirmSheet
        open={clearOpen}
        onClose={() => {
          if (!clearing) setClearOpen(false);
        }}
        title="清空错题本"
        message="删除当前词库的错题记录，单词与复习进度不受影响。清空后不可恢复，如需保留可先导出 CSV。"
        confirmLabel="确认清空"
        destructive
        loading={clearing}
        onConfirm={() => void handleClear()}
      />
    </div>
  );
}
