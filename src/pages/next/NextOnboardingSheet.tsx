/**
 * WordDrill Next · 首次进入 2 步引导弹层（对齐 Android `NextOnboardingSheet.kt`）。
 */

import { useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { NextBrandPill } from '../../components/ModeSwitcher';
import { Switch } from '../../components/ui';
import {
  NEXT_CEFR_LEVELS,
  type NextCefrLevel,
  type NextFlashMastery,
} from '../../domain';
import { nextText } from './nextI18n';
import './next.css';

export interface NextOnboardingSheetProps {
  open: boolean;
  initialFlashMastery: NextFlashMastery;
  initialSkipMastered: boolean;
  initialCefrLevels: NextCefrLevel[];
  initialEnglishUi: boolean;
  cefrCounts: Record<NextCefrLevel, number> | null;
  onSkip: () => void;
  onComplete: (opts: {
    flashMastery: NextFlashMastery;
    skipMastered: boolean;
    cefrLevels: NextCefrLevel[];
    englishUi: boolean;
  }) => void;
}

export function NextOnboardingSheet({
  open,
  initialFlashMastery,
  initialSkipMastered,
  initialCefrLevels,
  initialEnglishUi,
  cefrCounts,
  onSkip,
  onComplete,
}: NextOnboardingSheetProps) {
  const [step, setStep] = useState<0 | 1>(0);
  const [flashMastery, setFlashMastery] = useState<NextFlashMastery>(initialFlashMastery);
  const [skipMastered, setSkipMastered] = useState(initialSkipMastered);
  const [cefrLevels, setCefrLevels] = useState<NextCefrLevel[]>(initialCefrLevels);
  const [englishUi, setEnglishUi] = useState(initialEnglishUi);

  const en = englishUi;

  const toggleCefr = (lv: NextCefrLevel) => {
    setCefrLevels((prev) =>
      prev.includes(lv) ? prev.filter((x) => x !== lv) : [...prev, lv].sort(),
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onSkip}
      title={step === 0 ? nextText(en, '欢迎开启 Next 模式', 'Welcome to WordDrill Next') : nextText(en, '个性化 Next 偏好', 'Customize Next Preferences')}
      subtitle={`${step + 1} / 2`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <NextBrandPill text="WORDDRILL NEXT" />
          <div style={{ display: 'flex', gap: 6 }}>
            <span
              style={{
                width: step === 0 ? 18 : 8,
                height: 6,
                borderRadius: 99,
                background: step === 0 ? '#38bdf8' : 'rgba(148,163,184,0.4)',
                transition: 'width 0.2s ease',
              }}
            />
            <span
              style={{
                width: step === 1 ? 18 : 8,
                height: 6,
                borderRadius: 99,
                background: step === 1 ? '#38bdf8' : 'rgba(148,163,184,0.4)',
                transition: 'width 0.2s ease',
              }}
            />
          </div>
        </div>

        {step === 0 ? (
          <>
            <div className="next-hero" style={{ padding: 16 }}>
              <div className="next-hero__title" style={{ fontSize: 20 }}>
                {nextText(en, '沉浸式英语思维空间', 'English-Immersion Workspace')}
              </div>
              <p className="next-hero__sub">
                {nextText(
                  en,
                  '与标准模式数据完全隔离，随时可切回，互不覆盖。',
                  'Fully isolated from Standard mode so you can switch back anytime.',
                )}
              </p>
            </div>
            {[
              {
                badge: '01',
                title: nextText(en, '英英原版释义 · 独立双词库', 'English-to-English · Dual Books'),
                body: nextText(
                  en,
                  '内置高中 3500 与大学英语四级原版英文释义，搭配地道语境例句。',
                  'Built-in Gaokao 3500 & CET-4 English definitions with contextual examples.',
                ),
              },
              {
                badge: '02',
                title: nextText(en, '义项 0–7 级独立掌握度', 'Independent Sense Mastery (0–7)'),
                body: nextText(
                  en,
                  '多义词每条义项按艾宾浩斯间隔分开巩固（7 级为已掌握且不再排期）。',
                  'Each sense is tracked separately from Level 0 to 7 (L7 = Mastered, unscheduled).',
                ),
              },
              {
                badge: '03',
                title: nextText(en, '跨词库点词联动 & 专项训练', 'Cross-Book Lookup & Drills'),
                body: nextText(
                  en,
                  '释义中任意生词可跨词库即点即查；配套听力、例句填空、短语搭配与全英文界面。',
                  'Tap any word in definitions to look up across both books, plus listening, cloze, phrases & EN UI.',
                ),
              },
            ].map((item) => (
              <div
                key={item.badge}
                style={{
                  padding: '12px 14px',
                  borderRadius: 14,
                  background: 'var(--glass-soft)',
                  border: '1px solid var(--glass-stroke)',
                  display: 'flex',
                  gap: 12,
                  alignItems: 'flex-start',
                }}
              >
                <span className="next-badge">{item.badge}</span>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{item.title}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5, marginTop: 2 }}>
                    {item.body}
                  </div>
                </div>
              </div>
            ))}
          </>
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 14px',
                borderRadius: 14,
                background: 'var(--glass-soft)',
                border: '1px solid var(--glass-stroke)',
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  {nextText(en, '开启 Next 全英文界面', 'Full English UI (Next)')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {nextText(en, '仅保存在本机', 'Saved locally only')}
                </div>
              </div>
              <Switch checked={englishUi} onChange={setEnglishUi} label="Next English UI" />
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: 14,
                background: 'var(--glass-soft)',
                border: '1px solid var(--glass-stroke)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {nextText(en, '闪卡点「认识」行为', 'Flashcard "Know" Action')}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['LEVEL_UP', 'MASTERED'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setFlashMastery(opt)}
                    className={`next-choice${flashMastery === opt ? ' is-correct' : ''}`}
                    style={{ textAlign: 'center', padding: '9px 10px', fontSize: 13, fontWeight: 600 }}
                  >
                    {opt === 'LEVEL_UP'
                      ? nextText(en, '升一级 (+1)', 'Level up (+1)')
                      : nextText(en, '直接掌握 (L7)', 'Mark L7 Mastered')}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 14px',
                borderRadius: 14,
                background: 'var(--glass-soft)',
                border: '1px solid var(--glass-stroke)',
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  {nextText(en, '跳过已掌握义项 (L7)', 'Skip Mastered Senses (L7)')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {nextText(en, '练习不再抽取 L7 条目', 'Exclude L7 items from drills')}
                </div>
              </div>
              <Switch checked={skipMastered} onChange={setSkipMastered} label="Skip mastered" />
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: 14,
                background: 'var(--glass-soft)',
                border: '1px solid var(--glass-stroke)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {nextText(en, '全局 CEFR 难度筛选（可选）', 'Global CEFR Filter (Optional)')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setCefrLevels([])}
                  className={`practice-group-chip${cefrLevels.length === 0 ? ' is-selected' : ''}`}
                >
                  {nextText(en, '全部', 'All')}
                </button>
                {NEXT_CEFR_LEVELS.map((lv) => {
                  const cnt = cefrCounts?.[lv];
                  const active = cefrLevels.includes(lv);
                  return (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => toggleCefr(lv)}
                      className={`practice-group-chip${active ? ' is-selected' : ''}`}
                    >
                      {lv}
                      {cnt !== undefined ? ` (${cnt})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, paddingTop: 6 }}>
          <button
            type="button"
            className="sub-action"
            onClick={() => (step === 0 ? onSkip() : setStep(0))}
          >
            {step === 0 ? nextText(en, '跳过', 'Skip') : nextText(en, '上一步', 'Back')}
          </button>
          <button
            type="button"
            className="next-btn-primary"
            onClick={() => {
              if (step === 0) setStep(1);
              else onComplete({ flashMastery, skipMastered, cefrLevels, englishUi });
            }}
          >
            {step === 0 ? nextText(en, '下一步', 'Next') : nextText(en, '进入 Next', 'Start Next')}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
