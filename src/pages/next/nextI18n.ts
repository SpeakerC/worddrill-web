/**
 * WordDrill Next · 双语界面文案辅助（对齐 Android `NextOnboardingSheet.kt` `nextText`）。
 */

import { NEXT_BOOK_META, type NextBookId, type NextKind, type NextPracticeMode } from '../../domain';

export function nextText(en: boolean, zh: string, enText: string): string {
  return en ? enText : zh;
}

export function nextBookLabel(bookId: NextBookId, en: boolean): string {
  return en ? NEXT_BOOK_META[bookId].labelEn : NEXT_BOOK_META[bookId].labelZh;
}

export function nextKindLabel(kind: NextKind, en: boolean): string {
  switch (kind) {
    case 'FLASH': return nextText(en, '闪卡', 'Flashcard');
    case 'MEANING': return nextText(en, '语境选义', 'Context Meaning');
    case 'LISTEN_MEANING': return nextText(en, '听音选义', 'Listen → Meaning');
    case 'LISTEN_WORD': return nextText(en, '听义选词', 'Listen → Word');
    case 'CLOZE_CHOICE': return nextText(en, '例句选词', 'Cloze Choice');
    case 'CLOZE_SPELL': return nextText(en, '例句拼写', 'Cloze Spell');
    case 'PHRASE': return nextText(en, '短语搭配', 'Phrase Drill');
  }
}

export function nextModeLabel(mode: NextPracticeMode, en: boolean): string {
  switch (mode) {
    case 'TODAY': return nextText(en, '今日学习', "Today's Session");
    case 'DUE': return nextText(en, '到期复习', 'Due Review');
    case 'SPECIAL_FLASH': return nextText(en, '闪卡快刷', 'Flashcard Sprint');
    case 'SPECIAL_MEANING': return nextText(en, '英英选义', 'EN-EN Meaning');
    case 'SPECIAL_LISTEN_MEANING': return nextText(en, '听音选义', 'Listen → Meaning');
    case 'SPECIAL_LISTEN_WORD': return nextText(en, '听义选词', 'Listen → Word');
    case 'SPECIAL_CLOZE_CHOICE': return nextText(en, '例句选词', 'Cloze Choice');
    case 'SPECIAL_CLOZE_SPELL': return nextText(en, '例句拼写', 'Cloze Spell');
    case 'SPECIAL_PHRASE': return nextText(en, '短语专项', 'Phrase Drills');
    case 'MISTAKES': return nextText(en, '错题巩固', 'Mistake Review');
  }
}
