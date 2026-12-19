import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  BrowserHostRegistration,
  type BrowserHostRegistrationOptions,
  createRegExe,
  hostManifest,
  isInstalledLocation,
  nativeMessagingKeys,
  parseRegExport,
  type RegistryAccess,
} from '../../src/main/browser-registration';

const HOST = 'org.kryptris.browser.test';
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const RELAY = Buffer.from('MZ relay of the test');
const RELAY_SHA = createHash('sha256').update(RELAY).digest('hex');
const [CHROME, EDGE] = nativeMessagingKeys(HOST) as [string, string];

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** HKCU as a map; `calls` lists every access, `broken` makes every access throw. */
class FakeRegistry implements RegistryAccess {
  public readonly values = new Map<string, string>();
  public readonly calls: string[] = [];
  public broken = false;

  public read(key: string): Promise<string | null> {
    this.touch(`read ${key}`);
    return Promise.resolve(this.values.get(key) ?? null);
  }

  public write(key: string, value: string): Promise<void> {
    this.touch(`write ${key}`);
    this.values.set(key, value);
    return Promise.resolve();
  }

  public remove(key: string): Promise<void> {
    this.touch(`remove ${key}`);
    this.values.delete(key);
    return Promise.resolve();
  }

  private touch(call: string): void {
    if (this.broken) throw new Error(`unexpected registry access: ${call}`);
    this.calls.push(call);
  }
}

async function setup(overrides: Partial<BrowserHostRegistrationOptions> = {}) {
  // Canonical, like the relay path the registration derives (on Windows runners the temporary
  // folder can be an 8.3 short path).
  const root = realpathSync.native(await mkdtemp(path.join(os.tmpdir(), 'kryptris-registration-')));
  directories.push(root);
  const resourcesPath = path.join(root, 'install', 'resources');
  const appData = path.join(root, 'AppData', 'Roaming');
  await mkdir(path.join(resourcesPath, 'browser-host'), { recursive: true });
  await writeFile(path.join(resourcesPath, 'browser-host', 'kryptris-browser-host.exe'), RELAY);
  const registry = new FakeRegistry();
  const registration = new BrowserHostRegistration({
    execPath: path.join(root, 'install', 'Kryptris Test.exe'),
    resourcesPath,
    appData,
    localAppData: undefined,
    dataFolder: path.join(appData, 'Kryptris-Test'),
    registry,
    available: true,
    platform: 'win32',
    arch: 'x64',
    // The experimental build may register from any folder; the place has its own tests.
    variant: 'experimental',
    productFilename: 'Kryptris Test',
    dataDirName: 'Kryptris-Test',
    hostName: HOST,
    extensionIds: ID,
    expectedHashes: { x64: RELAY_SHA },
    ...overrides,
  });
  return { root, registry, registration, appData, resourcesPath };
}

