/**
 * 答题区主体（对齐 Android `PracticeSessionScreen.kt` 的题目卡 / 选项 / 拼写 / 反馈 / ExtraCards / 自评）。
 * 由 SessionPage 负责滚动容器、底部操作条与键盘事件。
 */

import {
  ACCENT_META,
  PRACTICE_MODE_META,
  QuizEngine,
  REVIEW_RATINGS,
  REVIEW_RATING_META,
  exampleEn,
  exampleZh,
  hasExample,
  hasPhrase,
  meaningWithPos,
  modeNeedsTts,
  phraseEn,
  phraseZh,
  wordPhonetic,
  type QuizItem,
  type Word,
} from '../../domain';
import type { RefObject } from 'react';
import {
  ConfusableComparisonCard,
  PhraseFamilyCard,
  RareMeaningComparisonCard,
  WordNoteBanner,
} from '../../components/ExtraCards';
import { Icon } from '../../components/icons';
import { Button, GlassCard, PillBadge } from '../../components/ui';
import {
  canMarkTooEasy,
  canShowSpeakButton,
  revealsAnswerBeforeAnswer,
  type PracticeSession,
  type SessionState,
} from '../../practice/session';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function renderPromptText(prompt: string) {
  const parts = prompt.split(/(_{4,})/g);
  return parts.map((part, index) =>
    /^_{4,}$/.test(part) ? (
      <mark key={index} className="quiz-blank">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function elapsedText(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

export interface QuizBodyProps {
  session: PracticeSession;
  state: SessionState;
  item: QuizItem;
  onEditNote: (word: Word) => void;
  feedbackRef?: RefObject<HTMLDivElement | null>;
}

export function QuizBody({ session, state, item, onEditNote, feedbackRef }: QuizBodyProps) {
  const w = item.word;
  const accentLabel = ACCENT_META[state.accent].label;
  const ipa = wordPhonetic(w, state.accent);
  const isPhrase = item.mode === 'PHRASE_DISTINCTION' || item.mode === 'COLLOCATION';
  const isRare = item.mode === 'RARE_MEANING';
  const needsTts = modeNeedsTts(item.mode);
  // 审计 F-01：透题模式（ZH_EN / CONFUSABLE / EX_SPELL 等）答前不显示音标与朗读按钮，答后再显示。
  const showIpa =
    !needsTts && ipa.length > 0 && (!revealsAnswerBeforeAnswer(item.mode) || state.answered);
  const isFast = QuizEngine.isFast(state.lastElapsedMs, state.lastCorrect);
  const lastRecord = state.records.length > 0 ? state.records[state.records.length - 1] : null;
  const secText = elapsedText(state.lastElapsedMs);
  const hintText = QuizEngine.hint(item.answer);
  // 听音题的大框已提供「点这里再听一遍」，不再重复显示小号「朗读发音」按钮（审计 F-24）。
  const canSpeak = canShowSpeakButton(state) && !needsTts;
  const canTooEasy = canMarkTooEasy(state);
  const feedbackTitle = state.lastCorrect
    ? isFast
      ? `回答正确 · ${secText} 秒答`
      : '回答正确'
    : `正确答案：${item.answer}`;

  const promptLang =
    item.mode === 'EN_ZH' || item.mode === 'CONFUSABLE' || item.mode === 'FLASHCARD' ? 'en' : undefined;

  return (
    <div className="quiz-body">
      {/* ------------------------------ 题目卡 ------------------------------ */}
      <GlassCard className="quiz-card">
        <div className="quiz-card__badges">
          {isPhrase ? (
            <PillBadge tone="brand" icon="book">
              词组辨析
            </PillBadge>
          ) : isRare ? (
            <PillBadge tone="warm" icon="grade">
              熟词僻义 · 选生僻义
            </PillBadge>
          ) : (
            <>
              {w.pos.trim() && item.mode !== 'FORM' ? (
                <PillBadge tone="neutral">{w.pos}</PillBadge>
              ) : null}
              <PillBadge tone="brand">{accentLabel}</PillBadge>
            </>
          )}
        </div>

        {needsTts ? (
          <button
            type="button"
            className="quiz-listen"
            onClick={() => session.speakCurrent()}
            aria-label="点读题目发音"
          >
            <span className="quiz-listen__icon" aria-hidden>
              <Icon name="volumeUp" size={24} />
            </span>
            <span className="quiz-listen__text">{item.prompt}</span>
            <span className="quiz-listen__hint">点击再听一遍</span>
          </button>
        ) : (
          <div
            className={`quiz-prompt${item.longPrompt ? ' quiz-prompt--long' : ''}`}
            lang={promptLang}
          >
            {renderPromptText(item.prompt)}
          </div>
        )}

        {showIpa ? <div className="quiz-ipa">/{ipa}/</div> : null}

        {canSpeak || canTooEasy ? (
          <div className="quiz-tools">
            {canSpeak ? (
              <button
                type="button"
                className="session-chip-btn session-chip-btn--brand"
                onClick={() => session.speakCurrent()}
                aria-label="朗读发音"
              >
                <Icon name="volumeUp" size={16} aria-hidden />
                朗读发音
              </button>
            ) : null}
            {canTooEasy ? (
              <button
                type="button"
                className="session-chip-btn"
                onClick={() => session.markKnownAndSkip()}
                title="标记为已掌握（计入「已学过」，不进入「已屏蔽单词」；不提供撤销）"
              >
                太简单，不再练
              </button>
            ) : null}
          </div>
        ) : null}
      </GlassCard>

      {/* ------------------------------ 作答区 ------------------------------ */}
      {!item.spell ? (
        <div className="quiz-options" role="group" aria-label="选项">
          {item.options.map((option, idx) => {
            const letter = OPTION_LETTERS[idx] ?? String(idx + 1);
            const isCorrectOpt = idx === item.correctOption;
            const isPicked = idx === state.selectedOption;
            const answered = state.answered;
            const stateName = !answered ? 'idle' : isCorrectOpt ? 'correct' : isPicked ? 'wrong' : 'dim';
            const extra = answered && state.revealOptionMeanings ? item.optionMeanings[idx] : '';
            let ariaLabel = `选项 ${letter}：${option}`;
            if (answered && isCorrectOpt) ariaLabel += '，正确答案';
            else if (answered && isPicked) ariaLabel += '，你的选择';
            return (
              <button
                key={`${item.word.id}:${idx}`}
                type="button"
                className="quiz-option"
                data-state={stateName}
                disabled={answered}
                onClick={() => session.submitOption(idx)}
                aria-label={ariaLabel}
                aria-keyshortcuts={`${idx + 1} ${letter}`}
              >
                <span className="quiz-option__letter" aria-hidden>
                  {letter}
                </span>
                <span className="quiz-option__body">
                  <span className="quiz-option__text">{option}</span>
                  {extra && extra.trim() ? (
                    <span className="quiz-option__extra">{extra}</span>
                  ) : null}
                </span>
                {answered && (isCorrectOpt || isPicked) ? (
                  <Icon
                    name={isCorrectOpt ? 'checkCircle' : 'close'}
                    size={20}
                    className="quiz-option__mark"
                    aria-hidden
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="spell-area">
          <label className="spell-field">
            <span className="sr-only">拼写输入</span>
            <input
              className="spell-input"
              data-state={
                !state.answered ? 'idle' : state.lastCorrect ? 'correct' : 'wrong'
              }
              type="text"
              value={state.spellInput}
              placeholder="在这里输入英文"
              onChange={(e) => session.updateSpellInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (state.answered) session.nextQuestion();
                  else session.submitSpell();
                }
              }}
              disabled={state.answered}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={80}
              aria-label="在这里输入英文"
              aria-invalid={state.answered && !state.lastCorrect ? true : undefined}
            />
          </label>

          {!state.answered ? (
            <div className="spell-tools">
              {state.showHint ? (
                <div className="spell-hint" role="status" aria-label={`首字母提示：${hintText}`}>
                  <span className="spell-hint__label">提示</span>
                  <code className="spell-hint__code">{hintText}</code>
                </div>
              ) : (
                <button
                  type="button"
                  className="spell-hint-btn"
                  onClick={() => session.revealHint()}
                >
                  <Icon name="sparkle" size={15} aria-hidden />
                  显示首字母提示
                </button>
              )}
              <Button
                variant="primary"
                size="md"
                onClick={() => session.submitSpell()}
                disabled={state.spellInput.trim().length === 0}
                className="spell-submit"
              >
                提交
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {/* ------------------------------ 反馈区 ------------------------------ */}
      {state.answered ? (
        <div className="session-feedback" ref={feedbackRef}>
          <GlassCard
            className={`feedback-card ${state.lastCorrect ? 'is-correct' : 'is-wrong'}`}
            data-correct={state.lastCorrect ? 'true' : 'false'}
          >
            <div className="feedback-card__head">
              <span className="feedback-card__icon" aria-hidden>
                <Icon name={state.lastCorrect ? 'checkCircle' : 'close'} size={22} />
              </span>
              <div className="feedback-card__headtext">
                <div className="feedback-card__title">{feedbackTitle}</div>
                <div className="feedback-card__meta">
                  <span>用时 {secText}</span>
                  {state.lastCorrect ? (
                    isFast ? (
                      <span>3 秒内答对</span>
                    ) : null
                  ) : (
                    <span>你的作答：{lastRecord?.userAnswer || '—'}</span>
                  )}
                </div>
              </div>
            </div>

            {state.spellDiagnosis && state.spellDiagnosis.trim() ? (
              <div className="feedback-card__diag">
                <PillBadge tone="warm" icon="note">
                  拼写诊断：{state.spellDiagnosis}
                </PillBadge>
              </div>
            ) : null}

            <div className="feedback-word">
              <span className="feedback-word__en" lang="en">
                {w.word}
              </span>
              <span className="feedback-word__meaning">{meaningWithPos(w)}</span>
            </div>

            {hasPhrase(w) ? (
              <div className="feedback-card__phrase">
                <PillBadge tone="neutral" icon="book">
                  搭配：{phraseEn(w)} {phraseZh(w)}
                </PillBadge>
              </div>
            ) : null}

            {hasExample(w) ? (
              <div className="example-block">
                <span className="example-block__bar" aria-hidden />
                <div className="example-block__body">
                  <div className="example-block__en" lang="en">
                    {exampleEn(w)}
                  </div>
                  {exampleZh(w) ? (
                    <div className="example-block__zh">{exampleZh(w)}</div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {w.id > 0 ? (
              <WordNoteBanner note={w.note} onEdit={() => onEditNote(w)} />
            ) : null}
          </GlassCard>

          {item.collocation ? (
            <GlassCard padded soft>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand)' }}>
                  完整搭配 · {item.collocation.en}
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {item.collocation.zh}
                </span>
              </div>
              {item.collocation.tip ? (
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55, margin: 0 }}>
                  {item.collocation.tip}
                </p>
              ) : null}
            </GlassCard>
          ) : null}

          {item.phraseGroup ? (
            <PhraseFamilyCard
              group={item.phraseGroup}
              correctPhrase={item.answer}
              pickedPhrase={
                state.selectedOption >= 0 ? item.options[state.selectedOption] ?? null : null
              }
              onSpeak={(text) => session.speakText(text)}
            />
          ) : null}

          {item.rareEntry ? (
            <RareMeaningComparisonCard
              entry={item.rareEntry}
              onSpeak={(text) => session.speakText(text)}
            />
          ) : null}

          {state.confusedWord ? (
            <ConfusableComparisonCard
              target={w}
              distractor={state.confusedWord}
              accent={state.accent}
              title={!state.lastCorrect ? '易混干扰词辨析' : '形近易混词对比'}
              targetLabel={!state.lastCorrect ? '正确答案' : '当前词'}
              distractorLabel={
                state.lastCorrect ? '易混词' : item.spell ? '误拼为' : '误选项'
              }
              onSpeak={(text) => session.speakText(text)}
            />
          ) : null}

          {state.selfRatingEnabled ? (
            <div className="self-rating" role="group" aria-label="答题后自评">
              <span className="self-rating__label">自评</span>
              {REVIEW_RATINGS.map((rating) => {
                const selected = state.selfRated === rating;
                return (
                  <button
                    key={rating}
                    type="button"
                    className={`self-rating__btn${selected ? ' is-selected' : ''}`}
                    onClick={() => session.rateSelf(rating)}
                    aria-pressed={selected}
                    title={REVIEW_RATING_META[rating].label}
                  >
                    {REVIEW_RATING_META[rating].label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default QuizBody;
