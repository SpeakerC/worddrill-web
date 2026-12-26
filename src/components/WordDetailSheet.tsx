import { useEffect, useMemo, useState } from 'react';
import {
  Confuse,
  meaningWithPos,
  wordPhonetic,
  type Accent,
  type Word,
} from '../domain';
import { useAppState, setExample, setNote, toggleStar, setBlocked } from '../data/store';
import { parseSmartParseUrls } from '../data/settings';
import { ExampleClient } from '../data/smartParser';
import { speak } from '../data/tts';
import { BottomSheet, SheetActionRow, WordNoteDialog } from './BottomSheet';
import { ConfusableComparisonCard, WordNoteBanner } from './ExtraCards';
import { Icon } from './icons';
import { FrostedCircleButton, PillBadge, PillChoiceChip } from './ui';

export interface WordDetailSheetProps {
  word: Word | null;
  accent: Accent;
  onClose: () => void;
  onPractice: (word: Word) => void;
  onBlocked: (word: Word) => void;
  onNotice: (message: string) => void;
}

/**
 * 单词详情底部卡片（对应 Android `LibraryScreen` 的 `detailWord` 弹层）：
 * 双音标 / 发音 / 星标 / 释义 / 搭配 / 例句（可 AI 生成）/ 助记笔记 / 形近易混词对比 / 屏蔽 / 练这个词。
 */
