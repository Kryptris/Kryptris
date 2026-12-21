// Development-only: renders build/icon.svg into the PNG icons of the browser extension in
// extension/icons/ (ADR 0012). The browsers and the stores take PNG, not SVG. 16, 32 and 48 px are
// full bleed; 128 px is 96 px of artwork with 16 px of transparent padding, as the Chrome Web Store
// asks for. Renders like scripts/generate-tray-icon.mjs with the Playwright Chromium that the e2e
// tests already install; neither the app nor the extension gains a dependency.
//
// Run with `node scripts/generate-extension-icons.mjs`, then commit the PNGs together with the
// change of build/icon.svg; scripts/check-extension.mjs checks their sizes and alpha channel.
// `--edge-logo=<file>` also writes the 300 x 300 logo for the Edge Add-ons listing (full bleed) to
// <file>, which belongs outside the repository (docs/browser-stores.md, section "Bilder").
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = path.join(root, 'build', 'icon.svg');
const iconsDir = path.join(root, 'extension', 'icons');
/** Edge of the image and edge of the artwork in it, in px. */
const ICONS = [
  { size: 16, art: 16 },
  { size: 32, art: 32 },
  { size: 48, art: 48 },
  { size: 128, art: 96 },
];

const logoArg = process.argv.slice(2).find((arg) => arg.startsWith('--edge-logo='));
const edgeLogo = logoArg === undefined ? null : path.resolve(logoArg.slice('--edge-logo='.length));

async function render(browser, svg, size, art) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    const pad = (size - art) / 2;
    const sized = svg.replace(
      '<svg ',
      `<svg width="${String(art)}" height="${String(art)}" ` +
        `style="position:absolute;left:${String(pad)}px;top:${String(pad)}px" `,
    );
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
try {
  for (const { size, art } of ICONS) {
    const png = await render(browser, svg, size, art);
    await writeFile(path.join(iconsDir, `icon-${String(size)}.png`), png);
    console.log(`icons/icon-${String(size)}.png: ${String(png.length)} B`);
  }
  if (edgeLogo !== null) {
    const png = await render(browser, svg, 300, 300);
    await writeFile(edgeLogo, png);
    console.log(`${edgeLogo}: ${String(png.length)} B`);
  }
} finally {
  await browser.close();
}
