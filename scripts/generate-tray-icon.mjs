// Development-only: renders build/icon.svg into the PNG tray icons embedded in
// src/main/tray-icon.ts. Electron's nativeImage decodes PNG and JPEG only, so the tray cannot use
// the SVG directly. Uses the Playwright Chromium that the e2e tests already install; the app
// itself gains no dependency. Run with `node scripts/generate-tray-icon.mjs`, then format.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = path.join(root, 'build', 'icon.svg');
const targetPath = path.join(root, 'src', 'main', 'tray-icon.ts');
const START = '// <generated-tray-icon>';
const END = '// </generated-tray-icon>';

async function render(browser, svg, size) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    const sized = svg.replace('<svg ', `<svg width="${String(size)}" height="${String(size)}" `);
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">${sized}</body></html>`,
    );
    return await page.screenshot({ omitBackground: true, type: 'png' });
  } finally {
    await page.close();
  }
}

const svg = await readFile(svgPath, 'utf8');
const browser = await chromium.launch();
let small;
let large;
try {
  small = await render(browser, svg, 16);
  large = await render(browser, svg, 32);
} finally {
  await browser.close();
}

const block = [
  START,
  `const TRAY_ICON_16_PNG_BASE64 =\n  '${small.toString('base64')}';`,
  `const TRAY_ICON_32_PNG_BASE64 =\n  '${large.toString('base64')}';`,
  END,
].join('\n');

const source = await readFile(targetPath, 'utf8');
const start = source.indexOf(START);
const end = source.indexOf(END);
if (start === -1 || end === -1) throw new Error(`Markers missing in ${targetPath}`);
await writeFile(targetPath, source.slice(0, start) + block + source.slice(end + END.length));
console.log(`tray icons written: 16 px ${String(small.length)} B, 32 px ${String(large.length)} B`);
