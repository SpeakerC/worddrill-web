import * as repo from './js/repo.js';
import { richText } from './js/about.js';
import * as settings from './js/settings.js';
import { speak, supported as speechSupported, warmup as warmupSpeech } from './js/speech.js';
import {
  applyTheme, themePref, setThemePref, watchSystem,
  applyPalette, palettePref, setPalette, PALETTES,
} from './js/theme.js';
import { mistakesCsv, csvFileName, CSV_BOM } from './js/csv.js';
import { isAcceptable, diagnose, HEARING_MODES, TTS_MODES } from './js/quiz.js';
import { areConfusable } from './js/confuse.js';
import { phoneticFor, phoneticsOf, phraseOf, accentLabel } from './js/wordinfo.js';
import { RATING_LIST } from './js/review.js';
import { matchesPosFilter } from './js/pos.js';
import { smartParse } from './js/smartparse.js';
import { renderReportImage } from './js/report-image.js';
import { generateExample } from './js/example.js';

/** AI 图标：四角星 + 小星，导入页和设置共用。 */
const AI_ICON = `<svg class="ai-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l1.8 5.4L19.2 10l-5.4 1.8L12 17.2l-1.8-5.4L4.8 10l5.4-1.8L12 2.8Z"/><path d="M19 14.6l.9 2.5 2.5.9-2.5.9-.9 2.5-.9-2.5-2.5-.9 2.5-.9.9-2.5Z"/></svg>`;

/* ============================================================
 * 单词练习 · 前端（纯静态版，数据存在浏览器里）
 * 单页应用，hash 路由：#/、#/list、#/books、#/import、#/practice、#/result
 * ============================================================ */

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('show'));
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toastEl.classList.remove('show');
    setTimeout(() => { toastEl.hidden = true; }, 220);
  }, 2200);
}

/* ---------- 状态 ---------- */

const state = {
  books: [],
  bookId: null,
  mode: 'en_zh',
  modes: {},
  about: null,
  count: 20,
  start: null,
  end: null,
  stats: null,
  practice: null,
  result: null,
  listFilter: 'all',
  studiedFilter: 'all',
  mistakeSort: 'recent',
  listLimit: 200,
  search: '',
  letterFrom: '',
  letterTo: '',
  letterJump: '',
  posFilter: '',
  reportBookId: null,
  importBookId: null,
  searchTimer: null,
  customQuiz: {
    source: 'unlearned',
    posFilter: '',
    excludeKnown: true,
    shuffleOrder: true,
    mode: 'en_zh',
    limit: 20,
  },
  vocabTest: null,
};

const currentBook = () => state.books.find((b) => b.id === state.bookId) || null;
const modeLabel = (key) => (state.modes[key] || {}).label || '练习';

/** 关闭朗读时，听音类题型不出现在首页/复习选题型里（与 Android 一致）。 */
function availableModeKeys() {
  const keys = Object.keys(state.modes);
  if (settings.ttsEnabled()) return keys;
  return keys.filter((key) => !TTS_MODES.has(key));
}

/* 界面偏好（上次选的词库 / 练习方式），和词库数据分开存 */
const prefs = {
  get(key, fallback = '') {
    try {
      const value = localStorage.getItem(key);
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, String(value)); } catch { /* 忽略 */ }
  },
};

/* ---------- 路由 ---------- */

async function boot() {
  applyTheme();
  applyPalette();
  watchSystem();
  warmupSpeech();
  const data = await repo.init({
    onStorageError: (err) => {
      const quota = /quota/i.test(`${err.name || ''} ${err.message || ''}`);
      toast(quota
        ? '保存失败：本地空间不足，请先导出备份并清理旧快照'
        : `保存失败：${err.message}`);
    },
  });
  state.books = data.books;
  state.modes = data.modes;
  state.about = data.about;
  const saved = Number(prefs.get('worddrill.bookId', 0));
  const found = state.books.find((b) => b.id === saved);
  state.bookId = found ? found.id : (state.books[0] ? state.books[0].id : null);
  const savedMode = prefs.get('worddrill.mode');
  if (savedMode && state.modes[savedMode]) state.mode = savedMode;
  if (!availableModeKeys().includes(state.mode)) {
    state.mode = availableModeKeys().includes('en_zh') ? 'en_zh' : (availableModeKeys()[0] || 'en_zh');
  }
  await route();
  afterBoot();
}

function afterBoot() {
  keepStorage();
  registerServiceWorker();
  setupReviewReminder();
}

/* 申请「持久化存储」，降低浏览器在空间紧张时清掉数据的概率 */
async function keepStorage() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* 不支持就算了 */
  }
}

/* 页面隐藏或关闭前，把还在防抖里的写入落盘 */
for (const event of ['pagehide', 'visibilitychange', 'beforeunload']) {
  window.addEventListener(event, () => {
    if (event !== 'visibilitychange' || document.visibilityState === 'hidden') repo.flush();
  });
}

async function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [name] = hash.split('/');
  // 页面级样式钩子，每次路由先清掉，避免残留
  app.classList.remove('on-report');
  app.classList.toggle('no-sidenav', name === 'practice' || name === 'result');
  renderSidenav(name);
  try {
    if (name === 'practice') return renderPractice();
    if (name === 'result') return renderResult();
    if (name === 'list') return renderList();
    if (name === 'starred') { state.listFilter = 'starred'; return renderList(); }
    if (name === 'mistakes') { state.listFilter = 'mistakes'; return renderList(); }
    if (name === 'books') return renderBooks();
    if (name === 'import') return renderImport();
    if (name === 'studied') return renderStudied();
    if (name === 'report') return renderReport();
    if (name === 'achievements') return renderAchievements();
    if (name === 'vocab-test') return renderVocabTest();
    if (name === 'custom-quiz') return renderCustomQuiz();
    if (name === 'settings') return renderSettings();
    if (name === 'privacy') return renderPrivacy();
    return renderHome();
  } catch (err) {
    app.innerHTML = `${topbar()}<div class="card"><p>出错了：${esc(err.message)}</p>
      <button class="btn" data-action="home">回到首页</button></div>`;
  }
}

window.addEventListener('hashchange', () => { route(); });

/* ---------- 通用片段 ---------- */

/** 移动端导航开关：标题左侧三个点。桌面端由 CSS 隐藏。 */
function navToggleHtml() {
  return `
    <button class="icon-btn nav-toggle" data-action="open-nav" type="button"
            title="导航" aria-label="打开导航" aria-expanded="false">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="5.4" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.6" r="1.7"/>
      </svg>
    </button>`;
}

function topbar() {
  return `
    <header class="topbar">
      ${navToggleHtml()}
      <h1>单词练习</h1>
    </header>`;
}

/** 首页黄框：默认词表发现错词时，引导去设置里重新部署。 */
function wordlistNoticeHtml() {
  return `
    <div class="home-notice">
      <div class="home-notice-text">如在默认词表内发现错词，请重新部署默认词库。</div>
      <button class="btn small ghost" data-action="home-to-settings">转到 设置</button>
    </div>`;
}

/* ---------- 侧边导航（桌面端） ---------- */

const NAV_ITEMS = [
  { hash: '#/', label: '单词练习', icon: 'book' },
  { hash: '#/starred', label: '星标词汇', icon: 'star' },
  { hash: '#/studied', label: '已练词汇', icon: 'check' },
  { hash: '#/mistakes', label: '错题本', icon: 'wrong' },
  { hash: '#/report', label: '学习报告', icon: 'chart' },
  { hash: '#/settings', label: '设置', icon: 'gear' },
];

const NAV_ICONS = {
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19"/>',
  star: '<path d="M12 3.4l2.7 5.5 6 .9-4.35 4.24 1.03 6L12 17.2l-5.38 2.84 1.03-6L3.3 9.8l6-.9L12 3.4Z"/>',
  check: '<circle cx="12" cy="12" r="8.4"/><path d="M8.2 12.2l2.6 2.6 5-5.2"/>',
  wrong: '<circle cx="12" cy="12" r="8.4"/><path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6"/>',
  chart: '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="12" width="3" height="5" rx="1"/><rect x="12.5" y="8.5" width="3" height="8.5" rx="1"/><rect x="18" y="5" width="3" height="12" rx="1"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v0a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/>',
};

/** 当前路由属于哪一个导航项：报告、设置各自独立，其余都算单词练习。 */
function navKeyFor(name) {
  if (name === 'report') return '#/report';
  if (name === 'settings' || name === 'privacy') return '#/settings';
  if (name === 'starred') return '#/starred';
  if (name === 'studied') return '#/studied';
  if (name === 'mistakes') return '#/mistakes';
  return '#/';
}

/** 侧边导航每次渲染一次，只在路由变化时更新高亮。 */
function renderSidenav(name) {
  const nav = document.getElementById('sidenav');
  if (!nav) return;
  if (!nav.dataset.ready) {
    nav.innerHTML = `
      <div class="sidenav-brand">
        <img class="sidenav-logo" src="./icon.png" alt="">
        <span>单词练习</span>
      </div>
      <div class="sidenav-items">
        ${NAV_ITEMS.map((item, i) => `
          <a class="nav-item" href="${item.hash}" data-nav="${item.hash}" style="--i:${i}">
            <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${NAV_ICONS[item.icon]}</svg>
            <span class="nav-label">${item.label}</span>
            <span class="nav-glow"></span>
          </a>`).join('')}
      </div>`;
    nav.dataset.ready = '1';
  }
  const active = navKeyFor(name);
  nav.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === active);
  });
}

/* ---------- 移动端导航（标题左侧三点展开） ---------- */

/** 打开手机端导航抽屉。桌面端不显示三点按钮，走不到这里。 */
function openNavDrawer() {
  if (document.querySelector('.nav-drawer')) return;
  const active = navKeyFor(location.hash.replace(/^#\/?/, '').split('/')[0]);
  const overlay = document.createElement('div');
  overlay.className = 'nav-drawer';
  overlay.innerHTML = `
    <div class="nav-sheet" role="dialog" aria-label="导航">
      <div class="nav-sheet-head">
        <img class="sidenav-logo" src="./icon.png" alt="">
        <span>单词练习</span>
        <button class="icon-btn" data-action="close-nav" title="关闭" aria-label="关闭导航">✕</button>
      </div>
      <div class="nav-sheet-items">
        ${NAV_ITEMS.map((item, i) => `
          <a class="nav-item${item.hash === active ? ' active' : ''}" href="${item.hash}" data-nav="${item.hash}" style="--i:${i}">
            <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${NAV_ICONS[item.icon]}</svg>
            <span class="nav-label">${item.label}</span>
          </a>`).join('')}
      </div>
    </div>`;

  const close = () => {
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), 180);
    document.querySelectorAll('[data-action="open-nav"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (event) => { if (event.key === 'Escape') close(); };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('[data-action="close-nav"]')) close();
    const link = event.target.closest('[data-nav]');
    if (link) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  document.querySelectorAll('[data-action="open-nav"]').forEach((b) => b.setAttribute('aria-expanded', 'true'));
}

/** 手机端首次打开首页时提示：已支持移动端部署，可在设置里下载 App。 */
function maybeShowMobileTip() {
  if (isStandalone() || prefs.get('worddrill.installTip') === 'off') return;
  if (!isIos() && !isAndroid()) return;
  if (!window.matchMedia('(max-width: 760px)').matches) return;
  if (document.querySelector('.mobile-tip')) return;

  const overlay = openModal(`
    <div class="modal-card mobile-tip" role="dialog" aria-modal="true" aria-labelledby="mobileTipTitle">
      <div class="mobile-tip-icon">
        <img src="./icon.png" alt="">
      </div>
      <h2 id="mobileTipTitle">WordDrill 单词练习</h2>
      <p>现已支持移动端部署</p>
      <div class="mobile-tip-actions">
        <button class="btn" data-close data-action="dismiss-install">了解</button>
      </div>
    </div>`);
  overlay.classList.add('modal-tip');

  /* 弹窗挂在 body 上，app 上的点击委托收不到，这里自己处理 */
  overlay.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="dismiss-install"]')) {
      prefs.set('worddrill.installTip', 'off');
      overlay.remove();
      return;
    }
    if (event.target.closest('[data-action="tip-go-settings"]')) {
      prefs.set('worddrill.installTip', 'off');
      overlay.remove();
      location.hash = '#/settings';
    }
  });
}

/** 手机端首页最下方的安卓 App 下载按钮。APK 地址只在设置页写一次，这里复用。 */
function mobileAppDownloadHtml() {
  const apk = androidApkUrl();
  return `
    <div class="mobile-app-download">
      <a class="btn block apk-btn" href="${apk.url}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v11m0 0l4-4m-4 4l-4-4M5 20h14"/>
        </svg>
        下载安卓 App（${apk.version}）
      </a>
      <small>APK 安装包 · 可在设置中导入网页数据</small>
    </div>`;
}

/** 太阳 / 月亮 主题开关，和「设置」标题同一行。 */
function themeToggleHtml(pref) {
  const dark = document.documentElement.dataset.theme === 'dark';
  return `
    <button class="theme-switch${dark ? ' is-dark' : ''}" data-action="toggle-theme" type="button"
            role="switch" aria-checked="${dark}" title="${dark ? '切换到浅色' : '切换到深色'}">
      <span class="theme-track">
        <span class="theme-knob">
          <svg class="theme-icon sun" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2"/>
            <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6"/>
          </svg>
          <svg class="theme-icon moon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20.5 14.4A8.6 8.6 0 0 1 9.6 3.5a8.7 8.7 0 1 0 10.9 10.9Z"/>
          </svg>
        </span>
      </span>
    </button>`;
}

function pageHead(title, extra = '', backHash = '#/', navPage = false) {
  return `
    <div class="page-head"${navPage ? ' data-navpage' : ''}>
      ${navToggleHtml()}
      <button class="icon-btn back-btn" data-action="back" data-back="${backHash}" title="返回" aria-label="返回">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>
      </button>
      <h2>${esc(title)}</h2>
      <div class="grow"></div>
      ${extra}
    </div>`;
}

function openModal(html) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = html;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('[data-close]')) overlay.remove();
  });
  document.body.appendChild(overlay);
  return overlay;
}

function closeModal(el) {
  if (el) el.remove();
}

/* ---------- 首页 ---------- */

