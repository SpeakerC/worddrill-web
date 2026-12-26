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
