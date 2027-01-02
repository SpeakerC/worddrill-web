import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { APP_VERSION } from '../domain';
import { useAppState, clearNotice, setThemeMode } from '../data/store';
import { Icon, type IconName } from './icons';
import { Toast } from './ui';

export interface ShellTab {
  path: string;
  label: string;
  enLabel: string;
  icon: IconName;
}

export const SHELL_TABS: ShellTab[] = [
  { path: '/practice', label: '练习', enLabel: 'Practice', icon: 'navPractice' },
  { path: '/review', label: '复习', enLabel: 'Review', icon: 'navReview' },
  { path: '/library', label: '词库', enLabel: 'Library', icon: 'navLibrary' },
  { path: '/mine', label: '我的', enLabel: 'Mine', icon: 'navMine' },
];

export const NEXT_SHELL_TABS: ShellTab[] = [
  { path: '/next/practice', label: '练习', enLabel: 'Practice', icon: 'navPractice' },
  { path: '/next/review', label: '复习', enLabel: 'Review', icon: 'navReview' },
  { path: '/next/library', label: '词库', enLabel: 'Library', icon: 'navLibrary' },
  { path: '/next/mine', label: '我的', enLabel: 'Mine', icon: 'navMine' },
];

function useIsDark(themeMode: 'SYSTEM' | 'LIGHT' | 'DARK'): boolean {
  const [prefersDark, setPrefersDark] = useState(
    () => (typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false),
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  if (themeMode === 'DARK') return true;
  if (themeMode === 'LIGHT') return false;
  return prefersDark;
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const state = useAppState();
  const notice = state.notice;
  const activePath = location.pathname;
  const isNextMode = state.settings.appMode === 'NEXT';
  const enUi = isNextMode && state.settings.nextEnglishUi;
  const tabs = isNextMode ? NEXT_SHELL_TABS : SHELL_TABS;
  const isSession = activePath === '/session' || activePath === '/next/session';
  const isMainTab = isNextMode
    ? !isSession && (tabs.some((t) => t.path === activePath) || activePath === '/' || activePath === '/next')
    : SHELL_TABS.some((t) => t.path === activePath);
  const showRail = !isSession;
  const showDock = isMainTab;
  const activeTabPath = (() => {
    if (isNextMode) {
      if (tabs.some((t) => t.path === activePath)) return activePath;
      return '/next/practice';
    }
    if (isMainTab) return activePath;
    if (activePath === '/import') return '/library';
    if (
      ['/mistakes', '/learned', '/starred', '/blocked', '/report', '/achievements', '/vocab-test'].includes(
        activePath,
      )
    ) {
      return '/review';
    }
    return '';
  })();
  const isDark = useIsDark(state.settings.themeMode);

  useEffect(() => {
    if (!notice) return;
    const id = notice.id;
    const timer = window.setTimeout(() => {
      if (state.notice?.id === id) clearNotice();
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [notice, state.notice?.id]);

  const goTab = (tab: ShellTab) => {
    if (tab.path === activePath) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate(tab.path);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const toggleTheme = () => {
    setThemeMode(isDark ? 'LIGHT' : 'DARK');
  };

  return (
    <div className="app-shell">
      {showRail ? (
        <aside className="side-rail" aria-label={enUi ? 'Main navigation' : '主导航'}>
          <button
            type="button"
            className="side-rail__brand"
            aria-label={enUi ? 'WordDrill Home' : 'WordDrill 首页'}
            onClick={() => goTab(tabs[0]!)}
            style={{ background: 'transparent', padding: 0 }}
          >
            <Icon name="logo" size={46} aria-hidden />
          </button>
          <nav className="side-rail__tabs" aria-label={enUi ? 'Primary tabs' : '主导航'}>
            {tabs.map((tab) => {
              const active = tab.path === activeTabPath;
              const label = enUi ? tab.enLabel : tab.label;
              return (
                <button
                  key={tab.path}
                  type="button"
                  className={`rail-tab${active ? ' is-active' : ''}`}
                  onClick={() => goTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                >
                  <span className="rail-tab__icon">
                    <Icon name={tab.icon} size={22} aria-hidden />
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
          <div className="side-rail__foot">
            <button
              type="button"
              className="rail-theme-btn"
              onClick={toggleTheme}
              aria-label={
                enUi
                  ? isDark
                    ? 'Switch to light theme'
                    : 'Switch to dark theme'
                  : isDark
                    ? '切换到浅色外观'
                    : '切换到深色外观'
              }
              title={
                enUi
                  ? isDark
                    ? 'Switch to light theme'
                    : 'Switch to dark theme'
                  : isDark
                    ? '切换到浅色外观'
                    : '切换到深色外观'
              }
            >
              <Icon name="palette" size={18} aria-hidden />
            </button>
            <span className="rail-version" aria-hidden>
              v{APP_VERSION} · WEB
            </span>
          </div>
        </aside>
      ) : null}

      <div className={`app-main${showRail ? ' app-main--rail' : ''}${showDock ? '' : ' app-main--no-dock'}`}>
        {children}
      </div>

      {showDock ? (
        <>
          <button
            type="button"
            className="dock-theme-btn"
            onClick={toggleTheme}
            aria-label={isDark ? '切换到浅色外观' : '切换到深色外观'}
            title={isDark ? '切换到浅色外观' : '切换到深色外观'}
          >
            <Icon name="palette" size={18} aria-hidden />
          </button>
          <div className="dock-wrap">
          <nav className="dock" aria-label={enUi ? 'Main navigation' : '主导航'}>
            {tabs.map((tab) => {
              const active = tab.path === activeTabPath;
              const label = enUi ? tab.enLabel : tab.label;
              return (
                <button
                  key={tab.path}
                  type="button"
                  className={`dock-tab${active ? ' is-active' : ''}`}
                  onClick={() => goTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                >
                  <span className="dock-tab__icon">
                    <Icon name={tab.icon} size={21} aria-hidden />
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
          </div>
        </>
      ) : null}

      {notice ? <Toast message={notice.message} /> : null}
    </div>
  );
}
