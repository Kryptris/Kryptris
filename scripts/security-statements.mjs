// Writes docs/i18n-sicherheitsaussagen.md: every text marked `// Sicherheitsaussage` in
// src/shared/i18n/de.ts and en.ts, German next to English, for the owner's review before the
// language choice is turned on (ADR 0013).
//
//   node scripts/security-statements.mjs            writes the file (review the diff, then commit)
//   node scripts/security-statements.mjs --check    fails if the file is stale
//
// A marked object counts with each of its leaves. Texts are shown as they read; a function is
// shown as its source, so both plural forms and every parameter stay visible.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import prettier from 'prettier';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(root, 'docs', 'i18n-sicherheitsaussagen.md');
const CATALOGUES = { de: 'src/shared/i18n/de.ts', en: 'src/shared/i18n/en.ts' };
const MARKER = '// Sicherheitsaussage';
const REGENERATE = 'Neu erzeugen mit: node scripts/security-statements.mjs';

const propertyName = (node, source) => node.name.getText(source).replace(/^['"]|['"]$/gu, '');

/** Every marked leaf of a catalogue by its dotted key path, in the order of the file. */
export function markedStatements(file) {
  const text = readFileSync(path.join(root, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const statements = new Map();
  const addLeaves = (node, key) => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) {
          addLeaves(property.initializer, `${key}.${propertyName(property, source)}`);
        }
      }
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      statements.set(key, { kind: 'text', value: node.text });
    } else {
      statements.set(key, { kind: 'code', value: node.getText(source).replace(/\s+/gu, ' ') });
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
  return { statements, markers: text.split(MARKER).length - 1 };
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
    'Texte stehen so, wie sie in der Oberfläche erscheinen. Texte mit Parametern stehen als',
    'Quelltext: `${…}` setzt einen Wert ein, etwa eine Zahl aus einer Konstante des Programms oder',
    'einen Namen, und `plural(n, { one, other })` wählt die Form nach der Zahl. Orte der App wie',
    '`${settings} › ${security}` kommen aus denselben Schlüsseln wie Navigation und Reiter.',
    '',
    `Markierungen: ${german.markers} in \`de.ts\`, ${english.markers} in \`en.ts\`. Texte: ` +
      `${german.statements.size} deutsch, ${english.statements.size} englisch.`,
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