async function renderHome() {
  const book = currentBook();
  if (!book) {
    app.innerHTML = `${topbar()}<div class="empty">还没有词库，先去「词库管理」导入一个吧。</div>`;
    return;
  }
  const stats = repo.stats(book.id);
  state.stats = stats;
  let reviewStats = { due: 0, total: 0, overdue: 0, fresh: 0, answeredToday: 0 };
  try { reviewStats = repo.dueReview(0, 'due').stats; } catch { /* 没数据就当 0 */ }
  const due = reviewStats.due;
  const reviewTotal = reviewStats.total;
  const max = stats.range ? stats.range.end : 0;
  if (state.start == null || state.start > Math.max(max, 1)) state.start = max ? 1 : null;
  if (state.end == null || state.end > max) state.end = max || null;

  const percent = stats.wordCount ? Math.round((stats.practiced / stats.wordCount) * 100) : 0;
  const unmastered = stats.wordCount - stats.learned;
  const available = state.mode === 'quick' ? unmastered : stats.fresh;
  const sub = max
    ? (state.mode === 'quick'
      ? `索引 1 – ${max} · 未掌握 ${unmastered} 词${stats.learned ? ` · 已掌握 ${stats.learned} 个` : ''}${stats.blockedCount ? ` · 屏蔽 ${stats.blockedCount} 个` : ''}`
      : `索引 1 – ${max} · 还有 ${stats.fresh} 词未练${stats.learned ? ` · 已掌握 ${stats.learned} 个` : ''}${stats.blockedCount ? ` · 屏蔽 ${stats.blockedCount} 个` : ''}`)
    : (stats.blockedCount ? `${stats.blockedCount} 个单词都被屏蔽了，恢复后才会出现` : '这个词库还没有单词');

  const books = state.books || [];
  const modeKeys = availableModeKeys();
  if (!modeKeys.includes(state.mode)) {
    state.mode = modeKeys.includes('en_zh') ? 'en_zh' : (modeKeys[0] || 'en_zh');
    prefs.set('worddrill.mode', state.mode);
  }

  const modes = modeKeys.map((key) => {
    const info = state.modes[key] || {};
    return `
      <button class="mode ${state.mode === key ? 'on' : ''}" data-action="mode" data-mode="${key}">
        <span class="check">${state.mode === key ? '✓' : ''}</span>
        <span><b>${esc(info.label || key)}</b><small>${esc(info.desc || '')}</small></span>
      </button>`;
  }).join('');

  let pack = { due: [], mistakes: [], fresh: [], wordIds: [], total: 0, counts: { due: 0, mistakes: 0, fresh: 0 } };
  try { pack = repo.dailyPack(book.id); } catch { /* 没有数据就当空包 */ }
  const examDays = settings.examDaysLeft();
  let examPerDay = 0;
  if (examDays > 0) {
    try {
      const mastery = repo.mastery(book.id);
      examPerDay = Math.max(1, Math.ceil(Math.max(0, mastery.total - mastery.mastered) / examDays));
    } catch {
      examPerDay = Math.max(1, Math.ceil(Math.max(0, stats.wordCount - stats.learned) / examDays));
    }
  }

  app.innerHTML = `
    <div class="center-col wide home-page">
    ${topbar()}
    ${wordlistNoticeHtml()}
    <section class="hero">
      <div class="hero-top">
        <div class="tag">本词库进度</div>
        <div class="hero-book">
          <button type="button" class="hero-pick" id="bookPick" aria-haspopup="listbox" aria-expanded="false">
            <span class="hero-pick-name">${esc(book.name)}</span>
            <svg class="book-select-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="book-picker" id="bookPicker">
            <div class="book-menu" role="listbox" hidden>
              ${books.map((b) => `
                <button type="button" class="book-option${b.id === book.id ? ' active' : ''}" role="option"
                        aria-selected="${b.id === book.id}" data-book="${b.id}">
                  <span class="book-option-main">
                    <span class="book-option-name">${esc(b.name)}</span>
                    <span class="book-option-meta">${b.wordCount} 词${b.blockedCount ? ` · 屏蔽 ${b.blockedCount}` : ''}</span>
                  </span>
                  <svg class="book-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                </button>`).join('')}
            </div>
          </div>
        </div>
      </div>
      <div class="big">已练 ${stats.practiced} / ${stats.wordCount} 词</div>
      <div class="bar"><i style="width:${percent}%"></i></div>
      <div class="sub">${esc(sub)}</div>
    </section>

    ${examDays > 0 ? `
    <div class="exam-banner" role="status">
      <span class="exam-icon" aria-hidden="true">⏳</span>
      <span>${esc(settings.examName() || '考试倒计时')} · 还剩 <b>${examDays}</b> 天 · 建议每日 <b>${examPerDay}</b> 词</span>
    </div>` : ''}

    <section class="daily-pack" aria-label="今日学习包">
      <div class="daily-pack-main">
        <div class="daily-pack-title">今日学习包</div>
        ${pack.total
    ? `<div class="daily-pack-tags">
            <span>待复习 <b>${pack.counts.due}</b></span>
            <span>错题 <b>${pack.counts.mistakes}</b></span>
            <span>新词 <b>${pack.counts.fresh}</b></span>
          </div>`
    : '<div class="daily-pack-empty">今天没有新词，也没有到期复习</div>'}
      </div>
      <button class="btn small daily-pack-btn" data-action="start-pack" ${pack.total ? '' : 'disabled'}>
        ${pack.total ? `开始学习包 (${pack.total})` : '今日已完成'}
      </button>
    </section>

    <div class="home-grid" style="margin-top:16px">
      <div class="stack">
        <div class="card">
          <div class="hint" style="margin-bottom:8px">练习方式</div>
          <div class="mode-list">${modes}</div>
        </div>
      </div>

      <div class="stack">
        <button class="btn block start-btn" data-action="start" ${available ? '' : 'disabled'}>
          ${state.mode === 'quick' ? '开始快速浏览' : (state.mode === 'flashcard' ? '开始闪卡' : '开始练习')}
        </button>
        ${max && !stats.fresh && state.mode !== 'quick' ? '<div class="hint" style="text-align:center;margin-top:-2px">新词都练完了，用下面的「复习」练已练过的词</div>' : ''}

        <button class="btn ghost block review-btn" data-action="review" ${reviewTotal ? '' : 'disabled'}>
          ${reviewTotal
    ? (due ? `复习 ${due} 个单词` : `复习全部练过的 ${reviewTotal} 个单词`)
    : '练过之后就能复习'}
        </button>
        ${reviewTotal
    ? `<div class="hint review-hint">
            ${due ? `今天到期 ${due} 个` : '今天的都复习过了'} · 练过的 ${reviewTotal} 个都能复习
          </div>`

    : ''}

        <div class="card settings start-card">
          ${state.mode === 'quick'
    ? `<div class="line">
            <div><div class="title">本轮词量</div><small>在 设置 → 学习 里调整</small></div>
            <div class="unit-field">
              <span class="unit">${settings.quickCount()} 词</span>
              <button class="btn text small" data-action="settings">调整</button>
            </div>
          </div>`
    : `<div class="line">
            <div><div class="title">每次题量</div><small>1 – 200 题</small></div>
            <input id="countInput" class="input narrow" type="number" min="1" max="200" value="${state.count}">
          </div>`}
          <div class="divider"></div>
          <div class="line" style="padding-bottom:0">
            <div><div class="title">练习范围</div><small>${max ? `1 – ${max}，留空为整本` : '没有可输入的索引'}</small></div>
            <div class="range-mini">
              <input id="startInput" class="input narrow" type="number" min="1" placeholder="起" value="${state.start ?? ''}">
              <span>–</span>
              <input id="endInput" class="input narrow" type="number" min="1" placeholder="止" value="${state.end ?? ''}">
            </div>
          </div>
          <div class="divider"></div>
          <div class="hint">${state.mode === 'quick' ? '从没掌握的单词里抽，练过的也会再出现。' : '每轮只抽从未练过的词。'}</div>
        </div>

        <div class="row book-links">
          <button class="btn text small" data-action="list">词表</button>
          <button class="btn text small" data-action="books">词库管理</button>
          <button class="btn text small" data-action="custom-quiz">筛选组卷</button>
        </div>
      </div>
    </div>
    ${mobileAppDownloadHtml()}
    </div>`;

  bindBookPicker();
  maybeShowMobileTip();
}

/** 首页词库下拉：点开、选中、点外面收起、Esc 收起。 */
function bindBookPicker() {
  const picker = document.getElementById('bookPicker');
  if (!picker) return;
  const trigger = document.getElementById('bookPick');
  const menu = picker.querySelector('.book-menu');
  const wrap = picker.closest('.hero-book') || picker;
  const close = () => {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    wrap.classList.remove('open');
    menu.style.top = '';
    menu.style.maxHeight = '';
  };
  const open = () => {
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    wrap.classList.add('open');
    /* 手机上菜单是 fixed，需要自己算位置：贴在词库按钮下方，下方空间不够就往上弹 */
    if (window.matchMedia('(max-width: 760px)').matches) {
      const rect = trigger.getBoundingClientRect();
      const gap = 6;
      const below = window.innerHeight - rect.bottom - gap - 12;
      const above = rect.top - gap - 12;
      const wanted = 300;
      if (below >= Math.min(wanted, 160) || below >= above) {
        menu.style.top = `${Math.round(rect.bottom + gap)}px`;
        menu.style.maxHeight = `${Math.round(Math.max(below, 120))}px`;
      } else {
        const h = Math.min(wanted, Math.max(above, 120));
        menu.style.top = `${Math.round(rect.top - gap - h)}px`;
        menu.style.maxHeight = `${Math.round(h)}px`;
      }
    }
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (menu.hidden) open(); else close();
  });

  menu.querySelectorAll('[data-book]').forEach((option) => {
    option.addEventListener('click', () => {
      const id = Number(option.dataset.book);
      close();
      if (id === state.bookId) return;
      state.bookId = id;
      state.start = null;
      state.end = null;
      localStorage.setItem('worddrill.bookId', id);
      renderHome();
    });
  });

  picker.addEventListener('click', (event) => event.stopPropagation());
  document.addEventListener('click', close, { once: true });
  document.addEventListener('keydown', function onKey(event) {
    if (event.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
  });
}

/* ---------- 练习 ---------- */

function readSettings() {
  const quick = state.mode === 'quick';
  const count = quick
    ? settings.quickCount()
    : (Number(document.getElementById('countInput').value) || 0);
  const startRaw = document.getElementById('startInput').value.trim();
  const endRaw = document.getElementById('endInput').value.trim();
  const max = state.stats && state.stats.range ? state.stats.range.end : 0;
  const start = startRaw === '' ? 1 : Number(startRaw);
  const end = endRaw === '' ? max : Number(endRaw);
  if (!quick && (count < 1 || count > 200)) throw new Error('题量请填 1 – 200');
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end > max || start > end) {
    throw new Error(`索引范围应在 1 – ${max} 之间，且起始不大于结束`);
  }
  state.count = count;
  state.start = start;
  state.end = end;
  return { count, start, end };
}

async function startPractice(options, wordIds = null, filter = 'all', bookName = null) {
  const book = currentBook();
  if (!book) return;
  const payload = {
    bookId: book.id,
    mode: state.mode,
    count: wordIds ? wordIds.length : options.count,
    start: options.start,
    end: options.end,
    filter,
  };
  if (wordIds) payload.wordIds = wordIds;
  if (bookName) payload.bookName = bookName;
  const data = repo.startPractice(payload);
  if (!data.items.length) {
    toast(state.mode === 'quick'
      ? '这个范围里没有还没掌握的单词'
      : (state.mode === 'ex_spell'
        ? '当前词库没有带例句的词，先导入例句列或换一种练习方式'
        : (wordIds ? '没有可练习的单词' : '这个范围里没有没练过的单词，去「复习」练已练过的吧')));
    return;
  }
  state.practice = {
    items: data.items,
    index: 0,
    answered: false,
    choice: null,
    input: '',
    records: [],
    mode: data.mode,
    bookName: data.bookName,
    requested: data.requested,
    spokenKey: '',
    questionAt: Date.now(),
    quickKnown: null,
    quickMastered: 0,
    quickMissed: 0,
    requeued: new Set(),
    selfRated: null,
    confusedWord: null,
    flashcardFlipped: false,
    flashcardCompare: false,
  };
  if (data.items.length < data.requested) toast(`可抽的单词不足，本轮只有 ${data.items.length} ${data.mode === 'quick' ? '个词' : '题'}`);
  location.hash = '#/practice';
}

async function startPracticeFromHome() {
  try {
    if (state.mode === 'ex_spell' && !(state.stats && state.stats.examples)) {
      toast('当前词库没有带例句的词，先导入例句列或换一种练习方式');
      return;
    }
    const settings = readSettings();
    await startPractice(settings);
  } catch (err) {
    toast(err.message);
  }
}

/** 今日学习包：按设置配额组合到期复习、错题与新词，用当前选的题型开练。 */
async function startDailyPack() {
  const book = currentBook();
  if (!book) return;
  if (!availableModeKeys().includes(state.mode)) {
    state.mode = 'en_zh';
    prefs.set('worddrill.mode', state.mode);
  }
  let pack;
  try { pack = repo.dailyPack(book.id); } catch (err) { toast(err.message); return; }
  if (!pack.total) { toast('今天没有新词，也没有到期复习'); return; }
  await startPractice(
    { count: pack.total, start: 1, end: Number.MAX_SAFE_INTEGER },
    pack.wordIds,
    'all',
    '今日学习包',
  );
}

function renderPractice() {
  const p = state.practice;
  if (!p) { location.hash = '#/'; return; }
  const item = p.items[p.index];
  if (!item) { location.hash = '#/'; return; }
  const total = p.items.length;
  const isQuick = p.mode === 'quick';
  const isFlashcard = p.mode === 'flashcard' || Boolean(item.flashcard);
  const itemMode = item.mode || p.mode;
  const done = isQuick || isFlashcard ? p.index : p.records.length;
  const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const isSpell = Boolean(item.spell) && !isFlashcard;
  const isListen = Boolean(item.listen);
  const isExample = itemMode === 'ex_spell';
  const canHear = HEARING_MODES.has(itemMode);
  const ipa = phoneticFor(item, settings.accent());
  const showIpa = Boolean(ipa) && !isListen && (!isSpell || p.answered);

  let body;
  if (isQuick) {
    body = quickBodyHtml(p, item);
  } else if (isSpell) {
    const disabled = p.answered ? 'disabled' : '';
    const placeholder = isListen
      ? '听发音，写出这个单词'
      : (isExample ? '填出例句里挖掉的词' : (itemMode === 'form' ? '填出词形变化' : '输入英文，回车提交'));
    body = `
      <div class="spell-box">
        <div class="spell-hint">${esc(item.hint)}　(${item.answer.length} 个字母)</div>
        <input id="spellInput" class="input" autocomplete="off" autocapitalize="off" spellcheck="false"
               placeholder="${placeholder}" value="${esc(p.input)}" ${disabled}>
        ${p.answered ? '' : '<button class="btn block" style="margin-top:10px" data-action="submit-spell">提交</button>'}
      </div>`;
  } else {
    const answeredCorrect = p.answered && p.records.length > 0
      && p.records[p.records.length - 1].correct;
    const showExtras = answeredCorrect && itemMode === 'zh_en' && settings.revealOptionMeanings();
    body = `
      <div class="options">
        ${item.options.map((text, index) => {
    const cls = p.answered
      ? (index === item.correctOption ? 'correct' : (index === p.choice ? 'wrong' : ''))
      : '';
    const extra = showExtras && index !== item.correctOption
      ? item.optionMeanings?.[index] || ''
      : '';
    return `
          <button class="opt ${cls}" data-action="option" data-index="${index}" ${p.answered ? 'disabled' : ''}>
            <span class="badge">${String.fromCharCode(65 + index)}</span>
            <span class="opt-text">
              <span>${esc(text)}</span>
              ${extra ? `<span class="opt-extra">${esc(extra)}</span>` : ''}
            </span>
          </button>`;
  }).join('')}
      </div>`;
  }

  const feedback = !isQuick && !isFlashcard && p.answered ? renderFeedback(item) : '';
  const dontKnow = !isQuick && !isFlashcard && !p.answered ? '<button class="btn ghost" data-action="dont-know">我不会</button>' : '';
  const nextButton = !isQuick && !isFlashcard && p.answered
    ? `<button class="btn block" data-action="next">${p.index + 1 >= total ? '查看结果' : '下一题（Enter）'}</button>`
    : '';
  const quickTip = !p.answered
    ? '按 <kbd>1</kbd> 会、<kbd>2</kbd> 不会；揭晓后 <kbd>1</kbd> 记错了、<kbd>2</kbd> 下一个'
    : (p.quickKnown
      ? '按 <kbd>1</kbd> 记错了、<kbd>2</kbd> 或 <kbd>Enter</kbd> 下一个'
      : '按 <kbd>2</kbd> 或 <kbd>Enter</kbd> 下一个');
  const promptLabel = isListen
    ? '听 发 音'
    : (isExample
      ? '例 句 填 词'
      : (itemMode === 'form'
        ? '词 形 变 化'
        : (isSpell || itemMode === 'zh_en' || itemMode === 'spell' ? '中 文 释 义' : '英 文')));

  app.innerHTML = `
    <div class="center-col practice-wrap" id="practiceWrap">
      ${pageHead(`${modeLabel(p.mode)} · ${p.bookName}`, `
        ${speechSupported() ? '<button class="icon-btn" data-action="speak" title="朗读单词">🔊</button>' : ''}
        <button class="icon-btn ${item.starred ? 'star-on' : ''}" data-action="star" title="星标">${item.starred ? '★' : '☆'}</button>
        <button class="icon-btn" data-action="exit" title="退出练习">✕</button>`)}
      <div class="practice-top">
        <div class="progress-text">${isQuick
    ? `第 ${p.index + 1} 个 / 共 ${total} 词`
    : (isFlashcard ? `第 ${p.index + 1} 张 / 共 ${total} 张` : `第 ${p.index + 1} 题 / 共 ${total} 题`)}</div>
        <div class="bar on-light" style="flex:1;margin-top:0"><i style="width:${percent}%"></i></div>
      </div>

      ${isFlashcard ? flashcardHtml(p, item) : `
        <div class="prompt-card${canHear ? ' tappable' : ''}${isQuick ? ' quick' : ''}" ${canHear ? 'data-action="speak" title="点一下再听一遍"' : ''}>
          <div class="prompt-label">${promptLabel}</div>
          <div class="prompt${item.longPrompt ? ' long' : ''}">${esc(item.prompt)}</div>
          ${showIpa ? `<div class="prompt-phonetic">/${esc(ipa)}/</div>` : ''}
          ${canHear && !isListen ? '<div class="speak-tip">点一下再听一遍</div>' : ''}
        </div>

        ${body}
        ${!isQuick && !p.answered && item.firstTime ? `<div class="practice-skip">
          <button class="btn text small danger-text" data-action="skip-word">不再练习此单词</button>
        </div>` : ''}
        ${feedback}
        ${isQuick ? '' : `<div class="practice-actions">${dontKnow}${nextButton}</div>`}
      `}
      <div class="kbd-tip">${isFlashcard
    ? '点卡片翻面 · <kbd>←</kbd> 忘了、<kbd>→</kbd> 记得 · 手机上左滑忘 / 右滑过'
    : (isQuick
    ? quickTip
    : `按 <kbd>1</kbd>–<kbd>4</kbd> 或 <kbd>A</kbd>–<kbd>D</kbd> 选择，<kbd>Enter</kbd> 下一题${isSpell ? '，<kbd>Enter</kbd> 提交拼写' : ''}；手机上左滑＝我不会，长按＝加星`)}</div>
    </div>`;

  if (isSpell && !p.answered) {
    const input = document.getElementById('spellInput');
    input.focus();
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitSpell();
      }
    });
    input.addEventListener('input', () => { p.input = input.value; });
  }

  if (isFlashcard) bindFlashcardGestures(document.getElementById('practiceWrap'));
  else if (!isQuick) bindGestures(document.getElementById('practiceWrap'));
  autoplayWord(item);
}

/** 快速浏览：先自评「会 / 不会」，再揭晓中文意思。 */
function quickBodyHtml(p, item) {
  if (!p.answered) {
    return `
      <div class="quick-choices">
        <button class="btn quick-yes" data-action="quick-known">会</button>
        <button class="btn ghost" data-action="quick-unknown">不会</button>
      </div>
      <div class="quick-tip">凭第一印象选，随后揭晓中文意思</div>`;
  }
  return `
    <div class="quick-reveal" role="status">
      <div class="quick-reveal-label">中 文 意 思</div>
      <div class="quick-reveal-meaning">${esc(item.meaning)}</div>
      <div class="quick-reveal-note">你刚才选了「${p.quickKnown ? '会' : '不会'}」${p.quickKnown ? '' : ' · 本轮不再重复'}</div>
    </div>
    ${p.quickKnown
    ? `<div class="quick-actions">
      <button class="btn ghost" data-action="quick-wrong">记错了</button>
      <button class="btn" data-action="quick-next">下一个</button>
    </div>`
    : `<div class="quick-actions single">
      <button class="btn" data-action="quick-next">下一个</button>
    </div>`}`;
}

/** 练习页手势：左滑＝我不会，长按＝加星，和 Android 版一致。 */
function bindGestures(el) {
  if (!el || !('ontouchstart' in window)) return;
  let start = null;
  let moved = false;
  let timer = 0;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = 0; } };

  el.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) return;
    if (event.target.closest('input, textarea, select')) return;
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY };
    moved = false;
    cancel();
    timer = setTimeout(() => {
      timer = 0;
      if (!moved && start) { start = null; toggleStar(); }
    }, 520);
  }, { passive: true });

  el.addEventListener('touchmove', (event) => {
    if (!start) return;
    const touch = event.touches[0];
    if (Math.abs(touch.clientX - start.x) > 12 || Math.abs(touch.clientY - start.y) > 12) {
      moved = true;
      cancel();
    }
  }, { passive: true });

  el.addEventListener('touchend', (event) => {
    cancel();
    if (!start || moved) { start = null; return; }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    start = null;
    if (dx < -80 && Math.abs(dx) > Math.abs(dy) * 1.5) markUnknown();
  }, { passive: true });

  el.addEventListener('touchcancel', () => { cancel(); start = null; }, { passive: true });
}

/* ---------- 闪卡 / 易混词对比 / 笔记 / 自评 ---------- */

/** 把两个拼写的共有部分保留，差异字母标出来（用于易混词对比）。 */
function spellingDiff(target, other) {
  const a = [...String(target || '')];
  const b = [...String(other || '')];
  const x = a.map((ch) => ch.toLowerCase());
  const y = b.map((ch) => ch.toLowerCase());
  const m = a.length;
  const n = b.length;
  const lcs = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      lcs[i][j] = x[i] === y[j] ? 1 + lcs[i + 1][j + 1] : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const keepA = new Array(m).fill(false);
  const keepB = new Array(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) { keepA[i] = true; keepB[j] = true; i += 1; j += 1; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i += 1;
    else j += 1;
  }
  const parts = (chars, keep) => chars.map((ch, index) => (
    keep[index] ? esc(ch) : `<mark class="letter-diff">${esc(ch)}</mark>`
  )).join('');
  return { target: parts(a, keepA), other: parts(b, keepB) };
}

function wordMeaning(entry) {
  if (!entry) return '';
  const raw = String(entry.meaning ?? entry.m ?? '');
  const pos = String(entry.pos || '');
  if (!raw) return '';
  if (pos && !raw.startsWith(`${pos} `)) return `${pos} ${raw}`;
  return raw;
}

function wordPhonetic(entry, accent = settings.accent()) {
  return phoneticFor(entry, accent);
}

function exampleBlockHtml(item) {
  if (!item || !item.exampleEn) return '';
  return `<div class="example-block">
    <div class="example-en">${esc(item.exampleEn)}</div>
    ${item.exampleZh ? `<div class="example-zh">${esc(item.exampleZh)}</div>` : ''}
  </div>`;
}

function phraseHtml(item) {
  if (!item) return '';
  const phrase = phraseOf(item);
  if (!phrase.en) return '';
  return `<div class="phrase-tip"><span>固定搭配</span>${esc(phrase.en)}${phrase.zh ? `　${esc(phrase.zh)}` : ''}</div>`;
}

function noteBannerHtml(note) {
  const value = String(note || '').trim();
  return `<button type="button" class="note-banner${value ? ' has-note' : ''}" data-action="note">
    <span class="note-banner-label">个人笔记 / 助记</span>
    <span class="note-banner-text">${esc(value || '记录词根词缀、熟词僻义或易错点…')}</span>
    <span class="note-banner-edit">${value ? '编辑' : '添加'}</span>
  </button>`;
}

/** 双词对比卡片：拼写差异、音标、释义、笔记；可点读。 */
function renderConfusableCard(target, partner, opts = {}) {
  if (!target || !partner) return '';
  const accent = settings.accent();
  const targetWord = String(target.word || target.w || '');
  const partnerWord = String(partner.word || partner.w || '');
  const diff = spellingDiff(targetWord, partnerWord);
  const targetIpa = wordPhonetic(target, accent);
  const partnerIpa = wordPhonetic(partner, accent);
  const title = opts.title || '易混词对比辨析';
  const targetLabel = opts.targetLabel || '目标词';
  const partnerLabel = opts.partnerLabel || '易混词';
  return `<section class="compare-card">
    <div class="compare-head">
      <span class="compare-title">${esc(title)}</span>
      <span class="chip">拼写差异已标亮</span>
    </div>
    <div class="compare-cols">
      <div class="compare-col is-target">
        <div class="compare-col-top">
          <span class="compare-role">${esc(targetLabel)}</span>
          <button type="button" class="icon-btn small" data-action="speak-text" data-text="${esc(targetWord)}" title="朗读">🔊</button>
        </div>
        <div class="compare-word">${diff.target}</div>
        ${targetIpa ? `<div class="compare-ipa">/${esc(targetIpa)}/</div>` : ''}
        <div class="compare-meaning">${esc(wordMeaning(target))}</div>
        ${target.note ? `<div class="compare-note">注：${esc(target.note)}</div>` : ''}
      </div>
      <div class="compare-col is-partner">
        <div class="compare-col-top">
          <span class="compare-role">${esc(partnerLabel)}</span>
          <button type="button" class="icon-btn small" data-action="speak-text" data-text="${esc(partnerWord)}" title="朗读">🔊</button>
        </div>
        <div class="compare-word">${diff.other}</div>
        ${partnerIpa ? `<div class="compare-ipa">/${esc(partnerIpa)}/</div>` : ''}
        <div class="compare-meaning">${esc(wordMeaning(partner))}</div>
        ${partner.note ? `<div class="compare-note">注：${esc(partner.note)}</div>` : ''}
      </div>
    </div>
  </section>`;
}

function selfRatingHtml(p) {
  return `<div class="self-rating">
    <div class="self-rating-label">这句记得牢吗？点一下调整下次复习</div>
    <div class="self-rating-row">
      ${RATING_LIST.map((rating) => `
        <button type="button" class="self-rate${p.selfRated === rating.key ? ' on' : ''}"
                data-action="self-rate" data-rating="${rating.key}">${esc(rating.label)}</button>`).join('')}
    </div>
  </div>`;
}

/** 答题后的附加信息：搭配、例句、笔记、易混词对比、拼写诊断、自评。 */
function renderAnswerExtras(item, record) {
  const p = state.practice;
  if (!p) return '';
  const parts = [];
  if (record && record.diagnosis) {
    parts.push(`<div class="diag-badge">拼写诊断：${esc(record.diagnosis)}</div>`);
  }
  parts.push(phraseHtml(item));
  parts.push(exampleBlockHtml(item));
  parts.push(noteBannerHtml(item.note));
  const partner = p.confusedWord || (item.mode === 'confusable' ? item.confusablePartner : null);
  if (partner) {
    const correct = Boolean(record && record.correct);
    parts.push(renderConfusableCard(item, partner, {
      title: correct ? '形近易混词对比' : '易混干扰词辨析',
      targetLabel: correct ? '当前词' : '正确答案',
      partnerLabel: correct ? '易混词' : (item.spell ? '误拼为' : '误选项'),
    }));
  }
  if (settings.selfRatingEnabled()) parts.push(selfRatingHtml(p));
  return `<div class="answer-extras">${parts.filter(Boolean).join('')}</div>`;
}

/** 闪卡：正面英文 + 音标，翻面看释义、搭配、例句、笔记与易混词。 */
function flashcardHtml(p, item) {
  const accent = settings.accent();
  const ipa = wordPhonetic(item, accent);
  const partner = item.confusablePartner;
  const front = `
    <div class="flashcard-face flashcard-front">
      <div class="flashcard-top">
        <span class="chip">${esc(item.pos || accentLabel(accent))}</span>
        ${item.note ? '<span class="chip warm">有助记</span>' : ''}
      </div>
      <div class="flashcard-center">
        <div class="flashcard-word">${esc(item.word)}</div>
        ${ipa ? `<div class="flashcard-ipa">/${esc(ipa)}/</div>` : ''}
        <button type="button" class="btn small ghost" data-action="speak">🔊 朗读发音</button>
        ${item.firstTime ? '<button type="button" class="btn small text" data-action="skip-word">太简单，不再练</button>' : ''}
      </div>
      <div class="flashcard-hint">轻点卡片翻面查看释义 · 左滑忘 / 右滑过</div>
    </div>`;
  const back = `
    <div class="flashcard-face flashcard-back">
      <div class="flashcard-back-head">
        <div>
          <div class="flashcard-word small">${esc(item.word)}</div>
          ${ipa ? `<div class="flashcard-ipa">/${esc(ipa)}/</div>` : ''}
        </div>
        <button type="button" class="btn small ghost" data-action="speak">🔊 发音</button>
      </div>
      <div class="flashcard-label">中文释义</div>
      <div class="flashcard-meaning">${esc(item.meaning)}</div>
      ${phraseHtml(item)}
      ${exampleBlockHtml(item)}
      ${noteBannerHtml(item.note)}
      ${partner ? `
        <button type="button" class="flashcard-partner" data-action="flashcard-compare">
          <span>形近易混：<b>${esc(partner.word)}</b>（${esc(wordMeaning(partner))}）</span>
          <span class="brand-link">${p.flashcardCompare ? '收起' : '对比'}</span>
        </button>
        ${p.flashcardCompare ? renderConfusableCard(item, partner) : ''}` : ''}
    </div>`;
  return `
    <div class="flashcard-wrap" data-action="flip-card" role="button" tabindex="0" aria-label="闪卡，点击翻面">
      <div class="flashcard${p.flashcardFlipped ? ' is-flipped' : ''}">
        ${front}${back}
      </div>
    </div>
    <div class="flashcard-actions">
      <button type="button" class="btn ghost" data-action="flashcard-forgot">忘了 (左滑)</button>
      <button type="button" class="btn ghost" data-action="flip-card">${p.flashcardFlipped ? '正面' : '翻面'}</button>
      <button type="button" class="btn" data-action="flashcard-remembered">记得 (右滑)</button>
    </div>`;
}

/** 闪卡手势：左滑＝忘了，右滑＝记得。 */
function bindFlashcardGestures(el) {
  if (!el || !('ontouchstart' in window)) return;
  const card = el.querySelector('.flashcard-wrap');
  if (!card) return;
  let start = null;
  let moved = false;
  card.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) return;
    if (event.target.closest('button, input, a')) return;
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY };
    moved = false;
  }, { passive: true });
  card.addEventListener('touchmove', (event) => {
    if (!start) return;
    const touch = event.touches[0];
    if (Math.abs(touch.clientX - start.x) > 12 || Math.abs(touch.clientY - start.y) > 12) moved = true;
  }, { passive: true });
  card.addEventListener('touchend', (event) => {
    if (!start || moved) { start = null; return; }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    start = null;
    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    flashcardSwipeAt = Date.now();
    settleFlashcard(dx > 0);
  }, { passive: true });
  card.addEventListener('touchcancel', () => { start = null; }, { passive: true });
}

/** 进入新题、或答题后揭晓答案时朗读单词。 */
function autoplayWord(item) {
  const p = state.practice;
  if (!p || !settings.ttsEnabled()) return;
  const canHear = HEARING_MODES.has(item.mode || p.mode);
  if (!canHear && !p.answered) return;
  const key = `${p.index}:${p.answered ? 'a' : 'q'}:${p.items[p.index] ? p.items[p.index].wordId : ''}`;
  if (p.spokenKey === key) return;
  p.spokenKey = key;
  speakWord(item.word);
}

let speechWarned = false;

function speakWord(text) {
  const error = speak(text, { accent: settings.accent(), rate: settings.speechRate() });
  if (error && !speechWarned) {
    speechWarned = true;
    toast(error);
  }
}

/** 当前题从出现到作答的毫秒数；没有记录时返回 0。 */
function questionElapsed(p) {
  if (!p || !p.questionAt) return 0;
  return Math.max(0, Date.now() - p.questionAt);
}

/** 答错的题排到本轮末尾再练一次（同一轮同一词只追加一次，和 Android PracticeQueue 一致）。 */
function requeueWrong(p, item) {
  if (!p || !item) return;
  if (p.mode === 'quick' || p.mode === 'flashcard') return;
  if (!p.requeued) p.requeued = new Set();
  if (p.requeued.has(item.wordId)) return;
  p.requeued.add(item.wordId);
  p.items.push({ ...item });
}

/** 「我不会」：直接记为答错，进错题本并揭晓答案。 */
function markUnknown() {
  const p = state.practice;
  if (!p || p.answered) return;
  const item = p.items[p.index];
  const itemMode = item.mode || p.mode;
  p.answered = true;
  p.choice = null;
  p.confusedWord = null;
  const elapsedMs = questionElapsed(p);
  p.records.push({
    wordId: item.wordId, word: item.word, meaning: item.meaning,
    answer: item.answer, userAnswer: '我不会', correct: false, elapsedMs,
  });
  requeueWrong(p, item);
  renderPractice();
  try {
    repo.answer(item.wordId, itemMode, false, elapsedMs);
  } catch (err) {
    toast(err.message);
  }
}

/** 结束本轮：记录结果并判定新解锁的成就。 */
function finishPractice(p) {
  if (!p) return;
  let newlyUnlocked = [];
  try { newlyUnlocked = repo.checkAchievements() || []; } catch { /* 成就失败不影响结果 */ }
  state.result = {
    mode: p.mode,
    bookName: p.bookName,
    records: p.records,
    newlyUnlocked,
  };
  state.practice = null;
  location.hash = '#/result';
}

/** 首练时点「不再练习此单词」：直接标成已掌握，移出本轮并跳到下一题。 */
function markLearned() {
  const p = state.practice;
  if (!p || p.answered) return;
  const item = p.items[p.index];
  try {
    repo.setLearned(item.wordId, true);
  } catch (err) {
    toast(err.message);
    return;
  }
  p.items.splice(p.index, 1);
  toast(`「${item.word}」已加入已掌握，不再抽到`);
  // 跳过的正好是最后一题：有答题记录就进结果页，否则回首页
  if (!p.items.length || p.index >= p.items.length) {
    if (p.records.length) {
      finishPractice(p);
    } else {
      state.practice = null;
      location.hash = '#/';
    }
    return;
  }
  p.answered = false;
  p.choice = null;
  p.input = '';
  p.spokenKey = '';
  p.confusedWord = null;
  p.selfRated = null;
  p.flashcardFlipped = false;
  p.flashcardCompare = false;
  p.questionAt = Date.now();
  renderPractice();
}

function renderFeedback(item) {
  const record = state.practice.records[state.practice.records.length - 1];
  const ok = record && record.correct;
  const text = ok
    ? `✓ 答对了\n${item.word} — ${item.meaning}`
    : `✗ 正确答案：${item.answer}\n你作答的是：${record ? record.userAnswer : ''}\n${item.word} — ${item.meaning}`;
  return `<div class="feedback ${ok ? 'ok' : 'no'}">${esc(text)}</div>${renderAnswerExtras(item, record)}`;
}

async function answerOption(index) {
  const p = state.practice;
  if (!p || p.answered) return;
  const item = p.items[p.index];
  const itemMode = item.mode || p.mode;
  p.answered = true;
  p.choice = index;
  const correct = index === item.correctOption;
  const userAnswer = item.options[index] || '';
  const pickedWord = item.optionWords?.[index] || null;
  let confusedWord = null;
  if (itemMode === 'confusable') {
    confusedWord = (pickedWord && pickedWord.id !== item.wordId)
      ? pickedWord
      : (item.confusablePartner || null);
  } else if (!correct && pickedWord && areConfusable(item, pickedWord)) {
    confusedWord = pickedWord;
  }
  p.confusedWord = confusedWord;
  const elapsedMs = questionElapsed(p);
  p.records.push({
    wordId: item.wordId, word: item.word, meaning: item.meaning,
    answer: item.answer, userAnswer, correct, elapsedMs,
  });
  if (!correct) requeueWrong(p, item);
  renderPractice();
  try {
    repo.answer(item.wordId, itemMode, correct, elapsedMs);
  } catch (err) {
    toast(err.message);
  }
}

async function submitSpell() {
  const p = state.practice;
  if (!p || p.answered) return;
  const item = p.items[p.index];
  const itemMode = item.mode || p.mode;
  const input = (document.getElementById('spellInput') || {}).value || p.input || '';
  if (!input.trim()) { toast('先输入你记得的英文'); return; }
  const correct = isAcceptable(input, item.answer, item.accept);
  const diagnosis = correct ? '' : diagnose(input, item.answer);
  if (!correct) {
    p.confusedWord = repo.confusableForInput(item.wordId, input)
      || (itemMode === 'confusable' ? item.confusablePartner : null);
  } else {
    p.confusedWord = itemMode === 'confusable' ? item.confusablePartner : null;
  }
  const elapsedMs = questionElapsed(p);
  p.answered = true;
  p.input = input;
  p.records.push({
    wordId: item.wordId, word: item.word, meaning: item.meaning,
    answer: item.answer, userAnswer: input, correct, elapsedMs, diagnosis,
  });
  if (!correct) requeueWrong(p, item);
  renderPractice();
  try {
    repo.answer(item.wordId, itemMode, correct, elapsedMs);
  } catch (err) {
    toast(err.message);
  }
}

function nextQuestion() {
  const p = state.practice;
  if (!p) return;
  p.index += 1;
  p.answered = false;
  p.choice = null;
  p.input = '';
  p.selfRated = null;
  p.confusedWord = null;
  p.flashcardFlipped = false;
  p.flashcardCompare = false;
  p.spokenKey = '';
  p.questionAt = Date.now();
  if (p.index >= p.items.length) {
    finishPractice(p);
    return;
  }
  renderPractice();
}

/* ---------- 闪卡 / 自评 / 练习中笔记 ---------- */

let flashcardSwipeAt = 0;

function toggleFlashcardFlip() {
  const p = state.practice;
  if (!p || !p.items[p.index]?.flashcard) return;
  if (Date.now() - flashcardSwipeAt < 320) return;
  p.flashcardFlipped = !p.flashcardFlipped;
  renderPractice();
}

/** 闪卡结算：右滑（记得）记对、左滑（忘了）记错并追加到本轮末尾。 */
function settleFlashcard(remembered) {
  const p = state.practice;
  if (!p) return;
  const item = p.items[p.index];
  if (!item || !item.flashcard) return;
  const elapsedMs = questionElapsed(p);
  p.records.push({
    wordId: item.wordId,
    word: item.word,
    meaning: item.meaning,
    answer: item.answer,
    userAnswer: remembered ? '记得' : '忘记',
    correct: Boolean(remembered),
    elapsedMs,
  });
  if (!remembered) {
    if (!p.requeued) p.requeued = new Set();
    if (!p.requeued.has(item.wordId)) {
      p.requeued.add(item.wordId);
      p.items.push({ ...item });
    }
  }
  try {
    repo.answer(item.wordId, 'flashcard', Boolean(remembered), elapsedMs);
  } catch (err) {
    toast(err.message);
    return;
  }
  p.index += 1;
  p.answered = false;
  p.choice = null;
  p.input = '';
  p.confusedWord = null;
  p.selfRated = null;
  p.flashcardFlipped = false;
  p.flashcardCompare = false;
  p.spokenKey = '';
  p.questionAt = Date.now();
  if (p.index >= p.items.length) {
    finishPractice(p);
    return;
  }
  renderPractice();
}

/** 三档自评：每道题只记一次，避免重复点击不断拉长/缩短间隔。 */
function submitSelfRating(rating) {
  const p = state.practice;
  const item = p && p.items[p.index];
  if (!p || !item || !p.answered) return;
  if (p.selfRated) { toast('这道题已自评过了'); return; }
  if (!settings.selfRatingEnabled()) return;
  try {
    repo.rateWord(item.wordId, rating);
    p.selfRated = rating;
    renderPractice();
    const label = (RATING_LIST.find((entry) => entry.key === rating) || {}).label || rating;
    toast(`已记录「${label}」，复习时间已调整`);
  } catch (err) {
    toast(err.message);
  }
}

/** 练习页打开个人笔记编辑。 */
async function editPracticeNote() {
  const p = state.practice;
  const item = p && p.items[p.index];
  if (!item) return;
  const note = await editNoteDialog(item.word, item.note);
  if (note === null) return;
  try {
    repo.setNote(item.wordId, note);
    item.note = String(note || '').trim().slice(0, 300);
    renderPractice();
    toast(item.note ? '已保存笔记' : '已清空笔记');
  } catch (err) {
    toast(err.message);
  }
}

/* ---------- 快速浏览 ---------- */

/** 第一步：只记录「会 / 不会」，揭晓中文。 */
function chooseQuick(known) {
  const p = state.practice;
  if (!p || p.mode !== 'quick' || p.answered) return;
  p.answered = true;
  p.quickKnown = Boolean(known);
  renderPractice();
}

/** 换到下一张卡；已经在最后一张就结束本轮。 */
function quickAdvance() {
  const p = state.practice;
  if (!p) return;
  p.index += 1;
  p.answered = false;
  p.choice = null;
  p.quickKnown = null;
  p.input = '';
  p.spokenKey = '';
  p.questionAt = Date.now();
  if (p.index >= p.items.length) {
    finishQuick();
    return;
  }
  renderPractice();
}

function finishQuick() {
  const p = state.practice;
  if (!p) return;
  let newlyUnlocked = [];
  try { newlyUnlocked = repo.checkAchievements() || []; } catch { /* 成就失败不影响结果 */ }
  state.result = {
    mode: 'quick',
    bookName: p.bookName,
    quick: true,
    total: p.items.length,
    mastered: p.quickMastered,
    missed: p.quickMissed,
    newlyUnlocked,
  };
  state.practice = null;
  location.hash = '#/result';
}

/** 「下一个」：会 → 标成已掌握；不会 → 只记没掌握，不排进本轮末尾。 */
async function quickNext() {
  const p = state.practice;
  if (!p || p.mode !== 'quick' || !p.answered) return;
  const item = p.items[p.index];
  const known = Boolean(p.quickKnown);
  try {
    if (known) {
      repo.setLearned(item.wordId, true);
      repo.answer(item.wordId, 'quick', true, questionElapsed(p));
    } else {
      repo.answer(item.wordId, 'quick', false, questionElapsed(p));
    }
  } catch (err) {
    toast(err.message);
    return;
  }
  if (known) p.quickMastered += 1;
  else p.quickMissed += 1;
  quickAdvance();
}

/** 「记错了」：不标掌握，记一次错，留待下一轮继续出现。 */
async function quickWrong() {
  const p = state.practice;
  if (!p || p.mode !== 'quick' || !p.answered || !p.quickKnown) return;
  const item = p.items[p.index];
  try {
    repo.answer(item.wordId, 'quick', false, questionElapsed(p));
  } catch (err) {
    toast(err.message);
    return;
  }
  p.quickMissed += 1;
  toast(`「${item.word}」已记为记错，稍后还会练到`);
  quickAdvance();
}

async function startQuickAgain() {
  state.mode = 'quick';
  prefs.set('worddrill.mode', state.mode);
  const max = state.stats && state.stats.range ? state.stats.range.end : 1;
  await startPractice({
    count: settings.quickCount(),
    start: state.start || 1,
    end: state.end || max,
  });
}

async function toggleStar() {
  const p = state.practice;
  if (!p) return;
  const item = p.items[p.index];
  const starred = !item.starred;
  try {
    repo.setStar(item.wordId, starred);
    item.starred = starred;
    renderPractice();
    toast(starred ? '已加星标' : '已取消星标');
  } catch (err) {
    toast(err.message);
  }
}

function exitPractice() {
  const p = state.practice;
  if (!p) {
    location.hash = '#/';
    return;
  }
  const answered = p.mode === 'quick' ? p.quickMastered + p.quickMissed : p.records.length;
  if (answered === 0) {
    state.practice = null;
    location.hash = '#/';
    return;
  }
  const message = p.mode === 'quick'
    ? `本轮已处理 ${answered} 个词；已标成掌握的词会保留，退出后不再显示本轮统计。`
    : `已答的 ${answered} 道题会记入错题与练习记录。`;
  confirmDialog('退出练习？', message, '退出').then((ok) => {
    if (!ok) return;
    state.practice = null;
    location.hash = '#/';
  });
}

/* ---------- 结果 ---------- */

function renderResult() {
  const result = state.result;
  if (!result) { location.hash = '#/'; return; }
  if (result.quick) { renderQuickResult(result); return; }
  const total = result.records.length;
  const correct = result.records.filter((r) => r.correct).length;
  const percent = total ? Math.round((correct * 100) / total) : 0;
  const wrong = [];
  const wrongSeen = new Set();
  for (const record of result.records.filter((r) => !r.correct)) {
    if (wrongSeen.has(record.wordId)) continue;
    wrongSeen.add(record.wordId);
    wrong.push(record);
  }
  const fast = result.records.filter((r) => r.correct && r.elapsedMs > 0 && r.elapsedMs <= 3000).length;

  // 这批词练完后的下次复习时间
  const ids = result.records.map((r) => r.wordId);
  const nextReview = repo.nextReviewOf(ids);

  app.innerHTML = `
    <div class="center-col">
      ${pageHead('练习结果')}
      <div class="card result-card">
        <div class="score">${percent}%</div>
        <div class="result-detail">答对 ${correct} / ${total} 题 · 秒答 ${fast} 题 · ${esc(modeLabel(result.mode))} · ${esc(result.bookName)}</div>
        <div class="bar on-light" style="margin-top:16px"><i style="width:${percent}%"></i></div>
      </div>

      ${(result.newlyUnlocked || []).length ? `
      <div class="card achievement-unlock">
        <div class="achievement-unlock-title">新解锁成就</div>
        ${result.newlyUnlocked.map((item) => `<div class="achievement-unlock-row">★ ${esc(item.title)} — ${esc(item.detail)}</div>`).join('')}
      </div>` : ''}

      ${nextReview.total ? `
      <div class="card review-next">
        <div class="review-next-head">
          <div>
            <div class="title">这批词的下次复习</div>
            <small>共 ${nextReview.total} 个词，按最早到期算</small>
          </div>
          <div class="review-next-when">${esc(nextReview.label)}</div>
        </div>
        <div class="review-next-row">
          <div><b>${nextReview.today}</b><span>今天再来</span></div>
          <div><b>${nextReview.tomorrow}</b><span>明天</span></div>
          <div><b>${nextReview.later}</b><span>更久以后</span></div>
        </div>
      </div>` : ''}

      <div class="wrong-label">${wrong.length ? `错题 ${wrong.length}` : '全部答对，没有错题'}</div>
      ${wrong.map((r) => `
        <div class="wrong-item">
          <b>${esc(r.word)}</b>
          <div class="m">${esc(r.meaning)}</div>
          <div class="a">你的答案：${esc(r.userAnswer)}　正确答案：${esc(r.answer)}</div>
        </div>`).join('')}

      <div class="footer-actions" style="margin-top:20px">
        ${wrong.length ? '<button class="btn" data-action="retry-wrong">重练错题</button>' : ''}
        <button class="btn ghost" data-action="done">完成</button>
      </div>
    </div>`;
}

function renderQuickResult(result) {
  const total = result.total || 0;
  const mastered = result.mastered || 0;
  const missed = result.missed || 0;
  const percent = total ? Math.round((mastered * 100) / total) : 0;
  app.innerHTML = `
    <div class="center-col">
      ${pageHead('快速浏览完成')}
      <div class="card result-card">
        <div class="score">${percent}%</div>
        <div class="result-detail">本轮掌握 ${mastered} / ${total} 词 · ${esc(result.bookName)}</div>
        <div class="bar on-light" style="margin-top:16px"><i style="width:${percent}%"></i></div>
      </div>

      ${(result.newlyUnlocked || []).length ? `
      <div class="card achievement-unlock">
        <div class="achievement-unlock-title">新解锁成就</div>
        ${result.newlyUnlocked.map((item) => `<div class="achievement-unlock-row">★ ${esc(item.title)} — ${esc(item.detail)}</div>`).join('')}
      </div>` : ''}

      <div class="card quick-result-stats">
        <div><b>${mastered}</b><span>已掌握，不再出现</span></div>
        <div><b>${missed}</b><span>没掌握，留待再练</span></div>
      </div>
      <div class="hint quick-result-hint">选「会」后点「下一个」的词已加入已掌握清单，之后的练习不会再抽到；选「不会」或点「记错了」的词仍留在词库，下次快速浏览还会遇到。</div>

      <div class="footer-actions" style="margin-top:20px">
        <button class="btn" data-action="quick-again">再来一轮</button>
        <button class="btn ghost" data-action="quick-view-mastered">查看已掌握</button>
        <button class="btn ghost" data-action="done">完成</button>
      </div>
    </div>`;
}

async function retryWrong() {
  const result = state.result;
  if (!result) return;
  const ids = [...new Set(result.records.filter((r) => !r.correct).map((r) => r.wordId))];
  if (!ids.length) return;
  state.mode = result.mode;
  await startPractice({ count: ids.length, start: 1, end: Number.MAX_SAFE_INTEGER }, ids);
}

/* ---------- 词表 ---------- */

/* 一次只渲染这么多行：内置词库 3793 条，手机上一次性铺开会很卡 */
const LIST_PAGE = 200;

async function renderList() {
  const book = currentBook();
  if (!book) { location.hash = '#/'; return; }
  const filter = state.listFilter;
  state.listLimit = LIST_PAGE;
  const data = await loadListData(book, filter);
  state.listData = data;
  const NAV_FILTERS = { starred: '星标词汇', mistakes: '错题本' };
  const isNavPage = Boolean(NAV_FILTERS[filter]);
  const title = filter === 'blocked'
    ? '已屏蔽单词'
    : (NAV_FILTERS[filter] || '词表');
  const isMistakes = filter === 'mistakes';

  const sortTabs = isMistakes ? `
      <div class="seg-group">
        ${[['recent', '最近答错'], ['wrong', '错得最多'], ['due', '最该复习'], ['alpha', '按字母']].map(([key, label]) => `
          <button class="seg${state.mistakeSort === key ? ' on' : ''}" data-action="mistake-sort" data-sort="${key}">${label}</button>`).join('')}
      </div>` : '';

  app.innerHTML = `
    <div class="center-col wide">
      ${pageHead(title, `
        ${filter === 'all' && !book.builtin && book.blockedCount ? `<button class="btn text small" data-action="show-blocked">已屏蔽（${book.blockedCount}）</button>` : ''}
        ${filter === 'blocked' ? '<button class="btn text small" data-action="show-all">返回词表</button>' : ''}
        ${filter === 'all' && !book.builtin ? `<button class="btn text small" data-action="append">追加单词</button>` : ''}
        ${filter === 'blocked' && data.words.length ? '<button class="btn text small" data-action="unblock-all">全部恢复</button>' : ''}
        ${isMistakes && data.words.length ? '<button class="btn text small" data-action="export-mistakes">导出</button><button class="btn text small danger-text" data-action="clear-mistakes">一键清空</button>' : ''}`,
    '#/', isNavPage)}
      ${sortTabs}
      <div class="toolbar-row">
        <input id="searchInput" class="search" placeholder="${isMistakes ? '搜索错题单词或释义' : '搜索单词或释义'}" value="${esc(state.search)}">
        <select id="posFilterSelect" class="field compact pos-filter" aria-label="按词性筛选">
          ${[['', '全部词性'], ['n', '名词'], ['v', '动词'], ['adj', '形容词'], ['adv', '副词'], ['prep', '介词']].map(([key, label]) => `
            <option value="${key}"${state.posFilter === key ? ' selected' : ''}>${label}</option>`).join('')}
        </select>
      </div>
      <div class="list-meta" id="listMeta">${listMetaText(filter, data, book)}</div>
      <div id="listRows">${listRowsHtml(data, filter, book)}</div>
      <div id="listMore">${listMoreHtml(data)}</div>
      <div class="footer-actions" style="margin-top:16px">
        ${filter === 'blocked' ? '' : `<button class="btn block" data-action="practice-list" ${data.words.length ? '' : 'disabled'}>练习这些单词</button>`}
      </div>
      ${isMistakes && data.words.length ? '<div class="hint" style="text-align:center;margin-top:10px">连对 2 次自动移出，也可以长按移出</div>' : ''}
    </div>`;

  const search = document.getElementById('searchInput');
  search.addEventListener('input', () => {
    state.search = search.value;
    state.listLimit = LIST_PAGE;
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(async () => {
      const fresh = await loadListData(currentBook(), filter);
      state.listData = fresh;
      document.getElementById('listRows').innerHTML = listRowsHtml(fresh, filter, currentBook());
      document.getElementById('listMeta').textContent = listMetaText(filter, fresh, currentBook());
      document.getElementById('listMore').innerHTML = listMoreHtml(fresh);
    }, 220);
  });

  if (isMistakes) bindLongPress();
}

/** 错题本长按某一行：手动移出错题本。 */
function bindLongPress() {
  const rows = document.getElementById('listRows');
  if (!rows) return;
  let timer = 0;
  let target = null;
  const cancel = () => { clearTimeout(timer); timer = 0; target = null; };

  rows.addEventListener('pointerdown', (event) => {
    const row = event.target.closest('[data-longpress]');
    if (!row) return;
    target = row;
    timer = setTimeout(async () => {
      timer = 0;
      // 先抓住元素：手指抬起会触发 cancel 把 target 清空
      const element = target;
      if (!element) return;
      const id = Number(element.dataset.longpress);
      const name = element.dataset.word || '';
      element.classList.add('pressing');
      const ok = await confirmDialog('移出错题本？', `只移出错题本，练习记录和复习排期不变。`, '移出');
      if (element.isConnected) element.classList.remove('pressing');
      if (!ok) return;
      try {
        repo.removeMistake(id);
        toast(`已移出 ${name}`);
        await renderList();
      } catch (err) { toast(err.message); }
    }, 550);
  });
  rows.addEventListener('pointerup', cancel);
  rows.addEventListener('pointerleave', cancel);
  rows.addEventListener('pointercancel', cancel);
  rows.addEventListener('contextmenu', (e) => { if (timer) { e.preventDefault(); cancel(); } });
}

async function loadListData(book, filter) {
  if (!book) return { words: [], counts: {} };
  const byPos = (words) => (state.posFilter
    ? words.filter((word) => matchesPosFilter(word.pos, state.posFilter))
    : words);
  if (filter === 'mistakes') {
    const data = repo.listMistakes(book.id, { sort: state.mistakeSort, query: state.search || '' });
    return { ...data, words: byPos(data.words) };
  }
  return { words: byPos(repo.listWords(book.id, filter, state.search || '').words), counts: {} };
}

function listMetaText(filter, data, book) {
  if (filter === 'blocked') {
    return data.words.length ? `共 ${data.words.length} 个已屏蔽单词 · 点击「恢复」放回词表` : '还没有屏蔽任何单词';
  }
  const blocked = book && book.blockedCount ? ` · 屏蔽 ${book.blockedCount} 个` : '';
  return `共 ${data.words.length} 个单词${blocked}${filter === 'all' && !book.builtin ? ' · 行尾可屏蔽' : ''}`;
}

function listRowsHtml(data, filter, book) {
  if (!data.words.length) {
    return `<div class="empty">${filter === 'mistakes' ? '还没有错题' : '没有单词'}</div>`;
  }
  const limit = Math.min(state.listLimit || 200, data.words.length);
  return data.words.slice(0, limit).map((word) => {
    const wrong = data.counts[word.id];
    const streak = data.streaks ? (data.streaks[word.id] || 0) : 0;
    let extra = '';
    if (wrong) {
      extra = filter === 'mistakes'
        ? `<div class="extra">错 ${wrong} 次${streak ? ` · 已连对 ${streak} 次，再对 ${2 - streak} 次移出` : ''}</div>`
        : `<div class="extra">错 ${wrong} 次</div>`;
    }
    const longpress = filter === 'mistakes' ? ` data-longpress="${word.id}" data-word="${esc(word.word)}"` : '';
    return `
      <div class="word-row${filter === 'mistakes' ? ' longpressable' : ''}"${longpress}>
        <div class="idx">${word.index == null ? '' : word.index}</div>
        <div class="body">
          <div class="w"><button type="button" class="word-link" data-action="word-detail"
            data-id="${word.id}" title="查看词条详情">${esc(word.word)}</button></div>
          <div class="m">${esc(word.pos ? `${word.pos} ${word.meaning}` : word.meaning)}</div>
          ${extra}
        </div>
        <div class="acts">
          <button class="icon-btn ${word.starred ? 'star-on' : ''}" data-action="row-star" data-id="${word.id}" title="星标">${word.starred ? '★' : '☆'}</button>
          ${!book.builtin ? `<button class="btn small ghost" data-action="edit-word" data-id="${word.id}">编辑</button>` : ''}
          ${filter === 'mistakes' ? `<button class="btn small ghost" data-action="row-remove-mistake" data-id="${word.id}">移出</button>` : ''}
          ${filter === 'blocked' ? `<button class="btn small ghost" data-action="row-unblock" data-id="${word.id}">恢复</button>`
    : (filter === 'all' && !book.builtin ? `<button class="btn small ghost" data-action="row-block" data-id="${word.id}">屏蔽</button>` : '')}
        </div>
      </div>`;
  }).join('');
}

function listMoreHtml(data) {
  const total = data.words.length;
  const shown = Math.min(state.listLimit || 200, total);
  if (shown >= total) return '';
  return `<button class="btn ghost block" data-action="list-more">显示更多（还有 ${total - shown} 个）</button>`;
}

async function practiceList() {
  const book = currentBook();
  if (!book) return;
  const data = state.listData || await loadListData(book, state.listFilter);
  const ids = data.words.filter((w) => !w.learned).map((w) => w.id);
  if (!ids.length) { toast('还没有可练习的单词'); return; }
  const filter = state.listFilter === 'mistakes' ? 'mistakes' : (state.listFilter === 'starred' ? 'starred' : 'all');
  const chosen = await chooseCount(ids.length);
  if (!chosen) return;
  await startPractice(
    { count: chosen, start: 1, end: Number.MAX_SAFE_INTEGER },
    chosen >= ids.length ? ids : ids.slice(0, chosen),
    filter,
  );
}

async function listRowAction(action, id) {
  const word = (state.listData && state.listData.words.find((w) => w.id === id)) || null;
  try {
    if (action === 'row-star') {
      const starred = !(word && word.starred);
      repo.setStar(id, starred);
      await renderList();
      return;
    }
    if (action === 'row-block') {
      repo.setBlocked(id, true);
      toast(`已屏蔽 ${word ? word.word : ''}`);
      await reloadBooks();
      await renderList();
      return;
    }
    if (action === 'row-unblock') {
      repo.setBlocked(id, false);
      toast(`已恢复 ${word ? word.word : ''}`);
      await reloadBooks();
      await renderList();
    }
  } catch (err) {
    toast(err.message);
  }
}

/** 编辑自建词库的单词：拼写、词性、释义；学习记录按 id 保留。 */
function editWordDialog(word) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">编辑单词</h3>
        <p class="hint" style="margin:0 0 14px">只修改当前词库里的拼写、词性和释义，练习记录、星标和复习排期都会保留。</p>
        <form id="editWordForm">
          <label class="hint" for="editWordInput">英文</label>
          <input id="editWordInput" class="input" value="${esc(word.word)}" autocomplete="off" spellcheck="false">
          <label class="hint" for="editPosInput" style="display:block;margin-top:12px">词性</label>
          <input id="editPosInput" class="input" value="${esc(word.pos || '')}" placeholder="例如 n. / v. / adj." autocomplete="off">
          <label class="hint" for="editMeaningInput" style="display:block;margin-top:12px">释义</label>
          <input id="editMeaningInput" class="input" value="${esc(word.meaning)}" autocomplete="off">
          <div class="footer-actions" style="margin-top:18px">
            <button type="button" class="btn ghost" data-close>取消</button>
            <button type="submit" class="btn">保存修改</button>
          </div>
        </form>
      </div>`);

    const form = overlay.querySelector('#editWordForm');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const values = {
        word: overlay.querySelector('#editWordInput').value.trim(),
        pos: overlay.querySelector('#editPosInput').value.trim(),
        meaning: overlay.querySelector('#editMeaningInput').value.trim(),
      };
      if (!values.word || !values.meaning) {
        toast('英文和释义不能为空');
        return;
      }
      overlay.remove();
      resolve(values);
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) resolve(null);
    });
    setTimeout(() => overlay.querySelector('#editWordInput')?.focus(), 0);
  });
}

