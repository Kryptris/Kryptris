import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOTS = ['src/main', 'src/shared', 'src/preload', 'src/renderer'];
/** ADR 0013: German rules apply to every source but the English catalogue, which has its own. */
const ENGLISH_CATALOGUE = 'src/shared/i18n/en.ts';
const CATALOGUES = ['src/shared/i18n/de.ts', ENGLISH_CATALOGUE];
/** ASCII passphrase words and synthetic benchmark data, not copy. */
const EXCLUDED_FILES = [/german-word-list\.ts$/u, /performance-benchmark[^/]*\.ts$/u];

/** Stems that occur in German only as ASCII spellings of ä, ö, ü and ß. */
const TRANSLITERATION =
  /(fuer|oeffn|waehl|Eintraeg|Anhaeng|schliess|geprueft|verschluess|Schluessel|zufaellig|Identitaet|geaendert|Pruef|pruef|Unvollstaendig|Ergaenz|Schuetz|zusammengefuehrt|eigenstaendig|Zaehl|aendern|Loesch|loesch|Groess|groess|moecht|koenn|muess|ueber|Ueber|fuehr|waere|Aenderung|Oeffn|Waehl|Gueltig|gueltig)/u;
const OLD_PRODUCT_NAME = /\bVaulta\b/u;
/** Glossary: one term per concept. Each entry names the term to use instead. */
const BANNED_TERMS: ReadonlyArray<{ readonly pattern: RegExp; readonly use: string }> = [
  // "Versicherung" (insurance) is a different word.
  { pattern: /(?<![A-Za-zÄÖÜäöüß])Sicherung/u, use: 'Backup' },
  { pattern: /Sicherheitszentrale/u, use: 'Sicherheit' },
  { pattern: /Sicherheitscheck/u, use: 'Sicherheit' },
  { pattern: /Datenpflege/u, use: 'Dubletten oder Datenqualität' },
  { pattern: /Lokalen? Bericht/u, use: 'Bericht' },
  { pattern: /Tresorübersicht/u, use: 'Übersicht' },
  { pattern: /Kategorie/u, use: 'Typ' },
  { pattern: /Tastaturhilfe/u, use: 'Tastenkürzel' },
  { pattern: /Befehlspalette/u, use: 'Schnellzugriff' },
  // "Vaulta" (identifiers) is checked separately; "Vault" alone is the English word for Tresor.
  { pattern: /\bVault\b/u, use: 'Tresor' },
  { pattern: /\b2FA\b/u, use: 'Zwei-Faktor' },
  { pattern: /Duplikat/u, use: 'Dublette' },
  { pattern: /Master ?passwort|Master Passwort/iu, use: 'Master-Passwort' },
  { pattern: /Wiederherstellungscode/u, use: 'Wiederherstellungsschlüssel' },
  { pattern: /Testlauf|Trockenlauf/u, use: 'Probelauf' },
  // Windows and Kryptris say "Infobereich" for the notification area.
  { pattern: /Benachrichtigungsbereich/u, use: 'Infobereich' },
];
/** The English glossary of ADR 0013, for the English catalogue. */
const BANNED_ENGLISH_TERMS: ReadonlyArray<{ readonly pattern: RegExp; readonly use: string }> = [
  // "safe" as an adjective is fine ("a safe place"); only the noun names the vault: at the end
  // of the phrase or before a verb.
  {
    pattern:
      /\b(?:a|the|this|that|your|each|every|new|another) safe(?=\s*(?:$|[.,;:!?)]|(?:is|was|has|holds|contains|stays|will|can)\b))|\bsafes\b/iu,
    use: 'vault',
  },
  {
    pattern: /\bmaster[- ]?key\b|\bmaster-password\b|\bmasterpassword\b/iu,
    use: 'master password',
  },
  { pattern: /\brecovery (?:code|phrase)\b/iu, use: 'recovery key' },
  { pattern: /\b(?:hardware|FIDO2?) key\b|\bsecurity token\b/iu, use: 'security key' },
  { pattern: /\bdirect unlock\b/iu, use: 'key unlock' },
  { pattern: /\brecycle bin\b|\bwaste ?basket\b/iu, use: 'trash' },
  { pattern: /\b(?:integrity|consistency) test\b|\bconsistency check\b/iu, use: 'integrity check' },
  { pattern: /\bleak(?:ed)? (?:list|check)\b/iu, use: 'breach list, breach check' },
  { pattern: /\bdoublets?\b/iu, use: 'duplicates' },
  { pattern: /\b(?:plain|clear)[- ]?text export\b/iu, use: 'unencrypted export' },
  { pattern: /\baudit (?:log|trail)\b|\bactivity (?:history|protocol)\b/iu, use: 'activity log' },
  { pattern: /\b(?:system )?tray\b/iu, use: 'notification area' },
  { pattern: /\bStrg\b/u, use: 'Ctrl' },
];

