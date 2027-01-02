/**
 * WordDrill Next · 完整学习会话页（支持 7 种题型、多义徽章、反应计时、撤销、词典联查与结算页）。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../../components/icons';
import { ProgressBar } from '../../components/ui';
import { speak } from '../../data/tts';
import {
  recordNextAttempt,
  undoNextAttempt,
} from '../../data/nextStore';
import {
  NextDays,
  type Accent,
  type NextAttempt,
  type NextCard,
  type NextCatalog,
  type NextFlashMastery,
  type NextPracticeMode,
  type NextProgress,
  type NextWord,
} from '../../domain';
import { NextLinkedDefinition } from './NextLinkedDefinition';
import { nextKindLabel, nextModeLabel, nextText } from './nextI18n';
import './next.css';

interface SessionRecord {
  card: NextCard;
  correct: boolean;
  choice: string | null;
  elapsedMs: number;
  previousProgress: NextProgress | null;
}

export interface NextSessionScreenProps {
  mode: NextPracticeMode;
  cards: NextCard[];
  primaryCatalog: NextCatalog | null;
  secondaryCatalog: NextCatalog | null;
  englishUi: boolean;
  accent: Accent;
  speechRate: number;
  ttsEnabled: boolean;
  flashMastery: NextFlashMastery;
  keepMistakesPermanently: boolean;
  responseTimerEnabled: boolean;
  onWordLookup: (word: NextWord) => void;
  onRetryMistakes: (senseIds: string[]) => void;
  onExit: () => void;
}

function makeSessionId(): string {
  return `ns_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildSpellHint(target: string, revealedLetters = 1): string {
  let lettersSeen = 0;
  let out = '';
  for (const ch of target) {
    if (/[A-Za-z]/.test(ch)) {
      lettersSeen += 1;
      if (lettersSeen <= revealedLetters) {
        out += `${out && !out.endsWith(' ') ? ' ' : ''}${ch.toLowerCase()}`;
      } else {
        out += `${out && !out.endsWith(' ') ? ' ' : ''}_`;
      }
    } else if (ch === ' ') {
      out += '   ';
    } else {
      out += ch;
    }
  }
  return out;
}

function renderClozeSentence(
  sentence: string,
  target: string,
  blankFill: string,
  state: 'idle' | 'correct' | 'wrong',
) {
  if (!target.trim()) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'i');
  const match = re.exec(sentence);
  if (!match) {
    return (
      <>
        {sentence}{' '}
        <span className={`next-cloze-blank${state !== 'idle' ? ` is-${state}` : ''}`}>
          {blankFill}
        </span>
      </>
    );
  }
  const start = match.index;
  const end = start + match[0].length;
  return (
    <>
      {sentence.slice(0, start)}
      <span className={`next-cloze-blank${state !== 'idle' ? ` is-${state}` : ''}`}>
        {blankFill}
      </span>
      {sentence.slice(end)}
    </>
  );
}

export function NextSessionScreen({
  mode,
  cards,
  primaryCatalog,
  secondaryCatalog,
  englishUi: en,
  accent,
  speechRate,
  ttsEnabled,
  flashMastery,
  keepMistakesPermanently,
  responseTimerEnabled,
  onWordLookup,
  onRetryMistakes,
  onExit,
}: NextSessionScreenProps) {
  const sessionIdRef = useRef(makeSessionId());
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [spellInput, setSpellInput] = useState('');
  const [answered, setAnswered] = useState(false);
  const [lastCorrect, setLastCorrect] = useState(false);
  const [records, setRecords] = useState<SessionRecord[]>([]);
  const [finished, setFinished] = useState(cards.length === 0);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [showClozeZh, setShowClozeZh] = useState(false);
  const [pulseAudio, setPulseAudio] = useState(false);
  const [flashDragX, setFlashDragX] = useState(0);
  const flashDragRef = useRef<{ active: boolean; startX: number; pointerId: number | null }>({
    active: false,
    startX: 0,
    pointerId: null,
  });
  const shownAtRef = useRef(Date.now());

  const card = cards[index] ?? null;

  // 进入会话或切题时立即滚回顶部（instant 覆盖 html scroll-behavior: smooth，避免移动端顶栏被向上裁切）
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [index, finished]);

  const speakWord = useCallback(
    (text: string, force = false) => {
      if (!force && !ttsEnabled) return;
      setTtsNotice(null);
      if (force) {
        setPulseAudio(false);
        window.requestAnimationFrame(() => setPulseAudio(true));
      }
      speak(text, {
        accent,
        rate: speechRate,
        force,
        onError: (msg) => setTtsNotice(msg),
      });
    },
    [accent, speechRate, ttsEnabled],
  );

  // 切题重置计时与状态，并在听力/非透题模式自动朗读
  useEffect(() => {
    if (!card || finished) return undefined;
    shownAtRef.current = Date.now();
    setElapsedSec(0);
    setFlipped(false);
    setSelectedChoice(null);
    setSpellInput('');
    setAnswered(false);
    setLastCorrect(false);
    setTtsNotice(null);
    setHintLevel(0);
    setShowClozeZh(false);
    setFlashDragX(0);

    if (card.kind === 'LISTEN_MEANING' || card.kind === 'LISTEN_WORD' || card.kind === 'FLASH') {
      speakWord(card.word.word, false);
    }

    if (!responseTimerEnabled) return undefined;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - shownAtRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [card, finished, responseTimerEnabled, speakWord]);

  const recordCard = useCallback(
    async (correct: boolean, choice: string | null) => {
      if (!card) return;
      const elapsedMs = Math.max(0, Date.now() - shownAtRef.current);
      const attempt: NextAttempt = {
        id: card.attemptId,
        sessionId: sessionIdRef.current,
        mode,
        senseId: card.sense.id,
        kind: card.kind,
        correct,
        day: NextDays.todayIso(),
        timeMs: Date.now(),
        choice,
        elapsedMs,
      };
      const { previous } = await recordNextAttempt(attempt, flashMastery, keepMistakesPermanently);
      setRecords((prev) => [...prev, { card, correct, choice, elapsedMs, previousProgress: previous }]);
      return previous;
    },
    [card, flashMastery, keepMistakesPermanently, mode],
  );

  const goNext = useCallback(() => {
    if (index + 1 >= cards.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
    }
  }, [cards.length, index]);

  const handleFlashAnswer = useCallback(
    async (remembered: boolean) => {
      if (!card) return;
      await recordCard(remembered, remembered ? 'know' : 'forgot');
      goNext();
    },
    [card, goNext, recordCard],
  );

  const handleChoice = useCallback(
    async (option: string) => {
      if (!card || !card.question || answered) return;
      const correctOption = card.question.options[card.question.answerIndex] ?? '';
      const ok = option === correctOption;
      setSelectedChoice(option);
      setLastCorrect(ok);
      setAnswered(true);
      await recordCard(ok, option);
    },
    [answered, card, recordCard],
  );

  const handleSpellSubmit = useCallback(async () => {
    if (!card || !card.question || answered) return;
    const raw = spellInput.trim();
    if (!raw) return;
    const ok = raw.toLowerCase() === card.question.target.trim().toLowerCase();
    setSelectedChoice(raw);
    setLastCorrect(ok);
    setAnswered(true);
    await recordCard(ok, raw);
  }, [answered, card, recordCard, spellInput]);

  const handleUndo = useCallback(async () => {
    if (records.length === 0 || finished) return;
    const last = records[records.length - 1]!;
    await undoNextAttempt(last.card.attemptId, last.card.sense.id, last.previousProgress);
    setRecords((prev) => prev.slice(0, -1));
    setIndex((i) => Math.max(0, i - 1));
  }, [finished, records]);

  const stats = useMemo(() => {
    const total = records.length;
    const correctCount = records.filter((r) => r.correct).length;
    const accuracy = total > 0 ? Math.round((correctCount * 100) / total) : 0;
    const avgSec =
      total > 0
        ? (records.reduce((acc, r) => acc + r.elapsedMs, 0) / total / 1000).toFixed(1)
        : '0.0';
    const wrongSenseIds = Array.from(
      new Set(records.filter((r) => !r.correct).map((r) => r.card.sense.id)),
    );
    return { total, correctCount, accuracy, avgSec, wrongSenseIds };
  }, [records]);

  if (finished) {
    return (
      <div className="next-session">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 style={{ fontSize: 20, fontWeight: 800 }}>
            {nextText(en, '本轮完成', 'Session Complete')}
          </h1>
          <button type="button" className="sub-action" onClick={onExit}>
            {nextText(en, '返回', 'Back')}
          </button>
        </div>

        <div className="next-hero">
          <div className="next-hero__eyebrow">{nextModeLabel(mode, en)}</div>
          <div className="next-hero__title">
            {stats.correctCount} / {stats.total}{' '}
            <span style={{ fontSize: 18, fontWeight: 600, opacity: 0.85 }}>
              ({stats.accuracy}%)
            </span>
          </div>
          <div className="next-result-grid">
            <div className="next-result-stat">
              <div className="next-result-stat__val">{stats.correctCount}</div>
              <div className="next-result-stat__lbl">{nextText(en, '答对', 'Correct')}</div>
            </div>
            <div className="next-result-stat">
              <div className="next-result-stat__val">{stats.accuracy}%</div>
              <div className="next-result-stat__lbl">{nextText(en, '正确率', 'Accuracy')}</div>
            </div>
            <div className="next-result-stat">
              <div className="next-result-stat__val">{stats.avgSec}s</div>
              <div className="next-result-stat__lbl">{nextText(en, '平均耗时', 'Avg. Time')}</div>
            </div>
            <div className="next-result-stat">
              <div className="next-result-stat__val">{stats.wrongSenseIds.length}</div>
              <div className="next-result-stat__lbl">{nextText(en, '待巩固', 'Missed')}</div>
            </div>
          </div>
          <div className="next-hero__actions">
            {stats.wrongSenseIds.length > 0 ? (
              <button
                type="button"
                className="next-btn-primary"
                onClick={() => onRetryMistakes(stats.wrongSenseIds)}
              >
                {nextText(
                  en,
                  `重练错题 (${stats.wrongSenseIds.length})`,
                  `Retry missed (${stats.wrongSenseIds.length})`,
                )}
              </button>
            ) : null}
            <button type="button" className="next-btn-ghost" onClick={onExit}>
              {nextText(en, '回到 Next 首页', 'Back to Next')}
            </button>
          </div>
        </div>

        {records.length > 0 ? (
          <div className="next-session__card">
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {nextText(en, '本轮明细', 'Attempt Breakdown')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {records.map((r, i) => (
                <div
                  key={`${r.card.attemptId}-${i}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '9px 12px',
                    borderRadius: 12,
                    background: 'var(--glass-soft)',
                    border: `1px solid ${r.correct ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>
                      {r.card.kind === 'PHRASE' && r.card.question
                        ? r.card.question.target
                        : r.card.word.word}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {r.card.question?.explanation || r.card.sense.definitionZh}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: r.correct ? '#10b981' : '#ef4444',
                      }}
                    >
                      {r.correct ? nextText(en, '正确', 'Correct') : nextText(en, '需巩固', 'Missed')}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {(r.elapsedMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (!card) return null;

  const isMultiSense = card.word.senses.length > 1;
  const senseIdx = Math.max(
    0,
    card.word.senses.findIndex((s) => s.id === card.sense.id),
  );
  const progress = cards.length > 0 ? (index + (answered ? 1 : 0)) / cards.length : 0;
  const phonetic = accent === 'UK' ? card.word.phoneticUk || card.word.phoneticUs : card.word.phoneticUs || card.word.phoneticUk;

  return (
    <div className="next-session">
      {/* 顶栏 */}
      <header className="next-session__top">
        <button type="button" className="sub-action" onClick={onExit}>
          <Icon name="arrowBack" size={16} aria-hidden /> {nextText(en, '退出', 'Exit')}
        </button>
        <div className="next-session__top-center">
          <div className="next-session__top-title">{nextModeLabel(mode, en)}</div>
          <div className="next-session__top-sub tabular">
            {index + 1} / {cards.length} · {nextKindLabel(card.kind, en)}
            {responseTimerEnabled ? ` · ${elapsedSec}s` : ''}
          </div>
        </div>
        <button
          type="button"
          className="sub-action"
          disabled={records.length === 0}
          onClick={() => void handleUndo()}
        >
          {nextText(en, '撤销', 'Undo')}
        </button>
      </header>

      <ProgressBar value={progress} />

      {ttsNotice ? (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 12,
            background: 'rgba(245, 158, 11, 0.14)',
            color: '#d97706',
            fontSize: 12.5,
          }}
        >
          {ttsNotice}
        </div>
      ) : null}

      <div className="next-session__card">
        <div className="next-session__meta-head">
          <span className="next-session__meta-text">
            {nextKindLabel(card.kind, en)}
            {isMultiSense
              ? ` · ${nextText(en, `多义 ${senseIdx + 1}/${card.word.senses.length}`, `Sense ${senseIdx + 1}/${card.word.senses.length}`)}`
              : ''}
            {card.sense.senseType === 'rare' ? ` · ${nextText(en, '熟词僻义', 'Rare')}` : ''}
          </span>
          {card.word.cefrLevel ? <span className="next-badge">{card.word.cefrLevel}</span> : null}
        </div>

        {/* ---------- 闪卡 ---------- */}
        {card.kind === 'FLASH' ? (
          <>
            <div
              className="next-flash-stage"
              style={{
                textAlign: 'center',
                transform: flashDragX !== 0 ? `translateX(${flashDragX}px) rotate(${Math.max(-10, Math.min(10, flashDragX / 28))}deg)` : undefined,
                boxShadow:
                  Math.abs(flashDragX) > 36
                    ? flashDragX > 0
                      ? 'inset 0 0 0 2px rgba(16,185,129,0.55)'
                      : 'inset 0 0 0 2px rgba(239,68,68,0.55)'
                    : undefined,
              }}
              onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
                if ((e.target as HTMLElement).closest('button')) return;
                flashDragRef.current = { active: true, startX: e.clientX, pointerId: e.pointerId };
              }}
              onPointerMove={(e: ReactPointerEvent<HTMLDivElement>) => {
                if (!flashDragRef.current.active || flashDragRef.current.pointerId !== e.pointerId) return;
                setFlashDragX(e.clientX - flashDragRef.current.startX);
              }}
              onPointerUp={(e: ReactPointerEvent<HTMLDivElement>) => {
                if (!flashDragRef.current.active || flashDragRef.current.pointerId !== e.pointerId) return;
                const dx = e.clientX - flashDragRef.current.startX;
                flashDragRef.current = { active: false, startX: 0, pointerId: null };
                setFlashDragX(0);
                if (flipped && dx > 90) {
                  void handleFlashAnswer(true);
                } else if (flipped && dx < -90) {
                  void handleFlashAnswer(false);
                } else if (Math.abs(dx) < 8) {
                  setFlipped((v) => !v);
                }
              }}
              onPointerCancel={() => {
                flashDragRef.current = { active: false, startX: 0, pointerId: null };
                setFlashDragX(0);
              }}
            >
              <div style={{ fontSize: 32, fontWeight: 800 }}>{card.word.word}</div>
              {phonetic ? (
                <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {phonetic}
                </div>
              ) : null}
              <button
                type="button"
                className="sub-action"
                style={{ marginTop: 10 }}
                onClick={() => speakWord(card.word.word, true)}
              >
                <Icon name="volumeUp" size={14} aria-hidden /> {nextText(en, '朗读', 'Speak')}
              </button>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 10 }}>
                {flipped
                  ? nextText(en, '左滑「忘了」· 右滑「认识」· 轻点翻回', 'Swipe left forgot · right know · tap flip')
                  : nextText(en, '轻点卡片查看英英释义', 'Tap card to reveal EN definition')}
              </div>
            </div>

            {!flipped ? (
              <button
                type="button"
                className="next-btn-primary"
                style={{ width: '100%' }}
                onClick={() => setFlipped(true)}
              >
                {nextText(en, '查看释义', 'Reveal Meaning')}
              </button>
            ) : (
              <>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 14,
                    background: 'var(--glass-soft)',
                    border: '1px solid var(--glass-stroke)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  {card.sense.partOfSpeech ? (
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#0284c7' }}>
                      {card.sense.partOfSpeech}
                    </div>
                  ) : null}
                  {card.sense.definitionEn ? (
                    <div style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.55 }}>
                      <NextLinkedDefinition
                        text={card.sense.definitionEn}
                        primaryCatalog={primaryCatalog}
                        secondaryCatalog={secondaryCatalog}
                        excludeWord={card.word.word}
                        onWordClick={onWordLookup}
                      />
                    </div>
                  ) : null}
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                    {card.sense.definitionZh}
                  </div>
                  {card.sense.examples[0] ? (
                    <div style={{ fontSize: 13, lineHeight: 1.55, paddingTop: 6, borderTop: '1px solid var(--glass-stroke)' }}>
                      <div>{card.sense.examples[0].en}</div>
                      <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                        {card.sense.examples[0].zh}
                      </div>
                    </div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="next-choice is-wrong"
                    style={{ textAlign: 'center', fontWeight: 700 }}
                    onClick={() => void handleFlashAnswer(false)}
                  >
                    {nextText(en, '忘了', 'Forgot')}
                  </button>
                  <button
                    type="button"
                    className="next-choice is-correct"
                    style={{ textAlign: 'center', fontWeight: 700 }}
                    onClick={() => void handleFlashAnswer(true)}
                  >
                    {nextText(en, '认识', 'Know')}
                  </button>
                </div>
              </>
            )}
          </>
        ) : null}

        {/* ---------- 客观选择题 ---------- */}
        {card.question &&
        (card.kind === 'MEANING' ||
          card.kind === 'LISTEN_MEANING' ||
          card.kind === 'LISTEN_WORD' ||
          card.kind === 'CLOZE_CHOICE' ||
          card.kind === 'PHRASE') ? (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {card.kind === 'LISTEN_MEANING' || card.kind === 'LISTEN_WORD' ? (
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                  <button
                    type="button"
                    className={`next-listen-orb${pulseAudio ? ' is-pulse' : ''}`}
                    aria-label={nextText(en, '播放发音', 'Play Audio')}
                    onAnimationEnd={() => setPulseAudio(false)}
                    onClick={() => speakWord(card.word.word, true)}
                  >
                    <Icon name="volumeUp" size={28} aria-hidden />
                  </button>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>
                    {nextText(en, '点击重播发音', 'Tap to replay audio')}
                  </div>
                  {card.kind === 'LISTEN_WORD' ? (
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 14, lineHeight: 1.55 }}>
                      <NextLinkedDefinition
                        text={card.question.prompt}
                        primaryCatalog={primaryCatalog}
                        secondaryCatalog={secondaryCatalog}
                        excludeWord={card.word.word}
                        onWordClick={onWordLookup}
                      />
                    </div>
                  ) : null}
                </div>
              ) : card.kind === 'CLOZE_CHOICE' ? (
                <div className="next-cloze-card">
                  <div className="next-cloze-sentence">
                    {renderClozeSentence(
                      card.question.prompt,
                      card.question.target,
                      answered ? card.question.target : selectedChoice || '______',
                      answered ? (lastCorrect ? 'correct' : 'wrong') : 'idle',
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="sub-action"
                      onClick={() => setShowClozeZh((v) => !v)}
                    >
                      {showClozeZh
                        ? nextText(en, '隐藏中文提示', 'Hide ZH Hint')
                        : nextText(en, '查看中文提示', 'Show ZH Hint')}
                    </button>
                  </div>
                  {showClozeZh && !answered ? (
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      {card.question.promptTranslation}
                    </div>
                  ) : null}
                </div>
              ) : card.kind === 'PHRASE' ? (
                <div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#0284c7', marginBottom: 6 }}>
                    {card.question.target}
                  </div>
                  <div style={{ fontSize: 15, lineHeight: 1.55 }}>{card.question.prompt}</div>
                </div>
              ) : (
                <div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>
                    {card.word.word}
                  </div>
                  <div style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                    {card.question.prompt}
                  </div>
                </div>
              )}
              {answered ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {card.question.promptTranslation}
                </div>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {card.choices.map((opt, optIdx) => {
                const isCorrectOpt = opt === card.question!.options[card.question!.answerIndex];
                const isPicked = selectedChoice === opt;
                const cls = answered
                  ? isCorrectOpt
                    ? 'next-choice is-correct'
                    : isPicked
                      ? 'next-choice is-wrong'
                      : 'next-choice'
                  : 'next-choice';
                const zhHint =
                  answered && primaryCatalog ? primaryCatalog.choiceTranslation(card.question!, opt) : null;
                const letter = ['A', 'B', 'C', 'D', 'E', 'F'][optIdx] ?? String(optIdx + 1);
                return (
                  <button
                    key={opt}
                    type="button"
                    className={cls}
                    disabled={answered}
                    onClick={() => void handleChoice(opt)}
                  >
                    <span className="next-choice__letter" aria-hidden="true">
                      {letter}
                    </span>
                    <span className="next-choice__body">
                      <span>{opt}</span>
                      {zhHint ? (
                        <span className="next-choice__zh">{zhHint}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>

            {answered ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: lastCorrect ? '#10b981' : '#ef4444' }}>
                  {lastCorrect
                    ? nextText(en, '回答正确', 'Correct!')
                    : `${nextText(en, '正确答案：', 'Answer: ')}${card.question.explanation}`}
                </div>
                <button type="button" className="next-btn-primary" onClick={goNext}>
                  {index + 1 >= cards.length ? nextText(en, '查看结算', 'Finish') : nextText(en, '下一题', 'Next')}
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {/* ---------- 例句填空拼写 ---------- */}
        {card.question && card.kind === 'CLOZE_SPELL' ? (
          <>
            <div className="next-cloze-card">
              <div className="next-cloze-sentence">
                {renderClozeSentence(
                  card.question.prompt,
                  card.question.target,
                  answered ? card.question.target : spellInput.trim() || '______',
                  answered ? (lastCorrect ? 'correct' : 'wrong') : 'idle',
                )}
              </div>
              <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                {card.question.promptTranslation}
              </div>
              {hintLevel > 0 && !answered ? (
                <div className="next-spell-hint">
                  {buildSpellHint(card.question.target, hintLevel)}
                </div>
              ) : null}
            </div>
            <input
              type="text"
              value={spellInput}
              disabled={answered}
              onChange={(e) => setSpellInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (answered) goNext();
                  else void handleSpellSubmit();
                }
              }}
              placeholder={nextText(en, '输入完整单词', 'Type the missing word')}
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid var(--glass-stroke)',
                background: 'var(--glass-soft)',
                color: 'var(--text-primary)',
                fontSize: 16,
              }}
            />
            {!answered ? (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="sub-action"
                  onClick={() => {
                    const maxLetters = Math.max(1, card.question!.target.replace(/[^A-Za-z]/g, '').length - 1);
                    setHintLevel((h) => Math.min(maxLetters, h + 1));
                  }}
                >
                  {hintLevel === 0
                    ? nextText(en, '渐进字母提示', 'Letter Hint')
                    : nextText(en, `再显示 1 位 (${hintLevel})`, `Reveal +1 (${hintLevel})`)}
                </button>
                <button
                  type="button"
                  className="next-btn-primary"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => void handleSpellSubmit()}
                >
                  {nextText(en, '提交', 'Check')}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: lastCorrect ? '#10b981' : '#ef4444' }}>
                  {lastCorrect
                    ? nextText(en, '拼写正确！', 'Correct!')
                    : `${nextText(en, '正确答案：', 'Answer: ')}${card.question.target}`}
                </div>
                <button type="button" className="next-btn-primary" onClick={goNext}>
                  {index + 1 >= cards.length ? nextText(en, '查看结算', 'Finish') : nextText(en, '下一题', 'Next')}
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