async function editWord(id) {
  const word = state.listData && state.listData.words.find((w) => w.id === id);
  if (!word) { toast('找不到这个单词'); return; }
  const values = await editWordDialog(word);
  if (!values) return;
  try {
    repo.updateWord(id, values);
    toast('已保存修改');
    await reloadBooks();
    await refreshList();
  } catch (err) {
    toast(err.message);
  }
}

/** 个人笔记编辑弹窗；返回保存后的文本，取消返回 null。清空也返回空字符串。 */
function editNoteDialog(title, initial = '') {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card note-dialog" style="text-align:left">
        <h3 style="margin-top:0">${esc(title)} · 助记笔记</h3>
        <p class="hint" style="margin:0 0 12px">记录词根词缀、熟词僻义、谐音或易错提醒，最多 300 字。</p>
        <div class="note-templates">
          ${['词根词缀：', '熟词僻义：', '易错点：', '谐音助记：'].map((tag) => `
            <button type="button" class="chip-btn" data-tag="${esc(tag)}">+ ${esc(tag.replace('：', ''))}</button>`).join('')}
        </div>
        <textarea id="noteInput" class="input note-input" maxlength="300"
                  placeholder="写下词根词缀、熟词僻义、谐音或易错提醒…">${esc(initial || '')}</textarea>
        <div class="note-count"><span id="noteCount">${String(initial || '').length}</span> / 300</div>
        <div class="footer-actions" style="margin-top:14px">
          <button type="button" class="btn ghost" data-close>取消</button>
          <button type="button" class="btn" data-note-save>保存笔记</button>
        </div>
      </div>`);
    const input = overlay.querySelector('#noteInput');
    const count = overlay.querySelector('#noteCount');
    const syncCount = () => { if (count) count.textContent = String(input.value.length); };
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    input.addEventListener('input', syncCount);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) finish(null);
      if (event.target.closest('[data-close]')) { finish(null); return; }
      const tag = event.target.closest('[data-tag]');
      if (tag) {
        const value = tag.dataset.tag || '';
        if (!input.value.includes(value)) {
          input.value = input.value.trim() ? `${input.value.trim()}\n${value}` : value;
          input.value = input.value.slice(0, 300);
          syncCount();
        }
        input.focus();
        return;
      }
      if (event.target.closest('[data-note-save]')) finish(input.value.trim().slice(0, 300));
    });
    setTimeout(() => input.focus(), 0);
  });
}

/** 词条详情：双口音音标、搭配、例句、笔记、形近易混词，以及一键练这个词。 */
async function showWordDetail(wordId) {
  let word;
  let confusables = [];
  try {
    word = repo.word(wordId);
    confusables = repo.confusableWords(wordId, 3, true);
  } catch (err) {
    toast(err.message);
    return;
  }
  const pair = phoneticsOf(word);
  let selected = confusables[0] || null;
  const compareHtml = () => (selected ? renderConfusableCard(word, selected, {
    title: '形近易混词对比辨析',
    targetLabel: '目标词',
    partnerLabel: '易混词',
  }) : '');
  const overlay = openModal(`
    <div class="about-card word-detail-card" style="text-align:left">
      <div class="word-detail-head">
        <div>
          <h3 style="margin:0">${esc(word.word)}</h3>
          <div class="word-detail-tags">
            ${word.pos ? `<span class="chip">${esc(word.pos)}</span>` : ''}
            ${pair.us ? `<span class="chip mute">美 /${esc(pair.us)}/</span>` : ''}
            ${pair.uk ? `<span class="chip mute">英 /${esc(pair.uk)}/</span>` : ''}
            ${word.learned ? '<span class="chip ok">已掌握</span>' : ''}
            ${word.note ? '<span class="chip warm">有笔记</span>' : ''}
          </div>
        </div>
        <div class="word-detail-btns">
          <button type="button" class="btn small ghost" data-action="detail-speak">🔊 发音</button>
          <button type="button" class="btn small ghost ${word.starred ? 'star-on' : ''}" data-action="detail-star">${word.starred ? '★ 已星标' : '☆ 星标'}</button>
        </div>
      </div>
      <div class="word-detail-meaning">${esc(word.pos ? `${word.pos} ${word.meaning}` : word.meaning)}</div>
      ${phraseHtml(word)}
      ${exampleBlockHtml(word)}
      ${!word.exampleEn && settings.exampleAiEnabled()
    ? '<button type="button" class="btn small ghost" data-action="detail-ai-example">AI 生成双语例句</button>'
    : ''}
      ${noteBannerHtml(word.note)}
      ${confusables.length ? `
        <div class="word-detail-section">形近易混词（点击对比）</div>
        <div class="detail-chips" id="detailConfusableChips">
          ${confusables.map((item) => `<button type="button" class="chip-btn${selected && selected.id === item.id ? ' on' : ''}"
            data-detail-confusable="${item.id}">${esc(item.word)}</button>`).join('')}
        </div>
        <div id="detailCompare">${compareHtml()}</div>` : ''}
      <div class="word-detail-actions">
        <button type="button" class="btn" data-action="detail-practice">练这个词</button>
        <button type="button" class="btn ghost" data-action="detail-note">编辑笔记</button>
        <button type="button" class="btn ghost danger-text" data-action="detail-block">${word.blocked ? '恢复' : '屏蔽'}</button>
      </div>
    </div>`);

  const bindSpeak = (root) => {
    root.querySelectorAll('[data-action="speak-text"]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        speakWord(button.dataset.text || '');
      });
    });
  };
  bindSpeak(overlay);

  overlay.addEventListener('click', async (event) => {
    const chip = event.target.closest('[data-detail-confusable]');
    if (chip) {
      const id = Number(chip.dataset.detailConfusable);
      selected = confusables.find((item) => item.id === id) || null;
      overlay.querySelectorAll('[data-detail-confusable]').forEach((el) => {
        el.classList.toggle('on', Number(el.dataset.detailConfusable) === id);
      });
      const holder = overlay.querySelector('#detailCompare');
      if (holder) {
        holder.innerHTML = compareHtml();
        bindSpeak(holder);
      }
      return;
    }
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'detail-speak') {
      speakWord(word.word);
    } else if (action === 'detail-star') {
      try {
        const star = !word.starred;
        repo.setStar(word.id, star);
        word = repo.word(word.id);
        actionEl.classList.toggle('star-on', star);
        actionEl.textContent = star ? '★ 已星标' : '☆ 星标';
        toast(star ? '已加星标' : '已取消星标');
        if (currentRouteName() === 'studied') await renderStudied(); else await refreshList();
      } catch (err) { toast(err.message); }
    } else if (action === 'detail-note' || action === 'note') {
      const note = await editNoteDialog(word.word, word.note);
      if (note === null) return;
      try {
        repo.setNote(word.id, note);
        word = repo.word(word.id);
        toast(note ? '已保存笔记' : '已清空笔记');
        overlay.remove();
        if (currentRouteName() === 'studied') await renderStudied(); else await refreshList();
        showWordDetail(word.id);
      } catch (err) { toast(err.message); }
    } else if (action === 'detail-ai-example') {
      if (!settings.exampleAiEnabled()) {
        toast('请先在 设置 → 实验性功能 中开启 AI 例句生成');
        return;
      }
      actionEl.disabled = true;
      actionEl.textContent = '正在生成例句…';
      try {
        const sentence = await generateExample(word.word, word.pos ? `${word.pos} ${word.meaning}` : word.meaning);
        repo.setExample(word.id, sentence.en, sentence.zh);
        word = repo.word(word.id);
        toast('已生成并保存双语例句');
        overlay.remove();
        if (currentRouteName() === 'studied') await renderStudied(); else await refreshList();
        showWordDetail(word.id);
      } catch (err) {
        actionEl.disabled = false;
        actionEl.textContent = 'AI 生成双语例句';
        toast(err.message);
      }
    } else if (action === 'detail-practice') {
      overlay.remove();
      if (!availableModeKeys().includes(state.mode)) state.mode = 'en_zh';
      await startPractice(
        { count: 1, start: 1, end: Number.MAX_SAFE_INTEGER },
        [word.id],
        'all',
        word.bookId === state.bookId ? currentBook().name : undefined,
      );
    } else if (action === 'detail-block') {
      try {
        const next = !word.blocked;
        repo.setBlocked(word.id, next);
        await reloadBooks();
        overlay.remove();
        toast(next ? `已屏蔽 ${word.word}` : `已恢复 ${word.word}`);
        if (currentRouteName() === 'studied') await renderStudied(); else await renderList();
      } catch (err) { toast(err.message); }
    }
  });
}

/** 当前路由名（#/ 后面第一段）。 */
function currentRouteName() {
  return location.hash.replace(/^#\/?/, '').split('/')[0] || '';
}

async function refreshList() {
  const book = currentBook();
  if (!book) return;
  const data = await loadListData(book, state.listFilter);
  state.listData = data;
  const rows = document.getElementById('listRows');
  const meta = document.getElementById('listMeta');
  if (rows) rows.innerHTML = listRowsHtml(data, state.listFilter, book);
  if (meta) meta.textContent = listMetaText(state.listFilter, data, book);
  const more = document.getElementById('listMore');
  if (more) more.innerHTML = listMoreHtml(data);
  const practiceBtn = document.querySelector('[data-action="practice-list"]');
  if (practiceBtn) practiceBtn.disabled = data.words.length === 0;
}

/* ---------- 已学过 ---------- */

/** 把时间戳说成人话：今天 / 明天 / 3 天后 / 已过期。 */
function dueText(dueAt, now = Date.now()) {
  if (!dueAt) return '还没排期';
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const startDue = new Date(dueAt); startDue.setHours(0, 0, 0, 0);
  const days = Math.round((startDue - startToday) / 86400000);
  if (days < 0) return `已过期 ${-days} 天`;
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return `${days} 天后`;
}

/** 已练词汇的 A–Z 索引：只排序和加粗，不隐藏任何单词。 */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function letterBounds() {
  let from = state.letterFrom || '';
  let to = state.letterTo || '';
  if (from && to && from > to) [from, to] = [to, from];
  return { from, to };
}

function initialOf(value) {
  const ch = String(value || '').trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(ch) ? ch : '#';
}

function letterInRange(ch, from, to) {
  if (!from && !to) return false;
  const start = from || 'A';
  const end = to || 'Z';
  return ch >= start && ch <= end;
}

function studiedData(book, filter) {
  return repo.studied(book.id, filter, state.search || '');
}

function letterOptions(selected) {
  return `<option value="">不限</option>${LETTERS.map((ch) => `<option value="${ch}"${selected === ch ? ' selected' : ''}>${ch}</option>`).join('')}`;
}

async function renderStudied() {
  const book = currentBook();
  if (!book) { location.hash = '#/'; return; }
  const filter = state.studiedFilter;
  const data = studiedData(book, filter);
  state.listData = { words: data.words };
  const c = data.counts;
  const { from, to } = letterBounds();
  const initials = new Set(data.words.map((w) => initialOf(w.word)));

  const tabs = [
    ['all', '全部', c.all],
    ['unmastered', '还没掌握', c.unmastered],
    ['mastered', '已掌握', c.mastered],
    ['forgetting', '易忘', c.forgetting],
  ].map(([key, label, count]) => `
    <button class="seg${filter === key ? ' on' : ''}" data-action="studied-filter" data-filter="${key}">
      ${label}<i>${count}</i>
    </button>`).join('');

  app.innerHTML = `
    <div class="center-col wide studied-page">
      ${pageHead('已练词汇', '', '#/', true)}
      ${c.all ? `<div class="seg-group">${tabs}</div>` : ''}
      <div class="studied-layout">
        <div class="studied-main">
          ${c.all ? `<div class="toolbar-row">
            <input id="searchInput" class="search" placeholder="搜索单词或释义" value="${esc(state.search)}">
          </div>` : ''}
          <div class="list-meta" id="listMeta">${studiedMeta(filter, data)}</div>
          <div id="listRows">${studiedRowsHtml(data.words)}</div>
          ${c.all ? `<div class="footer-actions" style="margin-top:16px">
            <button class="btn block" data-action="studied-practice" ${data.words.length ? '' : 'disabled'}>练习这些单词</button>
          </div>` : ''}
        </div>
        ${c.all ? `<aside class="studied-side">
          <div class="section-label">A–Z 索引</div>
          <div class="letter-index">
            ${LETTERS.map((ch) => `<button type="button"
              class="letter-chip${initials.has(ch) ? ' has' : ''}${letterInRange(ch, from, to) ? ' on' : ''}"
              data-action="letter-jump" data-letter="${ch}" title="${ch} 开头的词">${ch}</button>`).join('')}
          </div>
          <div class="section-label" style="margin-top:16px">高亮范围</div>
          <div class="letter-range">
            <select id="letterFrom" class="field compact" aria-label="首字母起始">${letterOptions(from)}</select>
            <span>–</span>
            <select id="letterTo" class="field compact" aria-label="首字母结束">${letterOptions(to)}</select>
          </div>
          <button class="btn ghost small block" data-action="letter-reset" style="margin-top:10px">全部字母</button>
          <div class="hint" style="margin-top:10px">${from || to ? `加粗 ${from || 'A'} – ${to || 'Z'}` : '全部单词按 A–Z 排列，不隐藏'} · ${data.words.length} 个词</div>
        </aside>` : ''}
      </div>
    </div>`;

  const refresh = () => {
    const fresh = studiedData(book, filter);
    state.listData = { words: fresh.words };
    document.getElementById('listRows').innerHTML = studiedRowsHtml(fresh.words);
    document.getElementById('listMeta').textContent = studiedMeta(filter, fresh);
    const btn = document.querySelector('[data-action="studied-practice"]');
    if (btn) btn.disabled = fresh.words.length === 0;
  };

  const search = document.getElementById('searchInput');
  if (search) {
    search.addEventListener('input', () => {
      state.search = search.value;
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(refresh, 220);
    });
  }
  const fromSelect = document.getElementById('letterFrom');
  const toSelect = document.getElementById('letterTo');
  if (fromSelect) fromSelect.addEventListener('change', () => { state.letterFrom = fromSelect.value; renderStudied(); });
  if (toSelect) toSelect.addEventListener('change', () => { state.letterTo = toSelect.value; renderStudied(); });

  if (state.letterJump) {
    const ch = state.letterJump;
    state.letterJump = '';
    requestAnimationFrame(() => {
      const row = document.querySelector(`#listRows .word-row[data-letter="${ch}"]`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else toast(`没有 ${ch} 开头的单词`);
    });
  }
}