const WORD_START = '(?<![\\p{L}\\p{N}_])';
const WORD_END = '(?![\\p{L}\\p{N}_])';
/** Frequent German words that English text does not use; each also with a capital letter. */
const GERMAN_WORDS = `
  der die das den dem des und oder nicht ist sind ein eine einen einem einer eines kein keine
  keinen keinem wird werden wurde wurden mit von vom auf bitte noch du dich dir dein deine deinen
  deinem deiner zu zum zur im beim bei nach aus kann konnte wenn auch nur jetzt schon alle alles
  diese dieser dieses hier neu neue neuer neues haben sich wie als bereits erneut gibt bis
  ohne mehr erinnern loslegen
`
  .trim()
  .split(/\s+/u);
/** German nouns and adjectives of the interface that English does not share. */
const GERMAN_TERMS = `
  Eintrag Tresor Tresore Passwort Ordner Datei Notiz Benutzername Webseite Fehler Weiter Kopieren
  Speichern Abbrechen Einstellungen Sicherheit Anzeigen Ausblenden Ja Nein Titel Zahl Datum
  Geheimnis Sperren Entsperren Suchen Suche Typ Ansicht Bericht Protokoll Zugang Faktoren Sprache
  Vorlage Vorlagen Anhang Feld Felder Wert Kennwort Konto Anmeldung Erinnerung Ablauf Hinweis
  Unbekannt Importiert Offen Andere Privat Gleiche Gleicher Gleiches Automatisch Automatische
  Lokal Lokale Lokaler Lokales Sehr Strg Weitere Leer Leere Gut Gute Aktiv Aktive Sicher Anzahl
  Auswahl Lizenz Farbe Adresse Favoriten Treffer Quelle Gruppe Befunde Befehle Werkzeuge
  Papierkorb Dubletten Vorname Nachname Anrede Hersteller Herausgeber Telefon Produkt Zeichen
  Sonderzeichen fehlt gilt Beenden Inhalt Fingerabdruck Kreditkarte Notizen Kommentar Kommentare
  Schwach Ausreichend Stark Zahlen Sekunden Tage Tagen Dateien Elemente Bilder Sonstige Manuell
  Inaktiv Zeitpunkt Ereignisse Aussteller Algorithmus Stellen Typen Tastatur Anwenden Bereich
  Bereiche Befund Verweis Bereit Zeile Hinweise Anderes Daten Firma Etage Favorit Adressen Sperre
  Sperrt Vorrang Durchsuchbar Aktuell Aktuelle Profil Zugeordnet Quellversion Kategorie
`
  .trim()
  .split(/\s+/u);
const GERMAN_VOCABULARY = [
  ...GERMAN_WORDS,
  ...GERMAN_WORDS.map((word) => word.charAt(0).toUpperCase() + word.slice(1)),
  ...GERMAN_TERMS,
].join('|');
/**
 * A heuristic for German text: umlauts, ß, „, German words, and word shapes English rarely has
 * (suffixes such as -ung or -keit, verb prefixes such as ent- or ver-, participles with ge-,
 * compounds of German stems). It misses some German words and flags a few English ones, so an
 * empty ratchet is not proof that no German is left (ADR 0013).
 */
