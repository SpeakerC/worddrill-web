/* WordDrill Web service worker · offline app shell + runtime cache
 * 全部路径相对 SW 作用域（支持 GitHub Pages 子路径部署，如 /repo/）。
 * 安装时：预缓存核心数据 + 解析 index.html 中带 hash 的 JS/CSS + 解析 CSS 里的字体文件，
 * 保证首次访问后断网也能完整启动（含内置词库与字体）。
 */
const VERSION = 'worddrill-web-v2.0.0-rc3-6';
const SCOPE = self.registration.scope;
const scopeUrl = (path) => new URL(path, SCOPE).href;
const INDEX_URL = scopeUrl('index.html');
/* 旧版 web-3.0 挂在 <scope>/legacy/，由它自己的 SW（scope=/legacy/）负责；
 * 新 SW 必须完全放行该前缀，尤其不能把 /legacy/ 的导航响应写进新站的 INDEX_URL 缓存。 */
const LEGACY_PATH = new URL('legacy/', SCOPE).pathname;
const LEGACY_ROOT = LEGACY_PATH.replace(/\/$/, '');
const CORE = [
  scopeUrl('./'),
  INDEX_URL,
  scopeUrl('manifest.webmanifest'),
  scopeUrl('icons/icon.svg'),
  scopeUrl('icons/icon-192.png'),
  scopeUrl('icons/icon-512.png'),
  scopeUrl('icons/icon-maskable-512.png'),
  scopeUrl('data/words3500.json'),
  scopeUrl('data/words_cet4.json'),
  scopeUrl('data/phrase_groups.json'),
  scopeUrl('data/rare_meanings.json'),
  scopeUrl('data/word_renames.json'),
  scopeUrl('data/about.txt'),
  scopeUrl('data/privacy.md'),
  scopeUrl('data/license.md'),
];

async function precacheBuildAssets(cache) {
  try {
    const response = await fetch(INDEX_URL, { cache: 'reload' });
    if (!response.ok) return;
    const html = await response.clone().text();
    await cache.put(INDEX_URL, response);
    const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g))
      .map((m) => m[1])
      .filter((ref) => !ref.startsWith('http') && !ref.startsWith('data:') && !ref.startsWith('#'))
      .map((ref) => new URL(ref, INDEX_URL).href)
      .filter((url) => url.startsWith(SCOPE));
    const unique = Array.from(new Set(refs));
    await Promise.all(
      unique.map(async (url) => {
        if (CORE.includes(url)) return;
        try {
          const res = await fetch(url, { cache: 'reload' });
          if (!res.ok) return;
          await cache.put(url, res.clone());
          if (url.endsWith('.css')) {
            const css = await res.text();
            const fontRefs = Array.from(css.matchAll(/url\(([^)]+)\)/g))
              .map((m) => m[1].replace(/['"]/g, '').trim())
              .filter((ref) => ref && !ref.startsWith('data:') && !ref.startsWith('http'))
              .map((ref) => new URL(ref, url).href);
            await Promise.all(
              Array.from(new Set(fontRefs)).map(async (fontUrl) => {
                try {
                  const fontRes = await fetch(fontUrl, { cache: 'reload' });
                  if (fontRes.ok) await cache.put(fontUrl, fontRes);
                } catch {
                  /* 字体缓存失败不阻塞安装 */
                }
              }),
            );
          }
        } catch {
          /* 单个资源失败不阻塞安装 */
        }
      }),
    );
  } catch {
    /* 预缓存失败时仍可在线使用 */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await Promise.all(
        CORE.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }));
          } catch {
            /* 单个资源失败不阻塞安装 */
          }
        }),
      );
      await precacheBuildAssets(cache);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // 只清理新版自己的缓存；旧版 web-3.0 的 `worddrill-3.0.0` 缓存必须保留（/legacy/ 离线用）
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('worddrill-web-') && key !== VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === LEGACY_ROOT || url.pathname.startsWith(LEGACY_PATH)) return;

  // Navigation requests: network-first with app-shell fallback (SPA routes).
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(INDEX_URL, copy));
          return response;
        })
        .catch(() =>
          caches
            .match(INDEX_URL, { cacheName: VERSION, ignoreVary: true })
            .then((cached) => cached || caches.match(scopeUrl('./'), { cacheName: VERSION, ignoreVary: true })),
        ),
    );
    return;
  }

  // Static assets & data: cache-first, fill cache in background.
  // - cacheName：只在当前版本缓存里查，避免旧版 web-3.0 同源遗留的 `worddrill-3.0.0`
  //   缓存命中旧 `/index.html`、`/style.css`、`/manifest.webmanifest` 等把新站"劫持"回旧版；
  // - ignoreVary：静态服务常带 `Vary: Accept-Encoding`，而 cache.put 的合成请求无该头，
  //   不忽略 Vary 会导致离线时 hash 资源全部 MISS。
  event.respondWith(
    caches.match(request, { cacheName: VERSION, ignoreVary: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
    }),
  );
});
