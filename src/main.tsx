import '@fontsource-variable/manrope/index.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initPwaInstallCapture, registerServiceWorker } from './pwa';

initPwaInstallCapture();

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