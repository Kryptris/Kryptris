// Writes docs/i18n-sicherheitsaussagen.md: every text marked `// Sicherheitsaussage` in
// src/shared/i18n/de.ts and en.ts, German next to English, for the owner's review before the
// language choice is turned on (ADR 0013), and every message of the browser extension whose
// description starts with "Sicherheitsaussage" in extension/_locales/de and en, for the review
// before the browser connection is turned on (ADR 0012).
//
//   node scripts/security-statements.mjs            writes the file (review the diff, then commit)
//   node scripts/security-statements.mjs --check    fails if the file is stale
//
// A marked object counts with each of its leaves. Texts are shown as they read; a function is
// shown as its source, so both plural forms and every parameter stay visible. A leaf that is a
// catalogue constant shows that constant's text; a constant a function or template uses is listed
// under "Bausteine", so no part of a statement stays hidden behind a name.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import prettier from 'prettier';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(root, 'docs', 'i18n-sicherheitsaussagen.md');
const CATALOGUES = { de: 'src/shared/i18n/de.ts', en: 'src/shared/i18n/en.ts' };
const MARKER = '// Sicherheitsaussage';
const EXTENSION_CATALOGUES = {
  de: 'extension/_locales/de/messages.json',
  en: 'extension/_locales/en/messages.json',
};
const EXTENSION_MARKER = 'Sicherheitsaussage';
const REGENERATE = 'Neu erzeugen mit: node scripts/security-statements.mjs';
/** Catalogue helpers that only format numbers, plurals and lists; the intro explains them. */
const FORMATTERS = new Set(['LOCALE', 'number', 'plural', 'listOf', 'capitalise']);

const propertyName = (node, source) => node.name.getText(source).replace(/^['"]|['"]$/gu, '');

/** The catalogue's top-level `const NAME = …` declarations, by name. */
function catalogueConstants(source) {
  const constants = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined) {
        constants.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return constants;
}

/** Names of catalogue constants that a node refers to. */
function constantsUsedBy(node, constants) {
  const used = new Set();
  const visit = (child) => {
    if (ts.isIdentifier(child) && constants.has(child.text) && !FORMATTERS.has(child.text)) {
      used.add(child.text);
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return used;
}

function leafStatement(node, source, constants) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { kind: 'text', value: node.text };
  }
  if (ts.isIdentifier(node) && constants.has(node.text)) {
    return leafStatement(constants.get(node.text), source, constants);
  }
  return { kind: 'code', value: node.getText(source).replace(/\s+/gu, ' ') };
}

/**
 * Every marked leaf of a catalogue by its dotted key path, in the order of the file, and every
 * catalogue constant those leaves use, directly or through another constant, by name (an object
 * constant by `NAME.key`).
 */
export function markedStatements(file) {
  const text = readFileSync(path.join(root, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const constants = catalogueConstants(source);
  const statements = new Map();
  const used = new Set();
  const addLeaves = (node, key) => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) {
          addLeaves(property.initializer, `${key}.${propertyName(property, source)}`);
        }
      }
      return;
    }
    const statement = leafStatement(node, source, constants);
    statements.set(key, statement);
    if (statement.kind === 'code') {
      for (const name of constantsUsedBy(node, constants)) used.add(name);
    }
  };
  const visit = (node, prefix) => {
    if (ts.isPropertyAssignment(node)) {
      const key =
        prefix === '' ? propertyName(node, source) : `${prefix}.${propertyName(node, source)}`;
      const comments = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
      if (comments.some((range) => text.slice(range.pos, range.end) === MARKER)) {
        addLeaves(node.initializer, key);
      }
      visit(node.initializer, key);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, prefix));
  };
  visit(source, '');

  const parts = new Map();
  const addPart = (name) => {
    const node = constants.get(name);
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) {
          parts.set(
            `${name}.${propertyName(property, source)}`,
            leafStatement(property.initializer, source, constants),
          );
        }
      }
    } else {
      parts.set(name, leafStatement(node, source, constants));
    }
    for (const inner of constantsUsedBy(node, constants)) {
      if (!used.has(inner)) {
        used.add(inner);
        addPart(inner);
      }
    }
  };
  for (const name of [...used]) addPart(name);
  return { statements, parts, markers: text.split(MARKER).length - 1 };
}

/** The extension's marked messages by key, in the order of the file. */
export function markedExtensionMessages(file) {
  const messages = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  const statements = new Map();
  for (const [key, entry] of Object.entries(messages)) {
    if (entry.description?.startsWith(EXTENSION_MARKER)) {
      statements.set(key, { kind: 'text', value: entry.message });
    }
  }
  return statements;
}