function studiedMeta(filter, data) {
  if (!data.counts.all) return '这个词库还没有练过的词，先去练一轮吧';
  if (!data.words.length) return '没有符合条件的单词';
  const label = { all: '练过的词', unmastered: '还没掌握', mastered: '已掌握', forgetting: '易忘' }[filter] || '';
  const { from, to } = letterBounds();
  const range = from || to ? ` · 加粗 ${from || 'A'}–${to || 'Z'}` : '';
  return `${label} ${data.words.length} 个${range} · 按 A–Z 排序`;
}

function studiedRowsHtml(words) {
  if (!words.length) return '<div class="empty">没有符合条件的单词</div>';
  return words.map((w) => {
    const now = Date.now();
    const overdue = w.dueAt && w.dueAt <= now;
    const tag = w.mastered
      ? '<span class="chip ok">已掌握</span>'
      : (w.forgetting ? '<span class="chip warn">易忘</span>' : `<span class="chip">${w.level} 级</span>`);
    const extra = w.learned
      ? '已标为掌握 · 不再抽到，也不进复习计划'
      : `下次复习 ${dueText(w.dueAt, now)} · 练过 ${w.times} 次${w.wrong ? ` · 错 ${w.wrong} 次` : ''}`;
    return `
      <div class="word-row" data-letter="${initialOf(w.word)}">
        <div class="idx">${w.index == null ? '' : w.index}</div>
        <div class="body">
          <div class="w"><button type="button" class="word-link" data-action="word-detail"
            data-id="${w.id}" title="查看词条详情">${esc(w.word)}</button> ${tag}</div>
          <div class="m">${esc(w.pos ? `${w.pos} ${w.meaning}` : w.meaning)}</div>
          <div class="extra${overdue ? ' overdue' : ''}">${extra}</div>
        </div>
        <div class="acts">
          ${w.learned ? `<button class="btn small ghost" data-action="row-unlearn" data-id="${w.id}">恢复</button>` : ''}
          <button class="icon-btn ${w.starred ? 'star-on' : ''}" data-action="row-star" data-id="${w.id}" title="星标">${w.starred ? '★' : '☆'}</button>
        </div>
      </div>`;
  }).join('');
}

