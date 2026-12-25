/**
 * 分享打卡图（1080×1080 PNG，对齐 Android `ShareCard.kt` 视觉 + Web 设计 tokens）。
 *
 * - 品牌底 + 圆角卡片 + 标题 / 副标题 / 若干行（`#` 前缀行用品牌色加粗）+ 底部 WordDrill 字标；
 * - 配色优先读取 CSS 变量（`--brand` / `--surface` / `--text-primary` / `--text-secondary`），
 *   缺失时回退默认墨蓝配色；也可通过 `palette` 显式覆写；
 * - 支持 Web Share（文件分享）与下载回退；SSR / Node 环境安全降级。
 */

export interface ShareCardPalette {
  brand: string;
  surface: string;
  textPrimary: string;
  textSecondary: string;
}

export const DEFAULT_SHARE_PALETTE: ShareCardPalette = {
  brand: '#2846a8',
  surface: '#ffffff',
  textPrimary: '#12151e',
  textSecondary: '#565e70',
};

export const SHARE_CARD_SIZE = 1080;
const MARGIN = 96;
const CARD_RADIUS = 48;
const INNER_PAD = 64;
const FONT_STACK = '"Manrope", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

export interface ShareCardOptions {
  title: string;
  subtitle: string;
  /** 普通行用次要文字色；以 `#` 开头的行用品牌色加粗（绘制时去掉 `#`）。 */
  lines: string[];
  palette?: Partial<ShareCardPalette>;
}

/* ------------------------------------------------------------------ */
/* 配色                                                                 */
/* ------------------------------------------------------------------ */

