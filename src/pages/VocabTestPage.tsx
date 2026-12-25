import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  EmptyState,
  FrostedCircleButton,
  GlassCard,
  HeroGradientCard,
  PillBadge,
  ProgressBar,
  SubScreenTopBar,
} from '../components/ui';
import { wordPhonetic, type Word } from '../domain';
import { getAppState, setNotice, useAppState } from '../data/store';
import { visibleWordsOfBook } from '../data/selectors';
import { speak, ttsSupported } from '../data/tts';
import { useGoBack } from './secondary/useGoBack';
import { safePercent } from './secondary/texts';
import './secondary.css';

const SAMPLE_SIZE = 30;

function shuffleTake(words: Word[], size: number): Word[] {
  const arr = words.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr.slice(0, Math.min(size, arr.length));
}

export default function VocabTestPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/review');

  const book = useMemo(() => {
    const selected = state.books.find((b) => b.id === state.settings.selectedBookId);
    return selected ?? state.books[0] ?? null;
  }, [state.books, state.settings.selectedBookId]);
  const bookId = book?.id ?? 0;

  const poolLength = useMemo(() => visibleWordsOfBook(state, bookId).length, [state, bookId]);

  const [sample, setSample] = useState<Word[]>(() => {
    const words = visibleWordsOfBook(getAppState(), bookId);
    return shuffleTake(words, SAMPLE_SIZE);
  });
  const [totalPool, setTotalPool] = useState<number>(() => visibleWordsOfBook(getAppState(), bookId).length);
  const [index, setIndex] = useState(0);
  const [knownCount, setKnownCount] = useState(0);
  const [version, setVersion] = useState(0);
  const sampleKeyRef = useRef(`${bookId}:${poolLength}`);

  const startNew = useCallback(() => {
    const words = visibleWordsOfBook(getAppState(), bookId);
    const picked = shuffleTake(words, SAMPLE_SIZE);
    setSample(picked);
    setTotalPool(words.length);
    setIndex(0);
    setKnownCount(0);
    setVersion((v) => v + 1);
  }, [bookId]);

  // 仅在切换词库或词库可见词数变化（如屏蔽/恢复）时重新抽样；答题过程中的通知不会重置测试。
  useEffect(() => {
    const key = `${bookId}:${poolLength}`;
    if (sampleKeyRef.current === key) return;
    sampleKeyRef.current = key;
    startNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, poolLength]);

  const total = sample.length;
  const finished = total > 0 && index >= total;
  const current = !finished && index < total ? sample[index]! : null;
  const accent = state.settings.accent;
  const canSpeak = state.settings.ttsEnabled && ttsSupported();

  const answer = useCallback(
    (known: boolean) => {
      if (index >= total) return;
      if (known) setKnownCount((c) => c + 1);
      setIndex((i) => i + 1);
    },
    [index, total],
  );

  // 键盘操作：← 不认识 / → 认识（页面内无输入框，避免与表单冲突）。
  useEffect(() => {
    if (finished || total === 0) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        answer(false);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        answer(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answer, finished, total]);

  const handleSpeak = useCallback(() => {
    if (!current) return;
    speak(current.word, {
      accent,
      rate: state.settings.speechRate,
      force: true,
      onError: (msg) => setNotice(msg),
    });
  }, [accent, current, state.settings.speechRate]);

  const estimated = total > 0 ? Math.floor(totalPool * (knownCount / total)) : 0;
  const knownPct = safePercent(knownCount, total);

  return (
    <div className="page sec-page sec-page--narrow">
      <div className="page-inner sec-inner sec-inner--narrow">
        <SubScreenTopBar
          title="词汇量自测"
          subtitle={book ? `当前词库：${book.name}` : '按当前词库抽样'}
          onBack={goBack}
        />

        {total === 0 ? (
          <div className="sec-empty-wrap">
            <EmptyState
              icon="book"
              title="当前词库暂无足够词条"
              description="当前词库没有可测试的单词（可能全部被屏蔽）。切换词库或导入词汇表后再试；只要词库中有单词，就会按实际数量抽样。"
              action={
                <div className="sec-empty-actions">
                  <Button variant="outline" icon="book" onClick={() => navigate('/library')}>
                    去词库
                  </Button>
                  <Button variant="primary" icon="cloudUpload" onClick={() => navigate('/import')}>
                    导入词汇表
                  </Button>
                </div>
              }
            />
          </div>
        ) : finished ? (
          <div className="vtest-result">
            <HeroGradientCard className="vtest-result-hero">
              <p className="hero-card__eyebrow">估算词汇量</p>
              <p className="vtest-result__value" role="status" aria-live="polite">
                <span className="tabular">{estimated}</span>{' '}
                <span className="vtest-result__unit">词</span>
              </p>
              <p className="hero-card__sub">
                样本 {total} 词中认识 {knownCount} 词（当前词库总计 {totalPool} 词）
              </p>
              <div
                className="vtest-result__bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={knownPct}
                aria-label={`样本认识率 ${knownPct}%`}
              >
                <div className="vtest-result__bar-fill" style={{ width: `${Math.max(2, knownPct)}%` }} />
              </div>
            </HeroGradientCard>

            <div className="vtest-result__stats" aria-label="测试明细">
              <div className="vtest-stat">
                <span className="vtest-stat__label">样本量</span>
                <span className="vtest-stat__value tabular">{total} 词</span>
              </div>
              <div className="vtest-stat">
                <span className="vtest-stat__label">认识</span>
                <span className="vtest-stat__value tabular">{knownCount} 词</span>
              </div>
              <div className="vtest-stat">
                <span className="vtest-stat__label">认识率</span>
                <span className="vtest-stat__value tabular">{knownPct}%</span>
              </div>
              <div className="vtest-stat">
                <span className="vtest-stat__label">词库总量</span>
                <span className="vtest-stat__value tabular">{totalPool} 词</span>
              </div>
            </div>

            <p className="vtest-result__note">
              估算方法：词库总量 × 样本认识率，向下取整。抽样 30 词、逐词自评，结果仅供粗略参考；多测几次可减少偶然波动。
            </p>

            <div className="vtest-result__actions">
              <Button variant="outline" size="lg" icon="refresh" onClick={startNew}>
                再测一次
              </Button>
              <Button variant="primary" size="lg" icon="checkCircle" onClick={goBack}>
                完成
              </Button>
            </div>
          </div>
        ) : current ? (
          <div className="vtest-shell">
            <div className="vtest-head">
              <div className="vtest-progress-row">
                <span className="vtest-count">
                  第 <span className="tabular">{index + 1}</span> / <span className="tabular">{total}</span> 词
                </span>
                <span className="vtest-known">
                  已认识 <span className="tabular">{knownCount}</span> 词
                </span>
              </div>
              <ProgressBar
                value={(index + 1) / total}
                label={`测试进度：第 ${index + 1} / ${total} 词`}
                thick
              />
              <p className="vtest-tip">逐词判断是否认识，不必纠结拼写与用法</p>
            </div>

            <GlassCard className="vtest-card" key={`${version}-${current.id}-${index}`}>
              <span className="vtest-card__glow" aria-hidden />
              <span className="vtest-card__eyebrow">看到这个单词，你认识吗？</span>
              <p className="vtest-card__word" lang="en">
                {current.word}
              </p>
              <div className="vtest-card__phon">
                {wordPhonetic(current, accent) ? (
                  <PillBadge tone="neutral" className="vtest-ipa">
                    <span lang="en">/{wordPhonetic(current, accent)}/</span>
                  </PillBadge>
                ) : (
                  <span className="vtest-nophon">暂无音标</span>
                )}
                {canSpeak ? (
                  <FrostedCircleButton
                    icon="volumeUp"
                    label={`朗读 ${current.word}`}
                    onClick={handleSpeak}
                    title="朗读发音"
                  />
                ) : null}
              </div>
            </GlassCard>

            <div className="vtest-actions">
              <Button
                variant="outline"
                size="lg"
                icon="close"
                block
                onClick={() => answer(false)}
                aria-label="不认识，下一词"
              >
                不认识
              </Button>
              <Button
                variant="primary"
                size="lg"
                icon="checkCircle"
                block
                onClick={() => answer(true)}
                aria-label="认识，下一词"
              >
                认识
              </Button>
            </div>
            <p className="vtest-hint">
              凭第一印象判断即可；键盘 <kbd>←</kbd> 不认识 / <kbd>→</kbd> 认识。
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
