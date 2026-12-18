import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

interface RestrictedSyntax {
  readonly selector: string;
  readonly message: string;
}

// ADR 0013: messages() may not run at module load. The rule lives in eslint.config.mjs; this test
// runs exactly those selectors on small sources.
const { default: config } = (await import(
  pathToFileURL(path.resolve('eslint.config.mjs')).href
)) as {
  default: ReadonlyArray<{ rules?: Record<string, unknown> }>;
};
const selectors = config
  .flatMap((entry) => {
    const rule = entry.rules?.['no-restricted-syntax'];
    return Array.isArray(rule) ? (rule.slice(1) as RestrictedSyntax[]) : [];
  })
  .filter((entry) => entry.message.includes('messages'));

function reports(code: string): number {
  const found = new Linter({ configType: 'flat' }).verify(code, [
    {
      languageOptions: { parser: tseslint.parser, sourceType: 'module' },
      rules: { 'no-restricted-syntax': ['error', ...selectors] },
    },
  ]);
  // A source that does not parse would pass every "allowed" case.
  expect(found.filter((message) => message.fatal)).toEqual([]);
  return found.length;
}

describe('ESLint-Regel für messages()', () => {
  it('ist in eslint.config.mjs eingetragen', () => {
    expect(selectors).toHaveLength(2);
  });

  it('meldet Aufrufe beim Laden des Moduls', () => {
    for (const code of [
      'const A = messages().common.cancel;',
      'export const A = { x: messages().common.cancel };',
      'export default messages().common.cancel;',
      'register(messages().common.cancel);',
      'const S = z.string().min(1, messages().common.cancel);',
      'class C { static label = messages().common.cancel; }',
      'export class C { static readonly label = messages().common.cancel; }',
      'class C { static { register(messages().common.cancel); } }',
      "import * as i18n from './i18n'; const A = i18n.messages().common.cancel;",
      "import { messages as m } from './i18n'; export const f = () => m().common.cancel;",
    ]) {
      expect(reports(code), code).toBe(1);
    }
  });

  it('lässt Aufrufe zur Laufzeit zu', () => {
    for (const code of [
      'export const f = () => messages().common.cancel;',
      'export function f() { return messages().common.cancel; }',
      'export const T = { get label() { return messages().common.cancel; } };',
      "app.on('ready', () => show(messages().common.cancel));",
      'export class C { label = messages().common.cancel; }',
      'class C { private readonly label = messages().common.cancel; }',
      'export class C { get label() { return messages().common.cancel; } }',
      'export function f() { class C { static label = messages().common.cancel; } return C; }',
      "import * as i18n from './i18n'; export const f = () => i18n.messages().common.cancel;",
      "import { messages } from './i18n'; export const f = () => messages().common.cancel;",
    ]) {
      expect(reports(code), code).toBe(0);
    }
  });
});
