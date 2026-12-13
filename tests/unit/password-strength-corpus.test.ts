import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { PasswordStrength } from '../../src/main/services/password-strength';

/*
 * Regression corpus for the password-strength score. The fixture records what evaluatePassword
 * returned when it was last regenerated, including ratings that are known to be wrong; any
 * difference fails. After an intended change (for example a zxcvbn update) regenerate with:
 *
 *   pnpm exec cross-env KRYPTRIS_UPDATE_STRENGTH_CORPUS=1 vitest run tests/unit/password-strength-corpus.test.ts
 *
 * and review the diff of the fixture.
 */

interface CorpusEntry {
  class: string;
  password: string;
  userInputs?: string[];
  score: number;
}

interface Corpus {
  description: string;
  entries: CorpusEntry[];
}

const corpusPath = path.join(
  process.cwd(),
  'tests',
  'fixtures',
  'password-strength',
  'corpus.json',
);
const corpus = JSON.parse(readFileSync(corpusPath, 'utf8')) as Corpus;
const updateRequested = process.env.KRYPTRIS_UPDATE_STRENGTH_CORPUS === '1';

let evaluatePassword: (password: string, userInputs?: string[]) => PasswordStrength;

describe('Passwortstärke-Regressionskorpus', () => {
  beforeAll(async () => {
    // zxcvbn rates years and dates relative to the current year and reads it once while it is
    // loaded. A fixed clock keeps the recorded scores independent of the day the test runs.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-01T12:00:00.000Z') });
    ({ evaluatePassword } = await import('../../src/main/services/password-strength'));
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  it('deckt alle Passwortklassen ohne Dubletten ab', () => {
    expect(corpus.entries.length).toBeGreaterThanOrEqual(150);
    expect(corpus.entries.length).toBeLessThanOrEqual(250);
    expect(
      new Set(corpus.entries.map((entry) => JSON.stringify([entry.password, entry.userInputs]))),
    ).toHaveLength(corpus.entries.length);
    expect([...new Set(corpus.entries.map((entry) => entry.class))].sort()).toEqual([
      'diceware-en',
      'dictionary-de',
      'dictionary-de-leet',
      'generator-20',
      'keyboard-walk-qwerty',
      'keyboard-walk-qwertz',
      'passphrase',
      'pattern',
      'random-16',
      'random-32',
      'short-weak',
      'token',
      'user-inputs',
      'wifi-hex-63',
      'word-year-symbol',
    ]);
    expect(corpus.entries.map((entry) => entry.password)).toEqual(
      expect.arrayContaining(['yxcvbnm,.-', 'poiuztrewq', '1qay2wsx3edc', 'Afar1992#']),
    );
    for (const entry of corpus.entries) {
      expect([0, 1, 2, 3, 4]).toContain(entry.score);
    }
  });

  it('bewertet jedes Passwort mit dem aufgezeichneten Score', async () => {
    const rated = corpus.entries.map((entry) => ({
      ...entry,
      score: evaluatePassword(entry.password, entry.userInputs ?? []).score,
    }));

    if (updateRequested) {
      const prettier = await import('prettier');
      const formatted = await prettier.format(JSON.stringify({ ...corpus, entries: rated }), {
        ...(await prettier.resolveConfig(corpusPath)),
        filepath: corpusPath,
      });
      writeFileSync(corpusPath, formatted, 'utf8');
      return;
    }

    const changed = rated.flatMap((entry, index) => {
      const recorded = corpus.entries[index]!.score;
      return entry.score === recorded
        ? []
        : [`${entry.class} ${JSON.stringify(entry.password)}: ${recorded} -> ${entry.score}`];
    });
    expect(changed).toEqual([]);
  });
});
