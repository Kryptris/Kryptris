import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const { version } = JSON.parse(read('package.json')) as { version: string };

/** The publish job of windows-release.yml uses this file verbatim as the release text. */
const notesFile = `docs/release-notes/v${version}.md`;
/** Documents published with the repository or as the release text. */
const PUBLIC_DOCS = ['README.md', 'SECURITY.md', 'CHANGELOG.md', 'docs/release.md', notesFile];
const EMAIL_ADDRESS = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/iu;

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

  it('contain no e-mail address', () => {
    for (const file of PUBLIC_DOCS) {
      expect(read(file), file).not.toMatch(EMAIL_ADDRESS);
    }
  });
});
