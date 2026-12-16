/**
 * AI 例句生成（实验性）。
 *
 * 与 Web 端 AI 智能整理使用同一组公开服务地址；把单词和释义 POST 过去，
 * 返回一条带中文翻译的双语例句。只清空/生成当前单词，不批量发送。
 */
import { ENDPOINTS } from './smartparse.js';

/**
 * smart-parse 接口同目录下的 example 接口。
 * 实测 Netlify 回退源稳定返回；优先它，其余地址仍依次兜底。
 */
const DERIVED_ENDPOINTS = ENDPOINTS.map((url) => url.replace(/\/smart-parse\/?$/, '/example'));
const NETLIFY = DERIVED_ENDPOINTS.find((url) => url.includes('netlify.app'));
export const EXAMPLE_ENDPOINTS = NETLIFY
  ? [NETLIFY, ...DERIVED_ENDPOINTS.filter((url) => url !== NETLIFY)]
  : DERIVED_ENDPOINTS;

export const EXAMPLE_TIMEOUT_MS = 30000;

class ExampleError extends Error {
  constructor(message, { status = 0, retryable = false } = {}) {
    super(message);
    this.name = 'ExampleError';
    this.status = status;
    this.retryable = retryable;
  }
}

async function requestOnce(url, word, meaning, { fetchImpl, signal, timeoutMs }) {
  if (typeof fetchImpl !== 'function') throw new ExampleError('当前环境不支持网络请求');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs || EXAMPLE_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', forwardAbort, { once: true });
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ word, meaning }),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* 非 JSON 统一处理 */ }
    if (!res.ok) {
      const detail = data && typeof data.error === 'string' ? data.error.trim() : '';
      const retryable = res.status === 0 || res.status === 429 || res.status >= 500;
      throw new ExampleError(detail || `生成失败（HTTP ${res.status}）`, { status: res.status, retryable });
    }
    if (!data || data.ok === false) {
      throw new ExampleError((data && data.error) || '生成失败');
    }
    const en = String(data.en || '').trim();
    const zh = String(data.zh || '').trim();
    if (!en) throw new ExampleError('未生成可用例句', { retryable: true });
    return { en, zh };
  } catch (err) {
    if (err instanceof ExampleError) throw err;
    if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
      if (signal && signal.aborted) throw new ExampleError('已取消');
      if (timedOut) throw new ExampleError('生成超时，稍后重试', { retryable: true });
      throw new ExampleError('生成已中断', { retryable: true });
    }
    throw new ExampleError('连不上 AI 服务，检查网络后重试', { retryable: true });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

/**
 * 为一个单词生成双语例句，依次尝试服务地址。
 * @returns {Promise<{en:string, zh:string}>}
 */
export async function generateExample(word, meaning, options = {}) {
  const w = String(word || '').trim();
  const m = String(meaning || '').trim();
  if (!w) throw new ExampleError('单词为空');
  const endpoints = options.endpoints || EXAMPLE_ENDPOINTS;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  let last = null;
  for (const url of endpoints) {
    if (options.signal && options.signal.aborted) throw new ExampleError('已取消');
    try {
      return await requestOnce(url, w, m, { ...options, fetchImpl });
    } catch (err) {
      last = err;
      if (!(err instanceof ExampleError) || !err.retryable) throw err;
    }
  }
  throw last || new ExampleError('生成失败');
}
