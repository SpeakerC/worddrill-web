import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Pos,
  PRACTICE_MODE_META,
  meaningWithPos,
  modeNeedsTts,
  wordPhonetic,
  type BookRow,
  type PracticeMode,
  type Word,
} from '../domain';
import {
  bookWordCount,
  visibleWordsOfBook,
} from '../data/selectors';
import {
  deleteBook,
  redeployBuiltinBooks,
  renameBook,
  selectBook,
  setBlocked,
  setLibraryQuery,
  setNotice,
  toggleStar,
  unblockAll,
  useAppState,
} from '../data/store';
import { launchPractice } from '../practice/launch';
import { AppConfirmSheet, BottomSheet, SheetActionRow } from '../components/BottomSheet';
import WordDetailSheet from '../components/WordDetailSheet';
import CustomQuizSheet from '../components/CustomQuizSheet';
import { Icon } from '../components/icons';
import {
  Button,
  EmptyState,
  FrostedCircleButton,
  GlassCard,
  PillBadge,
  PillChoiceChip,
  TabHeader,
  TextField,
} from '../components/ui';
import './library.css';

const PAGE_SIZE = 60;
const POS_OPTIONS: { key: string; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'n', label: '名词' },
  { key: 'v', label: '动词' },
  { key: 'adj', label: '形容词' },
  { key: 'adv', label: '副词' },
  { key: 'prep', label: '介词' },
];
const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

function usableMode(state: { selectedMode: PracticeMode; settings: { ttsEnabled: boolean } }, builtin: boolean): PracticeMode {
  const m = state.selectedMode;
  const ok = (!modeNeedsTts(m) || state.settings.ttsEnabled) && (builtin || (m !== 'EX_SPELL' && m !== 'FORM'));
  return ok ? m : 'EN_ZH';
}