describe('BrowserHostRegistration', () => {
  it('schreibt Manifest und beide Schlüssel und ist danach registriert', async () => {
    const { registration, registry, appData, resourcesPath } = await setup();
    expect(await registration.state()).toEqual({ state: 'unregistered' });
    expect(await registration.sync(true)).toEqual({ state: 'registered' });
    const manifestPath = path.join(appData, 'Kryptris-Test', 'browser', `${HOST}.json`);
    expect(registration.manifestPath).toBe(manifestPath);
    expect(registry.values.get(CHROME)).toBe(manifestPath);
    expect(registry.values.get(EDGE)).toBe(manifestPath);
    expect(CHROME).toBe(`HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}`);
    expect(EDGE).toBe(`HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST}`);
    expect(JSON.parse(await readFile(manifestPath, 'utf8'))).toEqual({
      name: HOST,
      description: 'Kryptris',
      path: path.join(resourcesPath, 'browser-host', 'kryptris-browser-host.exe'),
      type: 'stdio',
      allowed_origins: [`chrome-extension://${ID}/`],
    });
    // No temporary file is left next to the manifest.
    expect(await readdir(path.dirname(manifestPath))).toEqual([`${HOST}.json`]);
    expect(await registration.state()).toEqual({ state: 'registered' });
  });

  it('schreibt bei jedem Entsperren nur, was fehlt, und repariert ohne Rückfrage', async () => {
    const { registration, registry } = await setup();
    await registration.sync(true);
    registry.calls.length = 0;
    expect(await registration.sync(true)).toEqual({ state: 'registered' });
    expect(registry.calls.filter((call) => call.startsWith('write'))).toEqual([]);
    // An update or a repair removed one key and the manifest: both come back.
    registry.values.delete(EDGE);
    await rm(registration.manifestPath);
    expect(await registration.sync(true)).toEqual({ state: 'registered' });
    expect(registry.values.get(EDGE)).toBe(registration.manifestPath);
    expect(JSON.parse(await readFile(registration.manifestPath, 'utf8'))).toMatchObject({
      path: registration.relayPath,
    });
  });

  it('schreibt ein Manifest neu, das dieses Relay nennt, aber anders lautet', async () => {
    const { registration, registry, resourcesPath } = await setup();
    await registration.sync(true);
    const expected = hostManifest(HOST, registration.relayPath, [ID]);
    expect(await readFile(registration.manifestPath, 'utf8')).toBe(expected);
    const changes: Array<(manifest: Record<string, unknown>) => void> = [
      // An origin added by someone else, or the IDs of another version (step 9 adds Edge's).
      (manifest) => {
        manifest.allowed_origins = [
          `chrome-extension://${ID}/`,
          `chrome-extension://${'z'.repeat(32)}/`,
        ];
      },
      (manifest) => {
        manifest.type = 'other';
      },
      // The same relay, written with other case.
      (manifest) => {
        manifest.path = path.join(resourcesPath, 'browser-host', 'KRYPTRIS-BROWSER-HOST.EXE');
      },
    ];
    for (const change of changes) {
      const manifest = JSON.parse(expected) as Record<string, unknown>;
      change(manifest);
      await writeFile(registration.manifestPath, JSON.stringify(manifest));
      expect(await registration.state()).toEqual({ state: 'unregistered' });
      registry.calls.length = 0;
      expect(await registration.sync(true)).toEqual({ state: 'registered' });
      expect(await readFile(registration.manifestPath, 'utf8')).toBe(expected);
      expect(registry.calls.filter((call) => call.startsWith('write'))).toEqual([
        `write ${CHROME}`,
        `write ${EDGE}`,
      ]);
    }
    // Switched off, an outdated manifest of this relay is still removed with its keys.
    await writeFile(registration.manifestPath, JSON.stringify({ path: registration.relayPath }));
    expect(await registration.sync(false)).toEqual({ state: 'unregistered' });
    expect(registry.values.size).toBe(0);
    await expect(readFile(registration.manifestPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('ersetzt einen Schlüssel auf ein anderes Relay erst nach Bestätigung', async () => {
    const { registration, registry, root } = await setup();
    const other = path.join(root, 'elsewhere', `${HOST}.json`);
    registry.values.set(CHROME, other);
    expect(await registration.state()).toEqual({ state: 'stale' });
    expect(await registration.sync(true)).toEqual({ state: 'stale' });
    expect(registry.values.get(CHROME)).toBe(other);
    expect(registry.values.has(EDGE)).toBe(false);
    await expect(readFile(registration.manifestPath)).rejects.toMatchObject({ code: 'ENOENT' });
    // Switched off, keys of another installation stay, too.
    expect(await registration.sync(false)).toEqual({ state: 'stale' });
    expect(registry.values.get(CHROME)).toBe(other);
    expect(await registration.register(true)).toEqual({ state: 'registered' });
    expect(registry.values.get(CHROME)).toBe(registration.manifestPath);
  });

  it('hält ein Manifest, das auf ein anderes Relay zeigt, für fremd', async () => {
    const { registration, registry } = await setup();
    await registration.sync(true);
    await writeFile(
      registration.manifestPath,
      JSON.stringify({ name: HOST, path: 'C:\\Users\\x\\evil.exe' }),
    );
    expect(await registration.sync(true)).toEqual({ state: 'stale' });
    // Off: neither the keys nor the foreign manifest are removed.
    expect(await registration.sync(false)).toEqual({ state: 'stale' });
    expect(registry.values.size).toBe(2);
    await writeFile(registration.manifestPath, 'kein JSON');
    expect(await registration.state()).toEqual({ state: 'stale' });
  });

  it('entfernt ausgeschaltet nur, was auf diese Installation zeigt', async () => {
    const { registration, registry, root } = await setup();
    await registration.sync(true);
    const other = path.join(root, 'elsewhere', `${HOST}.json`);
    registry.values.set(EDGE, other);
    expect(await registration.sync(false)).toEqual({ state: 'stale' });
    expect(registry.values.has(CHROME)).toBe(false);
    expect(registry.values.get(EDGE)).toBe(other);
    await expect(readFile(registration.manifestPath)).rejects.toMatchObject({ code: 'ENOENT' });
    registry.values.delete(EDGE);
    expect(await registration.sync(false)).toEqual({ state: 'unregistered' });
  });

  it('vergleicht Pfade ohne Rücksicht auf Groß- und Kleinschreibung', async () => {
    const { registration, registry } = await setup();
    await registration.sync(true);
    registry.values.set(CHROME, registration.manifestPath.toUpperCase());
    expect(await registration.state()).toEqual({ state: 'registered' });
  });

  it('prüft den SHA-256 des Relays, bevor es etwas liest oder schreibt', async () => {
    const wrong = await setup({ expectedHashes: { x64: 'f'.repeat(64) } });
    expect(await wrong.registration.sync(true)).toEqual({
      state: 'unavailable',
      reason: 'relay-mismatch',
    });
    expect(wrong.registry.calls).toEqual([]);
    // No hash for this arch embedded (a build without relay): never registered.
    const arm = await setup({ arch: 'arm64' });
    expect(await arm.registration.sync(true)).toMatchObject({ reason: 'relay-mismatch' });
    const missing = await setup();
    await rm(missing.registration.relayPath);
    expect(await missing.registration.sync(true)).toMatchObject({ reason: 'relay-missing' });
    expect([...arm.registry.calls, ...missing.registry.calls]).toEqual([]);
  });

  it('registriert ohne gültige Erweiterungs-ID nichts', async () => {
    for (const extensionIds of ['', 'ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP', `${ID},zz`]) {
      const { registration, registry } = await setup({ extensionIds });
      expect(await registration.sync(true)).toEqual({
        state: 'unavailable',
        reason: 'no-extension-ids',
      });
      expect(registry.calls).toEqual([]);
    }
  });

  it('berührt mit ausgeschaltetem Schalter und außerhalb von Windows nichts', async () => {
    for (const overrides of [{ available: false }, { platform: 'linux' as const }]) {
      const { registration, registry, appData } = await setup(overrides);
      registry.broken = true;
      const reason = overrides.available === false ? 'feature-off' : 'not-windows';
      for (const result of [
        await registration.sync(true),
        await registration.sync(false),
        await registration.register(true),
        await registration.unregister(),
        await registration.state(),
      ]) {
        expect(result).toEqual({ state: 'unavailable', reason });
      }
      await expect(readdir(appData)).rejects.toMatchObject({ code: 'ENOENT' });
    }
  });

  it('legt im alten Datenordner von 1.x keinen neuen Datenordner an', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-registration-'));
    directories.push(root);
    const appData = path.join(root, 'Roaming');
    const { registration, registry } = await setup({
      appData,
      dataFolder: path.join(appData, 'Vaulta'),
    });
    expect(await registration.sync(true)).toEqual({
      state: 'unavailable',
      reason: 'legacy-data-folder',
    });
    expect(registry.calls).toEqual([]);
    await expect(readdir(appData)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('verlangt außer im Testbuild die Installation für den eigenen Benutzer', async () => {
    const { registration, registry } = await setup({ variant: 'e2e-flags' });
    expect(await registration.sync(true)).toEqual({
      state: 'unavailable',
      reason: 'not-installed',
    });
    expect(registry.calls).toEqual([]);
  });
});

describe('isInstalledLocation', () => {
  const local = 'C:\\Users\\Jürgen\\AppData\\Local';
  const exe = `${local}\\Programs\\Kryptris\\Kryptris.exe`;
  const uninstaller = `${local}\\Programs\\Kryptris\\Uninstall Kryptris.exe`;
  const only =
    (...files: string[]) =>
    (file: string) =>
      files.includes(file);

  it('erkennt die Installation am vorgeschlagenen Ort mit Deinstallationsprogramm', () => {
    expect(isInstalledLocation(exe, local, 'Kryptris', only(uninstaller))).toBe(true);
    expect(
      isInstalledLocation(exe.toUpperCase(), `${local}\\`, 'Kryptris', (file) =>
        file.toLowerCase().endsWith('\\uninstall kryptris.exe'),
      ),
    ).toBe(true);
  });

  it('lehnt ZIP, eigenen Ordner, alle Benutzer und fehlendes Deinstallationsprogramm ab', () => {
    const all = () => true;
    expect(isInstalledLocation(exe, local, 'Kryptris', only())).toBe(false);
    expect(
      isInstalledLocation(
        'C:\\Users\\Jürgen\\Downloads\\Kryptris\\Kryptris.exe',
        local,
        'Kryptris',
        all,
      ),
    ).toBe(false);
    expect(
      isInstalledLocation(
        `${local}\\Programs\\Tools\\Kryptris\\Kryptris.exe`,
        local,
        'Kryptris',
        all,
      ),
    ).toBe(false);
    expect(
      isInstalledLocation('C:\\Program Files\\Kryptris\\Kryptris.exe', local, 'Kryptris', all),
    ).toBe(false);
    expect(isInstalledLocation(exe, undefined, 'Kryptris', all)).toBe(false);
    expect(isInstalledLocation(exe, 'relative\\Local', 'Kryptris', all)).toBe(false);
    expect(isInstalledLocation(exe, local, 'Kryptris E2E', only(uninstaller))).toBe(false);
    // A chosen folder next to the suggested one, even with the uninstaller of this product.
    expect(
      isInstalledLocation(`${local}\\Programs\\Tools\\Kryptris.exe`, local, 'Kryptris', all),
    ).toBe(false);
  });

  it('vergleicht kanonische Pfade: Kurznamen und Verbindungspunkte', async () => {
    const short = 'C:\\Users\\JRGEN~1\\AppData\\Local';
    const long = (file: string): string => file.replace(short, local);
    const fileExists = only(uninstaller);
    const options = {
      execPath: `${short}\\Programs\\Kryptris\\Kryptris.exe`,
      resourcesPath: `${short}\\Programs\\Kryptris\\resources`,
      appData: 'C:\\Users\\Jürgen\\AppData\\Roaming',
      localAppData: local,
      dataFolder: 'C:\\Users\\Jürgen\\AppData\\Roaming\\Kryptris',
      registry: new FakeRegistry(),
      available: true,
      platform: 'win32' as const,
      arch: 'x64',
      variant: 'release' as const,
      productFilename: 'Kryptris',
      dataDirName: 'Kryptris',
      hostName: HOST,
      extensionIds: ID,
      expectedHashes: { x64: RELAY_SHA },
      fileExists,
    };
    // Without canonical paths the short form fails the place check ...
    const raw = new BrowserHostRegistration({ ...options, realpath: (file) => file });
    expect(await raw.blocker()).toBe('not-installed');
    // ... with them it passes, and the relay path is the long one the manifest names.
    const canonical = new BrowserHostRegistration({ ...options, realpath: long });
    expect(await canonical.blocker()).toBe('relay-missing');
    expect(canonical.relayPath).toBe(
      path.join(
        `${local}\\Programs\\Kryptris\\resources`,
        'browser-host',
        'kryptris-browser-host.exe',
      ),
    );
    const viaShortLocal = new BrowserHostRegistration({
      ...options,
      execPath: exe,
      resourcesPath: `${local}\\Programs\\Kryptris\\resources`,
      localAppData: short,
      realpath: long,
    });
    expect(await viaShortLocal.blocker()).toBe('relay-missing');
    // A path that cannot be resolved stays as given; a relative one is never resolved.
    const failing = new BrowserHostRegistration({
      ...options,
      execPath: exe,
      localAppData: 'relative\\Local',
      realpath: () => {
        throw new Error('ENOENT');
      },
    });
    expect(await failing.blocker()).toBe('not-installed');
  });
});

describe('reg.exe', () => {
  const header = 'Windows Registry Editor Version 5.00';

  it('liest den Standardwert aus reg export, auch mit Umlauten und Anführungszeichen', () => {
    const text = [
      '\uFEFF' + header,
      '',
      `[HKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}]`,
      '"Other"="x"',
      '@="C:\\\\Users\\\\Jürgen\\\\AppData\\\\Roaming\\\\a \\"b\\".json"',
      '',
      `[HKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}\\Sub]`,
      '@="sub"',
      '',
    ].join('\r\n');
    expect(parseRegExport(text, CHROME)).toBe('C:\\Users\\Jürgen\\AppData\\Roaming\\a "b".json');
    // No default value, a value of another type, another key.
    const empty = `${header}\r\n\r\n[HKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}]\r\n"x"="y"\r\n`;
    expect(parseRegExport(empty, CHROME)).toBe('');
    const binary = empty.replace('"x"="y"', '@=hex(2):43,00,3a,00');
    expect(parseRegExport(binary, CHROME)).toBe('\0');
    expect(parseRegExport(empty, EDGE)).toBeNull();
  });

  it('ruft reg.exe aus System32 ohne Shell mit festen Argumenten auf', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-reg-'));
    directories.push(tempDir);
    const calls: string[][] = [];
    const registry = createRegExe({
      systemRoot: 'C:\\Windows',
      tempDir,
      run: async (file, args) => {
        calls.push([file, ...args]);
        if (args[0] === 'export') {
          const text = `\uFEFF${header}\r\n\r\n[HKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}]\r\n@="C:\\\\m.json"\r\n`;
          await writeFile(String(args[2]), Buffer.from(text, 'utf16le'));
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    expect(await registry.read(CHROME)).toBe('C:\\m.json');
    await registry.write(CHROME, 'C:\\Users\\Jürgen\\m.json');
    await registry.remove(CHROME);
    const reg = 'C:\\Windows\\System32\\reg.exe';
    expect(calls.map(([file]) => file)).toEqual([reg, reg, reg, reg]);
    expect(calls[0]).toEqual([reg, 'query', CHROME]);
    expect(calls[1]?.slice(0, 3)).toEqual([reg, 'export', CHROME]);
    expect(calls[1]?.[4]).toBe('/y');
    expect(calls[2]).toEqual([
      reg,
      'add',
      CHROME,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      'C:\\Users\\Jürgen\\m.json',
      '/f',
    ]);
    expect(calls[3]).toEqual([reg, 'delete', CHROME, '/f']);
    // The temporary export file is gone.
    expect(await readdir(tempDir)).toEqual([]);
  });

  it('meldet einen fehlenden Schlüssel als null und Fehler nur als Code', async () => {
    const missing = createRegExe({
      run: () => Promise.resolve({ code: 1, stdout: '', stderr: '' }),
    });
    expect(await missing.read(CHROME)).toBeNull();
    // Deleting a key that is already gone is no failure.
    await expect(missing.remove(CHROME)).resolves.toBeUndefined();
    await expect(missing.write(CHROME, 'C:\\m.json')).rejects.toThrow('reg-add-failed');
  });
});
