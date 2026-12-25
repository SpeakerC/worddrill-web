/**
 * Web Speech API 发音封装（替代 Android `TtsManager` / 离线语音包）。
 *
 * - 优先选择与口音匹配的 `en-US` / `en-GB` 语音；缺失时回退任意 `en` 语音，
 *   再缺失则让浏览器按 `lang` 使用默认语音；
 * - `force` 仅作语义标记：自动朗读是否播放由调用方根据 `settings.ttsEnabled` 决定
 *   （`force=true` 用于显式点读，即使设置里关闭发音也应尝试朗读）；
 * - 无 speechSynthesis / 无语音 / 播放报错时不抛异常，通过 `onError` 回调返回明确中文提示；
 * - 全部逻辑在 SSR / Node 测试环境安全降级。
 */

import type { Accent, SettingsSnapshot } from '../domain';

export const TTS_UNAVAILABLE_MESSAGE =
  '当前浏览器未提供语音合成，请更换 Chrome / Edge 或检查系统语音设置';
export const TTS_NO_VOICE_MESSAGE =
  '未找到可用的英语语音，请在系统语音设置中安装英语语音后重试';
export const TTS_PLAY_FAILED_MESSAGE = '语音播放失败，请检查系统语音设置或更换 Chrome / Edge';
export const TTS_NOT_ALLOWED_MESSAGE = '浏览器阻止了语音播放，请先点击页面任意位置后再试';

export interface SpeakOptions {
  accent: Accent;
  rate: number;
  /** 显式点读标记（调用方决定是否绕过 ttsEnabled；Web 封装本身始终尝试朗读）。 */
  force?: boolean;
  /** 失败时回调明确中文提示（也记录到 lastTtsError）。 */
  onError?: (message: string) => void;
}

let lastError: string | null = null;

/** 是否支持 Web Speech API 语音合成。 */
export function ttsSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined' &&
      window.speechSynthesis !== null &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  } catch {
    return false;
  }
}

function normalizeLang(lang: string): string {
  return String(lang ?? '').replace(/_/g, '-').toLowerCase();
}

function getVoices(): SpeechSynthesisVoice[] {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis) return [];
    const voices = window.speechSynthesis.getVoices();
    return Array.isArray(voices) ? voices : [];
  } catch {
    return [];
  }
}

function pickVoice(accent: Accent, voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const want = accent === 'UK' ? 'en-gb' : 'en-us';
  const exact = voices.find((v) => normalizeLang(v.lang) === want);
  if (exact) return exact;
  const enExact = voices.find((v) => normalizeLang(v.lang) === 'en');
  if (enExact) return enExact;
  const anyEnglish = voices.find((v) => normalizeLang(v.lang).startsWith('en'));
  return anyEnglish ?? null;
}

/** 最近一次语音失败提示（成功后清空）。 */
export function lastTtsError(): string | null {
  return lastError;
}

/**
 * 朗读文本。签名与队内契约一致；错误通过 `onError` 回调返回（不抛出、不崩溃）。
 * 空文本直接忽略。
 */
