/**
 * AI 智能解析 & AI 例句客户端（Web 移植 Android `SmartParser.kt` / `ExampleClient.kt`）。
 *
 * - 智能解析：按 300 字符分片；多域名自动故障切换；单分片失败按行二分递归重试（最深 3 层）；
 * - 例句生成：`/smart-parse` → `/example` 地址推导；多地址顺序容错；
 * - 网络 / CORS / HTTP / JSON 错误统一抛出带明确中文说明的 `Error`；
 * - 所有网络调用通过全局 `fetch` 发出，测试使用 `vi.stubGlobal('fetch', ...)`，不发真实请求。
 */

export const MAX_CHUNK_CHARS = 300;
export const MAX_SPLIT_DEPTH = 3;
export const REQUEST_TIMEOUT_MS = 30_000;
/** 单次智能解析的总字符上限（审计 F-18）：避免把超大文本整段发给 AI/长时间占用额度。 */
export const MAX_TOTAL_CHARS = 10_000;

const SEPARATOR_REGEX = /^\|[\s:|-]+\|$/;
const DEFAULT_HEADER = '| 英文 | 词性 | 汉语 |';

export interface SmartParseResult {
  markdown: string;
  count: number;
}

export interface SmartParseProgress {
  (done: number, total: number): void;
}

export interface ExampleResult {
  en: string;
  zh: string;
}

interface Part {
  header: string;
  rows: string[];
}

/* ------------------------------------------------------------------ */
/* 文本 / 响应处理                                                       */
/* ------------------------------------------------------------------ */

function toPart(raw: string): Part {
  const lines = String(raw ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.indexOf('|', 1) > 0);

  const header = lines.find(isHeaderLine) ?? DEFAULT_HEADER;
  const rows = lines.filter((line) => !SEPARATOR_REGEX.test(line) && !isHeaderLine(line));
  return { header, rows };
}

function isHeaderLine(line: string): boolean {
  return line.includes('英文') && (line.includes('汉语') || line.includes('中文'));
}

function joinTable(header: string, rows: readonly string[]): string {
  return [header, '| --- | --- | --- |', ...rows].join('\n');
}

/** 清理 AI 返回/用户粘贴的表格噪声，只保留规范表头 + 数据行（无数据行时仅表头+分隔行）。 */
export function sanitize(raw: string): string {
  const { header, rows } = toPart(raw);
  return joinTable(header, rows);
}

/** 解析单次服务响应体（对应 Android `SmartParser.parseResponse`）。 */
export function parseResponse(body: string): SmartParseResult {
  const part = parsePart(body);
  if (part.rows.length === 0) throw new Error('服务未返回可用词条');
  return { markdown: joinTable(part.header, part.rows), count: part.rows.length };
}

function parsePart(body: string): Part {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error('服务返回的不是合法 JSON');
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error('服务返回的不是合法 JSON');
  }
  const record = json as Record<string, unknown>;
  const ok =
    typeof record.ok === 'boolean' ? record.ok : Object.prototype.hasOwnProperty.call(record, 'markdown');
  if (!ok) {
    const error = typeof record.error === 'string' ? record.error.trim() : '';
    throw new Error(error.length > 0 ? error : '解析失败');
  }
  const markdown = typeof record.markdown === 'string' ? record.markdown : '';
  return toPart(markdown);
}

/**
 * 按行把长文本切成不超过 `limit` 字符的分片（对应 Android `SmartParser.splitChunks`）。
 * 超长单行按字符硬切；分片保持原始行序。
 */
export function splitChunks(text: string, limit: number = MAX_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    const piece = current.trim();
    if (piece.length > 0) chunks.push(piece);
    current = '';
  };

  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd();
    if (line.length > limit) {
      flush();
      for (let i = 0; i < line.length; i += limit) {
        const piece = line.slice(i, i + limit).trim();
        if (piece.length > 0) chunks.push(piece);
      }
      continue;
    }
    if (current.length > 0 && current.length + line.length + 1 > limit) flush();
    current += `${line}\n`;
  }
  flush();
  return chunks.length > 0 ? chunks : [String(text ?? '').trim()];
}

/** 按非空行二分为两半（对应 Android `SmartParser.splitInHalf`）；少于 2 行返回 []。 */
export function splitInHalf(chunk: string): string[] {
  const lines = String(chunk ?? '')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  const mid = Math.floor(lines.length / 2);
  return [
    lines.slice(0, mid).join('\n'),
    lines.slice(mid).join('\n'),
  ].filter((half) => half.trim().length > 0);
}