/* ---------- 词库管理 ---------- */

async function renderBooks() {
  await reloadBooks();
  const info = repo.info();
  app.innerHTML = `
    <div class="center-col wide">
      ${pageHead('词库管理', '<button class="btn small" data-action="import-new">导入词库</button>')}
      ${state.books.map((book) => `
        <div class="word-row">
          <div class="body">
            <div class="w">${esc(book.name)} ${book.builtin ? '<span class="chip">内置</span>' : ''}</div>
            <div class="m">共 ${book.wordCount} 词${book.blockedCount ? ` · 屏蔽 ${book.blockedCount}` : ''}</div>
          </div>
          <div class="acts" style="opacity:1">
            <button class="btn small ghost" data-action="open-book" data-id="${book.id}">打开</button>
            ${book.builtin ? '' : `<button class="btn small danger" data-action="delete-book" data-id="${book.id}">删除</button>`}
          </div>
        </div>`).join('')}

      <div class="hint" style="margin-top:16px">${esc(storageLine(info))}</div>
    </div>`;
}

function storageLine(info) {
  if (!info.persistent) return '浏览器不允许本地存储，本次修改在关闭后会丢失';
  return `已用 ${formatSize(info.usageBytes)} · 保存在本机，不上传`;
}

/** 字节数说成人话：不足 1MB 用 KB，否则用 MB。 */
function formatSize(bytes) {
  const n = Number(bytes) || 0;
  const mb = n / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadFile(name, text, type = 'application/json') {
  downloadBlob(name, new Blob([text], { type }));
}

function reportFileName() {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `学习报告-${stamp}.png`;
}

/** 把当前报告画成 PNG 下载，分享 / 保存都不用截屏。 */
async function exportReportPng(button) {
  if (button) { button.disabled = true; button.textContent = '生成中…'; }
  try {
    const goal = settings.dailyGoal();
    const { summary, mastery, modeStats } = repo.report(7, goal, state.reportBookId);
    const book = state.reportBookId ? state.books.find((b) => b.id === state.reportBookId) : null;
    const review = repo.dueReview(0, 'due');
    const blob = await renderReportImage({
      summary,
      mastery,
      due: review.stats.due,
      goal,
      bookName: book ? book.name : '全部词库',
      modeStats: modeStats.map((item) => ({
        ...item,
        label: (state.modes[item.mode] || {}).label || item.mode,
      })),
      date: new Date(),
    });
    downloadBlob(reportFileName(), blob);
    toast('报告图片已导出');
  } catch (err) {
    toast(err.message);
  } finally {
    if (button) { button.disabled = false; button.textContent = '导出图片'; }
  }
}

function exportBackup() {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  downloadFile(`单词练习备份-${stamp}.json`, repo.backupText());
  toast('备份已导出');
}

/** 导出当前词库的错题为 CSV。 */
function exportMistakesCsv(items, format) {
  const text = CSV_BOM + mistakesCsv(items, format);
  const name = csvFileName(format.kind, format.keep);
  downloadFile(name, text, 'text/csv;charset=utf-8');
  toast(`已导出 ${items.length} 个词`);
}

/** 把 listMistakes 的扁平词条与 counts/streaks 合并成 csv.js 需要的形状。 */
function mistakesForCsv(data) {
  return data.words.map((word) => ({
    word,
    wrong: (data.counts && data.counts[word.id]) || 0,
    streak: (data.streaks && data.streaks[word.id]) || 0,
  }));
}

async function restoreBackup(file) {
  let text = '';
  try {
    text = await file.text();
  } catch {
    toast('读取文件失败');
    return;
  }
  const ok = await confirmDialog('恢复备份？', '现有词库、星标、错题都会被覆盖，无法撤销。', '覆盖');
  if (!ok) return;
  try {
    const result = repo.restoreText(text);
    await reloadBooks();
    state.start = null;
    state.end = null;
    toast(`已恢复 ${result.books} 个词库、${result.words} 个单词`);
    location.hash = '#/';
    renderBooks();
  } catch (err) {
    toast(err.message);
  }
}

async function reloadBooks() {
  const data = repo.bootstrap();
  state.books = data.books;
  if (!state.books.some((b) => b.id === state.bookId)) {
    state.bookId = state.books[0] ? state.books[0].id : null;
  }
}

async function deleteBook(id) {
  const book = state.books.find((b) => b.id === id);
  if (!book) return;
  const ok = await confirmDialog('删除词库？', `「${book.name}」里的 ${book.wordCount} 个单词会一起删除，无法恢复。`, '删除');
  if (!ok) return;
  try {
    repo.deleteBook(id);
    await reloadBooks();
    toast('已删除');
    renderBooks();
  } catch (err) {
    toast(err.message);
  }
}

/* ---------- 导入 ---------- */

async function renderImport() {
  importEntries = [];
  importAiSource = '';
  importBusy = false;
  resetImportHistory();
  const book = state.importBookId ? repo.stats(state.importBookId) : null;
  const appending = Boolean(book);
  const aiEnabled = settings.smartParseEnabled();
  app.innerHTML = `
    ${pageHead(appending ? '追加单词' : '导入词汇表')}
    <div class="center-col">
      <div class="import-tip">
        <div class="import-tip-title">可以把词表发给你惯用的 AI，让它按下面的格式整理：</div>
        <pre class="import-tip-format">| 英文 | 词性 | 汉语 | 例句 |
|---|---|---|---|
| competence | n. | 能力；胜任 | He has great competence.||他很有能力。 |
| abandon | v. | 抛弃，舍弃 | He abandoned the plan.||他放弃了这个计划。 |</pre>
        <div class="import-tip-note">四列即可；没有词性就在词性处留空。序号列可留可不留。例句列可留空；只有填了例句的词才能用「例句填词」，英文和中文用 <code>||</code> 分隔。</div>
      </div>
      <div class="card">
        <label class="hint" for="nameInput">词库名称</label>
        <input id="nameInput" class="input" value="${appending ? esc(book.name) : ''}" ${appending ? 'disabled' : ''} placeholder="例如：必修一 Unit 3">

        <div class="divider"></div>

        <div id="dropZone" class="drop">
          <b>把 Markdown / 文本文件拖到这里</b>
          <span>或点击选择文件（.md / .txt，自动识别 UTF-8 / GBK）</span>
          <input id="fileInput" type="file" accept=".md,.markdown,.txt,text/plain" hidden>
        </div>
        <div id="fileName" class="hint" style="margin-top:8px"></div>

        <div class="divider"></div>

        <div class="hint" style="margin-bottom:8px">或者直接粘贴表格内容（支持三列 / 四列，序号会被忽略；第四列为例句）</div>
        <textarea id="markdownInput" class="input" placeholder="| 英文 | 词性 | 汉语 | 例句 |
|---|---|---|---|
| competence | n. | 能力；胜任 | He has great competence.||他很有能力。 |"></textarea>

        ${aiEnabled ? `
        <div class="ai-import">
          <div class="ai-import-head">
            <span class="ai-import-badge" title="AI 智能整理">${AI_ICON}</span>
            <div class="ai-import-copy">
              <div class="ai-import-title">AI 智能整理 <span class="ai-exp">实验</span></div>
              <div class="ai-import-sub">粘贴的词表不是标准表格时，交给 AI 在线整理成「英文 / 词性 / 汉语」三列。</div>
            </div>
          </div>
          <label class="ai-auto">
            <input id="aiAutoInput" type="checkbox" checked>
            <span><b>自动转换</b><small>解析预览 / 保存时，格式不对就自动走 AI</small></span>
          </label>
          <div class="ai-import-note"><b>AI 在线转换无法生成例句。</b>结果可能有误，导入前请核对预览。</div>
          <div class="ai-import-privacy">只在你点击时把粘贴内容发往公共服务，服务端不保存；请勿粘贴隐私信息。</div>
        </div>` : ''}

        <div id="importStatus" class="import-status" role="status" aria-live="polite" hidden></div>
        <div class="preview" id="preview" hidden></div>

        <div class="footer-actions import-actions">
          <button class="btn ghost" data-action="preview">解析预览</button>
          ${aiEnabled ? `<button class="btn ghost ai-action" data-action="ai-convert">${AI_ICON}<span>AI 整理</span></button>` : ''}
          <button class="btn" data-action="save-import">保存导入</button>
        </div>
      </div>
    </div>`;

  const drop = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    if (event.dataTransfer.files[0]) handleFile(event.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) handleFile(fileInput.files[0]); });

  document.getElementById('markdownInput').addEventListener('input', () => {
    importEntries = [];
    importAiSource = '';
    resetImportHistory();
    const preview = document.getElementById('preview');
    if (preview) {
      preview.hidden = true;
      preview.className = 'preview';
      preview.textContent = '';
    }
    setImportStatus('');
  });
}

let importEntries = [];
let importAiSource = '';
let importBusy = false;
let importUndoStack = [];
let importEditBefore = null;
const IMPORT_UNDO_LIMIT = 50;

/** AI 在线整理中：禁用三个操作按钮，避免重复请求。 */
function setImportBusy(busy) {
  importBusy = busy;
  document.querySelectorAll('[data-action="preview"], [data-action="save-import"], [data-action="ai-convert"]')
    .forEach((btn) => { btn.disabled = busy; });
  const label = document.querySelector('[data-action="ai-convert"] span');
  if (label) label.textContent = busy ? '整理中…' : 'AI 整理';
}

function setImportStatus(message, kind = '') {
  const status = document.getElementById('importStatus');
  if (!status) return;
  status.hidden = !message;
  status.textContent = message || '';
  status.className = `import-status${kind ? ` ${kind}` : ''}`;
}

async function handleFile(file) {
  if (file.size > 4 * 1024 * 1024) { toast('文件超过 4 MB，请拆分后再导入'); return; }
  try {
    const data = repo.parseText(new Uint8Array(await file.arrayBuffer()));
    importEntries = data.entries;
    importAiSource = '';
    resetImportHistory();
    document.getElementById('markdownInput').value = '';
    document.getElementById('fileName').textContent = `已读取：${file.name}（${data.total} 条）`;
    showPreview(data);
    setImportStatus('');
    if (!state.importBookId) {
      const nameInput = document.getElementById('nameInput');
      if (!nameInput.value.trim()) nameInput.value = file.name.replace(/\.[^.]+$/, '');
    }
  } catch (err) {
    toast(err.message);
  }
}

function cloneImportEntries(entries = importEntries) {
  return entries.map((entry) => ({ ...entry }));
}

function resetImportHistory() {
  importUndoStack = [];
  importEditBefore = null;
}

function pushImportHistory(snapshot = importEntries) {
  importUndoStack.push(cloneImportEntries(snapshot));
  if (importUndoStack.length > IMPORT_UNDO_LIMIT) importUndoStack.shift();
}

function syncImportUndo() {
  document.querySelectorAll('[data-action="import-undo"]').forEach((button) => {
    button.disabled = importUndoStack.length === 0;
  });
}

/** AI 结果：全量可编辑表格，支持删行和撤销。 */
function showEditablePreview(note = '') {
  const preview = document.getElementById('preview');
  if (!preview) return;
  preview.hidden = false;
  preview.className = 'preview editable';

  if (!importEntries.length) {
    preview.innerHTML = `
      <div class="import-edit-bar">
        <span>${esc(note || '没有可导入的词条')}</span>
        <button type="button" class="btn text small" data-action="import-undo" ${importUndoStack.length ? '' : 'disabled'}>撤销</button>
      </div>
      <div class="import-edit-empty">没有词条。可以点「AI 整理」重新转换，或点「撤销」恢复上一步。</div>`;
    return;
  }

  const rows = importEntries.map((entry, index) => `
    <div class="import-edit-row">
      <input class="input" value="${esc(entry.word)}" data-import-index="${index}" data-import-field="word"
             aria-label="第 ${index + 1} 个单词的英文" autocomplete="off" spellcheck="false">
      <input class="input" value="${esc(entry.pos || '')}" data-import-index="${index}" data-import-field="pos"
             aria-label="第 ${index + 1} 个单词的词性" autocomplete="off" placeholder="词性">
      <input class="input" value="${esc(entry.meaning)}" data-import-index="${index}" data-import-field="meaning"
             aria-label="第 ${index + 1} 个单词的释义" autocomplete="off">
      <button type="button" class="icon-btn import-delete" data-action="import-delete" data-index="${index}"
              title="删除这一条" aria-label="删除第 ${index + 1} 条">✕</button>
    </div>`).join('');

  preview.innerHTML = `
    <div class="import-edit-bar">
      <span>${esc(note ? `${note} · ` : '')}共 ${importEntries.length} 条，可直接修改</span>
      <button type="button" class="btn text small" data-action="import-undo" ${importUndoStack.length ? '' : 'disabled'}>撤销</button>
    </div>
    <div class="import-edit-head">
      <span>英文</span><span>词性</span><span>汉语</span><span></span>
    </div>
    <div class="import-edit-list">${rows}</div>`;
  syncImportUndo();
}

function showPreview(data, note = '') {
  const preview = document.getElementById('preview');
  if (!preview) return;
  preview.hidden = false;
  preview.className = 'preview';
  if (!data.entries.length) {
    preview.textContent = '没解析到单词，确认是 Markdown 表格（| 英文 | 词性 | 汉语 |）。';
    return;
  }
  const sample = data.entries.slice(0, 5)
    .map((e) => {
      const ex = e.exampleEn ? `  〔例〕${e.exampleEn}` : '';
      return `· ${e.word}  ${e.pos}  ${e.meaning}${ex}`;
    })
    .join('\n');
  const more = data.entries.length > 5 ? '\n…' : '';
  const head = note ? `${note}\n` : '';
  preview.textContent = `${head}解析到 ${data.total} 条（按出现顺序入库）：\n${sample}${more}`;
}

function deleteImportRow(index) {
  if (index < 0 || index >= importEntries.length) return;
  pushImportHistory();
  const [removed] = importEntries.splice(index, 1);
  showEditablePreview(`已删除 ${removed && removed.word ? `「${removed.word}」` : '1 条'}`);
  setImportStatus('已删除 1 条，可以点「撤销」恢复', 'warn');
}

function undoImportStep() {
  if (!importUndoStack.length) return;
  importEntries = importUndoStack.pop();
  importEditBefore = null;
  showEditablePreview('已撤销上一步');
  setImportStatus(importEntries.length ? '已撤销上一步修改' : '已撤销，当前没有词条', 'ok');
}

function beginImportEdit(input) {
  if (!input || importEditBefore) return;
  importEditBefore = cloneImportEntries();
}

function commitImportEdit() {
  if (!importEditBefore) return;
  const changed = JSON.stringify(importEditBefore) !== JSON.stringify(importEntries);
  if (changed) pushImportHistory(importEditBefore);
  importEditBefore = null;
  syncImportUndo();
}

function updateImportField(input) {
  const index = Number(input.dataset.importIndex);
  const field = input.dataset.importField;
  const entry = importEntries[index];
  if (!entry || !['word', 'pos', 'meaning'].includes(field)) return;
  entry[field] = input.value;
  input.classList.remove('invalid');
}

/** 保存前清掉首尾空格；缺英文 / 释义或拼写非法的行会标红并阻止入库。 */
function validatedImportEntries() {
  let bad = false;
  document.querySelectorAll('.import-edit-row').forEach((row) => {
    const word = row.querySelector('[data-import-field="word"]');
    const meaning = row.querySelector('[data-import-field="meaning"]');
    for (const input of [word, meaning]) {
      if (!input) continue;
      const invalid = !input.value.trim()
        || (input === word && (!/\p{L}/u.test(input.value.trim()) || input.value.includes('|')));
      input.classList.toggle('invalid', invalid);
      if (invalid) bad = true;
    }
  });
  if (bad) {
    toast('有词条缺少英文 / 释义，或拼写不合法，请补全或删除');
    return null;
  }
  return importEntries.map((entry) => ({
    ...entry,
    word: entry.word.trim(),
    pos: (entry.pos || '').trim(),
    meaning: entry.meaning.trim(),
  }));
}

/** 在线整理粘贴文本。成功后直接填充 importEntries，并保留原文不改。 */
async function convertWithAi() {
  if (importBusy) return false;
  if (!settings.smartParseEnabled()) {
    toast('请先在 设置 → 实验性功能 中开启 AI 智能整理');
    return false;
  }
  const input = document.getElementById('markdownInput');
  const text = input ? input.value : '';
  if (!text.trim()) { toast('先粘贴要整理的词表'); return false; }

  setImportBusy(true);
  setImportStatus('AI 正在整理…', 'working');
  try {
    const before = cloneImportEntries();
    const data = await smartParse(text, {
      onProgress: ({ done, total, count }) => {
        setImportStatus(`AI 正在整理第 ${done}/${total} 段，已整理 ${count} 条…`, 'working');
      },
    });
    pushImportHistory(before);
    importEntries = data.entries;
    importAiSource = text.trim();
    showEditablePreview(`AI 整理完成（${data.chunks} 段）`);
    setImportStatus('AI 整理完成 · AI 在线转换无法生成例句', 'ok');
    toast(`AI 已整理 ${data.count} 条，无法生成例句`);
    return true;
  } catch (err) {
    setImportStatus(err.message, 'error');
    toast(err.message);
    return false;
  } finally {
    setImportBusy(false);
  }
}

async function previewImport() {
  if (importBusy) return;
  const input = document.getElementById('markdownInput');
  const text = input ? input.value : '';
  if (!text.trim()) { toast('先选择文件或粘贴表格'); return; }

  // 同一段原文刚用 AI 整理过，再点预览不重复发请求，并保留手工修改。
  if (importAiSource && importAiSource === text.trim() && importEntries.length) {
    showEditablePreview('上次 AI 整理结果');
    setImportStatus('AI 在线转换无法生成例句', 'ok');
    return;
  }

  let data;
  try {
    data = repo.parseText(new TextEncoder().encode(text));
  } catch (err) {
    toast(err.message);
    return;
  }

  if (data.entries.length) {
    importEntries = data.entries;
    importAiSource = '';
    resetImportHistory();
    showPreview(data);
    setImportStatus('');
    return;
  }

  const auto = document.getElementById('aiAutoInput');
  if (settings.smartParseEnabled() && (!auto || auto.checked)) {
    await convertWithAi();
    return;
  }

  importEntries = [];
  importAiSource = '';
  showPreview(data);
  if (settings.smartParseEnabled()) {
    setImportStatus('没解析到单词；可点「AI 整理」在线转换，注意无法生成例句', 'warn');
  } else {
    setImportStatus('');
  }
}

