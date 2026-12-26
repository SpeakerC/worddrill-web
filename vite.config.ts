import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * 构建后生成 `dist/sw-assets.json`：列出所有带 hash 的 JS/CSS/字体资源。
 * 路由懒加载后部分 chunk 不会出现在 index.html 里，Service Worker 安装时通过该清单
 * 预缓存全部 chunk，保证离线时任意页面都能打开。
 */
function swAssetManifest(): Plugin {
  let outDir = '';
  return {
    name: 'worddrill-sw-asset-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      try {
        const assetsDir = join(outDir, 'assets');
        const files = readdirSync(assetsDir)
          .filter((f) => /\.(js|css|woff2)$/.test(f))
          .sort();
        writeFileSync(join(outDir, 'sw-assets.json'), JSON.stringify({ files: files.map((f) => `assets/${f}`) }));
        // 首屏已有内联静态启动页样式；把外部 CSS 改为非阻塞加载（preload → stylesheet），
        // 让 FCP 不必等 15KB 样式表；应用真正挂载前 CSS 早已加载完，不会 FOUC。
        const indexPath = join(outDir, 'index.html');
        const html = readFileSync(indexPath, 'utf8');
        const patched = html.replace(
          /<link rel="stylesheet"([^>]*?)href="([^"]+)"([^>]*)>/g,
          (_m, pre, href, post) =>
            `<link rel="preload" as="style" href="${href}" onload="this.onload=null;this.rel='stylesheet'">` +
            `<noscript><link rel="stylesheet"${pre}href="${href}"${post}></noscript>`,
        );
        if (patched !== html) writeFileSync(indexPath, patched);
        // 自动注入 SW 缓存版本：package.version + 构建内容哈希（审计 F-07）。
        // 每次发版（含词库/协议/依赖变更）都会得到新的 VERSION，老用户不会长期命中旧缓存。
        const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as { version?: string };
        const buildHash = createHash('sha256')
          .update(files.join('|'))
          .update(patched)
          .digest('hex')
          .slice(0, 8);
        const swPath = join(outDir, 'sw.js');
        const sw = readFileSync(swPath, 'utf8');
        const injected = sw.replace(
          /const VERSION = '[^']+';/,
          `const VERSION = 'worddrill-web-${pkg.version ?? 'dev'}-${buildHash}';`,
        );
        if (injected !== sw) writeFileSync(swPath, injected);
      } catch {
        /* 清单生成失败不阻断构建；SW 仍会按 index.html 预缓存首屏资源 */
      }
    },
  };
}

export default defineConfig({
  // 相对基路径：dist/ 可直接部署到 GitHub Pages 项目站点、子目录或任意静态托管。
  base: './',
  plugins: [react(), swAssetManifest()],
  server: {
    host: '127.0.0.1',
    port: 5178,
  },
  preview: {
    host: '127.0.0.1',
    port: 4178,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
  },
});
