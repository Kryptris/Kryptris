import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

interface Language {
  lang: number;
  codepage: number;
}
interface VersionInfo {
  lang: number | string;
  getAllLanguagesForStringValues(): Language[];
  getStringValues(language: Language): Record<string, string>;
  setStringValues(language: Language, values: Record<string, string>): void;
  fixedInfo: { productVersionMS: number; productVersionLS: number };
  outputToResourceEntries(entries: unknown[]): void;
}
interface Resedit {
  NtExecutable: {
    createEmpty(): { generate(): ArrayBuffer };
    from(buffer: Buffer): { generate(): ArrayBuffer };
  };
  NtExecutableResource: {
    from(executable: unknown): { entries: unknown[]; outputResource(executable: unknown): void };
  };
  Resource: {
    VersionInfo: { createEmpty(): VersionInfo; fromEntries(entries: unknown[]): VersionInfo[] };
  };
}
type Hook = ((context: unknown) => Promise<void>) & {
  setProductVersion(file: string, version: string): Promise<void>;
};

// electron-builder's own copies: the hook must agree with exactly these.
const builder = path.dirname(require.resolve('electron-builder/package.json'));
const lib = path.dirname(require.resolve('app-builder-lib/package.json', { paths: [builder] }));
const resedit = require(require.resolve('resedit', { paths: [lib] })) as Resedit;
const { editWindowsResources } = require(path.join(lib, 'out/util/resEdit.js')) as {
  editWindowsResources: (options: Record<string, unknown>) => Promise<void>;
};
const hook = require('../../scripts/set-product-version.cjs') as Hook;
const packageJson = JSON.parse(await readFile('package.json', 'utf8')) as {
  version: string;
  build: Record<string, unknown>;
};
const VERSION = packageJson.version;
const EN_US = { lang: 0x0409, codepage: 1200 };

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A PE with a version resource, edited the way electron-builder 26.18.1 edits Kryptris.exe. */
async function packedExecutable(fileVersion = VERSION): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-product-version-'));
  directories.push(dir);
  const file = path.join(dir, 'Kryptris.exe');
  const executable = resedit.NtExecutable.createEmpty();
  const resource = resedit.NtExecutableResource.from(executable);
  const info = resedit.Resource.VersionInfo.createEmpty();
  info.lang = EN_US.lang; // as in electron.exe
  info.setStringValues(EN_US, { ProductName: 'Electron', FileVersion: '45.8.0' });
  info.outputToResourceEntries(resource.entries);
  resource.outputResource(executable);
  await writeFile(file, Buffer.from(executable.generate()));
  // winPackager.js: fileVersion = shortVersion || buildVersion, productVersion in Windows form.
  await editWindowsResources({
    file,
    versionStrings: {
      FileDescription: 'Kryptris',
      ProductName: 'Kryptris',
      CompanyName: 'Kryptris',
    },
    fileVersion,
    productVersion: `${VERSION}.0`,
  });
  return file;
}

async function versionInfo(file: string): Promise<VersionInfo> {
  const executable = resedit.NtExecutable.from(await readFile(file));
  const [info] = resedit.Resource.VersionInfo.fromEntries(
    resedit.NtExecutableResource.from(executable).entries,
  );
  return info!;
}

function context(file: string, platform = 'win32') {
  return {
    electronPlatformName: platform,
    appOutDir: path.dirname(file),
    packager: { appInfo: { productFilename: 'Kryptris', version: VERSION } },
  };
}

describe('set-product-version.cjs', () => {
  it('is the afterSign hook, which runs after electron-builder edits the version resource', () => {
    expect(packageJson.build.afterSign).toBe('scripts/set-product-version.cjs');
    expect(packageJson.build.afterPack).toBe('scripts/after-pack.cjs');
    // With signing disabled electron-builder still edits the resources and calls afterSign.
    expect((packageJson.build.win as Record<string, unknown>).signExecutable).toBe(false);
  });

  it('gives Kryptris.exe exactly the package.json version as ProductVersion', async () => {
    const file = await packedExecutable();
    // What electron-builder alone leaves behind: SignPath needs one version in all files.
    expect((await versionInfo(file)).getStringValues(EN_US).ProductVersion).toBe(`${VERSION}.0`);

    await hook(context(file));

    const info = await versionInfo(file);
    expect(info.getAllLanguagesForStringValues()).toEqual([EN_US]);
    expect(info.getStringValues(EN_US)).toMatchObject({
      ProductName: 'Kryptris',
      CompanyName: 'Kryptris',
      FileDescription: 'Kryptris',
      FileVersion: VERSION,
      ProductVersion: VERSION,
    });
    // The numeric PRODUCTVERSION keeps the four-part Windows form.
    const [major, minor, patch] = VERSION.split('.').map(Number) as [number, number, number];
    expect(info.fixedInfo.productVersionMS).toBe((major << 16) | minor);
    expect(info.fixedInfo.productVersionLS).toBe(patch << 16);
  });

  it('stops the build if the FileVersion string is not the version', async () => {
    const file = await packedExecutable(`${VERSION}.7`);
    await expect(hook(context(file))).rejects.toThrow(
      `FileVersion ist '${VERSION}.7', erwartet ${VERSION}.`,
    );
  });

  it('leaves non-Windows builds alone', async () => {
    const file = await packedExecutable();
    const before = await readFile(file);
    await hook(context(file, 'linux'));
    expect((await readFile(file)).equals(before)).toBe(true);
  });
});

describe('electron-builder 26.18.1', () => {
  it('calls afterSign after the resource edit although signExecutable is false', async () => {
    // Pinned behaviour: winPackager.signApp returns true with signing disabled, so
    // doSignAfterPack emits afterSign. If an update skips it, ProductVersion is 2.0.0.0 again.
    type Method = (this: unknown, ...args: unknown[]) => Promise<unknown>;
    const { PlatformPackager, WinPackager } = require(lib) as Record<
      'PlatformPackager' | 'WinPackager',
      { prototype: Record<string, Method> }
    >;
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-after-sign-'));
    directories.push(dir);
    await writeFile(path.join(dir, 'Kryptris.exe'), '');
    const events: string[] = [];
    const packager = {
      appInfo: { productFilename: 'Kryptris' },
      platformSpecificBuildOptions: packageJson.build.win,
      forceCodeSigning: false,
      computeAsarOptions: () => Promise.resolve({}),
      signAndEditResources: (file: string) => Promise.resolve(void events.push(`edit ${file}`)),
      shouldSignFile: WinPackager.prototype.shouldSignFile,
      signApp: WinPackager.prototype.signApp,
      info: {
        emitAfterSign: () => Promise.resolve(void events.push('afterSign')),
        filterPackagerEventListeners: () => [],
      },
    };
    await PlatformPackager.prototype.doSignAfterPack!.call(packager, dir, dir, 'win32', 1, {}, []);
    expect(events).toEqual([`edit ${path.join(dir, 'Kryptris.exe')}`, 'afterSign']);
  });
});
