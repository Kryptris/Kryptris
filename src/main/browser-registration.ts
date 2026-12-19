import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  BROWSER_BRIDGE_AVAILABLE,
  BROWSER_EXTENSION_IDS,
  BROWSER_HOST_NAME,
  BUILD_VARIANT,
  DATA_DIR_NAME,
  PRODUCT_NAME,
  type BuildVariant,
} from '../shared/features.generated';
import { BROWSER_HOST_SHA256 } from './browser-host.generated';

/**
 * Registration of the browser relay for Chrome and Edge (ADR 0012, "Nur in der installierten
 * Version" and "Registrierung, Update und Deinstallation"):
 *
 * - available only with BROWSER_BRIDGE_AVAILABLE, on Windows, in the per-user NSIS installation at
 *   the suggested place (`%LOCALAPPDATA%\Programs\<folder>\` with the uninstaller next to the
 *   exe; the experimental ZIP build is the one exception), with at least one extension ID of the
 *   variant and a packaged relay whose SHA-256 is the one embedded at build time;
 * - writes `%APPDATA%\<data folder>\browser\<host>.json` and the default value of
 *   `HKCU\Software\{Google\Chrome,Microsoft\Edge}\NativeMessagingHosts\<host>` through
 *   `%SystemRoot%\System32\reg.exe` (execFile, no shell);
 * - never replaces keys that point elsewhere without the user's confirmation (`stale`), and removes
 *   only keys and a manifest that point to this installation.
 *
 * With the switch off nothing here reads or writes the registry or a file.
 */

/** Where electron-builder puts the relay: resources/browser-host/ next to app.asar. */
export const BROWSER_HOST_DIR = 'browser-host';
export const BROWSER_HOST_FILE = 'kryptris-browser-host.exe';

/** Why the relay cannot be registered from this copy of Kryptris; the UI shows a text per code. */
export type RegistrationBlocker =
  | 'feature-off'
  | 'not-windows'
  | 'not-installed'
  | 'legacy-data-folder'
  | 'no-extension-ids'
  | 'relay-missing'
  | 'relay-mismatch';

export type RegistrationState =
  | { readonly state: 'unavailable'; readonly reason: RegistrationBlocker }
  /** Manifest and both keys point to this installation. */
  | { readonly state: 'registered' }
  /** No key exists. */
  | { readonly state: 'unregistered' }
  /** A key or the manifest points to another relay: re-register only after confirmation. */
  | { readonly state: 'stale' };

