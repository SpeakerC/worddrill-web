import { useMemo, type ReactNode } from 'react';
import {
  meaningWithPos,
  wordPhonetic,
  type Accent,
  type PhraseGroup,
  type RareMeaningEntry,
  type Word,
} from '../domain/models';
import { Icon } from './icons';

/* -------------------------------------------------------------------------- */
/* LCS spelling diff                                                          */
/* -------------------------------------------------------------------------- */

function buildDiffNodes(raw: string, keep: boolean[], side: 'target' | 'distractor'): ReactNode[] {
  const chars = Array.from(raw);
  return chars.map((ch, idx) => {
    if (idx < keep.length && keep[idx]) return <span key={idx}>{ch}</span>;
    return (
      <mark key={idx} className={side === 'target' ? 'is-target' : 'is-distractor'}>
        {ch}
      </mark>
    );
  });
}

function diffPair(first: string, second: string): [ReactNode[], ReactNode[]] {
  const a = Array.from(first.toLowerCase());
  const b = Array.from(second.toLowerCase());
  const m = a.length;
  const n = b.length;
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? 1 + lcs[i + 1][j + 1] : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const keepA = new Array<boolean>(m).fill(false);
  const keepB = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      keepA[i] = true;
      keepB[j] = true;
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return [buildDiffNodes(first, keepA, 'target'), buildDiffNodes(second, keepB, 'distractor')];
}

/* -------------------------------------------------------------------------- */
/* Confusable comparison                                                      */
/* -------------------------------------------------------------------------- */

