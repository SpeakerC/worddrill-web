/**
 * 深色模式：跟随系统 / 强制浅色 / 强制深色。
 *
 * 具体配色在 style.css 的 [data-theme="dark"] 里；这里只负责算出该挂哪个值，
 * 并在系统主题变化时（自动模式下）跟着切换。
 */

const KEY = 'worddrill.theme';
const PALETTE_KEY = 'worddrill.palette';
const OPTIONS = ['auto', 'light', 'dark'];

/** 配色方案（与 Android 2.0 的 ColorSchemePreset 对应）。 */
export const PALETTES = {
  indigo: { label: '墨蓝澄雾', subtitle: '经典克制 · 深夜靛蓝', themeColor: { light: '#3f5bd9', dark: '#0e1014' } },
  azure: { label: '晴空钴蓝', subtitle: '明朗清透 · 活力晴空', themeColor: { light: '#0b78d0', dark: '#0e1014' } },
  forest: { label: '松烟翠青', subtitle: '自然森系 · 专注护眼', themeColor: { light: '#1f8a62', dark: '#0e1014' } },
  coral: { label: '珊瑚暮橘', subtitle: '温暖明快 · 热烈元气', themeColor: { light: '#d65a3a', dark: '#0e1014' } },
  violet: { label: '极光靛紫', subtitle: '摩登灵动 · 魅影星夜', themeColor: { light: '#7550e6', dark: '#0e1014' } },
};
const PALETTE_KEYS = Object.keys(PALETTES);

function readPref() {
  try {
    const value = localStorage.getItem(KEY);
    return OPTIONS.includes(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

/** 用户选择：auto / light / dark。 */
export function themePref() {
  return readPref();
}

const systemDark = () => {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
};

/** 实际生效的主题：light / dark。 */
export function resolvedTheme(pref = readPref()) {
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  return systemDark() ? 'dark' : 'light';
}

function syncMeta(resolved) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const palette = PALETTES[palettePref()] || PALETTES.indigo;
  meta.setAttribute('content', palette.themeColor[resolved] || palette.themeColor.light);
}

/** 用户选择：indigo / azure / forest / coral / violet。 */
export function palettePref() {
  try {
    const value = localStorage.getItem(PALETTE_KEY);
    return PALETTE_KEYS.includes(value) ? value : 'indigo';
  } catch {
    return 'indigo';
  }
}

/** 把配色挂到 <html data-palette>，返回实际生效的配色。 */
export function applyPalette(value = palettePref()) {
  const next = PALETTE_KEYS.includes(value) ? value : 'indigo';
  document.documentElement.dataset.palette = next;
  syncMeta(resolvedTheme());
  return next;
}

export function setPalette(value) {
  const next = PALETTE_KEYS.includes(value) ? value : 'indigo';
  try { localStorage.setItem(PALETTE_KEY, next); } catch { /* 忽略 */ }
  applyPalette(next);
  return next;
}

/** 把主题挂到 <html data-theme>，返回实际生效的主题。 */
export function applyTheme(pref = readPref()) {
  const resolved = resolvedTheme(pref);
  document.documentElement.dataset.theme = resolved;
  syncMeta(resolved);
  return resolved;
}

export function setThemePref(value) {
  const next = OPTIONS.includes(value) ? value : 'auto';
  try { localStorage.setItem(KEY, next); } catch { /* 忽略 */ }
  applyTheme(next);
  return next;
}

/** 自动模式下跟随系统切换。 */
export function watchSystem() {
  try {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (readPref() === 'auto') applyTheme('auto'); };
    if (query.addEventListener) query.addEventListener('change', onChange);
    else if (query.addListener) query.addListener(onChange);
  } catch {
    /* 不支持就算了 */
  }
}
