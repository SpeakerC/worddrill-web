import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  EmptyState,
  PillChoiceChip,
  SubScreenTopBar,
} from '../components/ui';
import {
  LEARNED_SCOPES,
  LEARNED_SCOPE_META,
  type LearnedScope,
} from '../domain';
import { setBlocked, setKnown, setNotice, useAppState } from '../data/store';
import { learnedWords } from '../data/selectors';
import { RowActionButton, WordRow } from './secondary/WordRow';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

export default function LearnedPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/review');

  const [scope, setScope] = useState<LearnedScope>('ALL');

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === state.settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, state.settings.selectedBookId]);
  const bookId = book?.id ?? 0;

  const { words, progress, stats } = useMemo(
    () => learnedWords(state, bookId, scope),
    [state, bookId, scope],
  );

  const handleRestore = useCallback(async (wordId: number, word: string) => {
    try {
      await setKnown(wordId, false);
      setNotice(`已恢复「${word}」参与练习`);
    } catch (err) {
      setNotice(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

  const handleBlock = useCallback(async (wordId: number, word: string) => {
    try {
      await setBlocked(wordId, true);
      setNotice(`已屏蔽「${word}」`);
    } catch (err) {
      setNotice(`屏蔽失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar
          title="已学过"
          subtitle={`已学 ${stats.learned}/${stats.total} · 掌握 ${stats.mastered} · 易忘 ${stats.weak}`}
          onBack={goBack}
        />

        <div className="sec-toolbar">
          <div className="chip-row" role="group" aria-label="已学单词筛选范围">
            {LEARNED_SCOPES.map((sc) => (
              <PillChoiceChip
                key={sc}
                selected={scope === sc}
                label={LEARNED_SCOPE_META[sc].label}
                onClick={() => setScope(sc)}
              />
            ))}
          </div>
          <span className="sec-toolbar__meta">
            当前范围 <span className="tabular">{words.length}</span> 条 · 按最近练习排序
          </span>
        </div>

        {words.length === 0 ? (
          <div className="sec-empty-wrap">
            {scope === 'ALL' ? (
              <EmptyState
                icon="book"
                title="还没有学过的单词"
                description="开始练习后，练过的词会按最近练习时间出现在这里；已标「太简单，不再练」的词（已掌握，不在「已屏蔽单词」中）也会保留。"
                action={
                  <Button variant="outline" icon="navPractice" onClick={() => navigate('/practice')}>
                    去练习
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon="filter"
                title="暂无匹配词条"
                description={`当前筛选「${LEARNED_SCOPE_META[scope].label}」下没有单词，换一个范围看看。`}
                action={
                  <Button variant="outline" onClick={() => setScope('ALL')}>
                    查看全部已学
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          <ul className="sec-word-grid" aria-label={`已学单词列表，共 ${words.length} 条`}>
            {words.map((word) => {
              const pr = progress.get(word.id);
              let meta: ReactNode;
              if (word.known) {
                meta = '已标「太简单，不再练」';
              } else if (pr) {
                meta = (
                  <>
                    练 <span className="tabular">{pr.times}</span> 次 · Lv.
                    <span className="tabular">{pr.level}</span>
                    {pr.wrong > 0 ? (
                      <>
                        {' '}
                        · 错 <span className="tabular">{pr.wrong}</span> 次
                      </>
                    ) : null}
                  </>
                );
              } else {
                meta = '尚无答题记录';
              }
              return (
                <li key={word.id}>
                  <WordRow
                    word={word}
                    meta={meta}
                    showKnownBadge={false}
                    action={
                      word.known ? (
                        <RowActionButton
                          label="恢复练习"
                          tone="brand"
                          icon="refresh"
                          onClick={() => void handleRestore(word.id, word.word)}
                          ariaLabel={`恢复 ${word.word} 参与练习`}
                        />
                      ) : (
                        <RowActionButton
                          label="屏蔽"
                          onClick={() => void handleBlock(word.id, word.word)}
                          ariaLabel={`屏蔽 ${word.word}，不再参与练习`}
                        />
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