export function ConfusableComparisonCard({
  target,
  distractor,
  accent,
  onSpeak,
  title = '易混词对比辨析',
  targetLabel = '目标词',
  distractorLabel = '易混词',
}: {
  target: Word;
  distractor: Word;
  accent: Accent;
  onSpeak: (text: string) => void;
  title?: string;
  targetLabel?: string;
  distractorLabel?: string;
}) {
  const [targetNodes, distractorNodes] = useMemo(
    () => diffPair(target.word, distractor.word),
    [target.word, distractor.word],
  );
  const targetIpa = wordPhonetic(target, accent);
  const distractorIpa = wordPhonetic(distractor, accent);

  return (
    <div className="extra-card" aria-label={`${title}：${target.word} 与 ${distractor.word}`}>
      <div className="extra-card__head">
        <span className="extra-card__title">
          <Icon name="compare" size={16} aria-hidden />
          {title}
        </span>
        <span className="pill-badge" data-tone="brand">
          拼写差异已标亮
        </span>
      </div>
      <div className="extra-card__grid">
        <div className="compare-col compare-col--target">
          <div className="compare-col__head">
            <span className="compare-col__role compare-col__role--target">{targetLabel}</span>
            <button
              type="button"
              className="compare-col__speak"
              onClick={() => onSpeak(target.word)}
              aria-label={`朗读 ${target.word}`}
            >
              <Icon name="volumeUp" size={15} aria-hidden />
            </button>
          </div>
          <div className="compare-col__word">{targetNodes}</div>
          {targetIpa ? <div className="compare-col__ipa">/{targetIpa}/</div> : null}
          <div className="compare-col__meaning">{meaningWithPos(target)}</div>
          {target.note ? <div className="compare-col__note">注：{target.note}</div> : null}
        </div>
        <div className="compare-col compare-col--distractor">
          <div className="compare-col__head">
            <span className="compare-col__role compare-col__role--distractor">{distractorLabel}</span>
            <button
              type="button"
              className="compare-col__speak"
              onClick={() => onSpeak(distractor.word)}
              aria-label={`朗读 ${distractor.word}`}
            >
              <Icon name="volumeUp" size={15} aria-hidden />
            </button>
          </div>
          <div className="compare-col__word">{distractorNodes}</div>
          {distractorIpa ? <div className="compare-col__ipa">/{distractorIpa}/</div> : null}
          <div className="compare-col__meaning">{meaningWithPos(distractor)}</div>
          {distractor.note ? <div className="compare-col__note">注：{distractor.note}</div> : null}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Phrase family comparison                                                   */
/* -------------------------------------------------------------------------- */

export function PhraseFamilyCard({
  group,
  correctPhrase,
  pickedPhrase,
  onSpeak,
}: {
  group: PhraseGroup;
  correctPhrase: string;
  pickedPhrase?: string | null;
  onSpeak: (text: string) => void;
}) {
  return (
    <div className="extra-card" aria-label={`「${group.head}」同族易混词组对比`}>
      <div className="extra-card__head">
        <span className="extra-card__title">「{group.head}」同族易混词组对比</span>
        <span className="pill-badge" data-tone="brand">
          共 {group.items.length} 组
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {group.items.map((entry) => {
          const isCorrect = entry.en === correctPhrase;
          const isWrongPick = !isCorrect && entry.en === pickedPhrase;
          return (
            <div
              key={entry.en}
              className={`phrase-row${isCorrect ? ' is-correct' : isWrongPick ? ' is-wrong' : ''}`}
            >
              <div className="phrase-row__body">
                <div className="phrase-row__en">
                  {entry.en}
                  {isCorrect ? ' · 正确' : isWrongPick ? ' · 你的选择' : ''}
                </div>
                <div className="phrase-row__zh">{entry.zh}</div>
              </div>
              <button
                type="button"
                className="phrase-row__speak"
                onClick={() => onSpeak(entry.en)}
                aria-label={`朗读 ${entry.en}`}
              >
                <Icon name="volumeUp" size={16} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Rare meaning comparison                                                    */
/* -------------------------------------------------------------------------- */

export function RareMeaningComparisonCard({
  entry,
  onSpeak,
}: {
  entry: RareMeaningEntry;
  onSpeak: (text: string) => void;
}) {
  return (
    <div className="extra-card" aria-label={`熟词僻义辨析 · ${entry.word}`}>
      <div className="extra-card__head">
        <span className="extra-card__title">熟词僻义辨析 · {entry.word}</span>
        <button
          type="button"
          className="compare-col__speak"
          onClick={() => onSpeak(entry.word)}
          aria-label={`朗读 ${entry.word}`}
        >
          <Icon name="volumeUp" size={16} aria-hidden />
        </button>
      </div>
      <div className="rare-grid">
        <div className="rare-col">
          <span className="rare-col__label">常见义</span>
          <div className="rare-col__text">{entry.common}</div>
        </div>
        <div className="rare-col rare-col--rare">
          <span className="rare-col__label">本句僻义</span>
          <div className="rare-col__text">{entry.rareWithPos}</div>
        </div>
      </div>
      {entry.exEn ? (
        <div className="rare-example">
          <div className="rare-example__bar" />
          <div>
            <div className="rare-example__en">{entry.exEn}</div>
            {entry.exZh ? <div className="rare-example__zh">{entry.exZh}</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Word note banner                                                           */
/* -------------------------------------------------------------------------- */

export function WordNoteBanner({
  note,
  onEdit,
  readOnly,
}: {
  note: string;
  onEdit?: () => void;
  readOnly?: boolean;
}) {
  const hasNote = note.trim().length > 0;
  const content = (
    <>
      <span className="word-note__bar" aria-hidden />
      <span className="word-note__body">
        <span className="word-note__label">个人笔记 / 助记</span>
        {hasNote ? (
          <span className="word-note__text">{note}</span>
        ) : (
          <span className="word-note__placeholder">记录词根词缀、熟词僻义或易错点…</span>
        )}
      </span>
      <Icon name="note" size={18} className="word-note__icon" aria-hidden />
    </>
  );

  if (readOnly || !onEdit) {
    return <div className={`word-note${hasNote ? ' has-note' : ''}`}>{content}</div>;
  }
  return (
    <button
      type="button"
      className={`word-note${hasNote ? ' has-note' : ''}`}
      onClick={onEdit}
      aria-label={hasNote ? '编辑助记笔记' : '添加助记笔记'}
    >
      {content}
    </button>
  );
}