import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
for (const [svg, png, transparent] of [['icon.svg','icon-512.png',true],['icon.svg','icon-192.png',true],['icon-maskable.svg','icon-maskable-512.png',false]]) {
  const size = png.includes('192') ? 192 : 512;
  await page.setViewportSize({ width: size, height: size });
  const raw = readFileSync(path.resolve('public/icons', svg), 'utf8');
  await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;background:transparent;overflow:hidden}svg{width:100vw;height:100vh;display:block}</style></head><body>${raw}</body></html>`);
  await page.screenshot({ path: path.resolve('public/icons', png), omitBackground: transparent });
  console.log('rendered', png);
}
await browser.close();