const GERMAN_LOOKING = new RegExp(
  [
    '[äöüÄÖÜß„]',
    `${WORD_START}(?:${GERMAN_VOCABULARY})${WORD_END}`,
    `\\p{Ll}(?:ung|ungen|keit|heit|lich|liche[nmrs]?|ieren|iert|ierte[nmrs]?)${WORD_END}`,
    `[Ss]ch(?:[aiulnrtw]|${WORD_END})`,
    '\\p{L}tz',
    `${WORD_START}\\p{Lu}\\p{Ll}{5,}[^e]en${WORD_END}`,
    `${WORD_START}(?:[Ee]nt|[Vv]er(?!sion)|[Zz]er|auf|aus|ein|vor|[Ww]ieder|[Hh]inzu|[Dd]urch|[Ee]r(?!r)|[Bb]e(?!tween)|[Gg]e)\\p{Ll}{3,}(?:en|t)${WORD_END}`,
    `${WORD_START}(?:an(?:zeig|ge|wend|leg|meld|pass)|sperr)\\p{Ll}*`,
    `\\p{Ll}(?:nummer|nummern|datum|adresse|daten|preis|typ|inhaber|liste|schlüssel|monat|jahr|tresor|ordner|bereich|bereiche|zustand|wert|anzahl|fehler|protokoll|umfang|inhalt|feld|lizenz|passwort|datei|telefon|assistent|modus|lauf|karte|zyklus|gibt|(?<=en|ge|or)name)${WORD_END}`,
    '\\p{Ll}(?:heits|keits|ungs)\\p{Ll}{3,}',
    `${WORD_START}(?:[Tt]resor|[Pp]asswort|[Oo]rdner|[Kk]lartext|[Zz]wischen|[Hh]aupt|[Hh]och|[Ll]izenz|[Zz]iel)\\p{Ll}+`,
  ].join('|'),
  'u',
);

/**
 * English words that the heuristic takes for German, removed before the English catalogue is
 * checked; each group with its reason.
 */
const ENGLISH_ALLOWLIST: ReadonlyArray<{
  readonly words: readonly string[];
  readonly reason: string;
}> = [
  {
    words: ['Forgotten', 'Overwritten', 'Rewritten', 'Strengthen'],
    reason: 'English -en forms with the shape of a German infinitive',
  },
  { words: ['benefit', 'verdict'], reason: 'English words that start like be- or ver- verbs' },
];
const ENGLISH_ALLOWED = new RegExp(
  `${WORD_START}(?:${ENGLISH_ALLOWLIST.flatMap(({ words }) => words).join('|')})${WORD_END}`,
  'gu',
);

/** Whether a text of the English catalogue looks German. */
function looksGermanInEnglish(text: string): boolean {
  return GERMAN_LOOKING.test(text.replace(ENGLISH_ALLOWED, ' '));
}

/**
 * Literal ratchet (ADR 0013): German-looking literals per file that still wait for the
 * catalogues. The baseline only shrinks; before the language choice ships it is empty.
 */
const PENDING_BASELINE = 'tests/fixtures/i18n-pending.json';
/** Literals that are no text for the user, or never reach the user; each with its reason. */
const NOT_PENDING: ReadonlyArray<{
  readonly reason: string;
  readonly applies: (literal: Literal) => boolean;
}> = [
  {
    reason: 'the catalogues are where the texts go',
    applies: (literal) => literal.file.startsWith('src/shared/i18n/'),
  },
  {
    reason: 'generated by scripts/, which hold the source',
    applies: (literal) => literal.file.endsWith('.generated.ts'),
  },
  {
    reason: 'zod messages never reach the user: safe-handler.ts answers with its own text',
    applies: (literal) => literal.file === 'src/shared/schemas.ts' && isZodMessage(literal.node),
  },
  {
    reason:
      'stored values and column names of other apps are data in their own language (ADR 0013)',
    applies: (literal) => isDataWord(literal),
  },
  {
    reason: 'a plain Error is never shown: main and the renderer show a generic text instead',
    applies: (literal) => isErrorArgument(literal.node),
  },
  {
    reason: 'a literal type is a type, not a text',
    applies: (literal) =>
      literal.node.parent !== undefined && ts.isLiteralTypeNode(literal.node.parent),
  },
];

interface Literal {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly node: ts.Node;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(entryPath);
    if (!/\.tsx?$/u.test(entry.name) || entry.name.endsWith('.d.ts')) return [];
    return EXCLUDED_FILES.some((pattern) => pattern.test(entryPath)) ? [] : [entryPath];
  });
}

