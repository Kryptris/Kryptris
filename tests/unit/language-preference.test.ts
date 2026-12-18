import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LANGUAGE_PREFERENCE_FILE,
  loadStoredLanguage,
  readLanguagePreference,
  resolveStartupLanguage,
  settleFirstLanguage,
  switchLanguage,
  systemLanguages,
  writeLanguagePreference,
  type LanguagePreferenceFs,
} from '../../src/main/language-preference';
import { VaultaError } from '../../src/shared/errors';
import { getLanguage, setLanguage } from '../../src/shared/i18n';

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function sessionFolder(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kryptris-language-'));
  folders.push(folder);
  return folder;
}

function writeRaw(folder: string, content: string): void {
  fs.writeFileSync(path.join(folder, LANGUAGE_PREFERENCE_FILE), content);
}

/** Records every file operation and fails the ones the test asks for. */
function recordingFs(fail: { write?: boolean; rename?: boolean; read?: string } = {}) {
  const operations: string[] = [];
  const fake: LanguagePreferenceFs = {
    readFileSync: () => {
      throw Object.assign(new Error('unreadable'), { code: fail.read ?? 'ENOENT' });
    },
    writeFileSync: ((file: string, data: string, options: { mode: number }) => {
      operations.push(`write ${file} ${data.trim()} ${options.mode.toString(8)}`);
      if (fail.write === true) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    }) as LanguagePreferenceFs['writeFileSync'],
    renameSync: ((from: string, to: string) => {
      operations.push(`rename ${from} ${to}`);
      if (fail.rename === true) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }) as LanguagePreferenceFs['renameSync'],
  };
  return { fake, operations };
}

describe('Sprachdatei (ADR 0013)', () => {
  it('liest eine gespeicherte Sprache', () => {
    const folder = sessionFolder();
    writeRaw(folder, '{"version":1,"language":"en"}\n');
    expect(readLanguagePreference(folder)).toBe('en');
  });

  it.each([
    ['fehlende Datei', null],
    ['beschädigtes JSON', '{"version":1,"language":'],
    ['unbekannte Sprache', '{"version":1,"language":"fr"}'],
    ['unbekannte Version', '{"version":2,"language":"en"}'],
    ['falscher Typ', '["en"]'],
    ['null', 'null'],
  ])('ergibt bei %s keine gespeicherte Sprache', (_case, content) => {
    const folder = sessionFolder();
    if (content !== null) writeRaw(folder, content);
    expect(readLanguagePreference(folder)).toBeNull();
  });

  it.each(['EBUSY', 'EPERM', 'EACCES'])(
    'meldet eine gesperrte Datei (%s) als Fehler statt als fehlende Sprache',
    (code) => {
      const { fake } = recordingFs({ read: code });
      expect(() => readLanguagePreference(sessionFolder(), fake)).toThrow(
        expect.objectContaining({ code }),
      );
    },
  );

  it('schreibt atomar mit 0o600 und nur in den angegebenen Ordner', () => {
    const { fake, operations } = recordingFs();
    const folder = path.join('C:', 'Benutzer', 'Test', 'Kryptris');
    const file = path.join(folder, LANGUAGE_PREFERENCE_FILE);

    writeLanguagePreference(folder, 'en', fake);

    expect(operations).toEqual([
      `write ${file}.tmp {"version":1,"language":"en"} 600`,
      `rename ${file}.tmp ${file}`,
    ]);
  });

  it('legt keinen fehlenden Ordner an', () => {
    const missing = path.join(sessionFolder(), 'fehlt');
    expect(() => writeLanguagePreference(missing, 'de')).toThrow();
    expect(fs.existsSync(missing)).toBe(false);
  });

  it('liest zurück, was es geschrieben hat', () => {
    const folder = sessionFolder();
    writeLanguagePreference(folder, 'en');
    expect(readLanguagePreference(folder)).toBe('en');
    expect(fs.readdirSync(folder)).toEqual([LANGUAGE_PREFERENCE_FILE]);
  });
});

describe('Sprache beim Start (ADR 0013, D6)', () => {
  const detectNever = () => {
    throw new Error('detection must not run');
  };

  it('nimmt eine gespeicherte Sprache und schreibt nichts', () => {
    expect(resolveStartupLanguage({ stored: 'en', holdsData: true, detect: detectNever })).toEqual({
      language: 'en',
      write: false,
    });
  });

  it('lässt ein Update von 2.0 mit Tresordaten deutsch, auch unter englischem Windows', () => {
    expect(resolveStartupLanguage({ stored: null, holdsData: true, detect: detectNever })).toEqual({
      language: 'de',
      write: true,
    });
  });

  it.each([
    [['de-AT', 'en-US'], 'de'],
    [['de'], 'de'],
    [['DE-de'], 'de'],
    [['en-US', 'de-DE'], 'en'],
    [['fr-CA', 'de-DE'], 'en'],
    [[], 'en'],
    [[''], 'en'],
  ])('erkennt beim ersten Start aus %j die Sprache %s', (detected, expected) => {
    expect(
      resolveStartupLanguage({ stored: null, holdsData: false, detect: () => detected }),
    ).toEqual({ language: expected, write: true });
  });

  it('nimmt Englisch, wenn die Erkennung scheitert', () => {
    expect(
      resolveStartupLanguage({
        stored: null,
        holdsData: false,
        detect: () => {
          throw new Error('no languages');
        },
      }),
    ).toEqual({ language: 'en', write: true });
  });

  it('fällt von einer leeren oder scheiternden Windows-Liste auf das Gebietsschema zurück', () => {
    expect(
      systemLanguages({ getPreferredSystemLanguages: () => ['de-CH'], getLocale: () => 'en' }),
    ).toEqual(['de-CH']);
    expect(
      systemLanguages({ getPreferredSystemLanguages: () => [], getLocale: () => 'de' }),
    ).toEqual(['de']);
    expect(
      systemLanguages({
        getPreferredSystemLanguages: () => {
          throw new Error('unsupported');
        },
        getLocale: () => 'de',
      }),
    ).toEqual(['de']);
    expect(
      systemLanguages({
        getPreferredSystemLanguages: () => [],
        getLocale: () => {
          throw new Error('not ready');
        },
      }),
    ).toEqual([]);
  });
});