function cssVar(style: CSSStyleDeclaration | null, name: string, fallback: string): string {
  if (!style) return fallback;
  try {
    const value = style.getPropertyValue(name).trim();
    return value.length > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

/** 读取当前主题/配色下的卡片调色板（读取 `<html>` 上 tokens.css 的 CSS 变量）。 */
export function readShareCardPalette(): ShareCardPalette {
  try {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
      return { ...DEFAULT_SHARE_PALETTE };
    }
    const style = getComputedStyle(document.documentElement);
    return {
      brand: cssVar(style, '--brand', DEFAULT_SHARE_PALETTE.brand),
      surface: cssVar(style, '--surface', DEFAULT_SHARE_PALETTE.surface),
      textPrimary: cssVar(style, '--text-primary', DEFAULT_SHARE_PALETTE.textPrimary),
      textSecondary: cssVar(style, '--text-secondary', DEFAULT_SHARE_PALETTE.textSecondary),
    };
  } catch {
    return { ...DEFAULT_SHARE_PALETTE };
  }
}

/* ------------------------------------------------------------------ */
/* 绘制辅助                                                             */
/* ------------------------------------------------------------------ */

function parseColor(input: string): [number, number, number] | null {
  const text = input.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const raw = hex[1]!;
    if (raw.length === 3) {
      return [
        parseInt(raw[0]! + raw[0]!, 16),
        parseInt(raw[1]! + raw[1]!, 16),
        parseInt(raw[2]! + raw[2]!, 16),
      ];
    }
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/i.exec(text);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function mixColor(base: string, target: string, amount: number): string {
  const a = parseColor(base);
  const b = parseColor(target);
  if (!a || !b) return base;
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
  return `rgb(${mix(a[0], b[0])}, ${mix(a[1], b[1])}, ${mix(a[2], b[2])})`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 设置字体并把文本压缩/截断到 maxWidth 内（避免溢出卡片）。 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: '600' | '700' | '500' | '400',
): { text: string; size: number } {
  let size = startSize;
  const setFont = () => {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
  };
  setFont();
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    setFont();
  }
  if (ctx.measureText(text).width <= maxWidth) return { text, size };
  // 仍然超宽：截断 + 省略号
  const ellipsis = '…';
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return { text: low >= text.length ? text : text.slice(0, low) + ellipsis, size };
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                 */
/* ------------------------------------------------------------------ */

/** 在 Canvas 上绘制分享卡片（同步；便于测试/预览复用）。返回 1080×1080 canvas。 */
export function drawShareCard(
  canvas: HTMLCanvasElement,
  options: ShareCardOptions,
): { palette: ShareCardPalette; size: number } {
  const size = SHARE_CARD_SIZE;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas 2D，无法生成分享图');

  const palette: ShareCardPalette = { ...readShareCardPalette(), ...(options.palette ?? {}) };
  const title = String(options.title ?? '');
  const subtitle = String(options.subtitle ?? '');
  const lines = Array.isArray(options.lines) ? options.lines.map((line) => String(line ?? '')) : [];

  /* 品牌底：品牌色 → 略深渐变 + 柔和光斑 */
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, palette.brand);
  bg.addColorStop(1, mixColor(palette.brand, '#000000', 0.22));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  try {
    const glow = ctx.createRadialGradient(size * 0.18, size * 0.12, 0, size * 0.18, size * 0.12, size * 0.6);
    glow.addColorStop(0, 'rgba(255,255,255,0.22)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    const glow2 = ctx.createRadialGradient(size * 0.86, size * 0.92, 0, size * 0.86, size * 0.92, size * 0.55);
    glow2.addColorStop(0, 'rgba(255,255,255,0.12)');
    glow2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, size, size);
  } catch {
    /* 渐变装饰失败不影响主体 */
  }

  /* 圆角卡片 */
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = palette.surface;
  roundRectPath(ctx, MARGIN, MARGIN, size - MARGIN * 2, size - MARGIN * 2, CARD_RADIUS);
  ctx.fill();
  ctx.restore();

  const textX = MARGIN + INNER_PAD;
  const maxTextWidth = size - textX - INNER_PAD - MARGIN + 0; // 卡片内右侧留白
  const contentRight = size - MARGIN - INNER_PAD;
  const contentWidth = contentRight - textX;

  /* 标题 */
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const titleFit = fitText(ctx, title, contentWidth, 96, 48, '700');
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText(titleFit.text, textX, MARGIN + 200);

  /* 副标题 */
  ctx.fillStyle = palette.textSecondary;
  const subtitleFit = fitText(ctx, subtitle, contentWidth, 40, 26, '500');
  ctx.fillText(subtitleFit.text, textX + 2, MARGIN + 268);

  /* 内容行 */
  const lineStartY = MARGIN + 400;
  const lineStep = 86;
  const maxLines = Math.floor((size - MARGIN - 160 - lineStartY) / lineStep) + 1;
  let y = lineStartY;
  lines.slice(0, Math.max(0, maxLines)).forEach((rawLine) => {
    const isBrand = rawLine.startsWith('#');
    const text = isBrand ? rawLine.slice(1) : rawLine;
    const fit = fitText(ctx, text || ' ', contentWidth, 42, 26, isBrand ? '700' : '500');
    ctx.fillStyle = isBrand ? palette.brand : palette.textSecondary;
    ctx.fillText(fit.text, textX + 2, y);
    y += lineStep;
  });

  /* 底部字标 */
  const footerY = size - MARGIN - 64;
  const footerSize = 32;
  ctx.font = `600 ${footerSize}px ${FONT_STACK}`;
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText('WordDrill 单词练习', textX + 2, footerY);

  // 右下角小装饰线
  try {
    ctx.fillStyle = palette.brand;
    roundRectPath(ctx, contentRight - 76, footerY - 24, 76, 8, 4);
    ctx.fill();
  } catch {
    /* ignore */
  }

  // 引用未用变量避免 lint 误报（保留给未来扩展）
  void maxTextWidth;

  return { palette, size };
}

/**
 * 生成 1080×1080 打卡图 PNG。浏览器环境要求 Canvas 2D；SSR / Node 环境 reject 中文错误。
 */
export function renderShareCard(options: ShareCardOptions): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      if (typeof document === 'undefined') {
        reject(new Error('当前环境不支持生成分享图（缺少 Canvas）'));
        return;
      }
      const canvas = document.createElement('canvas');
      drawShareCard(canvas, options);
      if (typeof canvas.toBlob !== 'function') {
        reject(new Error('当前浏览器不支持导出图片，请更换 Chrome / Edge'));
        return;
      }
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('生成分享图失败，请重试'));
      }, 'image/png');
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/* ------------------------------------------------------------------ */
/* 下载 / 系统分享                                                       */
/* ------------------------------------------------------------------ */

/** 触发浏览器下载 Blob；成功返回 true，SSR/失败返回 false。 */
export function downloadBlob(blob: Blob, filename: string): boolean {
  try {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
    if (typeof URL.createObjectURL !== 'function') return false;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

/**
 * 分享 PNG：优先 Web Share（支持文件时）；用户取消返回 'cancelled'；
 * 不支持或被拒则回退下载并返回 'downloaded'。
 */
export async function shareBlob(
  blob: Blob,
  filename: string,
  text: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      const file = new File([blob], filename, { type: blob.type || 'image/png' });
      const data: ShareData = { files: [file], title: 'WordDrill 单词练习', text };
      let canShare = true;
      if (typeof navigator.canShare === 'function') {
        try {
          canShare = navigator.canShare(data);
        } catch {
          canShare = false;
        }
      }
      if (canShare) {
        try {
          await navigator.share(data);
          return 'shared';
        } catch (error) {
          if (isAbortError(error)) return 'cancelled';
          // 其他错误（如 NotAllowedError / 不支持文件分享）→ 回退下载
        }
      }
    }
  } catch {
    /* 回退下载 */
  }
  return downloadBlob(blob, filename) ? 'downloaded' : 'cancelled';
}