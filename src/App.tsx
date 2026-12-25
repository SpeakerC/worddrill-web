import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BootSplash, Button, GlassCard } from './components/ui';
import { Icon } from './components/icons';
import { initApp, useAppState } from './data/store';
import PracticePage from './pages/PracticePage';
import ReviewPage from './pages/ReviewPage';
import LibraryPage from './pages/LibraryPage';
import MinePage from './pages/MinePage';
import SessionPage from './pages/SessionPage';
import MistakesPage from './pages/MistakesPage';
import LearnedPage from './pages/LearnedPage';
import WordListPage from './pages/WordListPage';
import ReportPage from './pages/ReportPage';
import AchievementsPage from './pages/AchievementsPage';
import VocabTestPage from './pages/VocabTestPage';
import ImportPage from './pages/ImportPage';
import NotFoundPage from './pages/NotFoundPage';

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

  return (
    <HashRouter>
      <ThemeSync />
      <AppShell>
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
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
    </HashRouter>
  );
}
