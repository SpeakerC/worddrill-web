/* WordDrill Web service worker · offline app shell + runtime cache + legacy coexistence
 *
 * 全部路径相对 SW 作用域（支持 GitHub Pages 子路径部署，如 /repo/）。
 * 策略概览：
 * - 安装：只预缓存 App Shell（index + 首屏 JS/CSS/字体 + 图标 + 懒加载 chunk 清单），
 *   不再重复下载 1.7MB 词表 JSON；词表由页面首次拉取后通过 WD_CACHE_URLS 消息交给 SW 缓存
 *   （通常直接命中 HTTP 缓存，避免首访双倍下载）。
 * - 导航：stale-while-revalidate —— 已缓存 index.html 时立即返回（二次启动/弱网秒开），
 *   同时后台拉取新版本并在校验资源后更新缓存。
 * - 静态资源/数据：cache-first（限定当前 VERSION 缓存，避免命中旧版 web-3.0 的同名文件）。
 * - /legacy/ 完全放行，由旧版自己的 SW（scope=/legacy/）负责。
 */
/* 构建时由 vite.config.ts 的 swAssetManifest 插件自动注入为
 * `worddrill-web-<package.version>-<buildHash>`（见 docs/DEPLOY.md），
 * 避免发版改词库/协议却漏改 VERSION 导致老用户长期命中旧缓存（审计 F-07）。 */
const VERSION = 'worddrill-web-v2.0.0-rc5-1';
const SCOPE = self.registration.scope;
const scopeUrl = (path) => new URL(path, SCOPE).href;
const INDEX_URL = scopeUrl('index.html');
const ROOT_URL = scopeUrl('./');
/* 旧版 web-3.0 挂在 <scope>/legacy/，由它自己的 SW（scope=/legacy/）负责；
 * 新 SW 必须完全放行该前缀，尤其不能把 /legacy/ 的导航响应写进新站的 INDEX_URL 缓存。 */
const LEGACY_PATH = new URL('legacy/', SCOPE).pathname;
const LEGACY_ROOT = LEGACY_PATH.replace(/\/$/, '');
const SHELL = [
  ROOT_URL,
  scopeUrl('manifest.webmanifest'),
  scopeUrl('icons/icon.svg'),
  scopeUrl('icons/icon-192.png'),
  scopeUrl('icons/icon-512.png'),
  scopeUrl('icons/icon-maskable-512.png'),
  // 小体量数据（共约 40KB gzip）：不阻塞首屏，但安装时预缓存，保证离线时帮助/隐私/词组/僻义可用。
  // 两本大词表（1.7MB）不在此处，由页面首次拉取后通过 WD_CACHE_URLS 交给 SW（避免首访重复下载）。
  scopeUrl('data/word_renames.json'),
  scopeUrl('data/phrase_groups.json'),
  scopeUrl('data/rare_meanings.json'),
  scopeUrl('data/about.txt'),
  scopeUrl('data/privacy.md'),
  scopeUrl('data/license.md'),
];

function isLegacy(pathname) {
  return pathname === LEGACY_ROOT || pathname.startsWith(LEGACY_PATH);
}

/** 把 HTML 中引用的同源资源（JS/CSS/图标等）与 CSS 内字体写入缓存；已缓存的跳过。 */
async function cacheBuildFromHtml(html, cache, { cacheMode = 'default' } = {}) {
  try {
    const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g))
      .map((m) => m[1])
      .filter((ref) => !ref.startsWith('http') && !ref.startsWith('data:') && !ref.startsWith('#'))
      .map((ref) => new URL(ref, INDEX_URL).href)
      .filter((url) => url.startsWith(SCOPE));
    const unique = Array.from(new Set(refs));
    await Promise.all(
      unique.map(async (url) => {
        try {
          if (await cache.match(url, { ignoreVary: true })) return;
          const res = await fetch(url, { cache: cacheMode });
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
                  if (await cache.match(fontUrl, { ignoreVary: true })) return;
                  const fontRes = await fetch(fontUrl, { cache: cacheMode });
                  if (fontRes.ok) await cache.put(fontUrl, fontRes);
                } catch {
                  /* 字体缓存失败不阻塞 */
                }
              }),
            );
          }
        } catch {
          /* 单个资源失败不阻塞 */
        }
      }),
    );
  } catch {
    /* ignore */
  }
}