/** The default value of a key under HKCU; null when the key does not exist. */
export interface RegistryAccess {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface BrowserHostRegistrationOptions {
  execPath: string;
  /** Electron's process.resourcesPath. */
  resourcesPath: string;
  /** The roaming AppData folder (app.getPath('appData')). */
  appData: string;
  /** %LOCALAPPDATA%; undefined: not the per-user installation. */
  localAppData: string | undefined;
  /** The data folder of this session (app.getPath('userData')). */
  dataFolder: string;
  registry: RegistryAccess;
  available?: boolean;
  platform?: NodeJS.Platform;
  arch?: string;
  variant?: BuildVariant;
  productFilename?: string;
  dataDirName?: string;
  hostName?: string;
  /** Comma-separated extension IDs (BROWSER_EXTENSION_IDS). */
  extensionIds?: string;
  /** The SHA-256 of the relay per arch, embedded at build time (browser-host.generated.ts). */
  expectedHashes?: Readonly<Record<string, string>>;
  fileExists?: (file: string) => boolean;
  /**
   * The canonical form of an existing path (default fs.realpathSync.native: on Windows the long
   * names instead of 8.3 short names, and the target of a junction), so that a start through
   * another form of the same folder neither fails the place check nor sees its own manifest as
   * foreign. A path it cannot resolve stays as given.
   */
  realpath?: (file: string) => string;
}

const EXTENSION_ID = /^[a-p]{32}$/u;

/** The keys Chrome and Edge read (ADR 0012, "Geklärt in Schritt 7"). */
export function nativeMessagingKeys(hostName: string): string[] {
  return [
    `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${hostName}`,
    `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${hostName}`,
  ];
}

/** Windows compares paths without regard to case. */
function samePath(a: string, b: string): boolean {
  return path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
}

/**
 * Whether the exe is the per-user NSIS installation at the suggested place: its folder is
 * `%LOCALAPPDATA%\Programs\<product>` (electron-builder's per-user default
 * `$LOCALAPPDATA\Programs\${APP_FILENAME}`) and holds `Uninstall <product>.exe`. A ZIP copy, a
 * chosen folder, also a sibling in Programs, and the installation for all users (Program Files)
 * are not. The caller passes canonical paths (`realpath`).
 */
export function isInstalledLocation(
  execPath: string,
  localAppData: string | undefined,
  productFilename: string,
  fileExists: (file: string) => boolean,
): boolean {
  if (localAppData === undefined || !path.win32.isAbsolute(localAppData)) return false;
  if (!path.win32.isAbsolute(execPath)) return false;
  const folder = path.win32.dirname(path.win32.resolve(execPath));
  const programs = path.win32.join(path.win32.resolve(localAppData), 'Programs');
  if (!samePath(path.win32.dirname(folder), programs)) return false;
  if (path.win32.basename(folder).toLowerCase() !== productFilename.toLowerCase()) return false;
  return fileExists(path.win32.join(folder, `Uninstall ${productFilename}.exe`));
}

/** The host manifest (Chrome's native messaging format). */
export function hostManifest(
  hostName: string,
  relayPath: string,
  extensionIds: readonly string[],
): string {
  const manifest = {
    name: hostName,
    description: PRODUCT_NAME,
    path: relayPath,
    type: 'stdio',
    allowed_origins: extensionIds.map((id) => `chrome-extension://${id}/`),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export class BrowserHostRegistration {
  public readonly relayPath: string;
  public readonly manifestPath: string;
  private readonly keys: string[];
  private readonly extensionIds: string[];
  private operations: Promise<unknown> = Promise.resolve();

  public constructor(private readonly options: BrowserHostRegistrationOptions) {
    const hostName = options.hostName ?? BROWSER_HOST_NAME;
    this.relayPath = path.join(
      this.canonical(options.resourcesPath),
      BROWSER_HOST_DIR,
      BROWSER_HOST_FILE,
    );
    this.manifestPath = path.join(
      options.appData,
      options.dataDirName ?? DATA_DIR_NAME,
      'browser',
      `${hostName}.json`,
    );
    this.keys = nativeMessagingKeys(hostName);
    const ids = (options.extensionIds ?? BROWSER_EXTENSION_IDS).split(',').filter(Boolean);
    // Fail closed: one malformed ID and nothing is registered.
    this.extensionIds = ids.every((id) => EXTENSION_ID.test(id)) ? ids : [];
  }

  /** Off and outside Windows the registration does not exist, and nothing is touched. */
  private get active(): boolean {
    return (
      (this.options.available ?? BROWSER_BRIDGE_AVAILABLE) &&
      (this.options.platform ?? process.platform) === 'win32'
    );
  }

  /** What keeps this copy from registering, or null; reads the relay for its hash. */
  public async blocker(): Promise<RegistrationBlocker | null> {
    if (!(this.options.available ?? BROWSER_BRIDGE_AVAILABLE)) return 'feature-off';
    if ((this.options.platform ?? process.platform) !== 'win32') return 'not-windows';
    // ADR 0012: only the experimental ZIP build may register from its own folder.
    if (
      (this.options.variant ?? BUILD_VARIANT) !== 'experimental' &&
      !isInstalledLocation(
        this.canonical(this.options.execPath),
        this.options.localAppData === undefined
          ? undefined
          : this.canonical(this.options.localAppData),
        this.options.productFilename ?? PRODUCT_NAME,
        this.options.fileExists ?? existsSync,
      )
    ) {
      return 'not-installed';
    }
    // A session that still runs in the folder of 1.x (ADR-0009) must not create the new data
    // folder for the manifest: an empty one would keep the move from ever happening.
    if (!samePath(this.options.dataFolder, path.dirname(path.dirname(this.manifestPath)))) {
      return 'legacy-data-folder';
    }
    if (this.extensionIds.length === 0) return 'no-extension-ids';
    let relay: Buffer;
    try {
      relay = await readFile(this.relayPath);
    } catch {
      return 'relay-missing';
    }
    const expected = (this.options.expectedHashes ?? BROWSER_HOST_SHA256)[
      this.options.arch ?? process.arch
    ];
    const actual = createHash('sha256').update(relay).digest('hex');
    return expected !== undefined && /^[0-9a-f]{64}$/u.test(expected) && actual === expected
      ? null
      : 'relay-mismatch';
  }

  /** The state of keys and manifest, without writing anything. */
  public state(): Promise<RegistrationState> {
    return this.serialized(async () => {
      const blocker = await this.blocker();
      if (blocker === 'feature-off' || blocker === 'not-windows') {
        return { state: 'unavailable', reason: blocker };
      }
      const found = await this.inspect();
      if (found === 'stale') return { state: 'stale' };
      if (blocker !== null) return { state: 'unavailable', reason: blocker };
      return { state: found === 'registered' ? 'registered' : 'unregistered' };
    });
  }

  /**
   * After every unlock (ADR 0012): switched on, writes manifest and keys again, unless a key
   * points elsewhere (`stale`); switched off, removes what points to this installation.
   */
  public sync(enabled: boolean): Promise<RegistrationState> {
    return enabled ? this.register(false) : this.unregister();
  }

  /**
   * Writes manifest and keys. `replaceStale` is the user's confirmation that keys pointing to
   * another relay may be replaced; without it such keys stay and the result is `stale`.
   */
  public register(replaceStale: boolean): Promise<RegistrationState> {
    return this.serialized(async () => {
      // Switch, platform, place, IDs and the relay's hash, before anything is read or written.
      const blocker = await this.blocker();
      if (blocker !== null) return { state: 'unavailable', reason: blocker };
      const found = await this.inspect();
      if (found === 'stale' && !replaceStale) return { state: 'stale' };
      if (found !== 'registered') await this.write();
      return { state: 'registered' };
    });
  }

  /** Removes keys and manifest, but only those that point to this installation. */
  public unregister(): Promise<RegistrationState> {
    return this.serialized(async () => {
      if (!this.active) return { state: 'unavailable', reason: await this.inactiveReason() };
      if (!(await this.manifestIsOurs())) {
        const keys = await Promise.all(this.keys.map((key) => this.options.registry.read(key)));
        return { state: keys.some((value) => value !== null) ? 'stale' : 'unregistered' };
      }
      for (const key of this.keys) {
        const value = await this.options.registry.read(key);
        if (value !== null && samePath(value, this.manifestPath)) {
          await this.options.registry.remove(key);
        }
      }
      await rm(this.manifestPath, { force: true });
      const left = await Promise.all(this.keys.map((key) => this.options.registry.read(key)));
      return { state: left.some((value) => value !== null) ? 'stale' : 'unregistered' };
    });
  }

  private async inactiveReason(): Promise<RegistrationBlocker> {
    return (await this.blocker()) ?? 'feature-off';
  }

  /**
   * `registered`: both keys point to the manifest, and it is exactly the one this version writes.
   * `stale`: a key points to another manifest, or the manifest names another relay. `partial`:
   * anything else (a key or the manifest missing, the manifest outdated), which a write repairs
   * without asking, so every unlock brings `allowed_origins` to this version's extension IDs.
   */
  private async inspect(): Promise<'registered' | 'unregistered' | 'stale' | 'partial'> {
    const values = await Promise.all(this.keys.map((key) => this.options.registry.read(key)));
    if (values.some((value) => value !== null && !samePath(value, this.manifestPath))) {
      return 'stale';
    }
    if (values.every((value) => value === null)) return 'unregistered';
    const manifest = await this.readManifest();
    if (manifest === 'foreign') return 'stale';
    if (manifest !== 'ours' || values.some((value) => value === null)) return 'partial';
    return 'registered';
  }

  private async manifestIsOurs(): Promise<boolean> {
    const manifest = await this.readManifest();
    return manifest === 'ours' || manifest === 'outdated';
  }

  /**
   * `ours`: exactly the manifest this version writes. `outdated`: it names this relay but differs
   * otherwise (extension IDs of another version, an added origin, another field), which a write
   * replaces without asking. `foreign`: it names another relay or cannot be read.
   */
  private async readManifest(): Promise<'ours' | 'outdated' | 'foreign' | 'missing'> {
    let text: string;
    try {
      text = await readFile(this.manifestPath, 'utf8');
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'foreign';
    }
    if (text === this.manifestText()) return 'ours';
    try {
      const manifest = JSON.parse(text) as { path?: unknown };
      return typeof manifest.path === 'string' && samePath(manifest.path, this.relayPath)
        ? 'outdated'
        : 'foreign';
    } catch {
      return 'foreign';
    }
  }

  private manifestText(): string {
    return hostManifest(
      this.options.hostName ?? BROWSER_HOST_NAME,
      this.relayPath,
      this.extensionIds,
    );
  }

  /** The manifest first (through a temporary file), then both keys. */
  private async write(): Promise<void> {
    const text = this.manifestText();
    await mkdir(path.dirname(this.manifestPath), { recursive: true });
    const temporary = `${this.manifestPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, text, { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, this.manifestPath);
    } finally {
      await rm(temporary, { force: true });
    }
    for (const key of this.keys) await this.options.registry.write(key, this.manifestPath);
  }

  private canonical(file: string): string {
    // A relative path would become one below the working folder.
    if (!path.win32.isAbsolute(file)) return file;
    try {
      return (this.options.realpath ?? realpathSync.native)(file);
    } catch {
      return file;
    }
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operations.then(operation, operation);
    this.operations = next.catch(() => undefined);
    return next;
  }
}

/** Thrown by the reg.exe access; the message is a code, never a path. */
export class RegistryError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = 'RegistryError';
  }
}

type ExecFile = (
  file: string,
  args: readonly string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

function runFile(file: string, args: readonly string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    execFile(
      file,
      [...args],
      { shell: false, windowsHide: true, timeout: 15_000, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error !== null && typeof error.code !== 'number') {
          // Not started or killed by the timeout; the message would name the command line.
          reject(new RegistryError(error.killed ? 'reg-timeout' : 'reg-not-started'));
          return;
        }
        resolve({ code: error === null ? 0 : (error.code as number), stdout, stderr });
      },
    );
  });
}

/**
 * The default value from the text of `reg export` (UTF-16LE with BOM, decoded): the `@=` line of
 * the key's own section. A value other than REG_SZ is returned as an empty-path marker that never
 * equals a manifest path.
 */
export function parseRegExport(text: string, key: string): string | null {
  const full = key.replace(/^HKCU\\/u, 'HKEY_CURRENT_USER\\');
  const lines = text.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `[${full}]`.toLowerCase());
  if (start === -1) return null;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('[')) break;
    if (!line.startsWith('@=')) continue;
    const match = /^@="((?:[^"\\]|\\.)*)"$/u.exec(line.trimEnd());
    if (match === null) return '\0';
    return (match[1] ?? '').replace(/\\(.)/gu, '$1');
  }
  return '';
}

/**
 * The registry through `%SystemRoot%\System32\reg.exe`. Reading goes through `reg export` into a
 * temporary file: its UTF-16 keeps any path exact, while `reg query` prints in the OEM code page.
 */
export function createRegExe(
  options: { systemRoot?: string; tempDir?: string; run?: ExecFile } = {},
): RegistryAccess {
  const reg = path.win32.join(
    options.systemRoot ?? process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'reg.exe',
  );
  const run = options.run ?? runFile;
  const tempDir = options.tempDir ?? os.tmpdir();
  return {
    read: async (key) => {
      if ((await run(reg, ['query', key])).code !== 0) return null;
      const file = path.join(tempDir, `kryptris-reg-${randomUUID()}.reg`);
      try {
        if ((await run(reg, ['export', key, file, '/y'])).code !== 0) {
          throw new RegistryError('reg-export-failed');
        }
        return parseRegExport((await readFile(file)).toString('utf16le'), key);
      } finally {
        await rm(file, { force: true });
      }
    },
    write: async (key, value) => {
      const result = await run(reg, ['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f']);
      if (result.code !== 0) throw new RegistryError('reg-add-failed');
    },
    remove: async (key) => {
      const result = await run(reg, ['delete', key, '/f']);
      if (result.code !== 0 && (await run(reg, ['query', key])).code === 0) {
        throw new RegistryError('reg-delete-failed');
      }
    },
  };
}
