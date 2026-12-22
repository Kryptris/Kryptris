import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const { version } = JSON.parse(read('package.json')) as { version: string };

/** The publish job of windows-release.yml uses this file verbatim as the release text. */
const notesFile = `docs/release-notes/v${version}.md`;
/** Documents published with the repository or as the release text. */
const PUBLIC_DOCS = [
  'README.md',
  'SECURITY.md',
  'CHANGELOG.md',
  'docs/release.md',
  'docs/browser-extension-privacy.md',
  'docs/browser-extension-review.md',
  'docs/browser-stores.md',
  notesFile,
];
const EMAIL_ADDRESS = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/iu;
/**
 * An extension ID as Chrome and Edge show it: 32 letters from a to p, not inside a longer word.
 * A digit or `_` next to it does not hide it.
 */
const EXTENSION_ID = /(?<![A-Za-z])[a-p]{32}(?![A-Za-z])/gu;
/** The sample ID of the unit tests; no store assigns it. */
const SAMPLE_ID = 'abcdefghijklmnop'.repeat(2);
/**
 * A base64 public key (SubjectPublicKeyInfo of an RSA key, as "View public key" in the Chrome Web
 * Store or `openssl rsa -pubout` prints it). Searched after removing KEY_BREAKS, so a key broken
 * into PEM lines of 64 characters is found as well, also in a blockquote, a table or with <br>.
 */
const PUBLIC_KEY = /MII[A-Za-z0-9+/]{100,}/u;
const KEY_BREAKS = /<br\s*\/?>|[\s>|]/giu;
/** Dependencies, build output and caches (.gitignore); everything else is searched. */
const NOT_SEARCHED = new Set([
  '.git',
  '.corepack',
  '.npm-cache',
  '.pnpm-store',
  'coverage',
  'dist',
  'dist-e2e-flags',
  'dist-extension',
  'dist-extension-test',
  'node_modules',
  'playwright-report',
  'release',
  'target',
  'test-results',
]);

interface WriteFeaturesModule {
  BUILD_VARIANTS: string[];
  featuresFor(variant?: string): Record<string, string | boolean>;
}
const generator = (await import(
  pathToFileURL(path.resolve('scripts/write-features.mjs')).href
)) as WriteFeaturesModule;

/** Every text file of the working tree (no NUL byte), without the folders in NOT_SEARCHED. */
function textFiles(dir = ''): string[] {
  const files: string[] = [];
  for (const item of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (!NOT_SEARCHED.has(item.name)) files.push(...textFiles(file));
    } else if (item.isFile() && !readFileSync(path.join(root, file)).includes(0)) {
      files.push(file);
    }
  }
  return files;
}
/** windows-release.yml refuses release notes without this link (SignPath Foundation terms). */
const POLICY_LINK = '(https://github.com/Kryptris/Kryptris#code-signing-policy)';

describe('release documents', () => {
  it('provide release notes for the package version without placeholders', () => {
    expect(existsSync(path.join(root, notesFile)), notesFile).toBe(true);
    const notes = read(notesFile);
    expect(notes.trim().length).toBeGreaterThan(0);
    expect(notes).not.toMatch(/<Abschnitt|<version>|JJJJ-MM-TT/u);
    for (const asset of [
      `Kryptris-${version}-x64-Setup.exe`,
      `Kryptris-${version}-arm64-Setup.exe`,
      `Kryptris-${version}-x64.zip`,
      'SHA256SUMS.txt',
    ]) {
      expect(notes).toContain(asset);
    }
    // 2.0.0 shipped no extension ZIP; its notes stay as published.
    if (version !== '2.0.0') expect(notes).toContain(`Kryptris-${version}-browser-extension.zip`);
  });

  it('link the Code signing policy from every release after 2.0.0', () => {
    // The template for later versions: the markdown block in the section "Release Notes".
    const section = read('docs/release.md').split('\n## Release Notes\n')[1]!;
    const template = section.split('```markdown\n')[1]!.split('\n```\n')[0]!;
    expect(template).toContain('## Hinweis: Windows SmartScreen');
    expect(template).toContain(`[Code signing policy]${POLICY_LINK}`);
    // 2.0.0 was published before; its notes stay as published.
    if (version !== '2.0.0') expect(read(notesFile)).toContain(POLICY_LINK);
  });

  it('give the package version its own changelog section with a compare link', () => {
    const changelog = read('CHANGELOG.md');
    expect(changelog).toMatch(/^## \[Unreleased\]$/mu);
    expect(changelog).toContain(`\n## [${version}] – `);
    expect(changelog).toContain(`\n[${version}]: https://github.com/Kryptris/Kryptris/`);
  });

  it('route vulnerability reports to private reporting only', () => {
    const security = read('SECURITY.md');
    expect(security).toContain('https://github.com/Kryptris/Kryptris/security/advisories/new');
  });

  // The acceptance copy of the extension (docs/acceptance.md) uses the public key of the Chrome item;
  // neither that key nor an extension ID belongs in the repository before the switch commit, which
  // adds the store IDs to the release variant. Only the IDs of the build variants (and the sample
  // ID of the unit tests) may appear, in any file.
  it('hold no extension ID but those of the build variants and no public key', () => {
    const allowed = new Set([
      SAMPLE_ID,
      ...generator.BUILD_VARIANTS.flatMap((variant) =>
        String(generator.featuresFor(variant).BROWSER_EXTENSION_IDS).split(','),
      ),
    ]);
    // The patterns find what they are meant to find.
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .publicKey.export({ type: 'spki', format: 'pem' })
      .toString();
    const lines = pem.trim().split('\n');
    for (const variant of [
      pem,
      lines.map((line) => `> ${line}`).join('\n'),
      lines.map((line) => `| ${line} |`).join('\n'),
      lines.join('<br>'),
    ]) {
      expect(variant.replace(KEY_BREAKS, '')).toMatch(PUBLIC_KEY);
    }
    for (const text of [`ID ${SAMPLE_ID}.`, `${SAMPLE_ID}_x`, `${SAMPLE_ID}1`, `/${SAMPLE_ID}`]) {
      expect(text.match(EXTENSION_ID), text).toEqual([SAMPLE_ID]);
    }
    expect(`x${SAMPLE_ID}`.match(EXTENSION_ID)).toBeNull();
    const files = textFiles();
    for (const file of ['docs/acceptance.md', 'scripts/write-features.mjs', 'README.md']) {
      expect(files).toContain(path.normalize(file));
    }
    for (const file of files) {
      const text = read(file);
      expect(text.replace(KEY_BREAKS, ''), file).not.toMatch(PUBLIC_KEY);
      const ids = (text.match(EXTENSION_ID) ?? []).filter((id) => !allowed.has(id));
      expect(ids, file).toEqual([]);
    }
  });

  it('contain no e-mail address', () => {
    for (const file of PUBLIC_DOCS) {
      expect(read(file), file).not.toMatch(EMAIL_ADDRESS);
    }
  });
});
