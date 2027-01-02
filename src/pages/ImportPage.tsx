import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppConfirmSheet,
  AppTextSheet,
} from '../components/BottomSheet';
import {
  Button,
  GlassCard,
  PillBadge,
  PillChoiceChip,
  SubScreenTopBar,
  TextField,
} from '../components/ui';
import { Icon } from '../components/icons';
import { VocabMarkdownParser, type VocabEntry } from '../domain';
import { importEntries, selectBook, setNotice, useAppState } from '../data/store';
import { parseSmartParseUrls } from '../data/settings';
import { MAX_TOTAL_CHARS, SmartParser } from '../data/smartParser';
import { IMPORT_FORMAT_HINTS, IMPORT_PROMPT_TEXT } from './secondary/texts';
import { useGoBack } from './secondary/useGoBack';
import './secondary.css';

/** 单次导入文本上限（字符）：避免每次按键解析超大文本造成卡顿（审计 F-22）。 */
const MAX_IMPORT_TEXT_CHARS = 200_000;
const PARSE_DEBOUNCE_MS = 180;

/** 读取文本文件：优先严格 UTF-8，失败时回退 GBK（对齐 Android 自动识别 UTF-8 / GBK）。 */
async function readTextFile(file: File): Promise<string> {
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('文件过大（超过 2 MB），请拆分后再导入');
  }
  const buffer = await file.arrayBuffer();
  const check = (text: string): string => {
    if (text.length > MAX_IMPORT_TEXT_CHARS) {
      throw new Error(`文本过长（${text.length} 字符，上限 ${MAX_IMPORT_TEXT_CHARS} 字符），请拆分后分批导入`);
    }
    return text;
  };
  try {
    return check(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
  } catch {
    try {
      return check(new TextDecoder('gbk').decode(buffer));
    } catch {
      return check(new TextDecoder('utf-8').decode(buffer));
    }
  }
}

