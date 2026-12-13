import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as NodeCrypto from 'node:crypto';

/** Exposes the HMAC key of the memo without changing any result. */
vi.mock('node:crypto', async (importOriginal) => {
  const original = await importOriginal<typeof NodeCrypto>();
  return { ...original, createHmac: vi.fn(original.createHmac) };
});

import { createHmac } from 'node:crypto';

import { PasswordGeneratorService } from '../../src/main/services/password-generator-service';
import { createRealisticBenchmarkEntries } from '../../src/main/services/performance-benchmark-realistic-fixture';
import {
  clearPasswordStrengthMemo,
  evaluatePassword,
  evaluatePasswordUncached,
  PASSWORD_STRENGTH_MEMO_LIMIT,
} from '../../src/main/services/password-strength';
import { SecurityCheckService } from '../../src/main/services/security-check-service';

describe('evaluatePassword', () => {
  // These walks only rate as weak when the keyboard graphs reach zxcvbn in the shape it expects.
  // With @zxcvbn-ts/language-common 4.1.2 they arrived wrapped and all three scored 3 ("Stark").
  it.each(['yxcvbnm,.-', 'poiuztrewq', '1qay2wsx3edc'])(
    'bewertet den QWERTZ-Tastaturlauf %s nicht als stark',
    (password) => {
      const strength = evaluatePassword(password);

      expect(strength.score).toBeLessThanOrEqual(2);
      expect(['Sehr schwach', 'Schwach', 'Ausreichend']).toContain(strength.label);
    },
  );

  it.each([
    ['yxcvbnm,.-', 'vn,x.my-cb'],
    ['poiuztrewq', 'ztqpwoieur'],
  ])('bewertet %s schwächer als dieselben Zeichen ohne Tastaturmuster (%s)', (walk, shuffled) => {
    expect([...shuffled].sort()).toEqual([...walk].sort());
    expect(evaluatePassword(walk).score).toBeLessThan(evaluatePassword(shuffled).score);
  });

  it('erkennt auch Läufe mit Umschalttaste und auf dem US-Layout', () => {
    expect(evaluatePassword('QWERTZUIOP').score).toBeLessThanOrEqual(1);
    // Both run over keys that only neighbour each other on the US layout and are in no word
    // list, so they score 3 when only the QWERTZ graph reaches zxcvbn. 'zxcvbnm,./' would not
    // show that: it is a listed password and scores 1 without any graph.
    expect(evaluatePassword('tyuiop[]\\').score).toBeLessThanOrEqual(1);
    expect(evaluatePassword('`1234567890-=').score).toBeLessThanOrEqual(1);
  });

  it('bewertet ein langes Zufallspasswort weiterhin als sehr stark', () => {
    expect(evaluatePassword('kT9#mQ2$vL8@xR4&pW6z')).toEqual({
      score: 4,
      label: 'Sehr stark',
      crackTime: 'Jahrhunderte',
    });
  });
});

