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

  it('beschriften eine einzelne Zahl nach ihrer Mehrzahl', () => {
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
      'aktiver Eintrag geprüft',
      'mögliches Paar',
      'Eintrag geprüft',
      'Befund',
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

  it('setzen Zahl und Wort in Einzahl und Mehrzahl zusammen', () => {
    // German shows these counts unformatted, as it always has; English formats them.
    const counts = [0, 1, 2, 1000];
    const texts: readonly [
      (messages: Messages, count: number) => string,
      readonly string[],
      readonly string[],
    ][] = [
      [
        (m, n) => m.workspace.vaultPicker.counts(n, 0),
        [
          '0 Einträge · 0 im Papierkorb',
          '1 Eintrag · 0 im Papierkorb',
          '2 Einträge · 0 im Papierkorb',
          '1000 Einträge · 0 im Papierkorb',
        ],
        [
          '0 entries · 0 in the trash',
          '1 entry · 0 in the trash',
          '2 entries · 0 in the trash',
          '1,000 entries · 0 in the trash',
        ],
      ],
      [
        (m, n) => m.workspace.tagEntriesUpdated(n),
        [
          '0 Einträge aktualisiert',
          '1 Eintrag aktualisiert',
          '2 Einträge aktualisiert',
          '1000 Einträge aktualisiert',
        ],
        ['0 entries updated', '1 entry updated', '2 entries updated', '1,000 entries updated'],
      ],
      [
        (m, n) => m.workspace.tagRemoved(n),
        [
          'Tag aus 0 Einträgen entfernt',
          'Tag aus 1 Eintrag entfernt',
          'Tag aus 2 Einträgen entfernt',
          'Tag aus 1000 Einträgen entfernt',
        ],
        [
          'Tag removed from 0 entries',
          'Tag removed from 1 entry',
          'Tag removed from 2 entries',
          'Tag removed from 1,000 entries',
        ],
      ],
      [
        (m, n) => m.vaultManager.summary(n, 0, '{changed}'),
        [
          '0 Einträge · 0 im Papierkorb · geändert {changed}',
          '1 Eintrag · 0 im Papierkorb · geändert {changed}',
          '2 Einträge · 0 im Papierkorb · geändert {changed}',
          '1000 Einträge · 0 im Papierkorb · geändert {changed}',
        ],
        [
          '0 entries · 0 in the trash · changed {changed}',
          '1 entry · 0 in the trash · changed {changed}',
          '2 entries · 0 in the trash · changed {changed}',
          '1,000 entries · 0 in the trash · changed {changed}',
        ],
      ],
      [
        (m, n) => m.entryDetail.totp.remaining(n),
        [
          '0 Sekunden verbleibend',
          '1 Sekunde verbleibend',
          '2 Sekunden verbleibend',
          '1000 Sekunden verbleibend',
        ],
        ['0 seconds left', '1 second left', '2 seconds left', '1,000 seconds left'],
      ],
      [
        (m, n) => m.entryDetail.lifecycle.interval(n, null),
        ['Alle 0 Tage', 'Jeden Tag', 'Alle 2 Tage', 'Alle 1000 Tage'],
        ['Every 0 days', 'Every day', 'Every 2 days', 'Every 1,000 days'],
      ],
      [
        (m, n) => m.security.live.integrityFindings(n),
        [
          'Die Integritätsprüfung hat 0 Befunde ergeben.',
          'Die Integritätsprüfung hat 1 Befund ergeben.',
          'Die Integritätsprüfung hat 2 Befunde ergeben.',
          'Die Integritätsprüfung hat 1000 Befunde ergeben.',
        ],
        [
          'The integrity check produced 0 findings.',
          'The integrity check produced 1 finding.',
          'The integrity check produced 2 findings.',
          'The integrity check produced 1,000 findings.',
        ],
      ],
      [
        (m, n) => m.security.live.breachScanFindings(n),
        [
          '0 betroffene Einträge wurden lokal erkannt.',
          '1 betroffener Eintrag wurde lokal erkannt.',
          '2 betroffene Einträge wurden lokal erkannt.',
          '1000 betroffene Einträge wurden lokal erkannt.',
        ],
        [
          '0 affected entries were found locally.',
          '1 affected entry was found locally.',
          '2 affected entries were found locally.',
          '1,000 affected entries were found locally.',
        ],
      ],
      [
        (m, n) => m.security.group.shown(0, n),
        [
          '0 von 0 Befunden angezeigt',
          '0 von 1 Befund angezeigt',
          '0 von 2 Befunden angezeigt',
          '0 von 1000 Befunden angezeigt',
        ],
        [
          '0 of 0 findings shown',
          '0 of 1 finding shown',
          '0 of 2 findings shown',
          '0 of 1,000 findings shown',
        ],
      ],
      [
        (m, n) => m.security.recovery.days(n),
        ['0 Tagen', '1 Tag', '2 Tagen', '1000 Tagen'],
        ['0 days', '1 day', '2 days', '1,000 days'],
      ],
      [
        (m, n) => m.security.integrity.findings(n),
        [
          '0 technische Befunde',
          '1 technischer Befund',
          '2 technische Befunde',
          '1000 technische Befunde',
        ],
        [
          '0 technical findings',
          '1 technical finding',
          '2 technical findings',
          '1,000 technical findings',
        ],
      ],
      [
        (m, n) => m.security.integrity.scanned(n, n, n, '{date}'),
        [
          '0 Tresore, 0 Einträge und 0 Anhänge geprüft · {date}',
          '1 Tresor, 1 Eintrag und 1 Anhang geprüft · {date}',
          '2 Tresore, 2 Einträge und 2 Anhänge geprüft · {date}',
          '1000 Tresore, 1000 Einträge und 1000 Anhänge geprüft · {date}',
        ],
        [
          'Checked 0 vaults, 0 entries and 0 attachments · {date}',
          'Checked 1 vault, 1 entry and 1 attachment · {date}',
          'Checked 2 vaults, 2 entries and 2 attachments · {date}',
          'Checked 1,000 vaults, 1,000 entries and 1,000 attachments · {date}',
        ],
      ],
      [
        (m, n) => m.security.breach.affected(n),
        [
          '0 betroffene Einträge',
          '1 betroffener Eintrag',
          '2 betroffene Einträge',
          '1000 betroffene Einträge',
        ],
        ['0 affected entries', '1 affected entry', '2 affected entries', '1,000 affected entries'],
      ],
      [
        (m, n) => m.security.breach.checked(n, n, '{date}'),
        [
          '0 Passwörter in 0 Einträgen geprüft · {date}',
          '1 Passwort in 1 Eintrag geprüft · {date}',
          '2 Passwörter in 2 Einträgen geprüft · {date}',
          '1000 Passwörter in 1000 Einträgen geprüft · {date}',
        ],
        [
          'Checked 0 passwords in 0 entries · {date}',
          'Checked 1 password in 1 entry · {date}',
          'Checked 2 passwords in 2 entries · {date}',
          'Checked 1,000 passwords in 1,000 entries · {date}',
        ],
      ],
      [
        (m, n) => m.dataQuality.duplicates.summary.checked(n),
        [
          'aktive Einträge geprüft',
          'aktiver Eintrag geprüft',
          'aktive Einträge geprüft',
          'aktive Einträge geprüft',
        ],
        [
          'active entries checked',
          'active entry checked',
          'active entries checked',
          'active entries checked',
        ],
      ],
      [
        (m, n) => m.dataQuality.duplicates.summary.pairs(n),
        ['mögliche Paare', 'mögliches Paar', 'mögliche Paare', 'mögliche Paare'],
        ['possible pairs', 'possible pair', 'possible pairs', 'possible pairs'],
      ],
      [
        (m, n) => m.dataQuality.duplicates.reasonCount(n),
        [
          '0 nachvollziehbare Gründe',
          '1 nachvollziehbarer Grund',
          '2 nachvollziehbare Gründe',
          '1000 nachvollziehbare Gründe',
        ],
        ['0 reasons given', '1 reason given', '2 reasons given', '1,000 reasons given'],
      ],
      [
        (m, n) => m.dataQuality.quality.summary.checked(n),
        ['Einträge geprüft', 'Eintrag geprüft', 'Einträge geprüft', 'Einträge geprüft'],
        ['entries checked', 'entry checked', 'entries checked', 'entries checked'],
      ],
      [
        (m, n) => m.dataQuality.quality.summary.findings(n),
        ['Befunde', 'Befund', 'Befunde', 'Befunde'],
        ['findings', 'finding', 'findings', 'findings'],
      ],
      [
        (m, n) => m.dataQuality.merge.preview.items(n),
        ['0 Elemente', '1 Element', '2 Elemente', '1000 Elemente'],
        ['0 items', '1 item', '2 items', '1,000 items'],
      ],
      [
        (m, n) => m.transfer.import.found(n, 0),
        [
          '0 erkannte Einträge · 0 Fehler',
          '1 erkannter Eintrag · 0 Fehler',
          '2 erkannte Einträge · 0 Fehler',
          '1000 erkannte Einträge · 0 Fehler',
        ],
        [
          '0 entries found · 0 errors',
          '1 entry found · 0 errors',
          '2 entries found · 0 errors',
          '1,000 entries found · 0 errors',
        ],
      ],
      [
        (m, n) => m.transfer.import.preview.shown(0, n),
        [
          '0 von 0 Zeilen angezeigt',
          '0 von 1 Zeile angezeigt',
          '0 von 2 Zeilen angezeigt',
          '0 von 1000 Zeilen angezeigt',
        ],
        [
          'Showing 0 of 0 rows',
          'Showing 0 of 1 row',
          'Showing 0 of 2 rows',
          'Showing 0 of 1,000 rows',
        ],
      ],
      [
        (m, n) => m.transfer.import.preview.showMore(n),
        [
          'Weitere 0 Zeilen anzeigen',
          'Weitere 1 Zeile anzeigen',
          'Weitere 2 Zeilen anzeigen',
          'Weitere 1000 Zeilen anzeigen',
        ],
        ['Show 0 more rows', 'Show 1 more row', 'Show 2 more rows', 'Show 1,000 more rows'],
      ],
      [
        (m, n) => m.transfer.import.imported(n),
        [
          '0 Einträge importiert',
          '1 Eintrag importiert',
          '2 Einträge importiert',
          '1000 Einträge importiert',
        ],
        ['0 entries imported', '1 entry imported', '2 entries imported', '1,000 entries imported'],
      ],
      [
        (m, n) => m.transfer.packageImport.imported.message(n, n),
        [
          '0 Einträge und 0 Anhänge wurden lokal verschlüsselt angelegt.',
          '1 Eintrag und 1 Anhang wurden lokal verschlüsselt angelegt.',
          '2 Einträge und 2 Anhänge wurden lokal verschlüsselt angelegt.',
          '1000 Einträge und 1000 Anhänge wurden lokal verschlüsselt angelegt.',
        ],
        [
          '0 entries and 0 attachments were created and encrypted locally.',
          '1 entry and 1 attachment were created and encrypted locally.',
          '2 entries and 2 attachments were created and encrypted locally.',
          '1,000 entries and 1,000 attachments were created and encrypted locally.',
        ],
      ],
      [
        (m, n) => m.transfer.export.vaultEntries(n),
        ['0 Einträge', '1 Eintrag', '2 Einträge', '1000 Einträge'],
        ['0 entries', '1 entry', '2 entries', '1,000 entries'],
      ],
      [
        (m, n) => m.transfer.packageExport.vaultOption('{name}', n),
        [
          '{name} (0 Einträge)',
          '{name} (1 Eintrag)',
          '{name} (2 Einträge)',
          '{name} (1000 Einträge)',
        ],
        ['{name} (0 entries)', '{name} (1 entry)', '{name} (2 entries)', '{name} (1,000 entries)'],
      ],
      [
        (m, n) => m.transfer.packageExport.exported.message(n, n),
        [
          '0 Einträge und 0 Anhänge; Pfad und Schlüssel bleiben lokal.',
          '1 Eintrag und 1 Anhang; Pfad und Schlüssel bleiben lokal.',
          '2 Einträge und 2 Anhänge; Pfad und Schlüssel bleiben lokal.',
          '1000 Einträge und 1000 Anhänge; Pfad und Schlüssel bleiben lokal.',
        ],
        [
          '0 entries and 0 attachments; path and keys stay local.',
          '1 entry and 1 attachment; path and keys stay local.',
          '2 entries and 2 attachments; path and keys stay local.',
          '1,000 entries and 1,000 attachments; path and keys stay local.',
        ],
      ],
      [
        (m, n) => m.batch.scope(n),
        [
          'Die Aktion gilt exakt für 0 ausgewählte Einträge.',
          'Die Aktion gilt exakt für 1 ausgewählten Eintrag.',
          'Die Aktion gilt exakt für 2 ausgewählte Einträge.',
          'Die Aktion gilt exakt für 1000 ausgewählte Einträge.',
        ],
        [
          'The action applies to exactly 0 selected entries.',
          'The action applies to exactly 1 selected entry.',
          'The action applies to exactly 2 selected entries.',
          'The action applies to exactly 1,000 selected entries.',
        ],
      ],
      [
        (m, n) => m.batch.purgeDialog.warning(n),
        [
          'Es werden genau 0 Einträge endgültig gelöscht.',
          'Es wird genau 1 Eintrag endgültig gelöscht.',
          'Es werden genau 2 Einträge endgültig gelöscht.',
          'Es werden genau 1000 Einträge endgültig gelöscht.',
        ],
        [
          'Exactly 0 entries will be permanently deleted.',
          'Exactly 1 entry will be permanently deleted.',
          'Exactly 2 entries will be permanently deleted.',
          'Exactly 1,000 entries will be permanently deleted.',
        ],
      ],
      [
        (m, n) => m.tagManager.usage(n),
        ['0 Einträge', '1 Eintrag', '2 Einträge', '1000 Einträge'],
        ['0 entries', '1 entry', '2 entries', '1,000 entries'],
      ],
      [
        (m, n) => m.templates.summary('{type}', n),
        ['{type} · 0 Felder', '{type} · 1 Feld', '{type} · 2 Felder', '{type} · 1000 Felder'],
        ['{type} · 0 fields', '{type} · 1 field', '{type} · 2 fields', '{type} · 1,000 fields'],
      ],
    ];
    for (const [text, german, english] of texts) {
      expect(counts.map((count) => text(catalogue('de'), count))).toEqual(german);
      expect(counts.map((count) => text(catalogue('en'), count))).toEqual(english);
    }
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
