interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

export function initPwaInstallCapture(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
  });
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function canPromptInstall(): boolean {
  return deferredPrompt !== null;
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    deferredPrompt = null;
    return choice.outcome;
  } catch {
    deferredPrompt = null;
    return 'unavailable';
  }
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href;
    navigator.serviceWorker.register(swUrl, { scope: './' }).catch(() => {
      /* SW 注册失败不影响在线使用 */
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 发版后旧 chunk 404 的自动恢复（懒加载 chunk 名带内容 hash，新部署后旧文件会被移除）      */
/* -------------------------------------------------------------------------- */

const CHUNK_RELOAD_KEY = 'worddrill-web-chunk-reload-at';
const CHUNK_RELOAD_WINDOW_MS = 15_000;
const CHUNK_ERROR_PATTERN =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading (?:CSS )?chunk [\w-]+ failed|ChunkLoadError/i;

let chunkReloadInMemory = false;

/** 判断是否为「懒加载 chunk / CSS 加载失败」类错误。 */
export function isChunkLoadError(message: string): boolean {
  return CHUNK_ERROR_PATTERN.test(message);
}

/**
 * 旧页面（旧 index）请求已被新部署移除的 hash chunk 时，刷新一次以拿到新 index。
 * 15 秒内最多刷新一次，避免离线/持续失败时死循环；离线时不刷新（保留当前页面与提示）。
 */
function reloadOnceForStaleChunks(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  let recent = false;
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
    recent = Number.isFinite(last) && Date.now() - last < CHUNK_RELOAD_WINDOW_MS;
  } catch {
    /* sessionStorage 不可用：退回内存标记（仅能防同页内重复刷新） */
    recent = chunkReloadInMemory;
  }
  if (recent) return false;
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    chunkReloadInMemory = true;
  }
  window.location.reload();
  return true;
}

/**
 * 监听 Vite 预加载失败（`vite:preloadError`，覆盖懒加载 JS 与 CSS）与动态 import 拒绝，
 * 在确认是 chunk 加载失败且在线时刷新页面。新页面会由新 SW / 网络拿到新的 index 与 chunk。
 */
export function initChunkErrorRecovery(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    // 阻止 Vite 继续抛出未捕获错误；刷新后由新版本接管
    event.preventDefault();
    reloadOnceForStaleChunks();
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { message?: string } | string | undefined;
    const message = typeof reason === 'string' ? reason : String(reason?.message ?? '');
    if (!isChunkLoadError(message)) return;
    event.preventDefault();
    reloadOnceForStaleChunks();
  });
}

/**
 * 新 SW 接管后（发版更新）：不立即打断当前页面/练习会话，而是在下一次离开会话的
 * 路由切换（hashchange）时刷新一次，让用户自然过渡到新版本；若用户停留在当前页，
 * 旧页面仍可借 SW 保留的旧版本缓存继续使用，直到下次手动刷新。
 */
export function initSwUpdateOnNavigate(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let updatePending = false;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    updatePending = true;
  });
  window.addEventListener('hashchange', () => {
    if (!updatePending || refreshing) return;
    // 练习会话中不打断；等离开会话后的下一次路由切换再刷新
    if (window.location.hash.startsWith('#/session')) return;
    refreshing = true;
    window.location.reload();
  });
}

/**
 * 首屏就绪后在后台预取懒加载页面 chunk（由 SW 缓存），保证离线时任意页面可打开。
 * 不阻塞首屏；首次访问弱网下不会与 JS/词表抢带宽。
 */
export function prefetchOfflineChunks(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const send = (worker: ServiceWorker | null | undefined) => {
    if (!worker) return;
    try {
      worker.postMessage({ type: 'WD_PREFETCH_CHUNKS' });
    } catch {
      /* ignore */
    }
  };
  if (navigator.serviceWorker.controller) send(navigator.serviceWorker.controller);
  void navigator.serviceWorker.ready
    .then((reg) => send(reg.active))
    .catch(() => {
      /* ignore */
    });
}