describe('Verdrahtung in Main (ADR 0013)', () => {
  const english = { getPreferredSystemLanguages: () => ['en-GB'], getLocale: () => 'en-GB' };

  it('setzt eine gespeicherte Sprache und --lang für Chromium', () => {
    const folder = sessionFolder();
    writeRaw(folder, '{"version":1,"language":"en"}');
    const appendSwitch = vi.fn();

    expect(loadStoredLanguage(folder, { appendSwitch }, vi.fn())).toBe('stored');

    expect(getLanguage()).toBe('en');
    expect(appendSwitch).toHaveBeenCalledExactlyOnceWith('lang', 'en-US');
  });

  it('setzt ohne gespeicherte Sprache nichts', () => {
    const appendSwitch = vi.fn();
    const report = vi.fn();
    expect(loadStoredLanguage(sessionFolder(), { appendSwitch }, report)).toBe('missing');
    expect(getLanguage()).toBe('de');
    expect(appendSwitch).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('meldet eine nicht lesbare Datei und setzt nichts', () => {
    const appendSwitch = vi.fn();
    const report = vi.fn();
    const { fake } = recordingFs({ read: 'EBUSY' });

    expect(loadStoredLanguage(sessionFolder(), { appendSwitch }, report, fake)).toBe('unreadable');

    expect(getLanguage()).toBe('de');
    expect(appendSwitch).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'EBUSY' }));
  });

  it.each(['EBUSY', 'EPERM'])(
    'überschreibt eine kurz gesperrte Wahl (%s) nicht, auch nicht mit Tresordaten',
    (code) => {
      const folder = sessionFolder();
      writeRaw(folder, '{"version":1,"language":"en"}\n');
      fs.mkdirSync(path.join(folder, 'data'));
      fs.writeFileSync(path.join(folder, 'data', 'profile.json'), '{}');
      const locked: LanguagePreferenceFs = {
        ...fs,
        readFileSync: () => {
          throw Object.assign(new Error('locked'), { code });
        },
      };
      const report = vi.fn();

      const found = loadStoredLanguage(folder, { appendSwitch: vi.fn() }, report, locked);
      expect(found).toBe('unreadable');
      // As index.ts does in whenReady, with the real file system once the lock is gone.
      settleFirstLanguage(folder, 'unreadable', english, report);

      expect(getLanguage()).toBe('de');
      expect(fs.readFileSync(path.join(folder, LANGUAGE_PREFERENCE_FILE), 'utf8')).toBe(
        '{"version":1,"language":"en"}\n',
      );
      expect(readLanguagePreference(folder)).toBe('en');
    },
  );

  it('entscheidet den ersten Start einmal und speichert die Entscheidung', () => {
    const folder = sessionFolder();
    const report = vi.fn();

    settleFirstLanguage(folder, 'missing', english, report);

    expect(getLanguage()).toBe('en');
    expect(readLanguagePreference(folder)).toBe('en');
    expect(report).not.toHaveBeenCalled();
  });

  it('bleibt mit Tresordaten von 2.0 deutsch und speichert das', () => {
    const folder = sessionFolder();
    fs.mkdirSync(path.join(folder, 'data'));
    fs.writeFileSync(path.join(folder, 'data', 'profile.json'), '{}');

    settleFirstLanguage(folder, 'missing', english, vi.fn());

    expect(getLanguage()).toBe('de');
    expect(readLanguagePreference(folder)).toBe('de');
  });

  it('meldet einen gescheiterten Schreibversuch und nutzt die Sprache trotzdem', () => {
    const { fake } = recordingFs({ rename: true });
    const report = vi.fn();

    settleFirstLanguage(sessionFolder(), 'missing', english, report, fake);

    expect(getLanguage()).toBe('en');
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'EBUSY' }));
  });

  it('schaltet erst nach dem Speichern um', () => {
    const folder = sessionFolder();
    switchLanguage(folder, 'en');
    expect(getLanguage()).toBe('en');
    expect(readLanguagePreference(folder)).toBe('en');
  });

  it('lässt die Sprache unverändert, wenn das Speichern scheitert', () => {
    setLanguage('en');
    const { fake } = recordingFs({ write: true });

    let caught: unknown;
    try {
      switchLanguage(sessionFolder(), 'de', fake);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(VaultaError);
    expect(caught).toMatchObject({
      code: 'INTERNAL',
      message: 'The language could not be saved.',
    });
    expect(getLanguage()).toBe('en');
  });
});