/** 预缓存懒加载 chunk 清单（vite 构建产物 dist/sw-assets.json）。 */
async function cacheLazyChunks(cache) {
  try {
    const res = await fetch(scopeUrl('sw-assets.json'), { cache: 'no-cache' });
    if (!res.ok) return;
    const data = await res.json();
    const files = Array.isArray(data?.files) ? data.files : [];
    await Promise.all(
      files.map(async (file) => {
        try {
          const url = new URL(file, SCOPE).href;
          if (!url.startsWith(SCOPE)) return;
          if (await cache.match(url, { ignoreVary: true })) return;
          const r = await fetch(url, { cache: 'default' });
          if (r.ok) await cache.put(url, r);
        } catch {
          /* ignore */
        }
      }),
    );
  } catch {
    /* 清单缺失不阻塞 */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      // 1) index.html 用 reload 保证拿到当前部署版本（很小），并缓存其引用资源（命中 HTTP 缓存）
      try {
        const indexRes = await fetch(INDEX_URL, { cache: 'reload' });
        if (indexRes.ok && indexRes.type === 'basic') {
          const html = await indexRes.clone().text();
          await cache.put(INDEX_URL, indexRes);
          await cacheBuildFromHtml(html, cache);
          try {
            await cache.put(ROOT_URL, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* 离线安装/极端情况忽略 */
      }
      // 2) 图标/manifest 等小资源
      await Promise.all(
        SHELL.map(async (url) => {
          if (url === ROOT_URL || url === INDEX_URL) return;
          try {
            if (await cache.match(url, { ignoreVary: true })) return;
            const res = await fetch(url, { cache: 'default' });
            if (res.ok) await cache.put(url, res);
          } catch {
            /* ignore */
          }
        }),
      );
      // 3) 懒加载 chunk 不在 install 阶段预取（避免首访与首屏资源抢带宽）：
      //    页面就绪后发 WD_PREFETCH_CHUNKS 消息，由 SW 在后台补全，保证离线时任意页面可用。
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

/** 页面首次加载数据后，把 URL 列表交给 SW 缓存（通常命中 HTTP 缓存，不额外下载）。 */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'WD_PREFETCH_CHUNKS') {
    event.waitUntil(
      (async () => {
        try {
          const cache = await caches.open(VERSION);
          await cacheLazyChunks(cache);
        } catch {
          /* ignore */
        }
      })(),
    );
    return;
  }
  if (!data || data.type !== 'WD_CACHE_URLS' || !Array.isArray(data.urls)) return;
  const urls = data.urls
    .filter((u) => typeof u === 'string')
    .map((u) => {
      try {
        return new URL(u, SCOPE).href;
      } catch {
        return null;
      }
    })
    .filter((u) => u && u.startsWith(SCOPE) && !isLegacy(new URL(u).pathname));
  if (urls.length === 0) return;
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(VERSION);
        await Promise.all(
          Array.from(new Set(urls)).map(async (url) => {
            try {
              if (await cache.match(url, { ignoreVary: true })) return;
              const res = await fetch(url, { cache: 'default' });
              if (res.ok) await cache.put(url, res);
            } catch {
              /* ignore */
            }
          }),
        );
      } catch {
        /* ignore */
      }
    })(),
  );
});

/** 导航请求：返回已缓存 index（若有），后台更新。 */
async function handleNavigation(event, request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(INDEX_URL, { ignoreVary: true });
  const networkPromise = (async () => {
    const res = await fetch(request, { cache: 'no-cache' });
    if (res && res.ok && res.type === 'basic') {
      try {
        const html = await res.clone().text();
        const prev = cached ? await cached.clone().text() : '';
        if (html !== prev) {
          // 新部署：先缓存新 index 引用的资源，再替换 index，避免"新 HTML + 旧资源"不一致
          await cacheBuildFromHtml(html, cache);
          await cache.put(INDEX_URL, res.clone());
          await cache.put(ROOT_URL, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
        }
      } catch {
        /* ignore */
      }
    }
    return res;
  })();
  if (cached) {
    event.waitUntil(networkPromise.catch(() => {}));
    return cached;
  }
  try {
    const fresh = await networkPromise;
    if (fresh) return fresh;
  } catch {
    /* offline */
  }
  return (await cache.match(ROOT_URL, { ignoreVary: true })) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isLegacy(url.pathname)) return;

  // Navigation requests: stale-while-revalidate（缓存优先 + 后台更新）。
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event, request));
    return;
  }

  // 内置数据/文档（words*.json、phrase/rare/renames、about/privacy/license）：
  // stale-while-revalidate —— 先返回缓存（离线可用），同时后台拉新并写回；
  // 配合构建时自动注入 VERSION，发版修正词库/协议后老用户也能自动拿到新内容（审计 F-07）。
  if (/\/data\/[^/]+\.(?:json|md|txt)$/.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const cached = await cache.match(request, { ignoreVary: true });
        const network = fetch(request, { cache: 'no-cache' }).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            cache.put(request, copy).catch(() => {});
          }
          return response;
        });
        if (cached) {
          event.waitUntil(network.catch(() => {}));
          return cached;
        }
        try {
          return await network;
        } catch {
          return Response.error();
        }
      })(),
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
            caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
    }),
  );
});
