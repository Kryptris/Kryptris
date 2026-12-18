import nodeFs, { type Stats } from 'node:fs';
import path from 'node:path';

/**
 * ADR-0009: the data folder of Kryptris before 2.0, named after the working title. Existing
 * installations still have their data there until the first start of 2.0 renames it.
 */
export const LEGACY_DATA_FOLDER = 'Vaulta';
export const DATA_FOLDER = 'Kryptris';

export type DataFolderOutcome =
  | 'fresh'
  | 'already-moved'
  | 'same-folder'
  | 'moved'
  | 'moved-by-other'
  | 'both-legacy-without-data'
  | 'target-without-data'
  | 'both-with-data'
  | 'target-unreadable'
  | 'legacy-unreadable'
  | 'legacy-not-directory'
  | 'legacy-in-use'
  | 'rename-failed'
  | 'raced'
  | 'resolver-error';

export interface DataFolderDecision {
  /** The folder main uses as userData for this session. */
  readonly folder: string;
  readonly outcome: DataFolderOutcome;
  /** The errno code of a failed look or rename, kept for the error log. */
  readonly code: string | null;
  /** "dev:ino" of the old folder when this session uses it; checked again after the lock. */
  readonly identity: string | null;
  /** "dev:ino" of the old folder while it still exists after the decision. */
  readonly legacyIdentity: string | null;
  /** Both folders hold a vault: the user gets one calm hint about the old one. */
  readonly showHint: boolean;
  readonly legacyHoldsData: boolean;
}

export type DataFolderFs = Pick<
  typeof nodeFs,
  'lstatSync' | 'statSync' | 'readdirSync' | 'renameSync'
>;

export interface ResolveDataFolderOptions {
  /** app.getPath('appData'); never userData, which Electron creates when it is read. */
  readonly appData: string;
  readonly platform?: NodeJS.Platform;
  readonly fs?: DataFolderFs;
  /** Blocks the thread; main has nothing else to do this early. */
  readonly sleep?: (milliseconds: number) => void;
}

/** Files that exist only while a running Kryptris (Chromium's process singleton) holds the folder. */
const WINDOWS_IN_USE_MARKER = 'lockfile';
const POSIX_IN_USE_MARKER = 'SingletonLock';
/** A rename that fails with these lost a race against another start: look again once. */
const RACE_CODES: ReadonlySet<string> = new Set(['ENOENT', 'EEXIST', 'ENOTEMPTY']);
/** Defender, the indexer or OneDrive hold a file for a moment: retried on Windows only. */
const TRANSIENT_CODES: ReadonlySet<string> = new Set(['EPERM', 'EBUSY', 'EACCES']);
/** At most one second per rename; only a lost race (RACE_CODES) allows a second rename. */
const RETRY_DELAYS_MS: readonly number[] = [50, 100, 200, 300, 350];

function blockingSleep(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'UNKNOWN';
}

type Look = { info: Stats; code: null } | { info: null; code: string };

function look(fs: DataFolderFs, target: string): Look {
  try {
    return { info: fs.lstatSync(target), code: null };
  } catch (error) {
    return { info: null, code: errorCode(error) };
  }
}

function exists(fs: DataFolderFs, target: string): boolean {
  return look(fs, target).info !== null;
}

function identityOf(fs: DataFolderFs, folder: string): string | null {
  try {
    const info = fs.statSync(folder, { bigint: true });
    return `${String(info.dev)}:${String(info.ino)}`;
  } catch {
    return null;
  }
}

/** The same test as VaultaController.assertNoDataWithoutProfile, plus the profile itself. */
export function holdsVaultData(folder: string, fs: DataFolderFs = nodeFs): boolean {
  const data = path.join(folder, 'data');
  if (exists(fs, path.join(data, 'profile.json'))) return true;
  if (exists(fs, path.join(data, 'audit.vaulta'))) return true;
  for (const name of ['vaults', 'attachments']) {
    try {
      if (fs.readdirSync(path.join(data, name)).length > 0) return true;
    } catch {
      // Missing or unreadable: no evidence of data.
    }
  }
  return false;
}

/**
 * The one rename of the move. On Windows a file that something holds for a moment makes it fail
 * with EPERM, EBUSY or EACCES; it is tried again for at most a second. Returns the error code of
 * the last try, or null once the folder is renamed.
 */
function renameFolder(
  fs: DataFolderFs,
  from: string,
  to: string,
  platform: NodeJS.Platform,
  sleep: (milliseconds: number) => void,
): string | null {
  for (let retry = 0; ; retry += 1) {
    try {
      fs.renameSync(from, to);
      return null;
    } catch (error) {
      const code = errorCode(error);
      const delay =
        platform === 'win32' && TRANSIENT_CODES.has(code) ? RETRY_DELAYS_MS[retry] : undefined;
      if (delay === undefined) return code;
      sleep(delay);
    }
  }
}

/**
 * ADR-0009: decides the data folder before anything opens a file in it, and moves
 * <appData>\Vaulta to <appData>\Kryptris with a single rename when that is safe. It never
 * deletes, copies, merges, overwrites or creates a folder; every failure keeps the old folder for
 * this session, and the next start tries again. It never throws: a throw before
 * app.setPath('userData') would make Electron create <appData>\kryptris, which NTFS treats as the
 * new folder.
 */
