import '@fontsource-variable/manrope/index.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initCloudSync } from './data/sync/cloudSync';
import {
  initChunkErrorRecovery,
  initPwaInstallCapture,
  initSwUpdateOnNavigate,
  registerServiceWorker,
} from './pwa';

initPwaInstallCapture();
initCloudSync();
if (import.meta.env.PROD) {
  // 发版后旧页面懒加载旧 chunk 404 时自动刷新恢复；新 SW 接管后在下一次路由切换时更新。
  initChunkErrorRecovery();
  initSwUpdateOnNavigate();
}

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (import.meta.env.PROD) {
  registerServiceWorker();
}