/** 复制文本：优先 Clipboard API，失败时回退临时 textarea。 */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 回退 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function ImportPage() {
  const state = useAppState();
  const navigate = useNavigate();
  const goBack = useGoBack('/library');
  const fileRef = useRef<HTMLInputElement>(null);

  const customBooks = useMemo(() => state.books.filter((b) => !b.builtin), [state.books]);

  const [targetExistingBookId, setTargetExistingBookId] = useState<number | null>(null);
  const [bookName, setBookName] = useState('自建词库');
  const [rawText, setRawText] = useState('');
  const [parsedEntries, setParsedEntries] = useState<VocabEntry[]>([]);
  const [aiParsing, setAiParsing] = useState(false);
  const [aiProgress, setAiProgress] = useState('');
  const [showAiConfirm, setShowAiConfirm] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const existingTarget = useMemo(
    () => customBooks.find((b) => b.id === targetExistingBookId) ?? null,
    [customBooks, targetExistingBookId],
  );

  const parseUrls = useMemo(
    () => parseSmartParseUrls(state.settings.smartParseUrl),
    [state.settings.smartParseUrl],
  );

  const parsedCount = parsedEntries.length;
  const canSave = parsedCount > 0 && !aiParsing && !saving;

  // 解析防抖：输入时先更新原文，180ms 后再解析（审计 F-22：避免每次按键同步全量解析大文本）。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setParsedEntries(VocabMarkdownParser.parse(rawText));
    }, PARSE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rawText]);

  // 组件卸载时取消在途 AI 请求。
  useEffect(
    () => () => {
      aiAbortRef.current?.abort();
    },
    [],
  );

  const applyText = useCallback((text: string): boolean => {
    if (text.length > MAX_IMPORT_TEXT_CHARS) {
      const msg = `文本过长（${text.length} 字符，上限 ${MAX_IMPORT_TEXT_CHARS} 字符），请拆分后分批导入`;
      setError(msg);
      setNotice(msg);
      return false;
    }
    setRawText(text);
    return true;
  }, []);

  /* ------------------------------ 选文件 ------------------------------ */
  const handleFile = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const text = await readTextFile(file);
      const name = file.name.replace(/\.[^.]+$/, '').trim();
      if (name) setBookName(name.slice(0, 40));
      if (applyText(text)) {
        const count = VocabMarkdownParser.parse(text).length;
        setNotice(`已读取文件，识别到 ${count} 条词汇`);
      }
    } catch (err) {
      const msg = `读取失败：${err instanceof Error ? err.message : '请确认文件为文本格式'}`;
      setError(msg);
      setNotice(msg);
    }
  }, [applyText]);

  /* ------------------------------ 粘贴剪贴板 ------------------------------ */
  const handlePaste = useCallback(async () => {
    setError(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        const msg = '当前浏览器不支持一键读取剪贴板，请直接粘贴（Ctrl / ⌘ + V）到文本框';
        setError(msg);
        setNotice(msg);
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setNotice('剪贴板为空');
        return;
      }
      if (applyText(clip)) {
        const count = VocabMarkdownParser.parse(clip).length;
        setNotice(`已粘贴，识别到 ${count} 条词汇`);
      }
    } catch {
      const msg = '无法读取剪贴板：请允许剪贴板权限，或直接粘贴（Ctrl / ⌘ + V）到文本框';
      setError(msg);
      setNotice(msg);
    }
  }, [applyText]);

  /* ------------------------------ 文本输入 ------------------------------ */
  const handleTextChange = useCallback(
    (value: string) => {
      if (value.length > MAX_IMPORT_TEXT_CHARS) {
        const msg = `文本过长（${value.length} 字符，上限 ${MAX_IMPORT_TEXT_CHARS} 字符），请拆分后分批导入`;
        setError(msg);
        setNotice(msg);
        return;
      }
      setRawText(value);
      if (error) setError(null);
    },
    [error],
  );

  /* ------------------------------ AI 提示词 ------------------------------ */
  const handleCopyPrompt = useCallback(async () => {
    const ok = await writeClipboard(IMPORT_PROMPT_TEXT);
    if (ok) {
      setNotice('AI 提示词已复制，粘贴时在末尾附上单词');
    } else {
      setShowPrompt(true);
      setNotice('复制失败，请手动选择提示词复制');
    }
  }, []);

  /* ------------------------------ AI 智能解析 ------------------------------ */
  const handleAiClick = useCallback(() => {
    setError(null);
    if (!rawText.trim()) {
      const msg = '请先粘贴或输入需要整理的词汇';
      setError(msg);
      setNotice(msg);
      return;
    }
    if (parseUrls.length === 0) {
      const msg = '没有配置智能解析服务地址，请检查「AI 解析服务」设置';
      setError(msg);
      setNotice(msg);
      return;
    }
    if (rawText.trim().length > MAX_TOTAL_CHARS) {
      const msg = `内容过长（${rawText.trim().length} 字符），AI 解析上限为 ${MAX_TOTAL_CHARS} 字符，请拆分后分批整理`;
      setError(msg);
      setNotice(msg);
      return;
    }
    setShowAiConfirm(true);
  }, [parseUrls.length, rawText]);

  const handleAiConfirm = useCallback(async () => {
    setShowAiConfirm(false);
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiParsing(true);
    setAiProgress('正在整理…');
    setError(null);
    try {
      const result = await SmartParser.request(parseUrls, rawText, (done, total) => {
        setAiProgress(`整理 ${done}/${total}`);
      }, { signal: controller.signal });
      const markdown = result.markdown;
      const parsed = VocabMarkdownParser.parse(markdown);
      setRawText(markdown);
      setParsedEntries(parsed);
      setNotice(`已整理 ${parsed.length} 条，核对后保存导入`);
    } catch (err) {
      if (controller.signal.aborted) {
        setNotice('已取消 AI 解析，原文未改动');
        setError(null);
        return;
      }
      const msg = `AI 解析失败：${err instanceof Error ? err.message : '未知错误'}`;
      setError(msg);
      setNotice(msg);
    } finally {
      if (aiAbortRef.current === controller) aiAbortRef.current = null;
      setAiParsing(false);
      setAiProgress('');
    }
  }, [parseUrls, rawText]);

  const handleAiCancel = useCallback(() => {
    aiAbortRef.current?.abort();
  }, []);

  /* ------------------------------ 保存导入 ------------------------------ */
  const handleSave = useCallback(async () => {
    if (!canSave || saving) return;
    setError(null);
    const trimmedName = bookName.trim();
    if (!existingTarget && trimmedName.length === 0) {
      const msg = '请填写新词库名称，或选择追加到已有的自建词库';
      setError(msg);
      setNotice(msg);
      return;
    }
    setSaving(true);
    try {
      const res = await importEntries(
        existingTarget ? existingTarget.id : null,
        existingTarget ? null : trimmedName,
        parsedEntries,
      );
      selectBook(res.bookId);
      setNotice(
        `已导入 ${res.added} 个单词${res.skipped > 0 ? `（跳过重复 ${res.skipped} 个）` : ''}`,
      );
      navigate('/library');
    } catch (err) {
      const msg = `导入失败：${err instanceof Error ? err.message : '未知错误'}`;
      setError(msg);
      setNotice(msg);
      setSaving(false);
    }
  }, [bookName, canSave, existingTarget, navigate, parsedEntries, saving]);

  const preview = parsedEntries.slice(0, 8);
  const restCount = parsedCount - preview.length;
  const sourceService = parseUrls[0] ?? '未配置';

  return (
    <div className="page sec-page">
      <div className="page-inner sec-inner">
        <SubScreenTopBar
          title="导入词汇表"
          subtitle="新建或追加自建词库 · 支持 Markdown 与 AI 整理"
          onBack={goBack}
        />

        <div className="imp-grid">
          {/* ------------------------------ 左列 ------------------------------ */}
          <div className="imp-col">
            <GlassCard className="imp-card">
              <div className="imp-card__head">
                <h2 className="imp-card__title">目标词库</h2>
                {existingTarget ? (
                  <PillBadge tone="brand">追加到现有词库</PillBadge>
                ) : (
                  <PillBadge tone="neutral">新建词库</PillBadge>
                )}
              </div>
              <div className="chip-row" role="group" aria-label="导入目标词库">
                <PillChoiceChip
                  selected={!existingTarget}
                  label="新建词库"
                  onClick={() => setTargetExistingBookId(null)}
                />
                {customBooks.map((book) => (
                  <PillChoiceChip
                    key={book.id}
                    selected={existingTarget?.id === book.id}
                    label={`追加：${book.name}`}
                    onClick={() => setTargetExistingBookId(book.id)}
                  />
                ))}
              </div>
              {!existingTarget ? (
                <TextField
                  label="词库名称"
                  value={bookName}
                  onChange={(v) => setBookName(v.slice(0, 40))}
                  placeholder="自建词库"
                  maxLength={40}
                  hint="新词库会出现在词库页，之后可继续追加导入；留空无法保存。"
                />
              ) : (
                <p className="imp-target-note">
                  将追加到「{existingTarget.name}」：同名单词会被跳过，不覆盖已有词条与进度。
                </p>
              )}
            </GlassCard>

            <GlassCard className="imp-card">
              <div className="imp-card__head">
                <h2 className="imp-card__title">词汇表内容</h2>
                <PillBadge tone={parsedCount > 0 ? 'brand' : 'neutral'}>
                  <span className="tabular">{parsedCount}</span> 条
                </PillBadge>
              </div>

              <div className="imp-source-actions">
                <Button
                  variant="outline"
                  icon="file"
                  onClick={() => fileRef.current?.click()}
                  disabled={aiParsing}
                  title="支持 .md / .markdown / .txt，自动识别 UTF-8 与 GBK"
                >
                  选择文件
                </Button>
                <Button variant="outline" icon="note" onClick={() => void handlePaste()} disabled={aiParsing}>
                  粘贴剪贴板
                </Button>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                className="imp-file-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => void handleFile(e)}
              />
              <p className="imp-source-hint">
                支持 .md / .markdown / .txt，自动识别 UTF-8 与 GBK 编码；也可以直接在下方粘贴或输入。
              </p>

              <TextField
                label="词汇表文本（英文 | 词性 | 汉语）"
                value={rawText}
                onChange={handleTextChange}
                multiline
                rows={9}
                disabled={aiParsing}
                spellCheck={false}
                placeholder={'competence | n. | 能力；胜任\nabandon | v. | 放弃；抛弃\n\n或直接粘贴 Markdown 表格：\n| 英文 | 词性 | 汉语 |\n| --- | --- | --- |\n| abandon | v. | 放弃 |'}
                hint={`实时解析：每行一个词条，竖线分隔三字段；序号列、表头行与分隔行会自动跳过，按英文去重并保留首次出现。（${rawText.length}/${MAX_IMPORT_TEXT_CHARS} 字符）`}
                className="imp-textarea"
              />

              <div className="imp-ai-row" aria-busy={aiParsing}>
                <div className="imp-ai-row__info">
                  <span className="imp-ai-row__title">
                    AI 智能解析
                    {aiParsing ? (
                      <PillBadge tone="brand" className="imp-ai-row__pill">
                        {aiProgress || '正在整理…'}
                      </PillBadge>
                    ) : null}
                  </span>
                  <span className="imp-ai-row__sub">
                    把杂乱词表交给 AI 整理成三字段格式；内容仅用于本次转换，不保存在服务器。
                    <button type="button" className="link-btn imp-inline-link" onClick={() => setShowPrompt(true)}>
                      查看提示词
                    </button>
                  </span>
                </div>
                <div className="imp-ai-row__actions">
                  <Button
                    variant="outline"
                    size="sm"
                    icon="description"
                    onClick={() => void handleCopyPrompt()}
                    disabled={aiParsing}
                  >
                    复制 AI 提示词
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon="sparkle"
                    loading={aiParsing}
                    disabled={aiParsing}
                    onClick={handleAiClick}
                  >
                    {aiParsing ? aiProgress || '正在整理…' : 'AI 智能解析'}
                  </Button>
                  {aiParsing ? (
                    <Button variant="outline" size="sm" onClick={handleAiCancel}>
                      取消
                    </Button>
                  ) : null}
                </div>
              </div>
              {error ? (
                <div className="inline-alert" role="alert" style={{ marginTop: 10 }}>
                  <Icon name="errorOutline" size={18} aria-hidden />
                  <span className="inline-alert__text">{error}</span>
                  {rawText.trim() && !aiParsing ? (
                    <Button variant="outline" size="sm" onClick={handleAiClick}>
                      重试
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    className="inline-alert__close"
                    onClick={() => setError(null)}
                    aria-label="关闭错误提示"
                  >
                    <Icon name="close" size={15} aria-hidden />
                  </button>
                </div>
              ) : null}
            </GlassCard>
          </div>

          {/* ------------------------------ 右列 ------------------------------ */}
          <div className="imp-col imp-col--side">

            <GlassCard className="imp-card imp-preview-card">
              <div className="imp-card__head">
                <h2 className="imp-card__title">解析预览</h2>
                <PillBadge tone={parsedCount > 0 ? 'brand' : 'neutral'}>
                  共 <span className="tabular">{parsedCount}</span> 条
                </PillBadge>
              </div>
              {parsedCount === 0 ? (
                <div className="imp-preview-empty">
                  <span className="imp-preview-empty__icon tone-neutral" aria-hidden>
                    <Icon name="description" size={22} aria-hidden />
                  </span>
                  <p className="imp-preview-empty__title">还没有识别到词条</p>
                  <p className="imp-preview-empty__desc">
                    选择文件、粘贴剪贴板或直接输入词汇表；每行格式为「英文 | 词性 | 汉语」，或用 AI 智能解析整理。
                  </p>
                </div>
              ) : (
                <>
                  <ul className="imp-preview-list" aria-label={`解析预览，前 ${preview.length} 条`}>
                    {preview.map((entry, i) => (
                      <li key={`${entry.word}-${i}`} className="imp-preview-row">
                        <span className="imp-preview-row__idx tabular" aria-hidden>
                          {i + 1}
                        </span>
                        <span className="imp-preview-row__content">
                          <span className="imp-preview-row__head">
                            <span className="imp-preview-row__word" lang="en">
                              {entry.word}
                            </span>
                            <span className="imp-preview-row__pos">{entry.pos || '—'}</span>
                          </span>
                          <span className="imp-preview-row__meaning">{entry.meaning}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {restCount > 0 ? (
                    <p className="imp-preview-more">
                      ……其余 <span className="tabular">{restCount}</span> 条，保存后可在词库中查看全部
                    </p>
                  ) : null}
                </>
              )}
            </GlassCard>

            <div className="imp-save">
              <Button
                variant="primary"
                size="lg"
                block
                icon="save"
                loading={saving}
                disabled={parsedCount === 0 || aiParsing}
                onClick={() => void handleSave()}
              >
                {saving ? '正在导入…' : `保存导入 (${parsedCount})`}
              </Button>
              <p className="imp-save__hint">
                {parsedCount === 0
                  ? '识别到词条后即可保存导入。'
                  : `保存后自动切换到${existingTarget ? `「${existingTarget.name}」` : '新词库'}，可在词库页查看与继续导入。`}
              </p>
            </div>

            <GlassCard soft padded className="imp-tips">
              <div className="imp-tips__head">
                <span className="imp-tips__icon" aria-hidden>
                  <Icon name="infoOutline" size={16} aria-hidden />
                </span>
                <h2 className="imp-tips__title">格式提示</h2>
              </div>
              <ul className="imp-tips__list">
                {IMPORT_FORMAT_HINTS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </GlassCard>
          </div>
        </div>
      </div>

      <AppConfirmSheet
        open={showAiConfirm}
        onClose={() => setShowAiConfirm(false)}
        title="AI 智能解析"
        message={`内容（${rawText.trim().length} 字符，约 ${Math.max(1, Math.ceil(rawText.trim().length / 300))} 段）将发送至 AI 服务整理为标准三字段格式，仅用于本次转换，不保存在服务器。\n\n服务：${sourceService}${
          parseUrls.length > 1 ? `（共 ${parseUrls.length} 个候选地址，失败会自动切换）` : ''
        }`}
        confirmLabel="开始整理"
        onConfirm={() => void handleAiConfirm()}
      />

      <AppTextSheet
        open={showPrompt}
        onClose={() => setShowPrompt(false)}
        title="AI 提示词"
        subtitle="复制到常用 AI 对话中，并在末尾附上需要整理的单词"
        body={IMPORT_PROMPT_TEXT}
      />
    </div>
  );
}