async function saveImport() {
  if (importBusy) return;
  if (state.importBookId) {
    if (!importEntries.length) { await previewImport(); }
    if (!importEntries.length) { toast('没有可导入的单词'); return; }
    commitImportEdit();
    const entries = validatedImportEntries();
    if (!entries) return;
    try {
      const result = repo.importInto(state.importBookId, entries);
      toast(`已追加 ${result.added} 条，跳过 ${result.skipped} 条重复`);
      state.importBookId = null;
      await reloadBooks();
      location.hash = '#/list';
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const name = document.getElementById('nameInput').value.trim();
  if (!name) { toast('请填写词库名称'); return; }
  if (!importEntries.length) { await previewImport(); }
  if (!importEntries.length) { toast('没有可导入的单词'); return; }
  commitImportEdit();
  const entries = validatedImportEntries();
  if (!entries) return;
  try {
    const result = repo.createBook(name, entries);
    toast(`已创建「${name}」，导入 ${result.added} 条`);
    await reloadBooks();
    state.bookId = result.bookId;
    location.hash = '#/';
  } catch (err) {
    toast(err.message);
  }
}

/* ---------- 学习报告 ---------- */

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

/** 未来 7 天到期量折线：逾期和窗口外都已由 store 并入今天。 */
function upcomingLineChart(upcoming) {
  const width = 560;
  const height = 148;
  const pad = { top: 24, right: 10, bottom: 26, left: 10 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...upcoming.map((d) => d.count));
  const points = upcoming.map((day, i) => {
    const x = pad.left + (upcoming.length <= 1 ? innerW / 2 : (innerW * i) / (upcoming.length - 1));
    const y = pad.top + innerH - (day.count / max) * innerH;
    const weekday = new Date(`${day.date}T12:00:00`).getDay();
    return { ...day, x, y, label: i === 0 ? '今天' : `周${WEEKDAY[weekday]}` };
  });
  const line = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${pad.left},${pad.top + innerH} ${line} ${pad.left + innerW},${pad.top + innerH}`;
  const grid = [0, 1, 2, 3].map((i) => {
    const y = pad.top + (innerH * i) / 3;
    return `<line x1="${pad.left}" y1="${y}" x2="${pad.left + innerW}" y2="${y}" class="line-grid" />`;
  }).join('');
  const dots = points.map((p) => `
    <circle cx="${p.x}" cy="${p.y}" r="4" class="line-dot"><title>${esc(p.date)} · ${p.count} 词</title></circle>
    <text x="${p.x}" y="${Math.max(12, p.y - 10)}" text-anchor="middle" class="line-count">${p.count || ''}</text>
    <text x="${p.x}" y="${height - 7}" text-anchor="middle" class="line-label">${p.label}</text>
  `).join('');
  return `
    <svg class="upcoming-line" viewBox="0 0 ${width} ${height}" role="img"
         aria-label="未来 7 天到期量折线图">
      ${grid}
      <polygon points="${area}" class="line-area" />
      <polyline points="${line}" class="line-path" />
      ${dots}
    </svg>`;
}

/** 一年打卡热力图：5 档颜色，周一排在最上面。 */
function heatmapHtml(cells) {
  const first = new Date(`${cells[0].date}T12:00:00`);
  const leading = (first.getDay() + 6) % 7;
  const all = [...Array.from({ length: leading }, () => null), ...cells];
  while (all.length % 7) all.push(null);
  const body = all.map((cell) => (cell
    ? `<span class="heat lv-${cell.level}" title="${esc(cell.date)} · ${cell.answered} 题"></span>`
    : '<span class="heat is-blank"></span>')).join('');
  return `
    <div class="heatmap">
      <div class="heatmap-days"><span>一</span><span>三</span><span>五</span><span>日</span></div>
      <div class="heatmap-grid">${body}</div>
      <div class="heatmap-legend">
        <span>少</span>
        <i class="heat lv-0"></i><i class="heat lv-1"></i><i class="heat lv-2"></i><i class="heat lv-3"></i><i class="heat lv-4"></i>
        <span>多</span>
      </div>
    </div>`;
}

async function renderReport() {
  app.classList.add('on-report');
  const goal = settings.dailyGoal();
  const validReportBook = state.books.some((b) => b.id === state.reportBookId);
  if (!validReportBook) state.reportBookId = null;
  const { summary, mastery, wrong, upcoming, modeStats, heatmap } = repo.report(7, goal, state.reportBookId);
  const accuracy = summary.totalAnswered
    ? Math.round((summary.totalCorrect * 100) / summary.totalAnswered)
    : 0;
  const todayPercent = goal ? Math.min(100, Math.round((summary.todayAnswered * 100) / goal)) : 0;
  const maxDay = Math.max(...summary.days.map((day) => day.answered), 1);
  const lastKey = summary.days.length ? summary.days[summary.days.length - 1].date : '';

  const todayHint = summary.todayAnswered >= goal
    ? '今天的目标完成了'
    : (summary.todayAnswered === 0 ? '今天还没开始，先练几题' : `还差 ${goal - summary.todayAnswered} 题完成今日目标`);

  const chart = summary.days.map((day) => {
    const height = Math.round((day.answered / maxDay) * 100);
    const ms = new Date(`${day.date}T12:00:00`).getDay();
    return `
      <div class="chart-col${day.date === lastKey ? ' today' : ''}" title="${esc(day.date)} · ${day.answered} 题">
        <div class="chart-bar"><i style="height:${height}%"></i></div>
        <div class="chart-label">${WEEKDAY[ms]}</div>
      </div>`;
  }).join('');

  const review = repo.dueReview(0, 'due');
  const due = review.stats.due;
  const reviewTotal = review.stats.total;
  const hasReview = reviewTotal > 0;

  // 未来 7 天复习量：柱子上标数量，今天优先
  const futureLine = upcomingLineChart(upcoming);
  const futureTotal = upcoming.reduce((n, d) => n + d.count, 0);
  const heatmapBody = heatmapHtml(heatmap);
  const modeRows = modeStats.length
    ? modeStats.map((item) => {
      const label = (state.modes[item.mode] || {}).label || item.mode;
      const avg = item.avgMs > 0 ? `${(item.avgMs / 1000).toFixed(1)} 秒` : '—';
      return `<div class="mode-stat-row">
        <span class="mode-stat-name">${esc(label)}</span>
        <span class="mode-stat-bar"><i style="width:${item.accuracy}%"></i></span>
        <span class="mode-stat-acc">${item.accuracy}%</span>
        <span class="mode-stat-time">${avg}</span>
        <span class="mode-stat-total">${item.total} 题</span>
      </div>`;
    }).join('')
    : '<div class="hint">最近 30 天还没有答题记录</div>';
  const reportBookOptions = [
    `<option value="">全部词库</option>`,
    ...state.books.map((b) => `<option value="${b.id}"${state.reportBookId === b.id ? ' selected' : ''}>${esc(b.name)}</option>`),
  ].join('');

  app.innerHTML = `
    <div class="center-col wide report-page">
      ${pageHead('学习报告', `<div class="report-head-actions"><button class="btn small ghost" data-action="export-report">导出图片</button><button class="btn small ghost" data-action="set-goal">调整目标</button></div>`, '#/', true)}

      <div class="report-grid">
        <section class="report-tile span-2">
          <section class="hero">
            <div class="tag">今 日 进 度</div>
            <div class="big">${summary.todayAnswered} / ${goal} 题</div>
            <div class="bar"><i style="width:${todayPercent}%"></i></div>
            <div class="sub">${esc(todayHint)}</div>
          </section>
        </section>

        <section class="report-tile span-2">
          <div class="stat-grid">
            <div class="card stat">
              <div class="num">${summary.streak} <em>天</em></div>
              <div class="k">连续打卡</div>
            </div>
            <div class="card stat">
              <div class="num">${summary.totalAnswered} <em>题</em></div>
              <div class="k">累计答题</div>
            </div>
            <div class="card stat">
              <div class="num">${accuracy}<em>%</em></div>
              <div class="k">累计正确率</div>
            </div>
            <div class="card stat">
              <div class="num">${reviewTotal} <em>词</em></div>
              <div class="k">练过待复习${due ? ` · 今日到期 ${due}` : ''}</div>
            </div>
          </div>
        </section>

        <section class="report-tile">
          <div class="section-label">近 7 天</div>
          <div class="card report-card">
            <div class="chart">${chart}</div>
            <div class="divider"></div>
            <div class="report-facts">
              <div><b>${summary.totalCorrect}</b><span>答对题数</span></div>
              <div><b>${summary.totalAnswered - summary.totalCorrect}</b><span>答错题数</span></div>
              <div><b>${mastery.total}</b><span>涉及词数</span></div>
            </div>
          </div>
        </section>

        <section class="report-tile">
          <div class="section-label">未来 7 天到期量</div>
          <div class="card report-card">
            ${futureLine}
            <div class="divider"></div>
            <div class="report-facts">
              <div><b>${upcoming[0] ? upcoming[0].count : 0}</b><span>今天该复习（含逾期）</span></div>
              <div><b>${futureTotal}</b><span>7 天内合计</span></div>
              <div><b>${reviewTotal}</b><span>练过的总数</span></div>
            </div>
          </div>
        </section>

        <section class="report-tile">
          <div class="section-label">最近 30 天分题型</div>
          <div class="card report-card">
            <div class="mode-stats">${modeRows}</div>
            <div class="hint" style="margin-top:10px">正确率与平均用时来自最近 30 天的答题流水。</div>
          </div>
        </section>

        <section class="report-tile span-2">
          <div class="section-label">一年打卡</div>
          <div class="card report-card">
            ${heatmapBody}
            <div class="hint" style="margin-top:8px">每格一天，颜色越深答题越多；0 / 1–9 / 10–19 / 20–29 / 30+ 题。</div>
          </div>
        </section>

        <section class="report-tile">
          <div class="report-title-row">
            <div class="section-label">掌握度</div>
            <select id="reportBook" class="field compact" aria-label="筛选词表">${reportBookOptions}</select>
          </div>
          <div class="card report-card">
            <div class="report-figure">
              <div class="figure-num">${mastery.masteredPercent}<em>%</em></div>
              <div class="figure-k">已掌握 ${mastery.mastered} / ${mastery.total} 词</div>
            </div>
            <div class="bar on-light"><i style="width:${mastery.masteredPercent}%"></i></div>
            <div class="tier-list">
              ${mastery.tiers.map((tier) => `
                <div class="tier-row">
                  <span class="tier-name">${tier.label}</span>
                  <span class="tier-bar"><i class="tier-${tier.key}" style="width:${tier.percent}%"></i></span>
                  <span class="tier-num">${tier.count}</span>
                </div>`).join('')}
            </div>
            <div class="hint" style="margin-top:10px">新词 0 级 · 学习中 1–2 级 · 较熟 3–4 级 · 已掌握 5 级以后</div>
          </div>
        </section>

        <section class="report-tile">
          <div class="section-label">最该复习的词</div>
          <div class="card report-card">
            ${wrong.length ? `<div class="wrong-grid">${wrong.map((item) => `
              <div class="wrong-row">
                <b>${esc(item.word.word)}</b>
                <span>${esc(item.word.pos ? `${item.word.pos} ${item.word.meaning}` : item.word.meaning)}</span>
                <em>错 ${item.wrong} 次</em>
              </div>`).join('')}</div>` : '<div class="hint">还没有错题</div>'}
          </div>
        </section>

        <section class="report-tile span-2">
          <div class="report-actions">
            <button class="btn" data-action="review" ${hasReview ? '' : 'disabled'}>
              ${hasReview
    ? (due ? `复习 ${due} 个到期词` : `复习练过的 ${reviewTotal} 个词`)
    : '练过之后就能复习'}
            </button>
            <div class="setting-row" style="padding:0">
              <div class="setting-text">
                <div class="title">练习时朗读单词</div>
                <small>自动读出当前单词的发音</small>
              </div>
              <label class="switch" title="练习时自动朗读">
                <input id="ttsInput" type="checkbox" ${settings.ttsEnabled() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <button class="btn ghost small" data-action="test-tts">试听发音</button>
          </div>
        </section>
      </div>
    </div>`;

  const reportBook = document.getElementById('reportBook');
  if (reportBook) {
    reportBook.addEventListener('change', () => {
      state.reportBookId = reportBook.value ? Number(reportBook.value) : null;
      renderReport();
    });
  }
}

/* ---------- 成就徽章 ---------- */

function formatDateStamp(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function renderAchievements() {
  let data;
  try {
    data = repo.achievements();
  } catch (err) {
    toast(err.message);
    data = { items: [], snapshot: {}, newlyUnlocked: [] };
  }
  const items = data.items || [];
  const unlocked = items.filter((item) => item.unlockedAt > 0).length;
  app.innerHTML = `
    <div class="center-col wide achievement-page">
      ${pageHead('成就徽章', '', '#/settings', true)}
      <section class="achievement-hero">
        <div class="achievement-hero-label">已获得</div>
        <div class="achievement-hero-count">${unlocked} / ${items.length}</div>
        <div class="achievement-hero-sub">答完题自动判定，解锁后不会重复计入</div>
      </section>
      <div class="achievement-list">
        ${items.map((item) => {
    const isUnlocked = item.unlockedAt > 0;
    return `
          <div class="achievement-card${isUnlocked ? ' is-unlocked' : ''}">
            <div class="achievement-head">
              <div>
                <div class="achievement-title">${isUnlocked ? '★ ' : ''}${esc(item.title)}</div>
                <div class="achievement-detail">${esc(item.detail)}</div>
              </div>
              <span class="chip${isUnlocked ? ' ok' : ''}">${isUnlocked ? `解锁于 ${formatDateStamp(item.unlockedAt)}` : `${item.value} / ${item.target}`}</span>
            </div>
            <div class="bar on-light achievement-bar"><i style="width:${Math.round((item.progress || 0) * 100)}%"></i></div>
          </div>`;
  }).join('')}
      </div>
      <div class="hint" style="margin-top:14px">成就按全部词库累计：练过词数、连续打卡、掌握词数、3 秒内答对数。</div>
    </div>`;
}

/* ---------- 词汇量自测 ---------- */

function initVocabTest(bookId) {
  const sample = repo.vocabTestSample(bookId, 30);
  state.vocabTest = {
    bookId,
    words: sample.words,
    totalPool: sample.totalPool,
    index: 0,
    known: 0,
  };
}

function renderVocabTest() {
  const book = currentBook();
  if (!book) { location.hash = '#/'; return; }
  if (!state.vocabTest || state.vocabTest.bookId !== book.id) initVocabTest(book.id);
  const test = state.vocabTest;
  if (!test.words.length) {
    app.innerHTML = `
      <div class="center-col">
        ${pageHead('词汇量自测', '', '#/settings', true)}
        <div class="empty">当前词库暂无足够词条</div>
      </div>`;
    return;
  }
  const total = test.words.length;
  if (test.index >= total) {
    const estimated = Math.trunc(test.totalPool * (test.known / total));
    app.innerHTML = `
      <div class="center-col vocab-test-page">
        ${pageHead('词汇量自测', '', '#/settings', true)}
        <div class="card vocab-result">
          <div class="vocab-result-label">估算词汇量</div>
          <div class="vocab-result-number">${estimated} <span>词</span></div>
          <div class="vocab-result-sub">样本 ${total} 词中认识 ${test.known} 词（当前词库总计 ${test.totalPool} 词）</div>
        </div>
        <div class="footer-actions" style="margin-top:20px">
          <button class="btn" data-action="vocab-restart">再测一次</button>
          <button class="btn ghost" data-action="back" data-back="#/settings">返回设置</button>
        </div>
      </div>`;
    return;
  }
  const word = test.words[test.index];
  const pair = phoneticsOf(word);
  const ipa = settings.accent() === 'UK' ? (pair.uk || pair.us) : (pair.us || pair.uk);
  const percent = Math.round(((test.index + 1) / total) * 100);
  app.innerHTML = `
    <div class="center-col vocab-test-page">
      ${pageHead('词汇量自测', `${speechSupported() ? `<button class="icon-btn" data-action="vocab-speak" title="朗读">🔊</button>` : ''}`, '#/settings', true)}
      <div class="vocab-progress-text">第 ${test.index + 1} / ${total} 词 · 逐词判断是否认识</div>
      <div class="bar on-light"><i style="width:${percent}%"></i></div>
      <div class="card vocab-word-card">
        <div class="vocab-word">${esc(word.word)}</div>
        ${word.pos ? `<div class="vocab-pos">${esc(word.pos)}</div>` : ''}
        ${ipa ? `<div class="vocab-ipa">/${esc(ipa)}/</div>` : ''}
        <div class="hint" style="margin-top:14px">只凭印象判断，不必回忆完整释义</div>
      </div>
      <div class="vocab-actions">
        <button class="btn ghost" data-action="vocab-unknown">不认识</button>
        <button class="btn" data-action="vocab-known">认识</button>
      </div>
    </div>`;
}

/* ---------- 快速筛选组卷 ---------- */

const CUSTOM_QUIZ_SOURCES = [
  ['unlearned', '仅未学新词'],
  ['starred', '仅星标'],
  ['mistakes_all', '全部错题'],
  ['mistakes_7d', '近 7 天错题'],
  ['difficult', '难词低熟练'],
  ['with_note', '带助记笔记'],
  ['all', '整本词库'],
];

async function renderCustomQuiz() {
  const book = currentBook();
  if (!book) { location.hash = '#/'; return; }
  const cq = state.customQuiz;
  if (!availableModeKeys().includes(cq.mode)) cq.mode = availableModeKeys()[0] || 'en_zh';
  const limit = [10, 20, 30, 50, 100].includes(cq.limit) ? cq.limit : 20;
  let result = { ids: [], matched: 0 };
  try {
    result = repo.customQuiz({
      bookId: book.id,
      source: cq.source,
      excludeKnown: cq.excludeKnown,
      posFilter: cq.posFilter,
      shuffleOrder: cq.shuffleOrder,
    }, limit);
  } catch (err) {
    toast(err.message);
  }
  app.innerHTML = `
    <div class="center-col wide custom-quiz-page">
      ${pageHead('快速筛选组卷', '', '#/', true)}
      <div class="hint" style="margin-bottom:12px">词库：${esc(book.name)} · 多条件组合精准开练</div>
      <div class="card settings">
        <div class="line">
          <div><div class="title">词源范围</div><small>先选定从哪些词里抽</small></div>
          <select id="customSource" class="field compact custom-select">
            ${CUSTOM_QUIZ_SOURCES.map(([key, label]) => `<option value="${key}"${cq.source === key ? ' selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        <div class="divider"></div>
        <div class="line">
          <div><div class="title">词性限定</div><small>动词筛选会包含 vt./vi.</small></div>
          <select id="customPos" class="field compact custom-select">
            ${[['', '全部'], ['n', '名词'], ['v', '动词'], ['adj', '形容词'], ['adv', '副词'], ['prep', '介词']].map(([key, label]) => `<option value="${key}"${cq.posFilter === key ? ' selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        <div class="divider"></div>
        <div class="line">
          <div><div class="title">组卷题型</div><small>只出当前可用的题型</small></div>
          <select id="customMode" class="field compact custom-select">
            ${availableModeKeys().map((key) => `<option value="${key}"${cq.mode === key ? ' selected' : ''}>${esc((state.modes[key] || {}).label || key)}</option>`).join('')}
          </select>
        </div>
        <div class="divider"></div>
        <div class="line">
          <div><div class="title">抽取题量</div><small>命中 ${result.matched} 词</small></div>
          <select id="customLimit" class="field compact custom-select">
            ${[10, 20, 30, 50, 100].map((n) => `<option value="${n}"${limit === n ? ' selected' : ''}>${n} 词</option>`).join('')}
          </select>
        </div>
        <div class="divider"></div>
        <div class="setting-row">
          <div class="setting-text">
            <div class="title">排除已掌握单词</div>
            <small>专注未掌握或待巩固词汇</small>
          </div>
          <label class="switch">
            <input id="customExcludeKnown" type="checkbox" ${cq.excludeKnown ? 'checked' : ''}>
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        <div class="setting-row" style="padding-bottom:0">
          <div class="setting-text">
            <div class="title">随机乱序出题</div>
            <small>关闭则按词库自然顺序抽取</small>
          </div>
          <label class="switch">
            <input id="customShuffle" type="checkbox" ${cq.shuffleOrder ? 'checked' : ''}>
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
      </div>
      <div class="custom-quiz-summary">
        <span class="chip">命中 ${result.matched} 词</span>
        <span class="chip${result.ids.length ? ' ok' : ''}">本次开练 ${result.ids.length} 词</span>
      </div>
      <button class="btn block" style="margin-top:14px" data-action="custom-start" ${result.ids.length ? '' : 'disabled'}>
        ${result.ids.length ? `立即开练 (${result.ids.length} 词)` : '暂无匹配单词'}
      </button>
    </div>`;
}

/* ---------- 设置 ---------- */

async function renderSettings() {
  const version = (state.about && state.about.version) || repo.VERSION;
  const pref = themePref();
  const backupStatus = await backupStatusText();
  const quota = settings.dailyQuotas();
  const examSet = settings.examDate() > 0;
  const examDays = settings.examDaysLeft();
  const accentNow = settings.accent();
  app.innerHTML = `
    <div class="center-col wide settings-page">
      ${pageHead('设置', themeToggleHtml(pref), '#/', true)}

      <section class="settings-important">
        <div class="section-label">重要提示</div>
        <div class="card settings">
          <div class="setting-row" style="padding:0">
            <div class="setting-text">
              <div class="title">重新部署默认词库</div>
              <small>如在默认词表内发现错词，请重新部署默认词库。用最新内置词表重建「高中 3500 词」和「大学英语四级」：补缺失词、修正坏条目。星标、错题、复习记录尽量保留；导入的自建词库不受影响。</small>
            </div>
            <button class="btn small danger-text" data-action="redeploy-builtins">重新部署</button>
          </div>
        </div>
      </section>

      <div class="settings-grid">
        <section class="settings-tile">
          <div class="section-label">学习</div>
          <div class="card settings">
            <div class="setting-row" style="padding-top:0">
              <div class="setting-text">
                <div class="title">词库列表</div>
                <small>查看内置 / 自建词库，导入或删除词库</small>
              </div>
              <button class="btn small ghost" data-action="books">查看</button>
            </div>
            <div class="divider"></div>
            <div class="line">
              <div><div class="title">每日目标</div><small>5 – 200 题，学习报告按它算进度</small></div>
              <div class="unit-field">
                <input id="goalInput" class="input narrow" type="number" min="5" max="200" value="${settings.dailyGoal()}">
                <span class="unit">题</span>
              </div>
            </div>
            <div class="divider"></div>
            <div class="line">
              <div><div class="title">快速浏览词量</div><small>${settings.QUICK_COUNT_MIN} – ${settings.QUICK_COUNT_MAX} 词，每轮抽多少</small></div>
              <div class="unit-field">
                <input id="quickCountInput" class="input narrow" type="number" min="${settings.QUICK_COUNT_MIN}" max="${settings.QUICK_COUNT_MAX}" value="${settings.quickCount()}">
                <span class="unit">词</span>
              </div>
            </div>
            <div class="divider"></div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">每日学习包题量</div>
                <small>到期复习 ${quota.review} / 错题 ${quota.mistake} / 新词 ${quota.new} 题，今日学习包按它组合</small>
              </div>
              <button class="btn small ghost" data-action="open-quotas">调整</button>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">考试倒计时</div>
                <small>${examSet
    ? `${esc(settings.examName() || '考试倒计时')} · ${examDays > 0 ? `还剩 ${examDays} 天` : '考试日期已过'}`
    : '设置考试名称与日期，首页给出每日建议词量'}</small>
              </div>
              <button class="btn small ghost" data-action="open-exam">${examSet ? '修改' : '设置'}</button>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">答完题后自评</div>
                <small>答完可标 认识 / 模糊 / 忘了，用于调整下次复习时间</small>
              </div>
              <label class="switch" title="答完题后自评">
                <input id="selfRatingInput" type="checkbox" ${settings.selfRatingEnabled() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">口音偏好</div>
                <small>影响音标显示与朗读发音</small>
              </div>
              <button class="btn small ghost" data-action="toggle-accent" id="accentBtn">${accentNow === 'UK' ? '英式 UK' : '美式 US'}</button>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">朗读语速</div>
                <small>系统语音的朗读速度</small>
              </div>
              <select id="speechRateInput" class="field compact rate-select" aria-label="朗读语速">
                ${settings.SPEECH_RATES.map((rate) => `<option value="${rate}"${Math.abs(settings.speechRate() - rate) < 0.01 ? ' selected' : ''}>${rate}×</option>`).join('')}
              </select>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">每日复习提醒</div>
                <small>网页版仅在页面打开时提醒；固定时间检查到期复习</small>
              </div>
              <div class="setting-actions">
                <select id="reminderHourInput" class="field compact rate-select" aria-label="提醒时间">
                  ${settings.REMINDER_HOURS.map((hour) => `<option value="${hour}"${settings.reminderHour() === hour ? ' selected' : ''}>${String(hour).padStart(2, '0')}:00</option>`).join('')}
                </select>
                <label class="switch" title="每日复习提醒">
                  <input id="reminderInput" type="checkbox" ${settings.reminderEnabled() ? 'checked' : ''}>
                  <span class="switch-track"><span class="switch-thumb"></span></span>
                </label>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">词汇量自测</div>
                <small>抽取 30 个词自评，估算当前词库的词汇量</small>
              </div>
              <button class="btn small ghost" data-action="vocab-test">开始自测</button>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">成就徽章</div>
                <small>连续打卡、掌握词数、快速答对可解锁</small>
              </div>
              <button class="btn small ghost" data-action="achievements">查看</button>
            </div>
            <div class="divider"></div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">自动朗读</div>
                <small>练习时自动读出单词发音</small>
              </div>
              <div class="setting-actions">
                <button class="btn ghost small" data-action="test-tts">试听</button>
                <label class="switch" title="练习时自动朗读">
                  <input id="ttsInput" type="checkbox" ${settings.ttsEnabled() ? 'checked' : ''}>
                  <span class="switch-track"><span class="switch-thumb"></span></span>
                </label>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">答对后显示其他选项释义</div>
                <small>汉译英答对后，标出三个干扰项的中文意思</small>
              </div>
              <label class="switch" title="答对后显示干扰项释义">
                <input id="revealMeaningsInput" type="checkbox" ${settings.revealOptionMeanings() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <div class="divider"></div>
            <div class="setting-row" style="padding-bottom:0">
              <div class="setting-text">
                <div class="title">练习记录</div>
                <small>清空后所有单词重新算「没练过」</small>
              </div>
              <button class="btn ghost small danger-text" data-action="clear-log">清空</button>
            </div>
          </div>
        </section>

        <section class="settings-tile">
          <div class="section-label">数据与备份</div>
          <div class="card settings">
            <div class="setting-row" style="padding-top:0">
              <div class="setting-text">
                <div class="title">自动备份</div>
                <small>定时把数据存成本地快照，误删时可恢复</small>
              </div>
              <label class="switch" title="启用自动备份">
                <input id="autobackupInput" type="checkbox" ${settings.autoBackupEnabled() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>

            <div class="setting-row">
              <div class="setting-text">
                <div class="title">备份间隔</div>
                <small>0 表示只在关闭页面时写一份</small>
              </div>
              <div class="unit-field">
                <input id="backupIntervalInput" class="input narrow" type="number" min="0" max="168" value="${settings.backupIntervalHours()}">
                <span class="unit">小时</span>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-text">
                <div class="title">保留份数</div>
                <small>超出的旧快照会自动删除</small>
              </div>
              <div class="unit-field">
                <input id="backupKeepInput" class="input narrow" type="number" min="1" max="50" value="${settings.backupKeepCount()}">
                <span class="unit">份</span>
              </div>
            </div>

            <div class="divider"></div>

            <div class="btn-row backup-actions">
              <button class="btn ghost small" data-action="export-backup">导出备份</button>
              <button class="btn ghost small" data-action="import-backup">恢复备份</button>
              <button class="btn ghost small" data-action="save-autobackup-now">立即存一份快照</button>
              <button class="btn ghost small" data-action="restore-autobackup">恢复最近快照</button>
              <button class="btn small danger-text" data-action="clear-backup-cache">清除缓存</button>
            </div>

            <div class="hint" style="margin-top:12px" id="backupStatus">${esc(backupStatus)}</div>
            <input id="backupFile" type="file" accept="application/json,.json" hidden>
          </div>
        </section>
        <section class="settings-tile">
          <div class="section-label">实验性功能</div>
          <div class="card settings">
            <div class="setting-row" style="padding-top:0">
              <div class="setting-text">
                <div class="title ai-setting-title">${AI_ICON}AI 智能整理</div>
                <small>导入页可把粘贴的原始词表在线整理成三列；AI 无法生成例句</small>
              </div>
              <label class="switch" title="开启 AI 智能整理">
                <input id="smartParseInput" type="checkbox" ${settings.smartParseEnabled() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">AI 生成双语例句</div>
                <small>词条详情里可为没有例句的单词在线生成英文与中文例句并缓存到本机；关闭后不联网</small>
              </div>
              <label class="switch" title="开启 AI 例句生成">
                <input id="exampleAiInput" type="checkbox" ${settings.exampleAiEnabled() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <div class="setting-row" style="padding-bottom:0">
              <div class="setting-text">
                <div class="title">干扰项变化</div>
                <small>每次从最像的 9 个词里重新抽，选项不再固定</small>
              </div>
              <label class="switch" title="让干扰项每次不同">
                <input id="varyDistractorsInput" type="checkbox" ${settings.varyDistractors() ? 'checked' : ''}>
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
          </div>
        </section>

        <section class="settings-tile">
          <div class="section-label">其他</div>
          <div class="card settings">
            <div class="setting-row" style="padding-top:0">
              <div class="setting-text">
                <div class="title">Android 版 App</div>
                <small>下载 APK 安装包（${androidApkUrl().version}）</small>
              </div>
              <a class="btn small ghost" href="${androidApkUrl().url}" target="_blank" rel="noopener">下载</a>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">iOS 安装教程</div>
                <small>把网页加到主屏幕的步骤</small>
              </div>
              <a class="btn small ghost" href="https://github.com/SpeakerC/worddrill-web/releases/tag/ios-1.6" target="_blank" rel="noopener">查看教程</a>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">隐私政策</div>
                <small>数据存在哪、何时联网</small>
              </div>
              <button class="btn small ghost" data-action="privacy">查看</button>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">开放源代码许可</div>
                <small>GPLv3，词库来自开源项目</small>
              </div>
              <a class="btn small ghost" href="https://github.com/SpeakerC/worddrill-web/blob/main/LICENSE" target="_blank" rel="noopener">查看</a>
            </div>
            <div class="setting-row">
              <div class="setting-text">
                <div class="title">配色方案</div>
                <small>${esc((PALETTES[palettePref()] || PALETTES.indigo).label)} · ${esc((PALETTES[palettePref()] || PALETTES.indigo).subtitle)}</small>
              </div>
              <select id="paletteSelect" class="field compact palette-select" aria-label="配色方案">
                ${Object.entries(PALETTES).map(([key, item]) => `<option value="${key}"${palettePref() === key ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
              </select>
            </div>
            <div class="setting-row" style="padding-bottom:0">
              <div class="setting-text">
                <div class="title">关于</div>
                <small>版本 ${esc(version)}</small>
              </div>
              <button class="btn small ghost" data-action="about">查看</button>
            </div>
          </div>
        </section>

      </div>
    </div>`;

  const backupFile = document.getElementById('backupFile');
  if (backupFile) {
    backupFile.addEventListener('change', async () => {
      const file = backupFile.files && backupFile.files[0];
      if (!file) return;
      await restoreBackup(file);
      backupFile.value = '';
    });
  }
  const ttsInput = document.getElementById('ttsInput');
  if (ttsInput) {
    ttsInput.addEventListener('change', () => {
      const label = document.getElementById('ttsState');
      if (label) label.textContent = ttsInput.checked ? '已开启' : '已关闭';
    });
  }
  await syncAutoBackupUI();
}

/** 自动备份区：关闭开关时灰掉间隔与份数，并显示快照概况。 */
async function syncAutoBackupUI() {
  const enabled = settings.autoBackupEnabled();
  for (const id of ['backupIntervalInput', 'backupKeepInput']) {
    const el = document.getElementById(id);
    if (el) {
      el.disabled = !enabled;
      el.style.opacity = enabled ? '1' : '0.45';
    }
  }
  const status = document.getElementById('backupStatus');
  if (status) status.textContent = await backupStatusText();
}

async function backupStatusText() {
  const info = repo.info();
  const snaps = await repo.listAutoBackups();
  const storage = info.persistent
    ? `已用 ${formatSize(info.usageBytes)} · 保存在本机，不上传`
    : '浏览器不允许本地存储，本次修改在关闭后会丢失';
  if (!snaps.length) return `${storage}　·　还没有快照`;
  const last = new Date(snaps[0].at);
  const mm = String(last.getMonth() + 1).padStart(2, '0');
  const dd = String(last.getDate()).padStart(2, '0');
  const hh = String(last.getHours()).padStart(2, '0');
  const mi = String(last.getMinutes()).padStart(2, '0');
  return `${storage}　·　${snaps.length} 份，最近 ${mm}-${dd} ${hh}:${mi}`;
}

/* ---------- 隐私政策 ---------- */

async function renderPrivacy() {
  let text = '';
  try {
    const res = await fetch('./assets/privacy.txt', { cache: 'no-cache' });
    if (res.ok) text = await res.text();
  } catch {
    text = '';
  }
  app.innerHTML = `
    <div class="center-col">
      ${pageHead('隐私政策', '', '#/settings')}
      <div class="card">
        <div class="prose">${text ? esc(text) : '隐私政策加载失败，请联网刷新后再试。'}</div>
      </div>
    </div>`;
}

/* ---------- 复习（所有练过的词，不只是错题） ---------- */

/**
 * 复习入口。默认复习「今天该复习的」，也可以切到「全部练过的词」。
 * 只要练过一次（答对答错都算）就会排进来：答对越久越靠后，答错回到最前面。
 */
async function startReview(forcedScope = '') {
  let data;
  try {
    data = repo.dueReview(200, forcedScope || 'due');
  } catch (err) {
    toast(err.message);
    return;
  }
  if (!data.stats.total) {
    toast('还没有练过的单词，先做一轮练习吧');
    if (location.hash.includes('report')) renderReport();
    return;
  }

  let scope = data.scope;
  // 只有「今天该复习的」不为空时才让用户选范围；否则直接复习全部练过的词
  if (!forcedScope && data.count > 0 && data.stats.total > data.count) {
    const picked = await chooseReviewScope(data.stats);
    if (!picked) return;
    scope = picked;
    if (scope !== data.scope) {
      try { data = repo.dueReview(200, scope); } catch (err) { toast(err.message); return; }
    }
  } else if (!forcedScope && data.count === 0 && data.stats.total > 0) {
    scope = 'all';
    try { data = repo.dueReview(200, scope); } catch (err) { toast(err.message); return; }
  }

  if (!data.words.length) {
    toast('今天该复习的已经复习完了，明天再来');
    if (location.hash.includes('report')) renderReport();
    return;
  }

  const choice = await chooseMode(`复习 ${data.words.length} 个单词`);
  if (!choice) return;
  state.mode = choice;
  prefs.set('worddrill.mode', choice);
  await startPractice(
    { count: data.words.length, start: 1, end: Number.MAX_SAFE_INTEGER },
    data.words.map((word) => word.id),
    'review',
    scope === 'all' ? '复习' : '今日复习',
  );
}

/** 选复习范围：今天该复习的 / 全部练过的词。 */
function chooseReviewScope(stats) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">复习哪些单词</h3>
        <div class="mode-list">
          <button class="mode" data-scope="due">
            <span>
              <b>今天该复习的 ${stats.due} 个</b>
              <small>到期该过一遍的词${stats.overdue ? `，含 ${stats.overdue} 个之前答错的` : ''}${stats.fresh ? `；${stats.fresh} 个刚练过还没排上` : ''}</small>
            </span>
          </button>
          <button class="mode" data-scope="all">
            <span>
              <b>全部练过的 ${stats.total} 个</b>
              <small>把练过的词从头再过一遍，最久没练的排在前面</small>
            </span>
          </button>
        </div>
      </div>`);
    overlay.querySelectorAll('[data-scope]').forEach((button) => {
      button.addEventListener('click', () => {
        const value = button.dataset.scope;
        overlay.remove();
        resolve(value);
      });
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) { overlay.remove(); resolve(''); }
    });
  });
}

/* ---------- 通用对话框：选题 */

function confirmDialog(title, message, okLabel) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">${esc(title)}</h3>
        <p style="color:var(--muted);font-size:13.5px">${esc(message)}</p>
        <div class="footer-actions" style="margin-top:18px">
          <button class="btn ghost" data-close>取消</button>
          <button class="btn" data-ok>${esc(okLabel || '确定')}</button>
        </div>
      </div>`);
    overlay.querySelector('[data-ok]').addEventListener('click', () => { overlay.remove(); resolve(true); });
    overlay.querySelector('[data-close]').addEventListener('click', () => { overlay.remove(); resolve(false); });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) { overlay.remove(); resolve(false); }
    });
  });
}

/** 导出错题：先选版本，练习版再选留英文还是留中文。 */
function chooseExportFormat(count) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">导出错题</h3>
        <p class="hint" style="margin:0 0 12px">共 ${count} 个词</p>
        <div class="mode-list">
          <button class="mode" data-format="review">
            <span><b>复习版</b><small>英汉对照，带词性与答错次数</small></span>
          </button>
          <button class="mode" data-format="practice-en">
            <span><b>练习版 · 只留英文</b><small>看英文回忆中文，适合自测</small></span>
          </button>
          <button class="mode" data-format="practice-zh">
            <span><b>练习版 · 只留中文</b><small>看中文拼写英文，适合默写</small></span>
          </button>
        </div>
        <div class="footer-actions" style="margin-top:16px">
          <button class="btn ghost" data-close>取消</button>
        </div>
      </div>`);
    overlay.querySelectorAll('[data-format]').forEach((button) => {
      button.addEventListener('click', () => {
        const value = button.dataset.format;
        overlay.remove();
        resolve(value === 'review' ? { kind: 'review', keep: 'en' } : { kind: 'practice', keep: value === 'practice-zh' ? 'zh' : 'en' });
      });
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) resolve(null);
    });
    overlay.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => resolve(null)));
  });
}

function chooseCount(total) {
  return new Promise((resolve) => {
    const options = [10, 20, total].filter((n, i, arr) => n <= total && arr.indexOf(n) === i);
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">本轮题量</h3>
        <div class="mode-list">
          ${options.map((n) => `<button class="mode" data-count="${n}">
            <span><b>${n >= total ? `全部（${total} 题）` : `${n} 题`}</b></span></button>`).join('')}
        </div>
      </div>`);
    overlay.querySelectorAll('[data-count]').forEach((button) => {
      button.addEventListener('click', () => {
        const value = Number(button.dataset.count);
        overlay.remove();
        resolve(value);
      });
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) { overlay.remove(); resolve(0); }
    });
  });
}

function chooseMode(title) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">${esc(title)}</h3>
        <div class="mode-list">
          ${availableModeKeys().map((key) => {
    const info = state.modes[key] || {};
    return `<button class="mode" data-mode="${key}">
              <span><b>${esc(info.label || key)}</b><small>${esc(info.desc || '')}</small></span>
            </button>`;
  }).join('')}
        </div>
      </div>`);
    overlay.querySelectorAll('[data-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        const value = button.dataset.mode;
        overlay.remove();
        resolve(value);
      });
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) { overlay.remove(); resolve(''); }
    });
  });
}

/** 每日学习包三类配额（到期复习 / 错题 / 新词）。 */
function askQuotas() {
  return new Promise((resolve) => {
    const quota = settings.dailyQuotas();
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">每日学习包题量</h3>
        <p class="hint" style="margin:0 0 12px">自定义到期复习、错题巩固与新词的单日配额，0 表示该类别不出。</p>
        <label class="hint" for="quotaReviewInput">到期复习配额（0 – ${settings.QUOTA_MAX}）</label>
        <input id="quotaReviewInput" class="input" type="number" min="0" max="${settings.QUOTA_MAX}" value="${quota.review}">
        <label class="hint" for="quotaMistakeInput" style="display:block;margin-top:12px">错题配额（0 – ${settings.QUOTA_MAX}）</label>
        <input id="quotaMistakeInput" class="input" type="number" min="0" max="${settings.QUOTA_MAX}" value="${quota.mistake}">
        <label class="hint" for="quotaNewInput" style="display:block;margin-top:12px">新词配额（0 – ${settings.QUOTA_MAX}）</label>
        <input id="quotaNewInput" class="input" type="number" min="0" max="${settings.QUOTA_MAX}" value="${quota.new}">
        <div class="footer-actions" style="margin-top:18px">
          <button type="button" class="btn ghost" data-close>取消</button>
          <button type="button" class="btn" data-quota-save>保存配额</button>
        </div>
      </div>`);
    overlay.querySelector('[data-quota-save]').addEventListener('click', async () => {
      const read = (id) => Number(overlay.querySelector(id).value);
      const values = { review: read('#quotaReviewInput'), mistake: read('#quotaMistakeInput'), new: read('#quotaNewInput') };
      if (Object.values(values).some((value) => !Number.isFinite(value) || value < settings.QUOTA_MIN || value > settings.QUOTA_MAX)) {
        toast(`配额请填 ${settings.QUOTA_MIN} – ${settings.QUOTA_MAX}`);
        return;
      }
      const saved = settings.setDailyQuotas(values);
      overlay.remove();
      toast(`学习包配额已保存：复习 ${saved.review} / 错题 ${saved.mistake} / 新词 ${saved.new}`);
      if (currentRouteName() === 'settings') await renderSettings();
      resolve(saved);
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('[data-close]')) resolve(null);
    });
  });
}