/* ------------------------------------------------------------------ */
/* 网络层                                                               */
/* ------------------------------------------------------------------ */

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || /aborted|abort/i.test(error.message))
  );
}

class NonSplittableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonSplittableError';
  }
}

function networkErrorMessage(error: unknown): string {
  if (isAbortError(error)) {
    return `请求超时（${Math.round(REQUEST_TIMEOUT_MS / 1000)} 秒），请检查网络后重试`;
  }
  const detail = error instanceof Error && error.message ? error.message : String(error ?? '');
  const hasCorsHint = /failed to fetch|networkerror|load failed|network request failed|cors/i.test(detail);
  if (hasCorsHint) {
    return '无法连接解析服务：可能是跨域（CORS）拦截、站点安全策略拦截或网络中断，请稍后重试或改用手动复制提示词整理';
  }
  return `无法连接解析服务：网络请求失败${detail ? `（${detail}）` : ''}，请检查网络或服务地址`;
}

async function postJson(
  url: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  }, REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => {
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  };
  if (signal) {
    if (signal.aborted) abortFromCaller();
    else signal.addEventListener('abort', abortFromCaller, { once: true });
  }

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw new NonSplittableError('已取消 AI 解析');
      if (error instanceof Error && isAbortError(error)) throw new Error(networkErrorMessage(error));
      throw new NonSplittableError(networkErrorMessage(error));
    }

    let body = '';
    try {
      body = await response.text();
    } catch (error) {
      if (isAbortError(error)) throw new Error(networkErrorMessage(error));
      body = '';
    }

    if (!response.ok) {
      let detail = '';
      try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed === 'object' && parsed !== null && typeof (parsed as Record<string, unknown>).error === 'string') {
          detail = ((parsed as Record<string, unknown>).error as string).trim();
        }
      } catch {
        /* non-JSON error body */
      }
      const msg = detail.length > 0 ? detail : `服务返回 HTTP ${response.status}`;
      const splittableStatus =
        response.status === 413 ||
        response.status === 429 ||
        response.status === 500 ||
        response.status === 502 ||
        response.status === 504;
      if (splittableStatus) throw new Error(msg);
      throw new NonSplittableError(msg);
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

/* ------------------------------------------------------------------ */
/* SmartParser                                                          */
/* ------------------------------------------------------------------ */

class HostPicker {
  private index = 0;

  constructor(private readonly urls: string[]) {}