export function resolveDataFolder(options: ResolveDataFolderOptions): DataFolderDecision {
  const fs = options.fs ?? nodeFs;
  const platform = options.platform ?? process.platform;
  const sleep = options.sleep ?? blockingSleep;
  const legacy = path.join(options.appData, LEGACY_DATA_FOLDER);
  const target = path.join(options.appData, DATA_FOLDER);

  const decide = (
    folder: string,
    outcome: DataFolderOutcome,
    code: string | null = null,
    flags: { showHint?: boolean; legacyHoldsData?: boolean } = {},
  ): DataFolderDecision => {
    const legacyIdentity = identityOf(fs, legacy);
    return {
      folder,
      outcome,
      code,
      identity: folder === legacy ? legacyIdentity : null,
      legacyIdentity,
      showHint: flags.showHint ?? false,
      legacyHoldsData: flags.legacyHoldsData ?? false,
    };
  };

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const targetLook = look(fs, target);
      const legacyLook = look(fs, legacy);

      if (targetLook.info === null && targetLook.code !== 'ENOENT') {
        // Kryptris cannot even be looked at: keep the old folder if there is one.
        return decide(
          legacyLook.info === null ? target : legacy,
          'target-unreadable',
          targetLook.code,
        );
      }

      if (targetLook.info !== null) {
        if (legacyLook.info === null) return decide(target, 'already-moved');
        const targetIdentity = identityOf(fs, target);
        if (targetIdentity !== null && targetIdentity === identityOf(fs, legacy)) {
          // A link or junction makes both names one folder: no second vault, nothing to hint at.
          return decide(target, 'same-folder');
        }
        const legacyData =
          (legacyLook.info.isDirectory() || legacyLook.info.isSymbolicLink()) &&
          holdsVaultData(legacy, fs);
        if (!legacyData) return decide(target, 'both-legacy-without-data');
        if (!holdsVaultData(target, fs)) {
          // An empty Kryptris next to a vault in Vaulta would show the setup screen as if the
          // data were lost: keep using the old folder and touch nothing.
          return decide(legacy, 'target-without-data', null, { legacyHoldsData: true });
        }
        return decide(target, 'both-with-data', null, { showHint: true, legacyHoldsData: true });
      }

      if (legacyLook.info === null) {
        // Vaulta cannot be looked at (Defender, an ACL): it may hold the vault, so this session
        // stays on it rather than showing the setup screen in an empty Kryptris.
        return legacyLook.code === 'ENOENT'
          ? decide(target, 'fresh')
          : decide(legacy, 'legacy-unreadable', legacyLook.code);
      }
      if (!legacyLook.info.isDirectory() && !legacyLook.info.isSymbolicLink()) {
        return decide(target, 'legacy-not-directory');
      }
      const marker = platform === 'win32' ? WINDOWS_IN_USE_MARKER : POSIX_IN_USE_MARKER;
      if (exists(fs, path.join(legacy, marker))) {
        // An older Kryptris runs on this folder; its lock makes this start quit right after.
        return decide(legacy, 'legacy-in-use', null, {
          legacyHoldsData: holdsVaultData(legacy, fs),
        });
      }
      const code = renameFolder(fs, legacy, target, platform, sleep);
      if (code === null) return decide(target, 'moved');
      if (RACE_CODES.has(code) && attempt === 0) continue;
      if (exists(fs, target) && !exists(fs, legacy)) return decide(target, 'moved-by-other', code);
      return decide(legacy, 'rename-failed', code);
    }
    // Two races in a row: decide without touching anything.
    return exists(fs, target) ? decide(target, 'raced') : decide(legacy, 'raced');
  } catch (error) {
    return {
      folder: exists(fs, legacy) ? legacy : target,
      outcome: 'resolver-error',
      code: errorCode(error),
      identity: null,
      legacyIdentity: null,
      showHint: false,
      legacyHoldsData: false,
    };
  }
}

/**
 * After requestSingleInstanceLock(): a session on the old folder needs it to be the same folder
 * still. If another start renamed it meanwhile, the lock call has just created an empty Vaulta.
 */
export function stillSameFolder(decision: DataFolderDecision, fs: DataFolderFs = nodeFs): boolean {
  return decision.identity === null || identityOf(fs, decision.folder) === decision.identity;
}

/**
 * The old and the new folder when this start uses the moved folder (moved now or at an earlier
 * start), so that paths stored inside the old one can follow it. Null for every other outcome.
 */
export function dataFolderMove(
  decision: DataFolderDecision,
): { readonly from: string; readonly to: string } | null {
  if (decision.outcome !== 'moved' && decision.outcome !== 'already-moved') return null;
  return {
    from: path.join(path.dirname(decision.folder), LEGACY_DATA_FOLDER),
    to: decision.folder,
  };
}

/**
 * A path inside the old data folder, moved along with it: the same path under the new folder.
 * Windows paths compare without case; any other path must match exactly. Null if not inside.
 */
export function pathAfterMove(
  value: string,
  move: { readonly from: string; readonly to: string },
  platform: NodeJS.Platform,
): string | null {
  const separator = platform === 'win32' ? path.win32.sep : path.posix.sep;
  const comparable = (text: string): string =>
    platform === 'win32' ? text.toLocaleLowerCase('en-US') : text;
  const from = move.from.endsWith(separator) ? move.from.slice(0, -1) : move.from;
  const inside =
    comparable(value) === comparable(from) ||
    comparable(value).startsWith(comparable(from + separator));
  return inside ? move.to + value.slice(from.length) : null;
}