/** 考试倒计时：名称 + 距离考试天数（0 清除）。 */
function askExam() {
  return new Promise((resolve) => {
    const days = settings.examDate() > Date.now()
      ? Math.ceil((settings.examDate() - Date.now()) / 86400000)
      : 30;
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">考试倒计时</h3>
        <p class="hint" style="margin:0 0 12px">设置考试节点，首页会自动计算剩余天数与每日建议词量。</p>
        <label class="hint" for="examNameInput">考试名称（如 高考 / 四级）</label>
        <input id="examNameInput" class="input" maxlength="40" placeholder="考试名称" value="${esc(settings.examName())}">
        <label class="hint" for="examDaysInput" style="display:block;margin-top:12px">距离考试天数（填 0 表示清除）</label>
        <input id="examDaysInput" class="input" type="number" min="0" max="9999" value="${days}">
        <div class="footer-actions" style="margin-top:18px">
          <button type="button" class="btn ghost" data-close>取消</button>
          <button type="button" class="btn" data-exam-save>保存设置</button>
        </div>
      </div>`);
    overlay.querySelector('[data-exam-save]').addEventListener('click', async () => {
      const name = overlay.querySelector('#examNameInput').value.trim();
      const dayCount = Number(overlay.querySelector('#examDaysInput').value);
      if (!Number.isFinite(dayCount) || dayCount < 0 || dayCount > 9999 || !Number.isInteger(dayCount)) {
        toast('天数请填 0 – 9999 的整数');
        return;
      }
      if (dayCount <= 0) {
        settings.setExam('', 0);
      } else {
        const target = new Date();
        target.setHours(0, 0, 0, 0);
        target.setDate(target.getDate() + dayCount);
        settings.setExam(name, target.getTime());
      }
      overlay.remove();
      toast(dayCount > 0 ? `考试倒计时已设置：还剩 ${dayCount} 天` : '已清除考试倒计时');
      if (currentRouteName() === 'settings') await renderSettings();
      resolve(true);
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('[data-close]')) resolve(null);
    });
  });
}

/* ---------- 每日复习提醒（网页只在页面打开时运行） ---------- */

let reminderTimer = 0;

function nextReminderTimestamp(hour, now = Date.now()) {
  const target = new Date(now);
  target.setHours(hour, 0, 0, 0);
  if (target.getTime() <= now) target.setDate(target.getDate() + 1);
  return target.getTime();
}

function showReviewReminder() {
  let due = 0;
  try { due = repo.dueReview(0, 'due').stats.due; } catch { /* 没数据 */ }
  if (!due) return;
  try {
    const notice = new Notification('复习提醒', {
      body: `今天有 ${due} 个单词到期`,
      icon: './icon.png',
      tag: 'worddrill-review',
    });
    notice.onclick = () => {
      window.focus();
      location.hash = '#/';
      notice.close();
    };
  } catch (err) {
    console.warn('复习提醒发送失败：', err);
  }
}

/** 预约下一次提醒；浏览器只在页面打开时才能触发，关闭页面不会后台提醒。 */
function setupReviewReminder() {
  if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = 0; }
  if (!settings.reminderEnabled()) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const delay = Math.max(0, nextReminderTimestamp(settings.reminderHour()) - Date.now());
  reminderTimer = setTimeout(() => {
    showReviewReminder();
    setupReviewReminder();
  }, delay);
}

function askGoal() {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="about-card" style="text-align:left">
        <h3 style="margin-top:0">每日目标</h3>
        <p class="hint">5 – 200 题，学习报告按它算今天完成了多少。</p>
        <input id="goalDialogInput" class="input" type="number" min="${settings.GOAL_MIN}" max="${settings.GOAL_MAX}" value="${settings.dailyGoal()}">
        <div class="footer-actions" style="margin-top:18px">
          <button class="btn ghost" data-close>取消</button>
          <button class="btn" data-ok>保存</button>
        </div>
      </div>`);
    overlay.querySelector('[data-ok]').addEventListener('click', () => {
      const value = Number(overlay.querySelector('#goalDialogInput').value);
      if (!Number.isFinite(value) || value < settings.GOAL_MIN || value > settings.GOAL_MAX) {
        toast(`请输入 ${settings.GOAL_MIN} – ${settings.GOAL_MAX} 之间的数字`);
        return;
      }
      const saved = settings.setDailyGoal(value);
      overlay.remove();
      toast(`每日目标已设为 ${saved} 题`);
      if (location.hash.includes('report')) renderReport();
      resolve(saved);
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) { overlay.remove(); resolve(0); }
    });
  });
}

