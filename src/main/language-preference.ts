import nodeFs from 'node:fs';
import path from 'node:path';

import { VaultaError } from '../shared/errors';
import { catalogue, LANGUAGES, messages, setLanguage, type Language } from '../shared/i18n';
import { holdsVaultData } from './data-folder';

/**
 * ADR 0013: the language of the interface, kept in the folder of the session (userData, or
 * KRYPTRIS_E2E_DATA_DIR in e2e runs), outside data\ and outside every backup. It must be readable
 * before the unlock and before a profile exists.
 */
export const LANGUAGE_PREFERENCE_FILE = 'preferences.json';

interface LanguagePreferenceFile {
  readonly version: 1;
  readonly language: Language;
}

export type LanguagePreferenceFs = Pick<
  typeof nodeFs,
  'readFileSync' | 'writeFileSync' | 'renameSync'
>;

function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/** The stored language; null for a missing, damaged or unknown file. */
export function readLanguagePreference(
  dir: string,
  fs: LanguagePreferenceFs = nodeFs,
): Language | null {
  try {
    const value = JSON.parse(
      fs.readFileSync(path.join(dir, LANGUAGE_PREFERENCE_FILE), 'utf8'),
    ) as Partial<Record<keyof LanguagePreferenceFile, unknown>> | null;
    if (value?.version === 1 && isLanguage(value.language)) return value.language;
  } catch {
    // Missing or damaged: no stored language.
  }
  return null;
}

/**
 * Write-then-rename inside the given folder only (ADR-0009); it never creates the folder. Throws
 * the file-system error, so the caller decides what a failure means.
 */
export function writeLanguagePreference(
  dir: string,
  language: Language,
  fs: LanguagePreferenceFs = nodeFs,
): void {
  const file = path.join(dir, LANGUAGE_PREFERENCE_FILE);
  const content: LanguagePreferenceFile = { version: 1, language };
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(content)}\n`, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

/** The language of a BCP 47 tag ("de-AT" → de); every language Kryptris lacks gives English. */
function languageOfTag(tag: string | undefined): Language {
  const primary = tag?.split(/[-_]/u)[0]?.toLowerCase();
  return isLanguage(primary) ? primary : 'en';
}

/** The part of Electron's app that tells the display language of Windows. */
export interface SystemLanguageSource {
  getPreferredSystemLanguages(): string[];
  getLocale(): string;
}

/**
 * Windows' preferred languages, first the display language. An empty list or an exception falls
 * back to Chromium's locale; if that fails as well, the list is empty and the start picks English.
 */
export function systemLanguages(source: SystemLanguageSource): readonly string[] {
  try {
    const preferred = source.getPreferredSystemLanguages();
    if (preferred.length > 0) return preferred;
  } catch {
    // Fall back to the locale below.
  }
  try {
    return [source.getLocale()];
  } catch {
    return [];
  }
}

/**
 * ADR 0013, D6: a stored language wins. Without a file, vault data means an update of 2.0, which
 * stays German; otherwise this is the real first start, decided once from the display language of
 * Windows. A decision without a file is written, so that a later change of Windows does not flip it.
 */
export function resolveStartupLanguage(input: {
  stored: Language | null;
  holdsData: boolean;
  detect: () => readonly string[];
}): { language: Language; write: boolean } {
  if (input.stored !== null) return { language: input.stored, write: false };
  if (input.holdsData) return { language: 'de', write: true };
  let detected: readonly string[];
  try {
    detected = input.detect();
  } catch {
    detected = [];
  }
  return { language: languageOfTag(detected[0]), write: true };
}

/**
 * Before ready (ADR 0013): the stored language becomes the current one, and --lang lets Chromium's
 * own controls (date picker, form hints) follow it. Returns whether a language was stored.
 */
export function loadStoredLanguage(
  dir: string,
  commandLine: { appendSwitch(name: string, value: string): void },
  fs: LanguagePreferenceFs = nodeFs,
): boolean {
  const stored = readLanguagePreference(dir, fs);
  if (stored === null) return false;
  setLanguage(stored);
  commandLine.appendSwitch('lang', catalogue(stored).meta.chromiumLang);
  return true;
}

/**
 * In whenReady, when no language is stored: decide once and store the decision. A failed write is
 * reported and otherwise ignored; the next start decides again.
 */
export function settleFirstLanguage(
  dir: string,
  source: SystemLanguageSource,
  report: (error: unknown) => void,
  fs: LanguagePreferenceFs = nodeFs,
): void {
  const { language, write } = resolveStartupLanguage({
    stored: null,
    holdsData: holdsVaultData(dir),
    detect: () => systemLanguages(source),
  });
  setLanguage(language);
  if (!write) return;
  try {
    writeLanguagePreference(dir, language, fs);
  } catch (error) {
    report(error);
  }
}

/**
 * system.setLanguage: the language is stored first and becomes the current one only then, so a
 * failed write leaves everything as it was.
 */
export function switchLanguage(
  dir: string,
  language: Language,
  fs: LanguagePreferenceFs = nodeFs,
): void {
  try {
    writeLanguagePreference(dir, language, fs);
  } catch (error) {
    const text = messages().errors.language.saveFailed;
    throw new VaultaError('INTERNAL', text.message, text.action, { cause: error });
  }
  setLanguage(language);
}
