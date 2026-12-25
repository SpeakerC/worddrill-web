import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  EmptyState,
  SubScreenTopBar,
} from '../components/ui';
import {
  setBlocked,
  setNotice,
  setStar,
  unblockAll,
  useAppState,
} from '../data/store';
import { visibleWordsOfBook } from '../data/selectors';
import { launchPractice } from '../practice/launch';
import { ListCta, RowActionButton, WordRow } from './secondary/WordRow';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

export default function WordListPage({ kind }: { kind: 'starred' | 'blocked' }) {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/review');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
  }, [kind]);

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === state.settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, state.settings.selectedBookId]);
  const bookId = book?.id ?? 0;

  const isStarred = kind === 'starred';
  const words = useMemo(
    () => visibleWordsOfBook(state, bookId, { filter: isStarred ? 'STARRED' : 'BLOCKED' }),
    [state, bookId, isStarred],
  );

  const title = isStarred ? '星标词汇' : '已屏蔽单词';

  const handleUnstar = useCallback(async (wordId: number, word: string) => {
    try {
      await setStar(wordId, false);
      setNotice(`已取消「${word}」的星标`);
    } catch (err) {
      setNotice(`操作失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

  const handleRestore = useCallback(async (wordId: number, word: string) => {
    try {
      await setBlocked(wordId, false);
      setNotice(`已恢复「${word}」`);
    } catch (err) {
      setNotice(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  }, []);

  const handleUnblockAll = useCallback(async () => {
    if (busy || words.length === 0) return;
    setBusy(true);
    try {
      await unblockAll(bookId);
      setNotice(`已恢复全部 ${words.length} 个屏蔽单词`);
    } catch (err) {
      setNotice(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  }, [bookId, busy, words.length]);

  const handlePractice = useCallback(() => {
    if (words.length === 0) return;
    launchPractice(navigate, {
      type: 'specificWords',
      wordIds: words.map((w) => w.id),
      mode: state.selectedMode,
    });
  }, [navigate, state.selectedMode, words]);

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar
          title={`${title} (${words.length})`}
          subtitle={book ? `当前词库：${book.name}` : '按当前词库统计'}
          onBack={goBack}
          trailing={
            !isStarred && words.length > 0 ? (
              <button
                type="button"
                className="sub-action sub-action--brand"
                onClick={() => void handleUnblockAll()}
                disabled={busy}
                aria-label="恢复全部已屏蔽单词"
              >
                {busy ? '恢复中…' : '全部恢复'}
              </button>
            ) : null
          }
        />

        {words.length === 0 ? (
          <div className="sec-empty-wrap">
            {isStarred ? (
              <EmptyState
                icon="starOutline"
                title="暂无星标词汇"
                description="在词库或练习中点星标，重点词会集中在这里，可随时按当前题型组卷练习。"
                action={
                  <Button variant="outline" icon="book" onClick={() => navigate('/library')}>
                    去词库挑词
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon="visibility"
                title="暂无已屏蔽单词"
                description="屏蔽后单词不再参与练习与统计；在词库的词详情中可屏蔽或恢复。"
                action={
                  <Button variant="outline" icon="book" onClick={() => navigate('/library')}>
                    去词库
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          <>
            <div className="sec-toolbar">
              <p className="sec-toolbar__hint">
                {isStarred
                  ? '星标词可在练习页或词库中取消；底部按钮按当前所选题型开练。'
                  : '屏蔽词不参与练习、复习与统计；恢复后重新计入词库。'}
              </p>
            </div>
            <ul className="sec-word-grid" aria-label={`${title}列表，共 ${words.length} 条`}>
              {words.map((word) => (
                <li key={word.id}>
                  <WordRow
                    word={word}
                    meta={
                      isStarred
                        ? word.note.trim()
                          ? `笔记：${word.note.trim()}`.slice(0, 80)
                          : undefined
                        : '屏蔽中 · 不参与练习与统计'
                    }
                    action={
                      isStarred ? (
                        <RowActionButton
                          label="取消星标"
                          onClick={() => void handleUnstar(word.id, word.word)}
                          ariaLabel={`取消 ${word.word} 的星标`}
                        />
                      ) : (
                        <RowActionButton
                          label="恢复"
                          tone="brand"
                          icon="refresh"
                          onClick={() => void handleRestore(word.id, word.word)}
                          ariaLabel={`恢复 ${word.word}`}
                        />
                      )
                    }
                  />
                </li>
              ))}
            </ul>
            {isStarred ? (
              <ListCta label={`练习星标词汇 (${words.length})`} icon="navPractice" onClick={handlePractice} />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}