function showAbout() {
  const info = state.about || {};
  const rows = [];
  if (info.developer) rows.push({ label: '开发者', value: info.developer });
  (info.rows || []).forEach((row) => rows.push(row));
  openModal(`
    <div class="about-card">
      <img class="logo" src="./icon.png" alt="">
      <h3>${esc(info.name || '单词练习')}</h3>
      <div class="ver">版本 ${esc(info.version || '1.0.0')}</div>
      <div class="sum">${richText(info.summary || '')}</div>
      ${rows.length ? `<div class="about-rows">
        ${rows.map((row) => `<div class="about-row">
          ${row.label ? `<span class="k">${esc(row.label)}</span>` : ''}
          <span class="v">${richText(row.value)}</span>
        </div>`).join('')}
      </div>` : ''}
      ${info.note ? `<div class="about-note">${richText(info.note)}</div>` : ''}
      <button class="btn ghost about-close" data-close>知道了</button>
    </div>`);
}

/* ---------- 事件 ---------- */

app.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'home':
      location.hash = '#/';
      break;
    case 'home-to-settings':
      location.hash = '#/settings';
      break;
    case 'back':
      location.hash = target.dataset.back || '#/';
      break;
    case 'open-nav':
      openNavDrawer();
      break;
    case 'about':
      showAbout();
      break;
    case 'report':
      location.hash = '#/report';
      break;
    case 'settings':
      location.hash = '#/settings';
      break;
    case 'privacy':
      location.hash = '#/privacy';
      break;
    case 'review':
      await startReview();
      break;
    case 'set-goal':
      await askGoal();
      break;
    case 'export-report':
      await exportReportPng(target);
      break;
    case 'toggle-theme': {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      setThemePref(next);
      const on = next === 'dark';
      target.classList.toggle('is-dark', on);
      target.setAttribute('aria-checked', String(on));
      target.title = on ? '切换到浅色' : '切换到深色';
      break;
    }
    case 'test-tts': {
      const error = speak('hello, this is a test');
      toast(error || '已调用浏览器语音，能听到声音说明正常');
      break;
    }
    case 'speak': {
      const p = state.practice;
      if (p && p.items[p.index]) speakWord(p.items[p.index].word);
      break;
    }
    case 'dont-know':
      markUnknown();
      break;
    case 'quick-known':
      chooseQuick(true);
      break;
    case 'quick-unknown':
      chooseQuick(false);
      break;
    case 'quick-wrong':
      await quickWrong();
      break;
    case 'quick-next':
      await quickNext();
      break;
    case 'quick-again':
      await startQuickAgain();
      break;
    case 'quick-view-mastered':
      state.studiedFilter = 'mastered';
      state.search = '';
      state.letterFrom = '';
      state.letterTo = '';
      location.hash = '#/studied';
      break;
    case 'mode':
      state.mode = target.dataset.mode;
      prefs.set('worddrill.mode', state.mode);
      await renderHome();
      break;
    case 'start':
      await startPracticeFromHome();
      break;
    case 'start-pack':
      await startDailyPack();
      break;
    case 'custom-quiz':
      location.hash = '#/custom-quiz';
      break;
    case 'custom-start': {
      const book = currentBook();
      if (!book) break;
      const cq = state.customQuiz;
      let data;
      try {
        data = repo.customQuiz({
          bookId: book.id,
          source: cq.source,
          excludeKnown: cq.excludeKnown,
          posFilter: cq.posFilter,
          shuffleOrder: cq.shuffleOrder,
        }, cq.limit);
      } catch (err) { toast(err.message); break; }
      if (!data.ids.length) { toast('没有符合条件的单词'); break; }
      state.mode = cq.mode;
      prefs.set('worddrill.mode', state.mode);
      await startPractice(
        { count: data.ids.length, start: 1, end: Number.MAX_SAFE_INTEGER },
        data.ids,
        'all',
        '自选组卷',
      );
      break;
    }
    case 'open-quotas':
      await askQuotas();
      break;
    case 'open-exam':
      await askExam();
      break;
    case 'toggle-accent': {
      const next = settings.accent() === 'UK' ? 'US' : 'UK';
      settings.setAccent(next);
      const label = next === 'UK' ? '英式 UK' : '美式 US';
      if (target.id === 'accentBtn') target.textContent = label;
      if (currentRouteName() === 'settings') await renderSettings();
      toast(`发音与音标已切换为${label}`);
      break;
    }
    case 'achievements':
      location.hash = '#/achievements';
      break;
    case 'vocab-test':
      state.vocabTest = null;
      location.hash = '#/vocab-test';
      break;
    case 'vocab-known':
    case 'vocab-unknown': {
      const test = state.vocabTest;
      if (!test) break;
      if (action === 'vocab-known') test.known += 1;
      test.index += 1;
      renderVocabTest();
      break;
    }
    case 'vocab-restart': {
      const book = currentBook();
      if (book) initVocabTest(book.id);
      renderVocabTest();
      break;
    }
    case 'vocab-speak': {
      const test = state.vocabTest;
      const word = test && test.words[test.index];
      if (word) speakWord(word.word);
      break;
    }
    case 'word-detail':
      await showWordDetail(Number(target.dataset.id));
      break;
    case 'flip-card':
      toggleFlashcardFlip();
      break;
    case 'flashcard-forgot':
      flashcardSwipeAt = Date.now();
      settleFlashcard(false);
      break;
    case 'flashcard-remembered':
      flashcardSwipeAt = Date.now();
      settleFlashcard(true);
      break;
    case 'flashcard-compare': {
      const p = state.practice;
      if (p) { p.flashcardCompare = !p.flashcardCompare; renderPractice(); }
      break;
    }
    case 'self-rate':
      submitSelfRating(target.dataset.rating);
      break;
    case 'note':
      await editPracticeNote();
      break;
    case 'speak-text':
      speakWord(target.dataset.text || '');
      break;
    case 'list':
      state.listFilter = 'all';
      location.hash = '#/list';
      break;
    case 'books':
      location.hash = '#/books';
      break;
    case 'import-new':
      state.importBookId = null;
      importEntries = [];
      location.hash = '#/import';
      break;
    case 'append':
      state.importBookId = state.bookId;
      importEntries = [];
      location.hash = '#/import';
      break;
    case 'preview':
      await previewImport();
      break;
    case 'ai-convert':
      await convertWithAi();
      break;
    case 'import-delete':
      deleteImportRow(Number(target.dataset.index));
      break;
    case 'import-undo':
      undoImportStep();
      break;
    case 'save-import':
      await saveImport();
      break;
    case 'option':
      await answerOption(Number(target.dataset.index));
      break;
    case 'submit-spell':
      await submitSpell();
      break;
    case 'next':
      nextQuestion();
      break;
    case 'star':
      await toggleStar();
      break;
    case 'skip-word':
      markLearned();
      break;
    case 'exit':
      exitPractice();
      break;
    case 'retry-wrong':
      await retryWrong();
      break;
    case 'done':
      state.result = null;
      location.hash = '#/';
      break;
    case 'practice-list':
      await practiceList();
      break;
    case 'list-more': {
      state.listLimit = (state.listLimit || 200) + 200;
      const rows = document.getElementById('listRows');
      const more = document.getElementById('listMore');
      if (rows) rows.innerHTML = listRowsHtml(state.listData, state.listFilter, currentBook());
      if (more) more.innerHTML = listMoreHtml(state.listData);
      break;
    }
    case 'row-star':
    case 'row-block':
    case 'row-unblock':
      await listRowAction(action, Number(target.dataset.id));
      break;
    case 'edit-word':
      await editWord(Number(target.dataset.id));
      break;
    case 'show-blocked':
      state.listFilter = 'blocked';
      await renderList();
      break;
    case 'show-all':
      state.listFilter = 'all';
      await renderList();
      break;
    case 'unblock-all': {
      const book = currentBook();
      const ok = await confirmDialog('恢复全部屏蔽单词？', `恢复「${book.name}」里所有被屏蔽的单词。`, '全部恢复');
      if (!ok) return;
      try {
        repo.unblockAll(book.id);
        await reloadBooks();
        await refreshList();
        toast('已全部恢复');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'mistake-sort':
      state.mistakeSort = target.dataset.sort || 'recent';
      state.listLimit = LIST_PAGE;
      await renderList();
      break;
    case 'row-remove-mistake': {
      const id = Number(target.dataset.id);
      const word = (state.listData && state.listData.words.find((w) => w.id === id)) || null;
      try {
        repo.removeMistake(id);
        toast(`已移出 ${word ? word.word : '该单词'}`);
        await renderList();
      } catch (err) { toast(err.message); }
      break;
    }
    case 'studied-filter':
      state.studiedFilter = target.dataset.filter || 'all';
      state.search = '';
      await renderStudied();
      break;
    case 'letter-reset':
      state.letterFrom = '';
      state.letterTo = '';
      state.letterJump = '';
      await renderStudied();
      break;
    case 'letter-jump': {
      const ch = target.dataset.letter || '';
      state.letterFrom = ch;
      state.letterTo = ch;
      state.letterJump = ch;
      await renderStudied();
      break;
    }
    case 'row-unlearn': {
      const id = Number(target.dataset.id);
      try {
        repo.setLearned(id, false);
        toast('已恢复成没练过的词，会重新出现在新练习里');
        await renderStudied();
      } catch (err) { toast(err.message); }
      break;
    }
    case 'studied-practice': {
      const book = currentBook();
      const data = state.listData && state.listData.words ? state.listData.words : [];
      const ids = data.map((w) => w.id);
      if (!ids.length) { toast('还没有可练习的单词'); return; }
      const chosen = await chooseCount(ids.length);
      if (!chosen) return;
      await startPractice(
        { count: chosen, start: 1, end: Number.MAX_SAFE_INTEGER },
        chosen >= ids.length ? ids : ids.slice(0, chosen),
        'all',
        book.name,
      );
      break;
    }
    case 'export-mistakes': {
      const book = currentBook();
      const data = await loadListData(book, 'mistakes');
      if (!data.words.length) { toast('错题本是空的'); return; }
      const format = await chooseExportFormat(data.words.length);
      if (!format) return;
      try {
        exportMistakesCsv(mistakesForCsv(data), format);
      } catch (err) { toast(err.message); }
      break;
    }
    case 'clear-mistakes': {
      const book = currentBook();
      const ok = await confirmDialog('清空错题本？', `清空「${book.name}」的错题记录，星标不受影响。`, '清空');
      if (!ok) return;
      try {
        repo.clearMistakes(book.id);
        await renderList();
        toast('已清空错题本');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'clear-log': {
      const ok = await confirmDialog('清空练习记录？', '练过的单词重新算「没练过」，复习排期一并清空。星标、错题和已掌握标记不受影响。', '清空');
      if (!ok) return;
      try {
        repo.clearLog();
        if (location.hash.includes('settings')) await renderSettings();
        else await renderHome();
        toast('已清空练习记录');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'redeploy-builtins': {
      const first = await confirmDialog(
        '重新部署默认词库？',
        '会用线上最新的内置词表重建「高中 3500 词」和「大学英语四级」：补缺失词、修正坏条目。星标、错题、复习记录会尽量保留；导入的自建词库不受影响。',
        '继续',
      );
      if (!first) return;
      const second = await confirmDialog(
        '再次确认：重新部署？',
        '内置词库的单词表会被替换，建议先导出备份。这个操作无法撤销。',
        '确认重新部署',
      );
      if (!second) return;
      try {
        toast('正在重新部署默认词库…');
        const result = await repo.redeployBuiltins();
        await reloadBooks();
        state.start = null;
        state.end = null;
        await renderSettings();
        const names = result.books.map((b) => b.name).join('、');
        toast(`已重建 ${names}：补 ${result.added} 词、删 ${result.removed} 词、合并 ${result.merged} 个进度`);
      } catch (err) {
        toast(err.message);
      }
      break;
    }
    case 'save-autobackup-now': {
      try {
        const kept = await repo.saveAutoBackupNow();
        await syncAutoBackupUI();
        if (kept < 0) {
          toast('快照保存失败：本地空间不足，请先导出备份并清理旧快照');
        } else {
          toast(`已保存一份自动备份快照，当前保留 ${kept} 份`);
        }
      } catch (err) { toast(err.message); }
      break;
    }
    case 'restore-autobackup': {
      const ok = await confirmDialog(
        '恢复最近快照？',
        '会用最近一份自动快照覆盖当前词库、星标、错题与复习记录，无法撤销。建议先导出备份。',
        '恢复',
      );
      if (!ok) return;
      try {
        const result = await repo.restoreLatestAutoBackup();
        await reloadBooks();
        state.start = null;
        state.end = null;
        await renderSettings();
        toast(`已恢复 ${result.words} 个词、${result.books} 个词库`);
      } catch (err) { toast(err.message); }
      break;
    }
    case 'clear-backup-cache': {
      const ok = await confirmDialog('清除备份缓存？', '删除全部自动快照和离线缓存，学习数据不受影响。建议先导出备份。', '清除');
      if (!ok) return;
      try {
        const removed = await repo.clearAutoBackups();
        const caches = await repo.clearOfflineCache();
        await renderSettings();
        toast(`已清除 ${removed} 份自动备份快照、${caches} 个离线缓存`);
      } catch (err) { toast(err.message); }
      break;
    }
    case 'open-book':
      state.bookId = Number(target.dataset.id);
      prefs.set('worddrill.bookId', state.bookId);
      location.hash = '#/list';
      break;
    case 'delete-book':
      await deleteBook(Number(target.dataset.id));
      break;
    case 'export-backup':
      exportBackup();
      break;
    case 'import-backup':
      document.getElementById('backupFile').click();
      break;
    case 'dismiss-install':
      prefs.set('worddrill.installTip', 'off');
      document.querySelectorAll('.install-tip, .modal').forEach((el) => el.remove());
      break;
    default:
      break;
  }
});

app.addEventListener('change', async (event) => {
  if (event.target.id === 'goalInput') {
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < settings.GOAL_MIN || value > settings.GOAL_MAX) {
      toast(`每日目标请填 ${settings.GOAL_MIN} – ${settings.GOAL_MAX}`);
      event.target.value = settings.dailyGoal();
      return;
    }
    const saved = settings.setDailyGoal(value);
    event.target.value = saved;
    toast(`每日目标已设为 ${saved} 题`);
  }
  if (event.target.id === 'quickCountInput') {
    const value = settings.setQuickCount(event.target.value);
    event.target.value = value;
    toast(`快速浏览每轮 ${value} 词`);
  }
  if (event.target.id === 'ttsInput') {
    settings.setTtsEnabled(event.target.checked);
    if (event.target.checked) speakWord('hello');
    if (!event.target.checked && TTS_MODES.has(state.mode)) {
      state.mode = 'en_zh';
      prefs.set('worddrill.mode', state.mode);
    }
    toast(event.target.checked ? '已开启朗读' : '已关闭朗读');
  }
  if (event.target.id === 'autobackupInput') {
    settings.setAutoBackupEnabled(event.target.checked);
    void syncAutoBackupUI();
    toast(event.target.checked ? '已开启自动备份' : '已关闭自动备份');
  }
  if (event.target.id === 'backupIntervalInput') {
    const value = settings.setBackupIntervalHours(event.target.value);
    event.target.value = value;
    toast(`自动备份间隔：${value === 0 ? '仅关闭页面前写入' : value + ' 小时'}`);
  }
  if (event.target.id === 'backupKeepInput') {
    const value = settings.setBackupKeepCount(event.target.value);
    event.target.value = value;
    toast(`最多保留 ${value} 份自动备份`);
  }
  if (event.target.id === 'varyDistractorsInput') {
    settings.setVaryDistractors(event.target.checked);
    toast(event.target.checked ? '干扰项每次重新抽' : '干扰项恢复固定');
  }
  if (event.target.id === 'revealMeaningsInput') {
    settings.setRevealOptionMeanings(event.target.checked);
    toast(event.target.checked ? '答对后显示其他选项释义' : '答对后不再显示其他选项释义');
  }
  if (event.target.id === 'smartParseInput') {
    settings.setSmartParseEnabled(event.target.checked);
    toast(event.target.checked ? '已开启 AI 智能整理，导入页可用' : '已关闭 AI 智能整理');
  }
  if (event.target.id === 'exampleAiInput') {
    settings.setExampleAiEnabled(event.target.checked);
    toast(event.target.checked ? '已开启 AI 例句生成，可在词条详情里使用' : '已关闭 AI 例句生成');
  }
  if (event.target.id === 'selfRatingInput') {
    settings.setSelfRatingEnabled(event.target.checked);
    toast(event.target.checked ? '已开启答完题后自评' : '已关闭答完题后自评');
  }
  if (event.target.id === 'speechRateInput') {
    const value = settings.setSpeechRate(event.target.value);
    toast(`朗读语速 ${value}×`);
  }
  if (event.target.id === 'paletteSelect') {
    const value = setPalette(event.target.value);
    toast(`配色方案：${(PALETTES[value] || PALETTES.indigo).label}`);
    if (currentRouteName() === 'settings') await renderSettings();
  }
  if (event.target.id === 'reminderHourInput') {
    const hour = settings.setReminderHour(event.target.value);
    if (settings.reminderEnabled()) setupReviewReminder();
    toast(`每日提醒时间：${String(hour).padStart(2, '0')}:00`);
  }
  if (event.target.id === 'reminderInput') {
    if (event.target.checked) {
      if (typeof Notification === 'undefined') {
        event.target.checked = false;
        settings.setReminderEnabled(false);
        toast('当前浏览器不支持通知');
      } else {
        let permission = Notification.permission;
        if (permission === 'default') {
          try { permission = await Notification.requestPermission(); } catch { permission = 'denied'; }
        }
        if (permission !== 'granted') {
          event.target.checked = false;
          settings.setReminderEnabled(false);
          setupReviewReminder();
          toast('未获得通知权限，无法开启提醒');
        } else {
          settings.setReminderEnabled(true);
          setupReviewReminder();
          toast('已开启每日复习提醒（需保持页面打开）');
        }
      }
    } else {
      settings.setReminderEnabled(false);
      setupReviewReminder();
      toast('已关闭每日复习提醒');
    }
  }
  if (event.target.id === 'customSource') {
    state.customQuiz.source = event.target.value;
    await renderCustomQuiz();
  }
  if (event.target.id === 'customPos') {
    state.customQuiz.posFilter = event.target.value;
    await renderCustomQuiz();
  }
  if (event.target.id === 'customMode') {
    state.customQuiz.mode = event.target.value;
    state.mode = event.target.value;
    prefs.set('worddrill.mode', state.mode);
    await renderCustomQuiz();
  }
  if (event.target.id === 'customLimit') {
    state.customQuiz.limit = Number(event.target.value) || 20;
    await renderCustomQuiz();
  }
  if (event.target.id === 'customExcludeKnown') {
    state.customQuiz.excludeKnown = event.target.checked;
    await renderCustomQuiz();
  }
  if (event.target.id === 'customShuffle') {
    state.customQuiz.shuffleOrder = event.target.checked;
    await renderCustomQuiz();
  }
  if (event.target.id === 'posFilterSelect') {
    state.posFilter = event.target.value || '';
    state.listLimit = LIST_PAGE;
    if (location.hash.includes('list') || location.hash.includes('starred') || location.hash.includes('mistakes')) {
      await renderList();
    }
  }
  if (event.target.closest('[data-import-field]')) commitImportEdit();
});

app.addEventListener('focusin', (event) => {
  const input = event.target.closest('[data-import-field]');
  if (input) beginImportEdit(input);
});

/* 首页输入即时保存，换模式/重绘不丢 */
app.addEventListener('input', (event) => {
  if (event.target.id === 'countInput') state.count = Number(event.target.value) || 0;
  if (event.target.id === 'startInput') state.start = Number(event.target.value) || null;
  if (event.target.id === 'endInput') state.end = Number(event.target.value) || null;
  const importInput = event.target.closest('[data-import-field]');
  if (importInput) updateImportField(importInput);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const modal = document.querySelector('.modal');
    if (modal) { modal.remove(); return; }
  }
  const p = state.practice;
  if (!p || !location.hash.startsWith('#/practice')) return;
  const typing = event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName);

  if (p.mode === 'quick') {
    if (!typing && /^[12]$/.test(event.key)) {
      event.preventDefault();
      if (!p.answered) chooseQuick(event.key === '1');
      else if (event.key === '1') void quickWrong();
      else void quickNext();
      return;
    }
    if (event.key === 'Enter' && p.answered) {
      event.preventDefault();
      void quickNext();
    }
    return;
  }

  if (p.mode === 'flashcard') {
    if (!typing && event.key === 'ArrowLeft') {
      event.preventDefault();
      flashcardSwipeAt = Date.now();
      settleFlashcard(false);
      return;
    }
    if (!typing && event.key === 'ArrowRight') {
      event.preventDefault();
      flashcardSwipeAt = Date.now();
      settleFlashcard(true);
      return;
    }
    if (!typing && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      toggleFlashcardFlip();
      return;
    }
    return;
  }

  if (/^[1-4]$/.test(event.key) && !p.answered && !typing) {
    answerOption(Number(event.key) - 1);
    return;
  }
  if (/^[a-dA-D]$/.test(event.key) && !p.answered && !typing) {
    answerOption(event.key.toLowerCase().charCodeAt(0) - 97);
    return;
  }
  if (event.key === 'Enter' && p.answered) {
    event.preventDefault();
    nextQuestion();
  }
});

/* ---------- 离线 / 安装 ---------- */

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    const registration = await navigator.serviceWorker.register(new URL('sw.js', import.meta.url), { scope: './', updateViaCache: 'none' });
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          toast('有新版本，重新打开页面后生效');
        }
      });
    });
  } catch (err) {
    console.warn('离线缓存注册失败：', err);
  }
}

/** 安卓 APK 的版本与下载地址，设置页和首页底部的下载按钮共用。 */
function androidApkUrl() {
  const version = '2.0.0-rc1';
  return {
    version,
    url: `https://gitee.com/MTeaCase/worddrill/releases/download/v${version}/WordDrill-${version}.apk`,
  };
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isAndroid = () => /android/i.test(navigator.userAgent);

/* 方便调试和自动化测试 */
window.worddrill = { repo };

/* 启动 */
boot().catch((err) => {
  app.innerHTML = `<div class="card" style="margin-top:60px">
    <h2>启动失败</h2><p>${esc(err.message)}</p>
    <p class="hint">确认浏览器允许本地存储后刷新重试。</p></div>`;
});
