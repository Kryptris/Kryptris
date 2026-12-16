import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

describe('package.json build', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    build: { files: string[]; electronLanguages: string[] };
  };

  it('packt nur, was Hauptprozess, Preload und Argon2-Worker zur Laufzeit laden', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@simplewebauthn/server',
      '@zxcvbn-ts/core',
      '@zxcvbn-ts/language-common',
      '@zxcvbn-ts/language-de',
      'hash-wasm',
      'jsqr',
      'papaparse',
      'qrcode',
      'zod',
    ]);
    expect(pkg.devDependencies).not.toHaveProperty('otpauth');
  });

  it('schließt nie Lizenz-, Hinweis-, Markdown- oder Quelldateien pauschal aus', () => {
    const exclusions = pkg.build.files.filter((pattern) => pattern.startsWith('!'));
    expect(exclusions.length).toBeGreaterThan(0);
    for (const pattern of exclusions) {
      expect(pattern).not.toMatch(/licen[cs]e|notice|third|copying|\.md|md[,}]|src/iu);
    }
  });

  it('liefert nur die deutschen und englischen Chromium-Sprachdateien aus', () => {
    expect(pkg.build.electronLanguages).toEqual(['de', 'en-US']);
  });
});