/** A table cell: plain text with Markdown escaped, or source code as a code span. */
function cell(statement) {
  if (statement === undefined) return '–';
  const value = statement.value.replace(/\s+/gu, ' ').trim();
  if (statement.kind === 'code') {
    const longest = Math.max(0, ...[...value.matchAll(/`+/gu)].map((match) => match[0].length));
    const fence = '`'.repeat(longest + 1);
    return `${fence} ${value.replaceAll('|', '\\|')} ${fence}`;
  }
  return value.replace(/[\\`*_[\]<>|#]/gu, (character) => `\\${character}`);
}

export async function renderSecurityStatements() {
  const german = markedStatements(CATALOGUES.de);
  const english = markedStatements(CATALOGUES.en);
  const extension = {
    de: markedExtensionMessages(EXTENSION_CATALOGUES.de),
    en: markedExtensionMessages(EXTENSION_CATALOGUES.en),
  };
  const keys = [
    ...german.statements.keys(),
    ...[...english.statements.keys()].filter((key) => !german.statements.has(key)),
  ];
  const sections = new Map();
  for (const key of keys) {
    const section = key.split('.')[0];
    sections.set(section, [...(sections.get(section) ?? []), key]);
  }
  const lines = [
    '# Sicherheitsaussagen: Deutsch neben Englisch',
    '',
    'Erzeugt mit `node scripts/security-statements.mjs` aus `src/shared/i18n/de.ts` und',
    '`src/shared/i18n/en.ts`; nicht von Hand ändern. Ein Test schlägt fehl, wenn die Liste nicht',
    'mehr zu den Katalogen passt.',
    '',
    'Die Liste enthält jeden Text mit dem Kommentar `// Sicherheitsaussage`, bei einem markierten',
    'Bereich jeden Text darin ([ADR 0013](architecture/adr-0013-ui-languages.md), Abschnitt',
    '„Sicherheitsaussagen“). Vor dem Einschalten der Sprachauswahl liest der Projektinhaber sie und',
    'gibt sie frei ([Produktabnahme](acceptance.md#sprachen-der-oberfläche--deutsch-und-englisch)).',
    '',
    'Der Abschnitt [Browser-Erweiterung](#browser-erweiterung) enthält jede Meldung aus',
    '`extension/_locales/de/messages.json` und `extension/_locales/en/messages.json`, deren',
    'Beschreibung mit „Sicherheitsaussage“ beginnt. Diese Texte gibt der Projektinhaber vor dem',
    'Einschalten der Browser-Anbindung frei ([ADR 0012](architecture/adr-0012-browser-bridge.md)).',
    '',
    'Texte stehen so, wie sie in der Oberfläche erscheinen. Texte mit Parametern stehen als',
    'Quelltext: `${…}` setzt einen Wert ein, etwa eine Zahl aus einer Konstante des Programms oder',
    'einen Namen, und `plural(n, { one, other })` wählt die Form nach der Zahl. Orte der App wie',
    '`${settings} › ${security}` kommen aus denselben Schlüsseln wie Navigation und Reiter.',
    'Namen wie `FILE_UNCHANGED` oder `entryCount(n)` sind Bausteine des Katalogs; ihre Texte stehen',
    'am Ende unter [Bausteine](#bausteine). `number(n)` schreibt eine Zahl im Format der Sprache.',
    '',
    `Markierungen: ${german.markers} in \`de.ts\`, ${english.markers} in \`en.ts\`. Texte: ` +
      `${german.statements.size} deutsch, ${english.statements.size} englisch.`,
    `Texte der Browser-Erweiterung: ${extension.de.size} deutsch, ${extension.en.size} englisch.`,
  ];
  let number = 0;
  for (const [section, sectionKeys] of sections) {
    lines.push(
      '',
      `## ${section}`,
      '',
      '| Nr. | Schlüssel | Deutsch | Englisch |',
      '| --- | --- | --- | --- |',
    );
    for (const key of sectionKeys) {
      number += 1;
      lines.push(
        `| ${number} | \`${key}\` | ${cell(german.statements.get(key))} | ${cell(english.statements.get(key))} |`,
      );
    }
  }
  const extensionKeys = [
    ...extension.de.keys(),
    ...[...extension.en.keys()].filter((key) => !extension.de.has(key)),
  ];
  if (extensionKeys.length > 0) {
    lines.push(
      '',
      '## Browser-Erweiterung',
      '',
      '| Nr. | Schlüssel | Deutsch | Englisch |',
      '| --- | --- | --- | --- |',
    );
    for (const key of extensionKeys) {
      number += 1;
      lines.push(
        `| ${number} | \`${key}\` | ${cell(extension.de.get(key))} | ${cell(extension.en.get(key))} |`,
      );
    }
  }
  const partNames = [
    ...german.parts.keys(),
    ...[...english.parts.keys()].filter((name) => !german.parts.has(name)),
  ].sort();
  if (partNames.length > 0) {
    lines.push(
      '',
      '## Bausteine',
      '',
      'Texte des Katalogs, die Sicherheitsaussagen oben über ihren Namen einsetzen. „–“ heißt: Der',
      'andere Katalog schreibt diesen Text direkt in die Aussage.',
      '',
      '| Baustein | Deutsch | Englisch |',
      '| --- | --- | --- |',
    );
    for (const name of partNames) {
      lines.push(
        `| \`${name}\` | ${cell(german.parts.get(name))} | ${cell(english.parts.get(name))} |`,
      );
    }
  }
  const options = (await prettier.resolveConfig(OUTPUT)) ?? {};
  return prettier.format(`${lines.join('\n')}\n`, { ...options, parser: 'markdown' });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const content = await renderSecurityStatements();
  if (process.argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(OUTPUT, 'utf8').replace(/\r\n?/gu, '\n');
    } catch {
      // Missing: stale.
    }
    if (current !== content) {
      process.stderr.write(`docs/i18n-sicherheitsaussagen.md ist veraltet. ${REGENERATE}\n`);
      process.exitCode = 1;
    }
  } else {
    writeFileSync(OUTPUT, content);
  }
}
