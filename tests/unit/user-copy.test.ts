import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOTS = ['src/main', 'src/shared', 'src/preload', 'src/renderer'];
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
function literals(file: string): Literal[] {
  const text = readFileSync(file, 'utf8');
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
  return literal.file === 'src/main/data-folder-note.ts' && literal.text === LEGACY_FOLDER_HINT;
}

function allLiterals(): Literal[] {
  return SOURCE_ROOTS.flatMap((root) => sourceFiles(path.resolve(root))).flatMap(literals);
}

function describeHit(literal: Literal): string {
  return `${literal.file}:${String(literal.line)}: ${literal.text.replace(/\s+/gu, ' ').trim()}`;
}

describe('Texte in der Oberfläche und in Meldungen', () => {
  const all = allLiterals();

  it('findet die Texte der Quelldateien', () => {
    // Guards the scan itself: a broken walk would make every check below pass.
    expect(all.length).toBeGreaterThan(1_000);
    expect(all.some((literal) => literal.text.includes('Einträge'))).toBe(true);
  });

  it('schreiben Umlaute und ß aus', () => {
    const offending = all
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
      all
        .filter((literal) => pattern.test(literal.text))
        .map((literal) => `${describeHit(literal)} (verwende „${use}“)`),
    );

    expect(offending).toEqual([]);
  });
});
