import { test } from 'node:test';
import assert from 'node:assert';

import { generateExample, EXAMPLE_ENDPOINTS, EXAMPLE_TIMEOUT_MS } from '../public/js/example.js';

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test('例句接口地址由智能整理地址推导', () => {
  assert.ok(EXAMPLE_ENDPOINTS.length >= 3);
  assert.ok(EXAMPLE_ENDPOINTS.every((url) => url.endsWith('/example')));
  assert.ok(EXAMPLE_ENDPOINTS.some((url) => url.includes('api.zzlltt.xyz')));
});

test('生成例句：POST word/meaning，解析 en/zh', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), method: options.method });
    return response(200, { ok: true, en: 'I go to school.', zh: '我去上学。' });
  };
  const result = await generateExample('go', 'v. 去', {
    fetchImpl,
    endpoints: ['https://example.test/api/example'],
    timeoutMs: 1000,
  });
  assert.deepEqual(result, { en: 'I go to school.', zh: '我去上学。' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { word: 'go', meaning: 'v. 去' });
});

test('生成例句：服务 5xx / 429 时切换下一个地址', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (urls.length === 1) return response(502, { error: '繁忙' });
    return response(200, { ok: true, en: 'A child plays.', zh: '一个孩子在玩。' });
  };
  const result = await generateExample('child', 'n. 孩子', {
    fetchImpl,
    endpoints: ['https://a.test/example', 'https://b.test/example'],
    timeoutMs: 1000,
  });
  assert.equal(result.en, 'A child plays.');
  assert.deepEqual(urls, ['https://a.test/example', 'https://b.test/example']);
});

test('生成例句：4xx / 业务错误不重试，返回可读错误', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return response(400, { error: '词条不完整' });
  };
  await assert.rejects(
    () => generateExample('go', '去', { fetchImpl, endpoints: ['https://a.test/example'], timeoutMs: 1000 }),
    /词条不完整/,
  );
  assert.equal(calls, 1);

  const noSentence = async () => response(200, { ok: true, en: '', zh: '' });
  await assert.rejects(
    () => generateExample('go', '去', { fetchImpl: noSentence, endpoints: ['https://a.test/example'], timeoutMs: 1000 }),
    /未生成可用例句/,
  );
});

test('生成例句：空单词直接拒绝，超时给可读错误', async () => {
  await assert.rejects(() => generateExample('  ', '去', { fetchImpl: async () => response(200, {}) }), /单词为空/);

  const hang = (url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    });
  });
  await assert.rejects(
    () => generateExample('go', '去', {
      fetchImpl: hang,
      endpoints: ['https://a.test/example'],
      timeoutMs: 20,
    }),
    /超时/,
  );
  assert.ok(EXAMPLE_TIMEOUT_MS > 1000);
});