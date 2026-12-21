import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineConfig, type Plugin } from 'vite';

import {
  EXTENSION_ICONS,
  EXTENSION_LEGAL_FILES,
  EXTENSION_TEST_HOSTS,
  EXTENSION_TEST_MARKER,
  missingNotices,
} from './scripts/check-extension.mjs';
import { packagesOfBundle } from './scripts/shipped-packages.mjs';
import { featuresFor } from './scripts/write-features.mjs';

/**
 * The browser extension (extension/, ADR 0012), for Chrome and Edge:
 *
 *   release (default)                 dist-extension/       the store build
 *   KRYPTRIS_EXTENSION_VARIANT=test   dist-extension-test/  Playwright only, never packaged
 *
 * The test variant talks to the host of the e2e-flags build, may run in pages of the test domain
 * without a click (host_permissions, because Playwright cannot click the toolbar), takes the tab
 * from the popup's address and carries EXTENSION_TEST_MARKER in its manifest, its sw.js and its
 * popup chunk, which scripts/check-extension.mjs, the artifact scan and
 * scripts/check-build-variant.cjs refuse in every shipped output.
 */

const variant = process.env.KRYPTRIS_EXTENSION_VARIANT ?? 'release';
if (variant !== 'release' && variant !== 'test') {
  throw new Error(`Unbekannte KRYPTRIS_EXTENSION_VARIANT "${variant}"; erlaubt: release, test.`);
}
const test = variant === 'test';
const hostName = featuresFor(test ? 'e2e-flags' : 'release').BROWSER_HOST_NAME;
const root = resolve(import.meta.dirname, 'extension');
const outDir = resolve(import.meta.dirname, test ? 'dist-extension-test' : 'dist-extension');

/**
 * Writes manifest.json (version from package.json) and copies the _locales catalogues and the
 * icons (as bytes).
 */
function manifestPlugin(): Plugin {
  return {
    name: 'kryptris-extension-manifest',
    generateBundle() {
      const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
      const { version } = JSON.parse(
        readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8'),
      ) as { version: string };
      const manifest = JSON.parse(read('manifest.json')) as Record<string, unknown>;
      manifest.version = version;
      if (test) {
        manifest.version_name = `${version} ${EXTENSION_TEST_MARKER}`;
        manifest.host_permissions = EXTENSION_TEST_HOSTS;
      }
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
      for (const language of ['de', 'en']) {
        const fileName = `_locales/${language}/messages.json`;
        this.emitFile({ type: 'asset', fileName, source: read(fileName) });
      }
      for (const fileName of Object.values(EXTENSION_ICONS)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(resolve(root, fileName)) });
      }
    },
  };
}

/**
 * Copies LICENSE and THIRD_PARTY_NOTICES.txt into the extension's root: it is published on its
 * own (store, release ZIP), and the licences of Kryptris and of the bundled packages must travel
 * with it. Fails when a bundled package has no section in THIRD_PARTY_NOTICES.txt.
 */
function legalFilesPlugin(): Plugin {
  return {
    name: 'kryptris-extension-legal-files',
    generateBundle(_options, bundle) {
      const read = (file: string): string =>
        readFileSync(resolve(import.meta.dirname, file), 'utf8');
      const packages = packagesOfBundle(bundle, import.meta.dirname);
      const missing = missingNotices(packages, read('THIRD_PARTY_NOTICES.txt'));
      if (missing.length > 0) {
        this.error(
          `THIRD_PARTY_NOTICES.txt nennt ${missing.join(', ')} nicht, die Erweiterung bündelt ` +
            'sie aber. Neu erzeugen mit: node scripts/generate-third-party-notices.mjs ' +
            '--include-native',
        );
      }
      for (const [fileName, source] of Object.entries(EXTENSION_LEGAL_FILES)) {
        this.emitFile({ type: 'asset', fileName, source: read(source) });
      }
    },
  };
}

export default defineConfig({
  root,
  base: './',
  publicDir: false,
  plugins: [manifestPlugin(), legalFilesPlugin()],
  define: {
    __KRYPTRIS_BROWSER_HOST__: JSON.stringify(hostName),
    __KRYPTRIS_EXTENSION_TEST__: JSON.stringify(test),
    __KRYPTRIS_EXTENSION_TEST_MARKER__: JSON.stringify(test ? EXTENSION_TEST_MARKER : ''),
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: 'chrome133',
    modulePreload: { polyfill: false },
    sourcemap: false,
    // Minified like the app; the stores allow minification, not obfuscation.
    minify: true,
    rollupOptions: {
      input: { popup: resolve(root, 'popup.html'), sw: resolve(root, 'src/sw.ts') },
      output: {
        // The manifest names the service worker sw.js.
        entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
