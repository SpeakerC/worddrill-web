import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppConfirmSheet,
  BottomSheet,
  SheetOptionCard,
} from '../components/BottomSheet';
import {
  Button,
  EmptyState,
  PillChoiceChip,
  SubScreenTopBar,
} from '../components/ui';
import {
  CSV_FORMATS,
  CSV_FORMAT_META,
  MISTAKE_SORTS,
  MISTAKE_SORT_META,
  type CsvFormat,
  type MistakeSort,
} from '../domain';
import { useAppState, clearMistakes, removeMistake, setNotice } from '../data/store';
import { buildMistakesCsv, mistakes } from '../data/selectors';
import { downloadText } from '../data/backup';
import { launchPractice } from '../practice/launch';
import { ListCta, RowActionButton, WordRow } from './secondary/WordRow';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

export default function MistakesPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/review');

  const [sort, setSort] = useState<MistakeSort>('RECENT');
  const [csvOpen, setCsvOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === state.settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, state.settings.selectedBookId]);
  const bookId = book?.id ?? 0;
  const keepForever = state.settings.keepMistakesPermanently;

  const items = useMemo(() => mistakes(state, bookId, sort), [state, bookId, sort]);

  const handleRemove = useCallback(async (wordId: number, word: string) => {
    try {
      await removeMistake(wordId);
      setNotice(`已移出「${word}」`);
    } catch (err) {
      setNotice(`移出失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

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
    if (items.length === 0) return;
    launchPractice(navigate, {
      type: 'specificWords',
      wordIds: items.map((item) => item.word.id),
      mode: 'EN_ZH',
    });
  }, [items, navigate]);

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

        {items.length === 0 ? (
          <div className="sec-empty-wrap">
            <EmptyState
              icon="checkCircle"
              title="暂无错题"
              description={
                keepForever
                  ? '做错的单词会自动收进错题本；已开启「错题永远存在错题本」，除手动移出 / 清空外不会离开。'
                  : '做错的单词会自动收进错题本；连续答对 2 次，或点「移出」后就会从这里消失。'
              }
              action={
                <Button variant="outline" icon="navPractice" onClick={() => navigate('/practice')}>
                  去练习
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <ul className="sec-word-grid" aria-label={`错题列表，共 ${items.length} 条`}>
              {items.map((item) => (
                <li key={item.word.id}>
                  <WordRow
                    word={item.word}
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
            <ListCta label={`练习错题 (${items.length})`} icon="navPractice" onClick={handlePractice} />
          </>
        )}
      </div>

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
