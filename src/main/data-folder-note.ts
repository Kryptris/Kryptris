import nodeFs from 'node:fs';
import path from 'node:path';

import type { DataFolderDecision } from './data-folder';
import type { BackgroundWarningEvent } from '../shared/models';

/** Content-free memory of the last logged decision, kept in the folder the session uses. */
export const DATA_FOLDER_NOTE_FILE = 'data-folder-note.json';

export interface DataFolderNote {
  readonly outcome: string;
  readonly code: string | null;
  /** "dev:ino" of the old folder, never a path. */
  readonly legacy: string | null;
  readonly hintShownFor: string | null;
}

export type DataFolderNoteFs = Pick<typeof nodeFs, 'readFileSync' | 'writeFileSync' | 'renameSync'>;

/** ADR-0009: shown once per old folder when both folders hold a vault; no action is offered. */
export const LEGACY_FOLDER_HINT: BackgroundWarningEvent = {
  title: 'Älterer Datenordner gefunden',
  tone: 'info',
  message:
    'Kryptris verwendet deinen Datenordner unter %APPDATA%\\Kryptris. Unter %APPDATA%\\Vaulta liegt noch ein älterer Datenordner mit einem Tresor aus einer früheren Version. Kryptris hat ihn nicht verändert und wird ihn auch nicht verändern. Wenn du ihn nicht mehr brauchst, kannst du ihn selbst sichern oder löschen.',
  action: null,
};

/** The normal states: they leave no log line and no note. */
const QUIET_OUTCOMES: ReadonlySet<string> = new Set(['fresh', 'already-moved']);

function stringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function readDataFolderNote(
  folder: string,
  fs: DataFolderNoteFs = nodeFs,
): DataFolderNote | null {
  try {
    const value = JSON.parse(
      fs.readFileSync(path.join(folder, DATA_FOLDER_NOTE_FILE), 'utf8'),
    ) as Record<string, unknown>;
    if (
      typeof value.outcome === 'string' &&
      stringOrNull(value.code) &&
      stringOrNull(value.legacy) &&
      stringOrNull(value.hintShownFor)
    ) {
      return {
        outcome: value.outcome,
        code: value.code,
        legacy: value.legacy,
        hintShownFor: value.hintShownFor,
      };
    }
  } catch {
    // Missing or damaged: as if nothing was logged yet.
  }
  return null;
}

/** Write-then-rename inside the chosen folder only; a failure just logs the state again later. */
function writeDataFolderNote(folder: string, note: DataFolderNote, fs: DataFolderNoteFs): void {
  const file = path.join(folder, DATA_FOLDER_NOTE_FILE);
  try {
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(note)}\n`, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The note only saves duplicate log lines.
  }
}

/**
 * ADR-0009: one content-free log line per change of the decision. A single start therefore logs
 * 'moved' once (concurrent starts before the instance lock may each log it, see ADR-0009); a
 * fallback that repeats on every start is logged again only when it changes. The report
 * gets the outcome as the reason and, for a failed look or rename, an error with only the code.
 * Returns whether the hint about the old folder is still to be shown for this old folder.
 */
export function noteDataFolderDecision(
  decision: DataFolderDecision,
  report: (reason: string, error: Error | undefined) => void,
  fs: DataFolderNoteFs = nodeFs,
): boolean {
  if (QUIET_OUTCOMES.has(decision.outcome)) return false;
  const previous = readDataFolderNote(decision.folder, fs);
  const hintPending =
    decision.showHint &&
    decision.legacyIdentity !== null &&
    previous?.hintShownFor !== decision.legacyIdentity;
  if (previous?.outcome === decision.outcome && previous.code === decision.code) return hintPending;
  report(
    decision.outcome,
    decision.code === null
      ? undefined
      : Object.assign(new Error('data folder'), { code: decision.code }),
  );
  writeDataFolderNote(
    decision.folder,
    {
      outcome: decision.outcome,
      code: decision.code,
      legacy: decision.legacyIdentity,
      hintShownFor: previous?.hintShownFor ?? null,
    },
    fs,
  );
  return hintPending;
}

/** The hint reached the window: it is not shown again for this old folder. */
export function markDataFolderHintShown(
  decision: DataFolderDecision,
  fs: DataFolderNoteFs = nodeFs,
): void {
  const previous = readDataFolderNote(decision.folder, fs);
  writeDataFolderNote(
    decision.folder,
    {
      outcome: previous?.outcome ?? decision.outcome,
      code: previous === null ? decision.code : previous.code,
      legacy: decision.legacyIdentity,
      hintShownFor: decision.legacyIdentity,
    },
    fs,
  );
}

/** The part of a BrowserWindow that tells whether the user can see it. */
export interface HintWindow {
  isFocused(): boolean;
  once(event: 'focus', listener: () => void): unknown;
}

/**
 * The hint counts as shown once the window with the loaded page has the focus. A start in the tray
 * (autostart, --start-minimized) waits until the user opens the window; a session that ends before
 * that shows the hint again at the next start.
 */
export function markDataFolderHintWhenSeen(
  window: HintWindow,
  decision: DataFolderDecision,
  fs: DataFolderNoteFs = nodeFs,
): void {
  if (window.isFocused()) markDataFolderHintShown(decision, fs);
  else window.once('focus', () => markDataFolderHintShown(decision, fs));
}
