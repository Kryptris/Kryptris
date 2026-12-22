import { describe, expect, it } from 'vitest';

import { PasswordGeneratorService } from '../../src/main/services/password-generator-service';
import { setLanguage } from '../../src/shared/i18n';
import type { PasswordGeneratorOptions } from '../../src/shared/models';

const defaults: PasswordGeneratorOptions = {
  mode: 'password',
  length: 32,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeSimilar: true,
  excludedCharacters: 'x',
  requiredCharacters: '!?',
  minimumUppercase: 3,
  minimumLowercase: 3,
  minimumNumbers: 3,
  minimumSymbols: 3,
  wordCount: 6,
  separator: '-',
  capitalizeWords: false,
  includeNumber: false,
};

describe('PasswordGeneratorService', () => {
  const service = new PasswordGeneratorService();

  it('erfuellt Laenge, Ausschluesse, Pflichtzeichen und Mindestanzahlen', () => {
    const generated = service.generate(defaults);
    expect(generated.value).toHaveLength(32);
    expect(generated.value).toContain('!');
    expect(generated.value).toContain('?');
    expect(generated.value).not.toMatch(/[Il1O0ox]/u);
    expect(generated.value.match(/[A-Z]/gu)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(generated.value.match(/[a-z]/gu)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(generated.value.match(/[0-9]/gu)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(generated.score).toBeGreaterThanOrEqual(0);
  });

  it('erzeugt ohne eine abgewählte Gruppe, deren Mindestanzahl der Dialog auf 0 setzt', () => {
    // So schickt der Dialog seine Standardoptionen, nachdem die Sonderzeichen abgewählt sind.
    const generated = service.generate({
      ...defaults,
      length: 20,
      excludedCharacters: '',
      requiredCharacters: '',
      minimumUppercase: 1,
      minimumLowercase: 1,
      minimumNumbers: 1,
      symbols: false,
      minimumSymbols: 0,
    });
    expect(generated.value).toMatch(/^[A-Za-z0-9]{20}$/u);
  });

  it('erzeugt lokale Passphrasen mit optionaler Zahl', () => {
    const generated = service.generate({
      ...defaults,
      mode: 'passphrase',
      wordCount: 5,
      capitalizeWords: true,
      includeNumber: true,
    });
    const words = generated.value.split('-');
    expect(words).toHaveLength(5);
    expect(words.every((word) => /^\p{Lu}/u.test(word))).toBe(true);
    expect(generated.value).toMatch(/\d{2}/u);
  });

  it('setzt die Wörter ohne Trennzeichen direkt hintereinander', () => {
    const generated = service.generate({
      ...defaults,
      mode: 'passphrase',
      wordCount: 12,
      separator: '',
      includeNumber: false,
    });
    expect(generated.value).toMatch(/^[a-zäöüß]+$/u);
    expect(generated.value.length).toBeGreaterThanOrEqual(12 * 3);
  });

  it('weist widerspruechliche Regeln zurueck', () => {
    expect(() =>
      service.generate({ ...defaults, excludedCharacters: '!', requiredCharacters: '!' }),
    ).toThrow(/ausgeschlossen/u);
  });

  it('erzeugt Passwörter mit der kürzesten und der größten erlaubten Länge', () => {
    const options = {
      ...defaults,
      requiredCharacters: '',
      minimumUppercase: 1,
      minimumLowercase: 1,
      minimumNumbers: 1,
      minimumSymbols: 1,
    };
    expect(service.generate({ ...options, length: 8 }).value).toHaveLength(8);
    expect(service.generate({ ...options, length: 256 }).value).toHaveLength(256);
  });

  const refusals: [string, Partial<PasswordGeneratorOptions>, string, string][] = [
    [
      'eine zu kurze Länge',
      { length: 7 },
      'Die Passwortlänge muss zwischen 8 und 256 Zeichen liegen.',
      'The password length must be between 8 and 256 characters.',
    ],
    [
      'eine zu große Länge',
      { length: 257 },
      'Die Passwortlänge muss zwischen 8 und 256 Zeichen liegen.',
      'The password length must be between 8 and 256 characters.',
    ],
    [
      'eine zu große Mindestanzahl',
      { minimumUppercase: 21, length: 256 },
      'Die Mindestanzahl für Grossbuchstaben ist ungültig.',
      'The minimum for uppercase letters is invalid.',
    ],
    [
      'ein ausgeschlossenes Pflichtzeichen',
      { excludedCharacters: '!', requiredCharacters: '!' },
      'Ein zwingend erforderliches Zeichen wurde zugleich ausgeschlossen.',
      'A character that must be included is also excluded.',
    ],
    [
      'eine negative Mindestanzahl',
      { minimumUppercase: -1 },
      'Die Mindestanzahl für Grossbuchstaben ist ungültig.',
      'The minimum for uppercase letters is invalid.',
    ],
    [
      'eine Mindestanzahl für eine deaktivierte Gruppe',
      { lowercase: false },
      'Kleinbuchstaben sind deaktiviert, haben aber eine Mindestanzahl.',
      'Lowercase letters are turned off but have a minimum.',
    ],
    [
      'eine ganz ausgeschlossene Gruppe',
      { excludedCharacters: '23456789', excludeSimilar: true },
      'Alle verfügbaren Zahlen wurden ausgeschlossen.',
      'All available numbers are excluded.',
    ],
    [
      'keine Zeichengruppe',
      {
        uppercase: false,
        lowercase: false,
        numbers: false,
        symbols: false,
        minimumUppercase: 0,
        minimumLowercase: 0,
        minimumNumbers: 0,
        minimumSymbols: 0,
        requiredCharacters: '',
      },
      'Aktiviere mindestens eine Zeichengruppe oder gib erforderliche Zeichen an.',
      'Turn on at least one character set or enter characters that must be included.',
    ],
    [
      'zu viele Mindestzeichen für die Länge',
      { length: 8 },
      'Länge, Mindestanzahlen und zwingende Zeichen passen nicht zusammen.',
      'The length, the minimums and the characters that must be included do not fit together.',
    ],
    [
      'zu wenige Wörter',
      { mode: 'passphrase', wordCount: 2 },
      'Eine Passphrase muss aus 3 bis 12 Wörtern bestehen.',
      'A passphrase must consist of 3 to 12 words.',
    ],
    [
      'zu viele Wörter',
      { mode: 'passphrase', wordCount: 13 },
      'Eine Passphrase muss aus 3 bis 12 Wörtern bestehen.',
      'A passphrase must consist of 3 to 12 words.',
    ],
    [
      'ein zu langes Trennzeichen',
      { mode: 'passphrase', separator: '-'.repeat(5) },
      'Das Trennzeichen ist zu lang oder enthält Steuerzeichen.',
      'The separator is too long or contains control characters.',
    ],
  ];

  it.each(refusals)('weist %s auf Deutsch und auf Englisch zurück', (_case, change, de, en) => {
    expect(() => service.generate({ ...defaults, ...change })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT', message: de }),
    );
    setLanguage('en');
    expect(() => service.generate({ ...defaults, ...change })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT', message: en }),
    );
  });

  it('benennt die Stärke eines erzeugten Werts in der eingestellten Sprache', () => {
    setLanguage('en');
    expect(service.generate(defaults)).toMatchObject({
      score: 4,
      label: 'Very strong',
      crackTime: 'centuries',
    });
  });
});
