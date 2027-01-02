/**
 * 练习会话页面（对齐 Android `PracticeSessionScreen.kt`）。
 *
 * 职责：
 * - 消费 `launchPractice` 写入的待启动参数并驱动 `PracticeSession`（模块级单例，StrictMode 安全）；
 * - 顶栏（返回 / 模式名 / 撤销 / 进度计数 / 星标）、进度条、加载 / 空态 / 闪卡 / 答题 / 结算切换；
 * - 键盘快捷键：闪卡 Space 翻面、← 忘了、→ 记得、Ctrl/Cmd+Z 撤销；答题 1–4 / A–D、Enter 提交 / 下一题；
 *   Esc 退出；输入框内不劫持按键；笔记弹层打开时让弹层优先处理；
 * - TTS 错误 / 撤销 / 笔记保存的 snack 提示；aria-live 播报与减少动效；
 * - 刷新恢复：消费后重新写入 sessionStorage；结算 / 退出时清除；重练错题直接启动新会话。
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PRACTICE_MODE_META,
  type Word,
} from '../domain';
import {
  answerWord,
  checkAchievements,
  getAppState,
  rateWord,
  restoreSnapshot,
  setKnown,
  setKnownWithSnapshot,
  setNote,
  setStar,
} from '../data/store';
import { getSpecialPracticeData, loadCollocations } from '../data/assets';
import { speak as ttsSpeak, stopSpeaking } from '../data/tts';
import { FlashcardDeck } from '../components/FlashcardDeck';
import { AppConfirmSheet, WordNoteDialog } from '../components/BottomSheet';
import { Icon } from '../components/icons';
import {
  Button,
  EmptyState,
  FrostedCircleButton,
  GlassCard,
  PillBadge,
  ProgressBar,
  Spinner,
} from '../components/ui';
import {
  PracticeSession,
  canUndoSession,
  sessionCounterText,
  sessionProgress,
  type SessionActions,
  type SessionState,
  type SessionTts,
} from '../practice/session';
import {
  consumePendingLaunch,
  setPendingLaunchForRetry,
  storePendingLaunch,
  type PracticeLaunch,
} from '../practice/launch';
import { ResultView } from './ResultView';
import { QuizBody } from './session/QuizBody';
import './session.css';

/* -------------------------------------------------------------------------- */
/* Production wiring                                                          */
/* -------------------------------------------------------------------------- */

const sessionActions: SessionActions = {
  answerWord,
  setKnownWithSnapshot,
  restoreSnapshot,
  rateWord,
  setKnown,
  setStar,
  setNote,
  checkAchievements,
};

const sessionTts: SessionTts = {
  speak: (text, opts) =>
    ttsSpeak(text, {
      accent: opts?.accent ?? 'US',
      rate: opts?.rate ?? 1,
      force: opts?.force,
      onError: opts?.onError,
    }),
  stopSpeaking,
};

let sharedSession: PracticeSession | null = null;

function getSession(): PracticeSession {
  if (!sharedSession) {
    sharedSession = new PracticeSession({
      getState: getAppState,
      actions: sessionActions,
      loadSpecialData: async () => {
        const [special, collocations] = await Promise.all([
          getSpecialPracticeData(),
          loadCollocations().catch(() => []),
        ]);
        return { ...special, collocations };
      },
      tts: sessionTts,
    });
  }
  return sharedSession;
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                               */
/* -------------------------------------------------------------------------- */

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

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const el = target as HTMLElement;
  if (el.isContentEditable) return true;
  return el.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]') !== null;
}

/* -------------------------------------------------------------------------- */
/* Topbar                                                                      */
/* -------------------------------------------------------------------------- */