export default function LibraryPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const { settings } = state;

  const books = useMemo(
    () =>
      state.books
        .slice()
        .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.id - b.id)
        .map((book) => ({ ...book, wordCount: bookWordCount(state, book.id) })),
    [state],
  );
  const selectedBook = useMemo(
    () => books.find((b) => b.id === settings.selectedBookId) ?? books[0] ?? null,
    [books, settings.selectedBookId],
  );
  const bookId = selectedBook?.id ?? 0;

  const [selectedLetter, setSelectedLetter] = useState('');
  const [selectedPos, setSelectedPos] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [showRedeploy, setShowRedeploy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<BookRow | null>(null);
  const [pendingRename, setPendingRename] = useState<BookRow | null>(null);
  const [renameText, setRenameText] = useState('');
  const [showQuiz, setShowQuiz] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [busyAction, setBusyAction] = useState<'redeploy' | 'delete' | 'rename' | null>(null);

  const query = state.libraryQuery;
  const filterActive = selectedLetter !== '' || selectedPos !== '';

  const baseWords = useMemo(
    () => (bookId > 0 ? visibleWordsOfBook(state, bookId, { query, filter: 'ALL' }) : []),
    [state, bookId, query],
  );
  const filteredWords = useMemo(
    () =>
      baseWords.filter((w) => {
        const letterOk = selectedLetter === '' || w.word.toUpperCase().startsWith(selectedLetter);
        const posOk = selectedPos === '' || Pos.matchesFilter(w.pos, selectedPos);
        return letterOk && posOk;
      }),
    [baseWords, selectedLetter, selectedPos],
  );

  // 书/搜索/筛选变化时回到第一页
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [bookId, query, selectedLetter, selectedPos]);

  const shownWords = filteredWords.slice(0, visibleCount);
  const remaining = filteredWords.length - shownWords.length;

  const detailWord = useMemo(
    () => (detailId === null ? null : state.words.find((w) => w.id === detailId) ?? null),
    [state.words, detailId],
  );

  const clearFilters = () => {
    setSelectedLetter('');
    setSelectedPos('');
  };

  const handlePracticeWord = (word: Word) => {
    setDetailId(null);
    const mode = usableMode(state, selectedBook?.builtin ?? true);
    launchPractice(navigate, { type: 'specificWords', wordIds: [word.id], mode });
  };

  const handleBlocked = (word: Word) => {
    setDetailId(null);
    setNotice(`已屏蔽「${word.word}」`);
  };

  const handleToggleStar = (word: Word) => {
    void toggleStar(word.id);
  };

  const handleDeleteBook = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setBusyAction('delete');
    try {
      await deleteBook(target.id);
      setPendingDelete(null);
      setNotice(`已删除词库「${target.name}」`);
    } catch (err) {
      setNotice(`删除失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRenameBook = async () => {
    if (!pendingRename) return;
    const trimmed = renameText.trim();
    if (!trimmed) {
      setNotice('词库名称不能为空');
      return;
    }
    const target = pendingRename;
    setBusyAction('rename');
    try {
      await renameBook(target.id, trimmed);
      setPendingRename(null);
      setRenameText('');
      setNotice(`已重命名为「${trimmed}」`);
    } catch (err) {
      setNotice(`重命名失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRedeploy = async () => {
    setBusyAction('redeploy');
    try {
      const msg = await redeployBuiltinBooks();
      setShowRedeploy(false);
      setNotice(msg);
    } catch (err) {
      setNotice(`重建失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="page library-page">
      <div className="page-inner page-inner--wide library-inner">
        <TabHeader
          title="词库"
          subtitle={
            <span className="library-subtitle">
              <span className="tab-page-header__sub-dot" aria-hidden />
              {selectedBook ? `${selectedBook.name} · ${selectedBook.wordCount} 词` : '暂无词库'}
            </span>
          }
          trailing={
            <div className="library-actions">
              <button
                type="button"
                className="lib-quiz-btn"
                onClick={() => setShowQuiz(true)}
                aria-label="筛选组卷"
                title="筛选组卷"
              >
                <Icon name="tune" size={15} aria-hidden />
                <span>组卷</span>
              </button>
              <FrostedCircleButton
                icon="filter"
                label="筛选词表"
                active={filterActive}
                onClick={() => setShowFilter(true)}
              />
              <FrostedCircleButton icon="cloudUpload" label="导入词表" onClick={() => navigate('/import')} />
              <FrostedCircleButton
                icon="book"
                label="词库管理"
                onClick={() => setShowManage(true)}
              />
            </div>
          }
        />

        <div className="library-search-row">
          <div className="search-field library-search">
            <Icon name="search" size={19} className="search-field__icon" aria-hidden />
            <input
              className="search-field__input"
              type="search"
              value={query}
              placeholder="搜索单词或释义"
              aria-label="搜索单词或释义"
              onChange={(e) => setLibraryQuery(e.target.value)}
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
            />
            {query.length > 0 ? (
              <button
                type="button"
                className="search-field__clear"
                aria-label="清空搜索"
                onClick={() => setLibraryQuery('')}
              >
                <Icon name="close" size={17} aria-hidden />
              </button>
            ) : null}
          </div>
        </div>

        <div className="chip-scroll library-books" role="group" aria-label="切换词库">
          {books.map((book) => {
            const selected = book.id === selectedBook?.id;
            return (
              <PillChoiceChip
                key={book.id}
                selected={selected}
                label={`${book.name} · ${book.wordCount}`}
                onClick={() => selectBook(book.id)}
                title={`${book.name}（${book.wordCount} 词）${book.builtin ? ' · 内置' : ' · 自建'}`}
              />
            );
          })}
        </div>

        {filterActive ? (
          <div className="library-active-filters">
            {selectedPos ? (
              <button
                type="button"
                className="library-filter-chip"
                onClick={() => setSelectedPos('')}
                aria-label={`清除词性筛选 ${selectedPos}`}
              >
                词性：{POS_OPTIONS.find((p) => p.key === selectedPos)?.label ?? selectedPos}
                <Icon name="close" size={13} aria-hidden />
              </button>
            ) : null}
            {selectedLetter ? (
              <button
                type="button"
                className="library-filter-chip"
                onClick={() => setSelectedLetter('')}
                aria-label={`清除首字母筛选 ${selectedLetter}`}
              >
                首字母：{selectedLetter}
                <Icon name="close" size={13} aria-hidden />
              </button>
            ) : null}
            <button type="button" className="link-btn library-clear-all" onClick={clearFilters}>
              清除全部
            </button>
          </div>
        ) : null}

        <div className="library-list-head">
          <span className="library-list-count" aria-live="polite">
            {filterActive || query.trim()
              ? `找到 ${filteredWords.length} 个单词`
              : `共 ${filteredWords.length} 个单词`}
            {filteredWords.length > 0 ? ` · 已显示 ${shownWords.length}` : ''}
          </span>
          <span className="library-list-sort">
            <Icon name="filter" size={13} aria-hidden />
            按词库顺序
          </span>
        </div>

        {filteredWords.length === 0 ? (
          <GlassCard className="library-empty">
            <EmptyState
              icon="search"
              title={query.trim() ? `没有找到「${query.trim()}」` : '当前筛选下没有单词'}
              description={
                query.trim()
                  ? '试试更短的关键词、英文原形，或切换词库；也可以清除首字母/词性筛选。'
                  : '当前首字母与词性组合没有匹配词条，清除筛选即可查看整本词库。'
              }
              action={
                query.trim() || filterActive ? (
                  <Button
                    variant="soft"
                    icon="refresh"
                    onClick={() => {
                      setLibraryQuery('');
                      clearFilters();
                    }}
                  >
                    清除搜索与筛选
                  </Button>
                ) : null
              }
            />
          </GlassCard>
        ) : (
          <>
            <div className="library-grid">
              {shownWords.map((w) => (
                <WordCard
                  key={w.id}
                  word={w}
                  accent={settings.accent}
                  onOpen={() => setDetailId(w.id)}
                  onToggleStar={() => handleToggleStar(w)}
                />
              ))}
            </div>
            <div className="library-more">
              {remaining > 0 ? (
                <Button
                  variant="outline"
                  icon="chevronRight"
                  onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                >
                  加载更多（剩余 {remaining} 词）
                </Button>
              ) : (
                <span className="library-more__done">已显示全部 {filteredWords.length} 个单词</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* 单词详情 */}
      <WordDetailSheet
        word={detailWord}
        accent={settings.accent}
        onClose={() => setDetailId(null)}
        onPractice={handlePracticeWord}
        onBlocked={handleBlocked}
        onNotice={setNotice}
      />

      {/* 筛选词表 */}
      <BottomSheet
        open={showFilter}
        onClose={() => setShowFilter(false)}
        title="筛选词表"
        subtitle="按词性与首字母快速缩小范围"
        footer={
          <SheetActionRow
            dismissLabel="重置"
            onDismiss={() => {
              clearFilters();
              setShowFilter(false);
            }}
            confirmLabel="完成"
            onConfirm={() => setShowFilter(false)}
          />
        }
      >
        <div className="lib-filter-group">
          <div className="sheet-section-label">词性</div>
          <div className="chip-scroll" role="group" aria-label="词性">
            {POS_OPTIONS.map((opt) => (
              <PillChoiceChip
                key={opt.key || 'all'}
                small
                selected={selectedPos === opt.key}
                label={opt.label}
                onClick={() => setSelectedPos(opt.key)}
              />
            ))}
          </div>
        </div>
        <div className="lib-filter-group">
          <div className="sheet-section-label">首字母</div>
          <div className="lib-letter-grid" role="group" aria-label="首字母">
            <PillChoiceChip
              small
              selected={selectedLetter === ''}
              label="全部"
              onClick={() => setSelectedLetter('')}
            />
            {LETTERS.map((letter) => (
              <PillChoiceChip
                key={letter}
                small
                selected={selectedLetter === letter}
                label={letter}
                onClick={() => setSelectedLetter(letter)}
              />
            ))}
          </div>
        </div>
      </BottomSheet>

      {/* 词库管理 */}
      <BottomSheet
        open={showManage}
        onClose={() => setShowManage(false)}
        title="词库管理"
        subtitle="管理内置与本地导入词库 · 数据保存在本机"
        footer={
          <SheetActionRow
            dismissLabel={null}
            onDismiss={null}
            confirmLabel="关闭"
            onConfirm={() => setShowManage(false)}
          />
        }
      >
        <div className="lib-manage-list">
          {books.map((book) => (
            <div key={book.id} className="lib-manage-row">
              <span className={`setting-row__icon tone-${book.builtin ? 'brand' : 'violet'}`}>
                <Icon name="book" size={20} aria-hidden />
              </span>
              <div className="lib-manage-row__body">
                <div className="lib-manage-row__name">{book.name}</div>
                <div className="lib-manage-row__meta">
                  共 {book.wordCount} 词 · {book.builtin ? '内置词库' : '自建词库'}
                </div>
              </div>
              {book.builtin ? (
                <PillBadge tone="brand">内置</PillBadge>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setPendingRename(book);
                      setRenameText(book.name);
                    }}
                  >
                    重命名
                  </button>
                  <button
                    type="button"
                    className="link-btn link-btn--danger"
                    onClick={() => setPendingDelete(book)}
                  >
                    删除
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="sheet-option"
          onClick={() => {
            setShowManage(false);
            setShowRedeploy(true);
          }}
        >
          <span className="sheet-option__leading">
            <Icon name="refresh" size={20} aria-hidden />
          </span>
          <span className="sheet-option__body">
            <span className="sheet-option__title">重新部署内置词库</span>
            <span className="sheet-option__subtitle">
              按最新词表重建高中 / 四级词库，尽量保留已有学习记录
            </span>
          </span>
        </button>
        {state.books.some((b) => b.builtin) ? (
          <p className="lib-manage-hint">
            提示：内置词库包含「高中 3500 词」与「大学英语四级」；自建词库可随时删除，删除会同时移除其学习进度。
          </p>
        ) : null}
      </BottomSheet>

      <AppConfirmSheet
        open={pendingDelete !== null}
        onClose={() => {
          if (busyAction !== 'delete') setPendingDelete(null);
        }}
        title={`删除词库「${pendingDelete?.name ?? ''}」？`}
        message={`将删除该词库下的全部单词，以及它们的星标、错题、复习排期与练习记录；内置词库与其他词库不受影响。此操作不可撤销。`}
        confirmLabel="确认删除"
        destructive
        loading={busyAction === 'delete'}
        onConfirm={() => void handleDeleteBook()}
      />

      <BottomSheet
        open={pendingRename !== null}
        onClose={() => {
          if (busyAction !== 'rename') setPendingRename(null);
        }}
        title="重命名自建词库"
        subtitle={`原名称：${pendingRename?.name ?? ''}`}
        footer={
          <SheetActionRow
            dismissLabel="取消"
            onDismiss={() => {
              if (busyAction !== 'rename') setPendingRename(null);
            }}
            confirmLabel="保存"
            confirmIcon="save"
            loading={busyAction === 'rename'}
            onConfirm={() => void handleRenameBook()}
          />
        }
      >
        <TextField
          label="新词库名称"
          value={renameText}
          onChange={(v) => setRenameText(v.slice(0, 40))}
          maxLength={40}
          placeholder="输入词库名称（最多 40 字）"
        />
      </BottomSheet>

      <AppConfirmSheet
        open={showRedeploy}
        onClose={() => {
          if (busyAction !== 'redeploy') setShowRedeploy(false);
        }}
        title="重新部署内置词库"
        message={`将按最新词表重建「高中 3500 词」与「大学英语四级」，尽量保留星标、错题与复习进度；自建词库不受影响。\n\n建议先到「我的 → 导出 JSON 备份」留一份备份。`}
        confirmLabel="确认重建"
        loading={busyAction === 'redeploy'}
        onConfirm={() => void handleRedeploy()}
      />

      <CustomQuizSheet open={showQuiz} onClose={() => setShowQuiz(false)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Word card                                                                  */
/* -------------------------------------------------------------------------- */

function WordCard({
  word,
  accent,
  onOpen,
  onToggleStar,
}: {
  word: Word;
  accent: 'US' | 'UK';
  onOpen: () => void;
  onToggleStar: () => void;
}) {
  const ipa = wordPhonetic(word, accent);
  const phraseEn = word.phrases.split('=')[0]?.trim() ?? '';
  const phraseZh = word.phrases.includes('=') ? word.phrases.slice(word.phrases.indexOf('=') + 1).trim() : '';
  // 与 Android 一致：词性单独成徽章时，释义正文不再重复前缀
  const displayMeaning = word.pos.trim() ? word.meaning : meaningWithPos(word);
  return (
    <article className={`lib-word${word.starred ? ' is-starred' : ''}`}>
      <button type="button" className="lib-word__main" onClick={onOpen} aria-label={`查看 ${word.word} 详情`}>
        <span className="lib-word__top">
          <span className="lib-word__word">{word.word}</span>
          {ipa ? (
            <span className="pill-badge" data-tone="neutral">
              /{ipa}/
            </span>
          ) : null}
          {word.pos ? (
            <span className="pill-badge" data-tone="brand">
              {word.pos}
            </span>
          ) : null}
          <span className="lib-word__flags">
            {word.note.trim() ? (
              <span className="pill-badge" data-tone="warm">
                笔记
              </span>
            ) : null}
            {word.known ? (
              <span className="lib-word__known" title="已掌握（不再抽取）">
                <Icon name="checkCircle" size={15} aria-hidden />
                <span className="sr-only">已掌握</span>
              </span>
            ) : null}
          </span>
        </span>
        <span className="lib-word__meaning">{displayMeaning}</span>
        {word.note.trim() ? (
          <span className="lib-word__note">助记：{word.note.trim()}</span>
        ) : null}
        {phraseEn ? (
          <span className="lib-word__phrase">
            搭配：{phraseEn} {phraseZh}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className={`lib-word__star${word.starred ? ' is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleStar();
        }}
        aria-label={word.starred ? `取消星标 ${word.word}` : `星标 ${word.word}`}
        aria-pressed={word.starred}
        title={word.starred ? '取消星标' : '星标'}
      >
        <Icon name={word.starred ? 'starFilled' : 'starOutline'} size={19} aria-hidden />
      </button>
    </article>
  );
}