export function speak(text: string, opts: SpeakOptions): void {
  const clean = String(text ?? '').trim();
  if (clean.length === 0) return;
  const onError = opts?.onError;
  const fail = (message: string): void => {
    lastError = message;
    try {
      onError?.(message);
    } catch {
      /* 回调异常不影响主流程 */
    }
  };

  if (!ttsSupported()) {
    fail(TTS_UNAVAILABLE_MESSAGE);
    return;
  }

  try {
    const synth = window.speechSynthesis;
    const accent: Accent = opts?.accent === 'UK' ? 'UK' : 'US';
    const targetLang = accent === 'UK' ? 'en-GB' : 'en-US';
    const rateRaw = Number(opts?.rate);
    const rate = Number.isFinite(rateRaw) ? Math.min(2, Math.max(0.5, rateRaw)) : 1;

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = targetLang;
    utterance.rate = rate;
    const voice = pickVoice(accent, getVoices());
    if (voice) utterance.voice = voice;

    let reported = false;
    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      const code = event?.error ?? '';
      // 主动 cancel 造成的 canceled/interrupted 属正常打断，不提示
      if (code === 'canceled' || code === 'interrupted') return;
      if (reported) return;
      reported = true;
      if (code === 'not-allowed') fail(TTS_NOT_ALLOWED_MESSAGE);
      else if (code === 'language-unavailable' || code === 'voice-unavailable') {
        fail(TTS_NO_VOICE_MESSAGE);
      } else {
        fail(`${TTS_PLAY_FAILED_MESSAGE}${code ? `（${code}）` : ''}`);
      }
    };

    try {
      synth.cancel();
    } catch {
      /* ignore */
    }
    try {
      synth.speak(utterance);
    } catch (error) {
      fail(`${TTS_PLAY_FAILED_MESSAGE}：${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    lastError = null;
  } catch (error) {
    fail(`${TTS_PLAY_FAILED_MESSAGE}：${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 停止当前朗读（安全 no-op）。 */
export function stopSpeaking(): void {
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

/** 发音诊断（同步返回多行中文文本，供 Mine 页「发音诊断」弹层展示）。 */
export function ttsDiagnose(
  settings: Pick<SettingsSnapshot, 'accent' | 'speechRate' | 'ttsEnabled'>,
): string {
  const supported = ttsSupported();
  const accent: Accent = settings?.accent === 'UK' ? 'UK' : 'US';
  const accentLabel = accent === 'UK' ? '英式' : '美式';
  const targetLang = accent === 'UK' ? 'en-GB' : 'en-US';
  const voices = supported ? getVoices() : [];
  const englishVoices = voices.filter((v) => normalizeLang(v.lang).startsWith('en'));
  const exactVoices = englishVoices.filter((v) => normalizeLang(v.lang) === targetLang.toLowerCase());
  const chosen = pickVoice(accent, voices);

  let langText: string;
  if (!supported) langText = '不可用（浏览器未提供 speechSynthesis）';
  else if (exactVoices.length > 0) langText = `可用（${exactVoices.length} 个 ${targetLang} 语音）`;
  else if (englishVoices.length > 0) {
    langText = `未找到 ${targetLang} 语音，将回退使用其他英语语音（${englishVoices.length} 个可用）`;
  } else langText = '未找到英语语音（请在系统语音设置中安装英语语音）';

  const voiceList = englishVoices
    .slice(0, 6)
    .map((v) => `${v.name}（${v.lang}${v.default ? '，默认' : ''}）`)
    .join('、');

  const lines = [
    `当前引擎：${supported ? 'Web Speech API（浏览器内置语音合成）' : '不可用'}`,
    `当前口音：${accentLabel}`,
    `${accentLabel}英语：${langText}`,
    `匹配语音：${chosen ? `${chosen.name}（${chosen.lang}）` : supported ? '未匹配到指定口音语音，将使用浏览器默认英语语音' : '无'}`,
    `语速：${settings?.speechRate ?? 1}×`,
    `语音合成开关：${settings?.ttsEnabled ? '已开启' : '已关闭'}`,
    `可用英语语音（${englishVoices.length}）：${voiceList || '无'}`,
    `初始化状态：${supported ? '就绪' : '浏览器未提供语音合成'}`,
  ];
  if (lastError) lines.push(`最近一次错误：${lastError}`);
  lines.push(
    '说明：Web 端使用浏览器/系统语音合成，无需下载离线语音包；若没有声音，请检查系统音量与语音设置，或更换 Chrome / Edge 后重试。',
  );
  return lines.join('\n');
}

/** 刷新语音列表（部分浏览器需先触发 getVoices 才会异步加载；调用后下次朗读可用）。 */
export function refreshVoices(): void {
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.getVoices();
  } catch {
    /* ignore */
  }
}