import { readFileSync } from 'node:fs';

import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

import {
  catalogue,
  getLanguage,
  LANGUAGES,
  type Messages,
  messages,
  setLanguage,
  subscribeLanguage,
} from '../../src/shared/i18n';
import { pluralFor } from '../../src/shared/i18n/shape';

type Tree = string | ((...args: never[]) => string) | { readonly [key: string]: Tree };

/** Every leaf by its dotted path: 'text' with its {slots}, or 'function' with its arity. */
function leaves(node: Tree, prefix = ''): Map<string, string> {
  if (typeof node === 'string') {
    const slots = [...node.matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();
    return new Map([[prefix, `text {${slots.join(',')}}`]]);
  }
  if (typeof node === 'function') return new Map([[prefix, `function/${String(node.length)}`]]);
  return new Map(
    Object.entries(node).flatMap(([key, child]) => [
      ...leaves(child, prefix === '' ? key : `${prefix}.${key}`),
    ]),
  );
}

/** What differs between two catalogues: missing or extra keys, kinds, arities and slots. */
function differences(reference: Tree, other: Tree): string[] {
  const expected = leaves(reference);
  const actual = leaves(other);
  return [
    ...[...expected]
      .filter(([path, kind]) => actual.get(path) !== kind)
      .map(([path, kind]) => `${path}: ${kind} ≠ ${actual.get(path) ?? 'fehlt'}`),
    ...[...actual.keys()].filter((path) => !expected.has(path)).map((path) => `${path}: zu viel`),
  ];
}

function emptyTexts(node: Tree, prefix = ''): string[] {
  if (typeof node === 'string') return node.trim() === '' ? [prefix] : [];
  if (typeof node === 'function') return [];
  return Object.entries(node).flatMap(([key, child]) =>
    emptyTexts(child, prefix === '' ? key : `${prefix}.${key}`),
  );
}

/** Every text by its dotted path; functions are called with a placeholder for each parameter. */
function texts(node: Tree, prefix = ''): Map<string, string> {
  if (typeof node === 'string') return new Map([[prefix, node]]);
  if (typeof node === 'function') {
    try {
      const text = (node as (...args: string[]) => unknown)(
        ...Array.from({ length: node.length }, () => 'X'),
      );
      return typeof text === 'string' ? new Map([[prefix, text]]) : new Map<string, string>();
    } catch {
      return new Map<string, string>();
    }
  }
  return new Map(
    Object.entries(node).flatMap(([key, child]) => [
      ...texts(child, prefix === '' ? key : `${prefix}.${key}`),
    ]),
  );
}

const SECURITY_MARKER = '// Sicherheitsaussage';

/** The key paths that carry the security-statement marker, and how many markers the file has. */
function securityStatements(file: string): { readonly paths: string[]; readonly markers: number } {
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const paths: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const comments = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
      if (comments.some((range) => text.slice(range.pos, range.end) === SECURITY_MARKER)) {
        const names: string[] = [];
        for (let current: ts.Node | undefined = node; current; current = current.parent) {
          if (ts.isPropertyAssignment(current) || ts.isShorthandPropertyAssignment(current)) {
            names.unshift(current.name.getText().replace(/^'|'$/gu, ''));
          }
        }
        paths.push(names.join('.'));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { paths: paths.sort(), markers: text.split(SECURITY_MARKER).length - 1 };
}

describe('Sprachkataloge', () => {
  it('haben dieselben Schlüssel, Parameter und Platzhalter wie der deutsche', () => {
    for (const language of LANGUAGES) {
      expect(differences(catalogue('de'), catalogue(language)), language).toEqual([]);
    }
  });

  it('erkennen fehlende und zusätzliche Schlüssel, Parameter und Platzhalter', () => {
    // Guards the comparison itself: a broken walk would let every catalogue pass.
    const reference = { a: 'Text {name}', b: { c: (count: number) => String(count) } };
    expect(differences(reference, { a: 'Text {other}', b: { c: () => '', d: 'neu' } })).toEqual([
      'a: text {name} ≠ text {other}',
      'b.c: function/1 ≠ function/0',
      'b.d: zu viel',
    ]);
    expect(differences(reference, { a: 'Text {name}' })).toEqual(['b.c: function/1 ≠ fehlt']);
  });

  it('lassen fehlende, zusätzliche und anders typisierte Schlüssel nicht kompilieren', () => {
    // pnpm typecheck fails if one of these lines compiles: en.ts is typed the same way.
    const { meta, common } = catalogue('en');
    // @ts-expect-error A key is missing.
    const missing: Messages = { meta, common: { cancel: common.cancel, retry: common.retry } };
    // @ts-expect-error A key is extra.
    const extra: Messages = { meta, common: { ...common, unknown: 'Unknown' } };
    const otherParameter = { ...common, entryCount: (count: string) => count };
    // @ts-expect-error A parameter has another type.
    const parameter: Messages = { meta, common: otherParameter };
    // @ts-expect-error A parameter of the German text has the wrong type at the call site.
    expect(() => messages().common.entryCount('2')).not.toThrow();
    // @ts-expect-error German and English need the singular form "one".
    expect(pluralFor<'one'>('en-GB')(1, { other: 'entries' })).toBe('entries');
    expect([missing, extra, parameter]).toHaveLength(3);
  });

  it('enthalten keine leeren Texte', () => {
    for (const language of LANGUAGES) expect(emptyTexts(catalogue(language)), language).toEqual([]);
  });

  it('beschreiben ihre Sprache vollständig', () => {
    const shipped = (
      JSON.parse(readFileSync('package.json', 'utf8')) as {
        build: { electronLanguages: string[] };
      }
    ).build.electronLanguages;
    for (const language of LANGUAGES) {
      const { meta } = catalogue(language);
      expect(meta.endonym.trim(), language).not.toBe('');
      expect(Intl.DateTimeFormat.supportedLocalesOf([meta.locale]), language).toEqual([
        meta.locale,
      ]);
      expect(meta.locale.split('-')[0], language).toBe(language);
      // Only the Chromium language packs in the package exist at run time.
      expect(shipped, language).toContain(meta.chromiumLang);
    }
  });

  it('bilden die Mehrzahl nach der Sprache', () => {
    const counts = [0, 1, 2, 1000];
    expect(counts.map((count) => catalogue('de').common.entryCount(count))).toEqual([
      '0 Einträge',
      '1 Eintrag',
      '2 Einträge',
      '1.000 Einträge',
    ]);
    expect(counts.map((count) => catalogue('en').common.entryCount(count))).toEqual([
      '0 entries',
      '1 entry',
      '2 entries',
      '1,000 entries',
    ]);
  });

  it('beschriften eine einzelne Zahl nach ihrer Mehrzahl, deutsch wie bisher', () => {
    const tiles = (language: 'de' | 'en', count: number) => {
      const { common, dataQuality } = catalogue(language);
      return [
        common.figure(count),
        dataQuality.duplicates.summary.checked(count),
        dataQuality.duplicates.summary.pairs(count),
        dataQuality.quality.summary.checked(count),
        dataQuality.quality.summary.findings(count),
      ];
    };
    expect(tiles('de', 1)).toEqual([
      '1',
      'aktive Einträge geprüft',
      'mögliche Paare',
      'Einträge geprüft',
      'Befunde',
    ]);
    expect(tiles('de', 2345)).toEqual([
      '2345',
      'aktive Einträge geprüft',
      'mögliche Paare',
      'Einträge geprüft',
      'Befunde',
    ]);
    expect(tiles('en', 1)).toEqual([
      '1',
      'active entry checked',
      'possible pair',
      'entry checked',
      'finding',
    ]);
    expect(tiles('en', 2345)).toEqual([
      '2,345',
      'active entries checked',
      'possible pairs',
      'entries checked',
      'findings',
    ]);
  });

  it('markieren dieselben Sicherheitsaussagen in jeder Sprache', () => {
    const german = securityStatements('src/shared/i18n/de.ts');
    const english = securityStatements('src/shared/i18n/en.ts');

    // Every marker stands directly above a key, and both catalogues mark the same keys.
    expect(german.paths).toHaveLength(german.markers);
    expect(english.paths).toHaveLength(english.markers);
    expect(english.paths).toEqual(german.paths);
    expect(german.paths).toEqual(
      expect.arrayContaining([
        'settings.autoLock.onSystemLock.description',
        'settings.windowsHello.lead',
        'settings.storage.description',
        'dataQuality.fix.description',
        'confirmations.exportCleartext',
        'transfer.export.unprotected.message',
        // The same completeness warning after a backup, on the Export tab and the backup page.
        'transfer.export.skippedTitle',
        'transfer.export.backupIncomplete',
        'backup.session.notIncludedTitle',
        'backup.created.notIncluded',
        'backup.restore.warning',
        'auditLog.description',
        'help.offline.message',
        'help.recovery.steps',
      ]),
    );
  });

  it('übersetzen „Anmeldedaten“ und „Autostart“ überall mit demselben Begriff', () => {
    const english = texts(catalogue('en'));
    const terms = [
      { german: /Anmeldedaten/u, english: /\blogin details\b/iu },
      { german: /Autostart/u, english: /\bwith Windows\b/u },
    ];
    const found = [...texts(catalogue('de'))].flatMap(([path, text]) =>
      terms.filter((term) => term.german.test(text)).map((term) => ({ path, term })),
    );
    expect(found.length).toBeGreaterThanOrEqual(3);
    for (const { path, term } of found) expect(english.get(path), path).toMatch(term.english);
  });

  it('nennen in einem ganzen Satz, was die Seitenleiste nicht laden konnte', () => {
    const cases = [['tags'], ['folders', 'savedViews'], ['folders', 'tags', 'savedViews']] as const;
    expect(cases.map((failures) => catalogue('de').loadFailures(failures))).toEqual([
      'Tags konnten nicht geladen werden.',
      'Ordner und Ansichten konnten nicht geladen werden.',
      'Ordner, Tags und Ansichten konnten nicht geladen werden.',
    ]);
    expect(cases.map((failures) => catalogue('en').loadFailures(failures))).toEqual([
      'Tags could not be loaded.',
      'Folders and views could not be loaded.',
      'Folders, tags and views could not be loaded.',
    ]);
  });
});

describe('aktuelle Sprache', () => {
  it('ist ohne Wahl Deutsch', () => {
    expect(getLanguage()).toBe('de');
    expect(messages()).toBe(catalogue('de'));
  });

  it('wechselt die Texte und benachrichtigt nur bei einer Änderung', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLanguage(listener);

    setLanguage('en');
    setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(messages().common.cancel).toBe('Cancel');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setLanguage('de');
    expect(messages().common.cancel).toBe('Abbrechen');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('steht nach jedem Test wieder auf Deutsch', () => {
    // tests/setup.ts resets the language, so a test that switches cannot leak English.
    setLanguage('en');
    expect(getLanguage()).toBe('en');
  });

  it('beginnt den folgenden Test auf Deutsch', () => {
    expect(getLanguage()).toBe('de');
  });
});