export default function WordDetailSheet({
  word,
  accent,
  onClose,
  onPractice,
  onBlocked,
  onNotice,
}: WordDetailSheetProps) {
  const state = useAppState();
  const settings = state.settings;
  const live = useMemo(
    () => (word ? state.words.find((w) => w.id === word.id) ?? word : null),
    [state.words, word],
  );
  const [editingNote, setEditingNote] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [confirmingAi, setConfirmingAi] = useState(false);
  const [selectedConfusableId, setSelectedConfusableId] = useState<number | null>(null);

  useEffect(() => {
    setEditingNote(false);
    setGenerating(false);
    setConfirmingAi(false);
    setSelectedConfusableId(null);
  }, [word?.id]);

  const confusables = useMemo(() => {
    if (!live) return [];
    const candidates = state.words.filter((w) => w.bookId === live.bookId && !w.blocked);
    try {
      return Confuse.findConfusables(live, candidates, 3);
    } catch {
      return [];
    }
  }, [live, state.words]);

  useEffect(() => {
    if (confusables.length === 0) {
      setSelectedConfusableId(null);
      return;
    }
    setSelectedConfusableId((prev) =>
      prev !== null && confusables.some((c) => c.id === prev) ? prev : confusables[0]!.id,
    );
  }, [confusables]);

  const selectedConfusable = useMemo(
    () => confusables.find((c) => c.id === selectedConfusableId) ?? confusables[0] ?? null,
    [confusables, selectedConfusableId],
  );

  if (!live) return null;

  const us = live.phoneticUs;
  const uk = live.phoneticUk;
  const ipa = wordPhonetic(live, accent);
  const exampleEn = live.example.split('||')[0]?.trim() ?? '';
  const exampleZh = live.example.includes('||') ? live.example.slice(live.example.indexOf('||') + 2).trim() : '';
  const phraseEn = live.phrases.split('=')[0]?.trim() ?? '';
  const phraseZh = live.phrases.includes('=') ? live.phrases.slice(live.phrases.indexOf('=') + 1).trim() : '';
  const displayMeaning = live.pos.trim() ? live.meaning : meaningWithPos(live);

  const handleSpeak = (text: string) => {
    speak(text, {
      accent,
      rate: settings.speechRate,
      force: true,
      onError: (msg) => onNotice(msg),
    });
  };

  const handleGenerateExample = async () => {
    if (generating) return;
    setConfirmingAi(false);
    setGenerating(true);
    try {
      const urls = parseSmartParseUrls(settings.smartParseUrl);
      const ex = await ExampleClient.fetch(urls, live.word, meaningWithPos(live));
      await setExample(live.id, ex.en, ex.zh);
      onNotice('已生成双语例句并保存');
    } catch (err) {
      onNotice(`例句生成失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleBlock = async () => {
    await setBlocked(live.id, true);
    onBlocked(live);
  };

  return (
    <>
      <BottomSheet
        open={word !== null}
        onClose={onClose}
        title="单词详情"
        ariaLabel={`${live.word} 单词详情`}
        footer={
          <SheetActionRow
            dismissLabel="屏蔽"
            onDismiss={() => void handleBlock()}
            confirmLabel="练这个词"
            confirmIcon="navPractice"
            onConfirm={() => onPractice(live)}
          />
        }
      >
        <div className="word-detail">
          <div className="word-detail__head">
            <div className="word-detail__title-wrap">
              <h3 className="word-detail__word">{live.word}</h3>
              <div className="word-detail__badges">
                {live.pos ? <PillBadge tone="brand">{live.pos}</PillBadge> : null}
                {us ? <PillBadge tone="neutral">美 /{us}/</PillBadge> : null}
                {uk ? <PillBadge tone="neutral">英 /{uk}/</PillBadge> : null}
                {!us && !uk && ipa ? <PillBadge tone="neutral">/{ipa}/</PillBadge> : null}
              </div>
            </div>
            <div className="word-detail__actions">
              <FrostedCircleButton
                icon="volumeUp"
                label={`朗读 ${live.word}`}
                tone="brand"
                onClick={() => handleSpeak(live.word)}
              />
              <FrostedCircleButton
                icon={live.starred ? 'starFilled' : 'starOutline'}
                label={live.starred ? '取消星标' : '星标'}
                tone={live.starred ? 'star' : 'default'}
                active={live.starred}
                onClick={() => void toggleStar(live.id)}
              />
            </div>
          </div>

          <p className="word-detail__meaning">{displayMeaning}</p>

          {phraseEn ? (
            <PillBadge tone="brand" icon="book" className="word-detail__phrase">
              固定搭配：{phraseEn} {phraseZh}
            </PillBadge>
          ) : null}

          {exampleEn ? (
            <div className="word-detail__example">
              <span className="word-detail__example-bar" aria-hidden />
              <div>
                <div className="word-detail__example-en">{exampleEn}</div>
                {exampleZh ? <div className="word-detail__example-zh">{exampleZh}</div> : null}
              </div>
            </div>
          ) : confirmingAi ? (
            <div className="word-detail__ai-confirm" role="group" aria-label="AI 生成双语例句确认">
              <p className="word-detail__ai-confirm-title">
                <Icon name="sparkle" size={15} aria-hidden />
                使用 AI 生成「{live.word}」的双语例句？
              </p>
              <p className="word-detail__ai-confirm-text">
                将把单词与释义发送至 AI 服务（{parseSmartParseUrls(settings.smartParseUrl)[0] ?? '未配置'}）生成例句，
                仅用于本次生成、不保存在服务器；生成结果会保存到本词条。请勿提交个人敏感信息。
              </p>
              <div className="word-detail__ai-confirm-actions">
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() => setConfirmingAi(false)}
                  disabled={generating}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => void handleGenerateExample()}
                  disabled={generating}
                >
                  {generating ? '正在生成例句…' : '确认生成'}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn--outline btn--sm word-detail__ai-btn"
              onClick={() => setConfirmingAi(true)}
              disabled={generating}
            >
              {generating ? <span className="btn__spinner" aria-hidden /> : <Icon name="sparkle" size={15} aria-hidden />}
              {generating ? '正在生成例句…' : 'AI 生成双语例句'}
            </button>
          )}

          <WordNoteBanner note={live.note} onEdit={() => setEditingNote(true)} />

          {confusables.length > 0 ? (
            <div className="word-detail__confuse">
              <div className="word-detail__confuse-title">形近易混词（点击对比）</div>
              <div className="chip-row" role="group" aria-label="形近易混词">
                {confusables.map((cw) => (
                  <PillChoiceChip
                    key={cw.id}
                    small
                    selected={selectedConfusable?.id === cw.id}
                    label={cw.word}
                    onClick={() => setSelectedConfusableId(cw.id)}
                  />
                ))}
              </div>
              {selectedConfusable ? (
                <ConfusableComparisonCard
                  target={live}
                  distractor={selectedConfusable}
                  accent={accent}
                  onSpeak={handleSpeak}
                />
              ) : null}
            </div>
          ) : null}

          {live.known ? (
            <PillBadge tone="correct" icon="checkCircle">
              已标记「太简单，不再练」· 可在已学过中恢复
            </PillBadge>
          ) : null}
        </div>
      </BottomSheet>

      <WordNoteDialog
        open={editingNote}
        word={live}
        initialNote={live.note}
        onClose={() => setEditingNote(false)}
        onSave={(note) => {
          setEditingNote(false);
          void setNote(live.id, note).then(() => {
            onNotice(note.trim() ? '已保存笔记' : '已清空笔记');
          });
        }}
      />
    </>
  );
}