/** String literals, template parts and JSX text: everything that can reach the user as copy. */
function literals(file: string, text = readFileSync(file, 'utf8')): Literal[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: Literal[] = [];
  const visit = (node: ts.Node): void => {
    let value: string | null = null;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      value = node.text;
    } else if (ts.isJsxText(node)) {
      value = node.getText();
    }
    if (value !== null && !isModuleSpecifier(node)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push({
        file: path.relative(process.cwd(), file).split(path.sep).join('/'),
        line: line + 1,
        text: value,
        node,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function isModuleSpecifier(node: ts.Node): boolean {
  const parent = node.parent as ts.Node | undefined;
  return (
    parent !== undefined &&
    (ts.isImportDeclaration(parent) ||
      ts.isExportDeclaration(parent) ||
      ts.isExternalModuleReference(parent) ||
      (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword))
  );
}

/** Lowercase or kebab-case single tokens are ids (dry-run phases such as 'semantisch-pruefen'). */
function isIdentifierToken(text: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(text);
}

/** ADR-0009: the name of the data folder before 2.0, defined once for the move. */
function isLegacyDataFolderName(literal: Literal): boolean {
  const declaration = literal.node.parent as ts.Node | undefined;
  return (
    literal.file === 'src/main/data-folder.ts' &&
    literal.text === 'Vaulta' &&
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.name.getText() === 'LEGACY_DATA_FOLDER'
  );
}

/** ADR-0009: the one hint that names the old data folder, so that the user can find it. */
const LEGACY_FOLDER_HINT =
  'Kryptris verwendet deinen Datenordner unter %APPDATA%\\Kryptris. Unter %APPDATA%\\Vaulta liegt noch ein älterer Datenordner mit einem Tresor aus einer früheren Version. Kryptris hat ihn nicht verändert und wird ihn auch nicht verändern. Wenn du ihn nicht mehr brauchst, kannst du ihn selbst sichern oder löschen.';

function isLegacyFolderHint(literal: Literal): boolean {
  return (
    (literal.file === 'src/main/data-folder-note.ts' && literal.text === LEGACY_FOLDER_HINT) ||
    (CATALOGUES.includes(literal.file) &&
      isInsideProperty(literal.node, 'legacyFolderHint') &&
      // The catalogue hint may name the old folder, never the product.
      !OLD_PRODUCT_NAME.test(literal.text.replaceAll('%APPDATA%\\Vaulta', '')))
  );
}

/** Whether the node is the value of, or inside the value of, a property with this name. */
function isInsideProperty(node: ts.Node, name: string): boolean {
  for (let current = node.parent as ts.Node | undefined; current; current = current.parent) {
    if (ts.isPropertyAssignment(current) && current.name.getText() === name) return true;
  }
  return false;
}

/** A zod message: the value of a `message` property or the message argument of `.refine(…)`. */
function isZodMessage(node: ts.Node): boolean {
  const parent = node.parent as ts.Node | undefined;
  if (parent === undefined) return false;
  if (ts.isPropertyAssignment(parent)) return parent.name.getText() === 'message';
  return (
    ts.isCallExpression(parent) &&
    ts.isPropertyAccessExpression(parent.expression) &&
    parent.expression.name.text === 'refine' &&
    parent.arguments.indexOf(node as ts.Expression) > 0
  );
}

/**
 * Words that are data, never text of the interface: the stored WiFi security values, which main
 * compares, and the column names that the CSV import recognises in other apps' exports.
 */
function isDataWord(literal: Literal): boolean {
  const parent = literal.node.parent as ts.Node | undefined;
  if (parent === undefined) return false;
  if (literal.file === 'src/shared/models.ts') {
    const declaration = parent.parent as ts.Node | undefined;
    return (
      ts.isArrayLiteralExpression(parent) &&
      declaration !== undefined &&
      ts.isAsExpression(declaration) &&
      ts.isVariableDeclaration(declaration.parent) &&
      declaration.parent.name.getText() === 'WIFI_SECURITY_VALUES'
    );
  }
  return (
    literal.file === 'src/main/services/import-service.ts' &&
    ts.isCallExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'column'
  );
}

/** Whether the node is part of the message of a `new Error(…)` in the same function. */
function isErrorArgument(node: ts.Node): boolean {
  for (let current = node.parent as ts.Node | undefined; current; current = current.parent) {
    if (
      ts.isNewExpression(current) &&
      ts.isIdentifier(current.expression) &&
      current.expression.text === 'Error'
    ) {
      return true;
    }
    if (ts.isFunctionLike(current)) return false;
  }
  return false;
}

/** German-looking literals per file, without the permanent exceptions. */
function pendingCounts(found: readonly Literal[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const literal of found) {
    if (isIdentifierToken(literal.text) || !GERMAN_LOOKING.test(literal.text)) continue;
    if (NOT_PENDING.some(({ applies }) => applies(literal))) continue;
    counts[literal.file] = (counts[literal.file] ?? 0) + 1;
  }
  return counts;
}

function allLiterals(): Literal[] {
  return SOURCE_ROOTS.flatMap((root) => sourceFiles(path.resolve(root))).flatMap((file) =>
    literals(file),
  );
}

function describeHit(literal: Literal): string {
  return `${literal.file}:${String(literal.line)}: ${literal.text.replace(/\s+/gu, ' ').trim()}`;
}

describe('Texte in der Oberfläche und in Meldungen', () => {
  const all = allLiterals();
  const german = all.filter((literal) => literal.file !== ENGLISH_CATALOGUE);
  const english = all.filter((literal) => literal.file === ENGLISH_CATALOGUE);

  it('findet die Texte der Quelldateien', () => {
    // Guards the scan itself: a broken walk would make every check below pass.
    expect(all.length).toBeGreaterThan(1_000);
    expect(german.some((literal) => literal.text.includes('Einträge'))).toBe(true);
    expect(english.some((literal) => literal.text === 'Cancel')).toBe(true);
  });

  it('schreiben Umlaute und ß aus', () => {
    const offending = german
      .filter((literal) => !isIdentifierToken(literal.text))
      .filter((literal) => TRANSLITERATION.test(literal.text))
      .map(describeHit);

    expect(offending).toEqual([]);
  });

  it('nennen das Produkt Kryptris', () => {
    const offending = all
      .filter(
        (literal) =>
          OLD_PRODUCT_NAME.test(literal.text) &&
          !isLegacyDataFolderName(literal) &&
          !isLegacyFolderHint(literal),
      )
      .map(describeHit);

    expect(offending).toEqual([]);
  });

  it('verwenden je Begriff nur das Wort aus dem Glossar', () => {
    const offending = BANNED_TERMS.flatMap(({ pattern, use }) =>
      german
        .filter((literal) => pattern.test(literal.text))
        .map((literal) => `${describeHit(literal)} (verwende „${use}“)`),
    );

    expect(offending).toEqual([]);
  });

  it('verwenden im englischen Katalog je Begriff nur das Wort aus dem Glossar', () => {
    const offending = BANNED_ENGLISH_TERMS.flatMap(({ pattern, use }) =>
      english
        .filter((literal) => pattern.test(literal.text))
        .map((literal) => `${describeHit(literal)} (verwende „${use}“)`),
    );

    expect(offending).toEqual([]);
  });

  it('enthalten im englischen Katalog kein Deutsch', () => {
    const offending = english
      .filter((literal) => !isIdentifierToken(literal.text))
      .filter((literal) => looksGermanInEnglish(literal.text))
      .map(describeHit);

    expect(offending).toEqual([]);
  });

  it('erkennen deutschen Text am Wortbild', () => {
    // Guards the heuristic: German copy of the app is found, English copy is not.
    for (const text of [
      'Backup erstellen',
      'Faktor entfernt',
      'Die Aktion konnte nicht abgeschlossen werden.',
      'Lizenztext anzeigen',
      'Zugangsdaten',
      // Single words and short phrases of main and the renderer.
      'Beenden',
      'Schwach',
      'Inhalt',
      'Fingerabdruck',
      'Kartenname',
      'Sicherheitsart',
      'Sichere Notizen',
      'Erweitert',
      'Zwischenablage',
      'Was Windows Hello freigibt',
      'Sperre hat Vorrang',
      'Verwaiste Anhangsdatei',
      'Tresorname',
      'Wiederherstellungsassistent',
      'Kategorie',
      'Testlauf',
      'Schluessel',
    ]) {
      expect(GERMAN_LOOKING.test(text), text).toBe(true);
    }
    for (const text of [
      'Create a backup',
      'Factor removed',
      'The action could not be completed.',
      'Show the licence text',
      'Unlock the vault with your security key between two sessions.',
      'Version 2.0',
      'Quit',
      'Weak',
      'Fingerprint',
      'Card name',
      'Clipboard',
      'Restart Kryptris to change the date picker.',
      'Show the user name',
    ]) {
      expect(GERMAN_LOOKING.test(text), text).toBe(false);
    }
  });

  it('lassen im englischen Katalog nur die Wörter der Ausnahmeliste zu', () => {
    for (const text of [
      'Forgotten your master password?',
      'Strengthen the master password',
      'Overwritten entries',
      'Show the benefit',
    ]) {
      expect(looksGermanInEnglish(text), text).toBe(false);
    }
    for (const text of ['Notizen', 'Forgotten Notizen', 'Die Einträge']) {
      expect(looksGermanInEnglish(text), text).toBe(true);
    }
  });

  it('erkennen „safe“ nur als Substantiv', () => {
    const safe = BANNED_ENGLISH_TERMS.find(({ use }) => use === 'vault')?.pattern;
    for (const text of ['Open the safe.', 'Your safe is locked.', 'Two safes']) {
      expect(safe?.test(text), text).toBe(true);
    }
    for (const text of [
      'Keep the recovery key in a safe place.',
      'Choose a safe password.',
      'the safe option',
    ]) {
      expect(safe?.test(text), text).toBe(false);
    }
  });

  it('erlauben den alten Namen im Katalog nur als Pfad des alten Datenordners', () => {
    const hints = (source: string) =>
      literals(path.resolve('src/shared/i18n/en.ts'), source).filter(isLegacyFolderHint);

    expect(
      hints("const a = { legacyFolderHint: 'An older folder is at %APPDATA%\\\\Vaulta.' };"),
    ).toHaveLength(1);
    expect(hints("const a = { legacyFolderHint: { other: 'Vaulta is the new name' } };")).toEqual(
      [],
    );
  });
});

describe('Texte, die noch in die Sprachkataloge umziehen', () => {
  const pending = pendingCounts(allLiterals());
  const baseline = JSON.parse(readFileSync(PENDING_BASELINE, 'utf8')) as Record<string, number>;

  it('kommen nicht neu hinzu', () => {
    const grown = Object.entries(pending)
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(
        ([file, count]) =>
          `${file}: ${String(count)} statt ${String(baseline[file] ?? 0)} (neuen Text in src/shared/i18n/de.ts und en.ts anlegen)`,
      );

    expect(grown).toEqual([]);
  });

  it('senken die Grundlinie, sobald sie umgezogen sind', () => {
    const shrunk = Object.entries(baseline)
      .filter(([file, count]) => (pending[file] ?? 0) < count)
      .map(
        ([file, count]) =>
          `${file}: ${String(pending[file] ?? 0)} statt ${String(count)} (${PENDING_BASELINE} senken)`,
      );

    expect(shrunk).toEqual([]);
  });

  it('stehen sortiert und nur mit offenen Texten in der Grundlinie', () => {
    const files = Object.keys(baseline);

    expect(files).toEqual([...files].sort());
    expect(Object.values(baseline).every((count) => Number.isInteger(count) && count > 0)).toBe(
      true,
    );
  });

  it('zählen keine Ausnahmen mit', () => {
    // Guards the exceptions: each kind of literal is skipped, German copy beside it is counted.
    const source = [
      "type WifiSecurity = 'Offen' | 'Andere';",
      "const fault = () => { throw new Error(`Der Eintrag ${'x'} fehlt.`); };",
      "const copy = 'Der Eintrag fehlt.';",
    ].join('\n');
    const found = literals(path.resolve('src/main/probe.ts'), source);

    expect(pendingCounts(found)).toEqual({ 'src/main/probe.ts': 1 });
  });

  it('nehmen nur Meldungen, gespeicherte Werte und erkannte Spaltennamen aus', () => {
    const probe = (file: string, lines: readonly string[]) =>
      pendingCounts(literals(path.resolve(file), lines.join('\n')));

    expect(
      probe('src/shared/schemas.ts', [
        "const a = z.string().refine((value) => value.length > 0, 'Der Pfad fehlt.');",
        "issues.push({ path: [], message: 'Der Eintrag fehlt.' });",
        "const label = 'Der Eintrag fehlt.';",
      ]),
    ).toEqual({ 'src/shared/schemas.ts': 1 });
    expect(
      probe('src/shared/models.ts', [
        "export const WIFI_SECURITY_VALUES = ['WPA', 'Offen', 'Andere'] as const;",
        "export const LABELS = ['Offen', 'Andere'] as const;",
      ]),
    ).toEqual({ 'src/shared/models.ts': 2 });
    expect(
      probe('src/main/services/import-service.ts', [
        "const map = { username: column('username', 'Benutzername'), note: column('Notizen') };",
        "warnings.push('Benutzername fehlt.');",
      ]),
    ).toEqual({ 'src/main/services/import-service.ts': 1 });
  });
});
