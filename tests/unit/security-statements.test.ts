import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const GENERATOR = path.resolve('scripts/security-statements.mjs');

describe('docs/i18n-sicherheitsaussagen.md', () => {
  it('passt zu den Markierungen in de.ts und en.ts', () => {
    const result = spawnSync(process.execPath, [GENERATOR, '--check'], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('stellt jede Sicherheitsaussage Deutsch neben Englisch, auch die Bestätigungswörter', () => {
    const list = readFileSync('docs/i18n-sicherheitsaussagen.md', 'utf8');
    const rows = list.split('\n').filter((line) => /^\| \d+ +\| `/u.test(line));
    const markers = (file: string) =>
      readFileSync(file, 'utf8').split('// Sicherheitsaussage').length - 1;

    // A marked object adds a row per text in it, so there are at least as many rows as markers.
    expect(rows.length).toBeGreaterThanOrEqual(markers('src/shared/i18n/de.ts'));
    expect(markers('src/shared/i18n/en.ts')).toBe(markers('src/shared/i18n/de.ts'));
    for (const row of rows) expect(row.split(' | ')).toHaveLength(4);
    expect(list).toMatch(/\| `confirmations\.exportCleartext` +\| EXPORTIEREN +\| EXPORT +\|/u);
    expect(list).toMatch(
      /\| `confirmations\.exportPrivateKey` +\| PRIVATEN SCHLÜSSEL EXPORTIEREN +\| EXPORT PRIVATE KEY +\|/u,
    );
  });

  it('zeigt Bausteine als Text und listet jeden Baustein, den eine Aussage einsetzt', () => {
    const list = readFileSync('docs/i18n-sicherheitsaussagen.md', 'utf8');
    const [statements = '', parts = ''] = list.split('\n## Bausteine\n');
    const rows = statements.split('\n').filter((line) => /^\| \d+ +\| `/u.test(line));
    const listed = new Set(
      parts
        .split('\n')
        .map((line) => /^\| `([\w.]+)` /u.exec(line)?.[1])
        .filter((name) => name !== undefined),
    );

    // A statement that is only a constant's name would hide its text from the review.
    for (const row of rows) {
      for (const text of row.split(' | ').slice(2)) {
        expect(text.replace(/ +\|?$/u, '')).not.toMatch(/^`[A-Za-z_]+`$/u);
      }
    }
    // Every constant a statement interpolates has its text in the Bausteine section.
    for (const [, name = ''] of statements.matchAll(/\$\{([A-Z][A-Z0-9]*_[A-Z0-9_]+)/gu)) {
      const found = [...listed].filter((part) => part === name || part.startsWith(`${name}.`));
      expect(found, name).not.toHaveLength(0);
    }
    expect(listed).toContain('FILE_UNCHANGED');
    expect(listed).toContain('UNLOCK_RESTART_HINTS.password');
    expect(parts).toMatch(
      /\| `FILE_UNCHANGED` +\| Die Datei wurde nicht verändert\. +\| The file has not been changed\. +\|/u,
    );
  });
});