function SessionTopbar({
  title,
  onBack,
  undoCount,
  onUndo,
  counter,
  showStar,
  starred,
  onStar,
}: {
  title: string;
  onBack: () => void;
  undoCount?: number;
  onUndo?: () => void;
  counter?: string | null;
  showStar?: boolean;
  starred?: boolean;
  onStar?: () => void;
}) {
  const hasUndo = typeof undoCount === 'number' && undoCount > 0;
  return (
    <header className="session-topbar">
      <FrostedCircleButton icon="arrowBack" label="返回" onClick={onBack} />
      <h1 className="session-topbar__title" title={title}>
        {title}
      </h1>
      {hasUndo ? (
        <span className="session-undo-wrap">
          <FrostedCircleButton
            icon="restore"
            label={`撤销上一张（还可撤 ${undoCount} 步）`}
            title="撤销上一张（Ctrl/Cmd+Z）"
            tone="brand"
            onClick={onUndo}
          />
          <span className="session-undo-badge" aria-hidden>
            {undoCount}
          </span>
        </span>
      ) : null}
      {counter ? (
        <PillBadge tone="brand" className="session-counter">
          {counter}
        </PillBadge>
      ) : null}
      {showStar && onStar ? (
        <FrostedCircleButton
          icon={starred ? 'starFilled' : 'starOutline'}
          label={starred ? '取消星标' : '星标'}
          title={starred ? '取消星标' : '星标'}
          tone={starred ? 'star' : 'default'}
          active={starred}
          onClick={onStar}
        />
      ) : null}
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/* Snack                                                                       */
/* -------------------------------------------------------------------------- */

function SessionSnack({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="session-toast" role="status" aria-live="polite">
      <Icon name="infoOutline" size={16} aria-hidden />
      <span>{message}</span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

export default function SessionPage() {
  const navigate = useNavigate();
  const session = useMemo(getSession, []);
  const state: SessionState = useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState,
  );

  const [booted, setBooted] = useState(false);
  const [missing, setMissing] = useState(false);
  const [noteWord, setNoteWord] = useState<Word | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  const bootRef = useRef(false);
  const finishedSeenRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const activeLaunchRef = useRef<PracticeLaunch | null>(null);

  /* ------------------------------ lifecycle ------------------------------ */

  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    const launch = consumePendingLaunch();
    if (launch) {
      // 重新写入 sessionStorage：练习中刷新页面可从最近一次启动参数恢复。
      storePendingLaunch(launch);
      activeLaunchRef.current = launch;
      void session.start(launch);
    } else {
      setMissing(true);
    }
    setBooted(true);
  }, [session]);

  // 真正卸载时停止朗读（不打断后台构建；StrictMode 双挂载安全）。
  useEffect(
    () => () => {
      session.stopSpeechQuietly();
    },
    [session],
  );

  // 进入结算后清除待启动参数：结算页刷新不再自动重开一轮。
  useEffect(() => {
    if (state.finished) {
      if (!finishedSeenRef.current) {
        finishedSeenRef.current = true;
        consumePendingLaunch();
      }
    } else {
      finishedSeenRef.current = false;
    }
  }, [state.finished]);

  // snack 自动消失。
  useEffect(() => {
    if (!state.snackMessage) return;
    const timer = window.setTimeout(() => session.consumeSnack(), 2800);
    return () => window.clearTimeout(timer);
  }, [state.snackMessage, session]);

  /* ------------------------------ navigation ----------------------------- */

  const exitSession = useCallback(() => {
    setConfirmExit(false);
    consumePendingLaunch();
    session.dispose();
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/practice', { replace: true });
  }, [navigate, session]);

  // 审计 F-24：练习进行中按 Esc / 点返回时二次确认，避免误触丢失本轮节奏。
  const requestExit = useCallback(() => {
    const cur = session.getState();
    if (cur.currentItem && !cur.finished) setConfirmExit(true);
    else exitSession();
  }, [exitSession, session]);

  const handleRetryWrong = useCallback(
    (wordIds: number[]) => {
      const ids = wordIds.filter((id) => id > 0);
      if (ids.length === 0) return;
      const lastMode = activeLaunchRef.current?.mode ?? getAppState().selectedMode;
      // 对齐 Android rc5：词组辨析/熟词僻义使用独立题库，错题重练回退到英译汉（正 ID 词条）。
      const mode = lastMode === 'PHRASE_DISTINCTION' || lastMode === 'RARE_MEANING' ? 'EN_ZH' : lastMode;
      const launch: PracticeLaunch = { type: 'specificWords', wordIds: ids, mode };
      activeLaunchRef.current = launch;
      setPendingLaunchForRetry(launch);
      setNoteWord(null);
      void session.start(launch);
    },
    [session],
  );

  const handleEditNote = useCallback((word: Word) => {
    if (word.id > 0) setNoteWord(word);
  }, []);

  const releaseNoteFocus = useCallback(() => {
    window.setTimeout(() => {
      const nextBtn = document.querySelector<HTMLButtonElement>('.session-btn-next');
      if (nextBtn && !nextBtn.disabled) {
        nextBtn.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('.word-note')) {
        active.blur();
      }
    }, 0);
  }, []);

  const handleSaveNote = useCallback(
    (note: string) => {
      if (!noteWord) return;
      session.saveWordNote(noteWord.id, note);
      setNoteWord(null);
      releaseNoteFocus();
    },
    [noteWord, releaseNoteFocus, session],
  );

  /* ------------------------------ keyboard ------------------------------- */

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 笔记弹层打开：所有按键交给弹层（含 Esc 关闭）。
      if (noteWord) return;
      const target = e.target;
      if (e.key === 'Escape') {
        e.preventDefault();
        requestExit();
        return;
      }
      if (isTypingTarget(target)) return;
      const st = session.getState();
      if (st.loading || st.finishing || st.finished || st.emptyMessage || !st.currentItem) return;
      const item = st.currentItem;
      const nativeButton = target instanceof Element ? target.closest('button, a') : null;
      const enterConsumedByButton =
        nativeButton !== null && !(nativeButton as HTMLButtonElement).disabled;

      // 闪卡撤销：Ctrl/Cmd + Z（不限步数）
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        if (canUndoSession(st)) {
          e.preventDefault();
          session.undoLastFlashcard();
        }
        return;
      }

      if (item.flashcard) {
        if (e.repeat) return;
        if (e.key === ' ' || e.key === 'Spacebar') {
          if (nativeButton) return; // 让原生按钮的 Space 生效（如「翻面」）
          e.preventDefault();
          session.flipFlashcard();
        } else if (e.key === 'Enter') {
          if (enterConsumedByButton) return;
          e.preventDefault();
          session.flipFlashcard();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          session.submitFlashcard(false);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          session.submitFlashcard(true);
        }
        return;
      }

      // 答题模式
      if (st.answered) {
        if (e.key === 'Enter' && !enterConsumedByButton) {
          e.preventDefault();
          session.nextQuestion();
        }
        return;
      }
      if (item.spell) {
        if (e.key === 'Enter') {
          e.preventDefault();
          session.submitSpell();
        }
        return;
      }
      let index = -1;
      if (/^[1-4]$/.test(e.key)) index = Number(e.key) - 1;
      else if (/^[a-dA-D]$/.test(e.key)) index = e.key.toLowerCase().charCodeAt(0) - 97;
      if (index >= 0 && index < item.options.length) {
        e.preventDefault();
        session.submitOption(index);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [noteWord, requestExit, session]);

  /* --------------------------- scroll & feedback ------------------------- */

  const item = state.currentItem;
  const itemKey = item ? `${item.word.id}:${state.currentIndex}` : '';

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [itemKey, state.loading]);

  useEffect(() => {
    if (!state.answered) return;
    const raf = window.requestAnimationFrame(() => {
      const el = feedbackRef.current;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [state.answered, itemKey]);

  /* ------------------------------ announce ------------------------------- */

  const modeLabel = state.mode ? PRACTICE_MODE_META[state.mode].label : '练习';

  const announcement = useMemo(() => {
    if (!booted) return '正在准备练习';
    if (missing && !state.currentItem && !state.loading && !state.finished) return '当前没有待开始的练习';
    if (state.finished) {
      const total = state.records.length;
      const correct = state.records.filter((r) => r.correct).length;
      return `练习结束。共 ${total} 题，答对 ${correct} 题。`;
    }
    if (state.loading) return '正在抽题';
    if (state.finishing) return '正在结算';
    if (state.preparingNext) return '正在准备下一题';
    if (state.emptyMessage) return state.emptyMessage;
    const current = state.currentItem;
    if (!current) return '';
    if (state.answered) {
      return state.lastCorrect
        ? `回答正确。正确答案：${current.answer}`
        : `回答错误。正确答案：${current.answer}`;
    }
    if (current.flashcard) {
      return state.cardFlipped
        ? `闪卡 ${current.word.word}，已显示释义。`
        : `第 ${state.currentIndex + 1} 题，闪卡 ${current.word.word}。点击卡片或按空格翻面。`;
    }
    return `第 ${state.currentIndex + 1} 题，${current.prompt.replace(/\n/g, '，')}`;
  }, [booted, missing, state]);

  /* ------------------------------ content -------------------------------- */

  let content: ReactNode;
  const busyLabel = state.finishing
    ? '正在结算…'
    : state.preparingNext
      ? '正在准备下一题…'
      : '正在抽题…';
  const busy = state.loading || state.preparingNext || state.finishing;
  const noLaunchEmpty = missing && !state.currentItem && !state.loading && !state.finished;

  if (!booted) {
    content = (
      <div className="session-frame">
        <SessionTopbar title="练习" onBack={requestExit} />
        <div className="session-state session-state--busy" role="status" aria-live="polite">
          <Spinner ariaLabel="正在准备练习" />
          <p>正在准备练习…</p>
        </div>
      </div>
    );
  } else if (state.finished) {
    content = (
      <div className="session-frame session-frame--result">
        <ResultView
          records={state.records}
          newlyUnlocked={state.newlyUnlocked}
          modeLabel={modeLabel}
          onRetryWrong={handleRetryWrong}
          onDone={exitSession}
        />
      </div>
    );
  } else if (noLaunchEmpty) {
    content = (
      <div className="session-frame">
        <SessionTopbar title="练习" onBack={requestExit} />
        <div className="session-state">
          <EmptyState
            icon="flashcard"
            title="当前没有待开始的练习"
            description="从练习页选择题库与题型开始新一轮练习；刷新页面可恢复最近一次启动的练习。"
            action={
              <Button variant="primary" icon="arrowBack" onClick={() => navigate('/practice', { replace: true })}>
                去练习页
              </Button>
            }
          />
        </div>
      </div>
    );
  } else {
    const showStar = !busy && item !== null && item.word.id > 0;
    content = (
      <div className="session-frame">
        <SessionTopbar
          title={modeLabel}
          onBack={requestExit}
          undoCount={canUndoSession(state) ? state.undoCount : 0}
          onUndo={() => session.undoLastFlashcard()}
          counter={state.totalPlanned > 0 ? sessionCounterText(state) : null}
          showStar={showStar}
          starred={showStar ? item!.word.starred : false}
          onStar={() => session.toggleStar()}
        />

        {state.totalPlanned > 0 ? (
          <div className="session-progress-wrap">
            <ProgressBar
              value={sessionProgress(state)}
              label="本轮练习进度"
              className="session-progress"
            />
          </div>
        ) : null}

        {busy ? (
          <div className="session-state session-state--busy" role="status" aria-live="polite">
            <Spinner ariaLabel={busyLabel} />
            <p>{busyLabel}</p>
          </div>
        ) : state.emptyMessage ? (
          <div className="session-state">
            <GlassCard className="session-empty-card" padded>
              <span className="session-empty-card__icon" aria-hidden>
                <Icon name="flashcard" size={26} />
              </span>
              <p className="session-empty-card__text">{state.emptyMessage}</p>
              <Button variant="primary" icon="arrowBack" onClick={exitSession}>
                返回
              </Button>
            </GlassCard>
          </div>
        ) : item && item.flashcard ? (
          <div className="session-content session-content--flashcard">
            <FlashcardDeck
              item={item}
              currentIndex={state.currentIndex}
              flipped={state.cardFlipped}
              accent={state.accent}
              onFlip={() => session.flipFlashcard()}
              onSwipeResult={(remembered) => {
                const cur = session.getState();
                if (
                  !cur.currentItem ||
                  cur.currentIndex !== state.currentIndex ||
                  cur.currentItem.word.id !== item.word.id
                ) {
                  return;
                }
                session.submitFlashcard(remembered);
              }}
              onSpeak={(text) => session.speakText(text)}
              onMarkKnown={() => session.markKnownAndSkip()}
              onEditNote={() => handleEditNote(item.word)}
            />
          </div>
        ) : item ? (
          <>
            <div className="session-content session-content--quiz" ref={scrollRef}>
              <QuizBody
                session={session}
                state={state}
                item={item}
                onEditNote={handleEditNote}
                feedbackRef={feedbackRef}
              />
            </div>
            <footer className="session-footer">
              <div className="session-footer__actions">
                {!state.answered ? (
                  <Button
                    variant="outline"
                    size="lg"
                    block
                    className="session-btn-dontknow"
                    onClick={() => session.markDontKnow()}
                  >
                    我不会
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    block
                    iconRight="chevronRight"
                    className="session-btn-next"
                    onClick={() => session.nextQuestion()}
                  >
                    下一题
                  </Button>
                )}
              </div>
              <div className="session-footer__hint" aria-hidden>
                {!state.answered
                  ? item.spell
                    ? 'Enter 提交 · 大写小写均可'
                    : '按 1–4 或 A–D 选择选项'
                  : 'Enter 下一题'}
              </div>
            </footer>
          </>
        ) : (
          <div className="session-state">
            <EmptyState
              icon="flashcard"
              title="没有可练的题目"
              description="当前没有题目，请返回后重新选择题型。"
              action={
                <Button variant="primary" icon="arrowBack" onClick={exitSession}>
                  返回
                </Button>
              }
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="session-page">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      {content}
      <SessionSnack message={state.snackMessage} />
      <WordNoteDialog
        open={noteWord !== null}
        word={noteWord}
        initialNote={noteWord?.note ?? ''}
        onClose={() => {
          setNoteWord(null);
          releaseNoteFocus();
        }}
        onSave={handleSaveNote}
      />
      <AppConfirmSheet
        open={confirmExit}
        onClose={() => setConfirmExit(false)}
        title="退出本次练习？"
        message="已作答的题目进度会保留；本轮剩余题目将不再继续，可从练习页重新开始。"
        confirmLabel="退出练习"
        dismissLabel="继续练习"
        destructive
        onConfirm={exitSession}
      />
    </div>
  );
}
