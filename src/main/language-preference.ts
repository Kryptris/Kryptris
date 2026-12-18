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

/**
 * The stored language; null for a missing, damaged or unknown file, which a start may replace.
 * Any other read error (a lock by Defender, the indexer or OneDrive, a denied access) is thrown:
 * the file may hold a choice, so nothing may overwrite it.
 */
export function readLanguagePreference(
  dir: string,
  fs: LanguagePreferenceFs = nodeFs,
): Language | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, LANGUAGE_PREFERENCE_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const value = JSON.parse(text) as Partial<Record<keyof LanguagePreferenceFile, unknown>> | null;
    if (value?.version === 1 && isLanguage(value.language)) return value.language;
  } catch {
    // Damaged: no stored language.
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
 * What the start found in the file: a language, no usable file ('missing'), or a file that could
 * not be read ('unreadable').
 */
export type StoredLanguage = 'stored' | 'missing' | 'unreadable';

/**
 * Before ready (ADR 0013): the stored language becomes the current one, and --lang lets Chromium's
 * own controls (date picker, form hints) follow it. A read error is reported and gives
 * 'unreadable'.
 */
export function loadStoredLanguage(
  dir: string,
  commandLine: { appendSwitch(name: string, value: string): void },
  report: (error: unknown) => void,
  fs: LanguagePreferenceFs = nodeFs,
): StoredLanguage {
  let stored: Language | null;
  try {
    stored = readLanguagePreference(dir, fs);
  } catch (error) {
    report(error);
    return 'unreadable';
  }
  if (stored === null) return 'missing';
  setLanguage(stored);
  commandLine.appendSwitch('lang', catalogue(stored).meta.chromiumLang);
  return 'stored';
}

/**
 * In whenReady, when no language was loaded: decide as on a first start. Only a missing file is
 * replaced by the decision; an unreadable one may hold a choice and stays as it is, so the next
 * start reads it again. A failed write is reported and otherwise ignored.
 */
export function settleFirstLanguage(
  dir: string,
  found: Exclude<StoredLanguage, 'stored'>,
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
  if (!write || found === 'unreadable') return;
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