describe('Passwortstärke-Memo', () => {
  const check = vi.spyOn(ZxcvbnFactory.prototype, 'check');

  beforeEach(() => {
    clearPasswordStrengthMemo();
    check.mockClear();
    vi.mocked(createHmac).mockClear();
  });

  afterEach(() => {
    check.mockReset();
  });

  it('bewertet dasselbe Passwort mit denselben Zusatzangaben nur einmal', () => {
    const first = evaluatePassword('Sommer2019!', ['Bank', 'anna@example.invalid']);
    const second = evaluatePassword('Sommer2019!', ['Bank', 'anna@example.invalid']);
    // Blank inputs never reach the evaluator, so they are not part of the key either.
    const third = evaluatePassword('Sommer2019!', ['Bank', '  ', 'anna@example.invalid', '']);

    expect(check).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it.each([
    ['anderen Zusatzangaben', ['Sommer2019!', ['Bank']], ['Sommer2019!', ['Sommer']]],
    ['fehlenden Zusatzangaben', ['Sommer2019!', ['Bank']], ['Sommer2019!', []]],
    ['anderer Reihenfolge', ['geheim', ['a', 'b']], ['geheim', ['b', 'a']]],
    ['verschobener Grenze zwischen Angaben', ['geheim', ['ab', 'c']], ['geheim', ['a', 'bc']]],
    ['verschobener Grenze zum Passwort', ['geheim1', ['2']], ['geheim', ['12']]],
    ['zusammengefügten Angaben', ['geheim', ['a', 'b']], ['geheim', ['ab']]],
  ] as [string, [string, string[]], [string, string[]]][])(
    'bewertet bei %s erneut',
    (_name, left, right) => {
      evaluatePassword(...left);
      evaluatePassword(...right);

      expect(check).toHaveBeenCalledTimes(2);
    },
  );

  it('liefert für die Zusatzangaben das Ergebnis der eigenen Bewertung', () => {
    const plain = evaluatePassword('Mustermann1984');
    const withName = evaluatePassword('Mustermann1984', ['Mustermann']);

    expect(withName.score).toBeLessThan(plain.score);
    expect(evaluatePassword('Mustermann1984')).toEqual(plain);
    expect(evaluatePassword('Mustermann1984', ['Mustermann'])).toEqual(withName);
  });

  it('liefert mit und ohne Memo dasselbe Ergebnis', () => {
    for (const [password, inputs] of [
      ['kT9#mQ2$vL8@xR4&pW6z', []],
      ['yxcvbnm,.-', ['Tastatur']],
      ['Sommer2019!', ['Sommer', 'anna@example.invalid', 'https://bank.example.invalid']],
      ['', []],
    ] as [string, string[]][]) {
      const expected = evaluatePasswordUncached(password, inputs);

      expect(evaluatePassword(password, inputs)).toEqual(expected);
      expect(evaluatePassword(password, inputs)).toEqual(expected);
    }
  });

  it('lässt den Sicherheitsbericht unverändert', () => {
    const entries = createRealisticBenchmarkEntries(100);
    const options = { now: new Date('2030-01-01T12:00:00.000Z') };
    const service = new SecurityCheckService();

    const cold = service.scan(entries, options);
    const evaluations = check.mock.calls.length;
    const warm = service.scan(entries, options);

    expect(evaluations).toBeGreaterThan(90);
    expect(check).toHaveBeenCalledTimes(evaluations);
    expect(warm).toEqual(cold);
    clearPasswordStrengthMemo();
    expect(service.scan(entries, options)).toEqual(cold);
    expect(check).toHaveBeenCalledTimes(evaluations * 2);
  });

  it('gibt jedem Aufrufer ein eigenes Ergebnisobjekt', () => {
    const first = evaluatePassword('Sommer2019!');
    const expected = { ...first };
    first.score = -1;
    first.label = 'verändert';

    expect(evaluatePassword('Sommer2019!')).toEqual(expected);
    expect(evaluatePassword('Sommer2019!')).not.toBe(evaluatePassword('Sommer2019!'));
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('verwirft beim Leeren alle Bewertungen', () => {
    const memo = memoMap();
    evaluatePassword('Sommer2019!', ['Bank']);
    evaluatePassword('Winter2020?');
    expect(memo.size).toBe(3);

    clearPasswordStrengthMemo();
    // Not merely unreachable under a new key: nothing derived from a secret stays in memory.
    expect(memo.size).toBe(0);
    evaluatePassword('Sommer2019!', ['Bank']);
    evaluatePassword('Winter2020?');

    expect(check).toHaveBeenCalledTimes(5);
    expect(memo.size).toBe(2);
  });

  it('legt nur HMAC-Werte und Bewertungen ab, kein Passwort und keine Zusatzangabe', () => {
    const memo = memoMap();
    evaluatePassword('Sommer2019!', ['Bank', 'anna@example.invalid']);

    expect(memo.size).toBe(2);
    for (const [key, value] of memo) {
      // A base64 SHA-256 tag and nothing else.
      expect(key).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(Object.keys(value as object).sort()).toEqual(['crackTime', 'label', 'score']);
    }
    const stored = JSON.stringify([...memo]);
    for (const secret of ['Sommer2019!', 'Sommer', 'Bank', 'anna@example.invalid']) {
      expect(stored).not.toContain(secret);
    }
  });

  it('überschreibt beim Leeren den alten Schlüssel und verwendet einen neuen', () => {
    evaluatePassword('Sommer2019!');
    // The buffer the memo itself holds, not a copy: clearing must zero exactly this one.
    const oldKey = vi.mocked(createHmac).mock.calls[0]?.[1] as Buffer;
    const before = Buffer.from(oldKey);

    clearPasswordStrengthMemo();
    evaluatePassword('Sommer2019!');
    const after = Buffer.from(vi.mocked(createHmac).mock.calls[1]?.[1] as Buffer);

    expect(before).toHaveLength(32);
    expect(before.equals(Buffer.alloc(32))).toBe(false);
    expect(oldKey.equals(Buffer.alloc(32))).toBe(true);
    expect(after).toHaveLength(32);
    expect(after.equals(before)).toBe(false);
    expect(after.equals(Buffer.alloc(32))).toBe(false);
  });

  it('bleibt begrenzt und beginnt an der Obergrenze von vorn', () => {
    check.mockReturnValue({
      score: 4,
      crackTimes: { offlineSlowHashingXPerSecond: { display: 'synthetisch' } },
    } as ReturnType<ZxcvbnFactory['check']>);
    for (let index = 0; index < PASSWORD_STRENGTH_MEMO_LIMIT; index += 1) {
      evaluatePassword(`synthetisch-${index}`);
    }
    evaluatePassword('synthetisch-0');
    expect(check).toHaveBeenCalledTimes(PASSWORD_STRENGTH_MEMO_LIMIT);

    evaluatePassword('eins-zu-viel');
    evaluatePassword('synthetisch-0');

    expect(check).toHaveBeenCalledTimes(PASSWORD_STRENGTH_MEMO_LIMIT + 2);
  });

  it('nimmt Werte des Generators nicht auf', () => {
    const generated = new PasswordGeneratorService().generate({
      mode: 'password',
      length: 24,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeSimilar: false,
      excludedCharacters: '',
      requiredCharacters: '',
      minimumUppercase: 1,
      minimumLowercase: 1,
      minimumNumbers: 1,
      minimumSymbols: 1,
      wordCount: 6,
      separator: '-',
      capitalizeWords: false,
      includeNumber: false,
    });
    expect(check).toHaveBeenCalledTimes(1);
    expect(createHmac).not.toHaveBeenCalled();

    expect(evaluatePassword(generated.value)).toEqual({
      score: generated.score,
      label: generated.label,
      crackTime: generated.crackTime,
    });
    expect(check).toHaveBeenCalledTimes(2);
  });
});

/**
 * The memo's own Map, found through the rating a probe call stores in it. The module does not
 * export it; the tests still have to see that it is emptied and what it holds.
 */
function memoMap(): Map<string, unknown> {
  const set = vi.spyOn(Map.prototype, 'set');
  try {
    evaluatePassword('Memo-Sonde-7!');
    const index = set.mock.calls.findIndex(
      ([key, value]) =>
        typeof key === 'string' &&
        typeof value === 'object' &&
        value !== null &&
        'crackTime' in value,
    );
    const memo: unknown = set.mock.contexts[index];
    if (!(memo instanceof Map)) throw new Error('Das Memo wurde nicht gefunden.');
    return memo as Map<string, unknown>;
  } finally {
    set.mockRestore();
  }
}
