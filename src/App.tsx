import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BootSplash, Button, GlassCard } from './components/ui';
import { Icon } from './components/icons';
import { initApp, useAppState } from './data/store';
import { ensurePhraseProgressLoaded } from './data/phraseStore';
import { ensureNextStoreLoaded } from './data/nextStore';
import { prefetchOfflineChunks } from './pwa';
import PracticePage from './pages/PracticePage';

const NextApp = lazy(() => import('./pages/next/NextApp'));

// 首屏只同步加载练习页；其余页面（会话/复习/词库/我的等）按路由懒加载成独立 chunk，
// 显著减小首次访问需要下载的 JS/CSS；所有 chunk 仍会被 Service Worker 预缓存以支持离线。
const ReviewPage = lazy(() => import('./pages/ReviewPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const SessionPage = lazy(() => import('./pages/SessionPage'));
const MinePage = lazy(() => import('./pages/MinePage'));
const MistakesPage = lazy(() => import('./pages/MistakesPage'));
const LearnedPage = lazy(() => import('./pages/LearnedPage'));
const WordListPage = lazy(() => import('./pages/WordListPage'));
const ReportPage = lazy(() => import('./pages/ReportPage'));
const AchievementsPage = lazy(() => import('./pages/AchievementsPage'));
const VocabTestPage = lazy(() => import('./pages/VocabTestPage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function ThemeSync() {
  const { settings } = useAppState();
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark =
        settings.themeMode === 'DARK' || (settings.themeMode === 'SYSTEM' && mq.matches);
      const root = document.documentElement;
      root.dataset.theme = dark ? 'dark' : 'light';
      root.dataset.palette = settings.colorPalette;
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (meta) {
        window.requestAnimationFrame(() => {
          const color = getComputedStyle(root).getPropertyValue('--bg').trim();
          if (color) meta.content = color;
        });
      }
    };
    apply();
    if (settings.themeMode === 'SYSTEM') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [settings.themeMode, settings.colorPalette]);
  return null;
}

export default function App() {
  const state = useAppState();

  useEffect(() => {
    void initApp();
  }, []);

  // 启动完成后在空闲时预取会话页 chunk（开始练习的主路径）；首次访问弱网下点击"开始练习"不等待下载。
  useEffect(() => {
    if (!state.ready) return undefined;
    // 首屏就绪后：后台让 SW 预取懒加载 chunk，并预取会话页（开始练习主路径）
    void ensurePhraseProgressLoaded();
    void ensureNextStoreLoaded();
    prefetchOfflineChunks();
    const timer = window.setTimeout(() => {
      void import('./pages/SessionPage');
    }, 900);
    return () => window.clearTimeout(timer);
  }, [state.ready]);

  if (state.error) {
    return (
      <div className="boot-splash" role="alert">
        <GlassCard padded style={{ maxWidth: 420 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
            <span className="empty-state__icon" style={{ color: 'var(--wrong)', background: 'var(--wrong-bg)' }}>
              <Icon name="errorOutline" size={26} aria-hidden />
            </span>
            <h1 style={{ fontSize: 19, fontWeight: 800 }}>启动遇到问题</h1>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              {state.error}
            </p>
            <p style={{ fontSize: 12, color: 'var(--text-hint)', lineHeight: 1.6 }}>
              请确认浏览器允许本页使用本地存储（IndexedDB），或刷新页面重试。
            </p>
            <Button icon="refresh" onClick={() => void initApp()}>
              重新加载
            </Button>
          </div>
        </GlassCard>
      </div>
    );
  }

  if (!state.ready) {
    return <BootSplash phase={state.bootPhase} progress={state.bootProgress} />;
  }

  if (state.settings.appMode === 'NEXT') {
    return (
      <HashRouter>
        <ThemeSync />
        <AppShell>
          <Suspense
            fallback={
              <div className="page-loading" role="status" aria-live="polite">
                正在加载 Next 模式…
              </div>
            }
          >
            <NextApp />
          </Suspense>
        </AppShell>
      </HashRouter>
    );
  }

  return (
    <HashRouter>
      <ThemeSync />
      <AppShell>
        <Suspense
          fallback={
            <div className="page-loading" role="status" aria-live="polite">
              正在加载页面…
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Navigate to="/practice" replace />} />
            <Route path="/practice" element={<PracticePage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/mine" element={<MinePage />} />
            <Route path="/session" element={<SessionPage />} />
            <Route path="/mistakes" element={<MistakesPage />} />
            <Route path="/learned" element={<LearnedPage />} />
            <Route path="/starred" element={<WordListPage kind="starred" />} />
            <Route path="/blocked" element={<WordListPage kind="blocked" />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/achievements" element={<AchievementsPage />} />
            <Route path="/vocab-test" element={<VocabTestPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/next/*" element={<Navigate to="/mine" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AppShell>
    </HashRouter>
  );
}