  async withHost<T>(block: (url: string) => Promise<T>): Promise<T> {
    const urls = this.urls;
    let lastError: Error | null = null;
    for (let offset = 0; offset < urls.length; offset += 1) {
      const at = (this.index + offset) % urls.length;
      try {
        const value = await block(urls[at]!);
        this.index = at;
        return value;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
    throw lastError ?? new Error('没有可用的服务地址');
  }
}

async function requestOnce(url: string, text: string, signal?: AbortSignal): Promise<Part> {
  const { body } = await postJson(url, { text }, signal);
  return parsePart(body);
}

async function parseWithFallback(
  picker: HostPicker,
  chunk: string,
  depth: number,
  signal?: AbortSignal,
): Promise<Part[]> {
  try {
    const part = await picker.withHost((url) => requestOnce(url, chunk, signal));
    return [part];
  } catch (error) {
    if (signal?.aborted) throw new Error('已取消 AI 解析');
    // 网络/CORS/HTTP 错误二分重试无意义，且会放大等待时间导致一直转圈；直接抛出。
    if (error instanceof NonSplittableError) throw error;
    const halves = splitInHalf(chunk);
    if (depth >= MAX_SPLIT_DEPTH || halves.length < 2) throw error;
    const parts: Part[] = [];
    for (const half of halves) {
      parts.push(...(await parseWithFallback(picker, half, depth + 1, signal)));
    }
    return parts;
  }
}

async function smartParseRequest(
  urls: readonly string[],
  text: string,
  onProgress: SmartParseProgress = () => {},
  options: { signal?: AbortSignal } = {},
): Promise<SmartParseResult> {
  if (!urls || urls.length === 0) throw new Error('没有配置智能解析服务地址');
  const signal = options.signal;
  if (signal?.aborted) throw new Error('已取消 AI 解析');
  const trimmed = String(text ?? '').trim();
  if (trimmed.length === 0) throw new Error('内容为空');
  if (trimmed.length > MAX_TOTAL_CHARS) {
    throw new Error(`内容过长（${trimmed.length} 字符，上限 ${MAX_TOTAL_CHARS} 字符），请拆分后分批解析`);
  }

  const picker = new HostPicker(urls.slice());
  const chunks = splitChunks(text);
  const rows: string[] = [];
  let header = DEFAULT_HEADER;
  let lastError: Error | null = null;
  let failedChunks = 0;

  for (let index = 0; index < chunks.length; index += 1) {
    if (signal?.aborted) throw new Error('已取消 AI 解析');
    onProgress(index + 1, chunks.length);
    let parts: Part[] | null = null;
    try {
      parts = await parseWithFallback(picker, chunks[index]!, 0, signal);
    } catch (error) {
      if (signal?.aborted) throw new Error('已取消 AI 解析');
      lastError = error instanceof Error ? error : new Error(String(error));
      failedChunks += 1;
    }
    if (!parts) continue;
    for (const part of parts) {
      header = part.header;
      rows.push(...part.rows);
    }
  }

  // 部分分片失败时不能静默丢弃并覆盖用户原文（审计 F-18）：整次失败并保留原文，让用户缩小范围重试。
  if (failedChunks > 0) {
    const detail = lastError?.message ? `（${lastError.message}）` : '';
    throw new Error(
      `有 ${failedChunks}/${chunks.length} 段未能整理${detail}；已保留原始文本，请缩小范围或稍后重试`,
    );
  }
  if (rows.length === 0) {
    throw new Error(lastError?.message || '服务未返回可用词条');
  }
  return { markdown: joinTable(header, rows), count: rows.length };
}

/** 智能解析 API 集合（架构 §4.4 约定的 `SmartParser`）。 */
export const SmartParser = {
  MAX_CHUNK_CHARS,
  MAX_SPLIT_DEPTH,
  MAX_TOTAL_CHARS,
  request: smartParseRequest,
  parseResponse,
  sanitize,
  splitChunks,
  splitInHalf,
} as const;

/* ------------------------------------------------------------------ */
/* ExampleClient                                                        */
/* ------------------------------------------------------------------ */

/** 由服务地址推导例句接口地址（`/smart-parse` → `/example`，其余追加 `/example`）。 */
function exampleUrl(base: string): string {
  const trimmed = String(base ?? '').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/smart-parse')) {
    return `${trimmed.slice(0, -'/smart-parse'.length)}/example`;
  }
  return `${trimmed}/example`;
}

async function fetchExampleOnce(target: string, word: string, meaning: string): Promise<ExampleResult> {
  if (target.trim().length === 0) throw new Error('没有配置智能解析服务地址');
  const { body } = await postJson(target, { word, meaning });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error('服务返回的不是合法 JSON');
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error('服务返回的不是合法 JSON');
  }
  const record = json as Record<string, unknown>;
  let ok = true;
  if (typeof record.ok === 'boolean') ok = record.ok;
  else if (typeof record.ok === 'string') ok = record.ok.trim().toLowerCase() !== 'false';
  if (!ok) {
    const error = typeof record.error === 'string' ? record.error.trim() : '';
    throw new Error(error.length > 0 ? error : '生成失败');
  }
  const en = typeof record.en === 'string' ? record.en.trim() : '';
  const zh = typeof record.zh === 'string' ? record.zh.trim() : '';
  if (en.length === 0) throw new Error('未生成可用例句');
  return { en, zh };
}

async function fetchExample(
  bases: readonly string[],
  word: string,
  meaning: string,
): Promise<ExampleResult> {
  const cleaned = (bases ?? []).map((b) => String(b ?? '').trim()).filter((b) => b.length > 0);
  if (cleaned.length === 0) throw new Error('没有配置智能解析服务地址');
  let lastError: Error | null = null;
  for (const base of cleaned) {
    try {
      return await fetchExampleOnce(exampleUrl(base), word, meaning);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError ?? new Error('没有可用的服务地址');
}

/** AI 例句 API 集合（架构 §4.4 约定的 `ExampleClient`）。 */
export const ExampleClient = {
  url: exampleUrl,
  fetch: fetchExample,
} as const;
