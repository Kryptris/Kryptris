import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SOURCE_ROOTS = ['src/main', 'src/shared'].map((root) => path.resolve(root));
/** ASCII spellings of umlauts and ß that appeared in user-visible messages. */
const ASCII_UMLAUT =
  /(waehr|aend|haelt|staet|fuer|koenn|muess|pruef|ungueltig|groess|loesch|zurueck|moeglich|Eintraeg|oeffn|ueber|unterstuetz|vollstaendig|verschluessel|verfuegbar|regulaer|schuetz|benoetig|gehoert|bestaetig|Schluessel|Datensaetze|Anhaenge|ausserhalb|\bgross\b)/u;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(entryPath);
    return entry.name.endsWith('.ts') ? [entryPath] : [];
  });
}

/** The string literals passed to every `new VaultaError(` call: the message and the action. */
function errorTexts(source: string): string[] {
  const texts: string[] = [];
  let start = source.indexOf('new VaultaError(');
  while (start !== -1) {
    let index = start + 'new VaultaError('.length;
    let depth = 1;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (char === "'" || char === '`') {
        let end = index + 1;
        while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1;
        texts.push(source.slice(index + 1, end));
        index = end + 1;
        continue;
      }
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      index += 1;
    }
    start = source.indexOf('new VaultaError(', index);
  }
  // The first literal is the error code.
  return texts.filter((text) => !/^[A-Z_]+$/u.test(text));
}

describe('Fehlertexte aus main', () => {
  it('nennen Kryptris und schreiben Umlaute aus', () => {
    const offending = SOURCE_ROOTS.flatMap(sourceFiles).flatMap((file) =>
      errorTexts(readFileSync(file, 'utf8'))
        .filter((text) => /\bVaulta\b/u.test(text) || ASCII_UMLAUT.test(text))
        .map((text) => `${path.relative(process.cwd(), file)}: ${text}`),
    );

    expect(offending).toEqual([]);
  });
});
