import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

interface PackageManifest {
  name?: string;
  version?: string;
  author?: string;
  build?: {
    appId?: string;
    productName?: string;
    artifactName?: string;
    win?: { signExecutable?: unknown };
    nsis?: Record<string, unknown>;
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as PackageManifest;

describe('release metadata', () => {
  it('releases version 2.1.0 as Kryptris by Kryptris', () => {
    // electron-builder writes these into the VersionInfo of Kryptris.exe and the Setup exes:
    // ProductName/FileDescription = productName, CompanyName = author,
    // FileVersion/ProductVersion = version.
    expect(manifest.version).toBe('2.1.0');
    expect(manifest.build?.productName).toBe('Kryptris');
    expect(manifest.author).toBe('Kryptris');
    expect(manifest.build?.appId).toBe('de.kryptris.desktop');
    expect(manifest.build?.win?.signExecutable).toBe(false);
  });

  it('keeps the release artefact names', () => {
    expect(manifest.build?.artifactName).toBe('Kryptris-${version}-${arch}.${ext}');
    expect(manifest.build?.nsis?.artifactName).toBe('Kryptris-${version}-${arch}-Setup.${ext}');
  });

  it('builds a German and English NSIS installer without a language selector', async () => {
    const nsis = manifest.build?.nsis ?? {};
    expect(nsis.installerLanguages).toEqual(['en_US', 'de_DE']);
    // language only selects the version-info block of the Setup exe; its metadata stays German.
    expect(nsis.language).toBe('1031');
    expect(nsis.oneClick).toBe(false);
    expect(nsis.displayLanguageSelector).toBeUndefined();
    expect(nsis.multiLanguageInstaller).toBeUndefined();
    expect(nsis.unicode).toBeUndefined();

    // Ask electron-builder itself which MUI languages the installer script gets. Note that
    // multiLanguageInstaller: false would silently fall back to English only.
    const requireFromBuilder = createRequire(
      createRequire(import.meta.url).resolve('electron-builder'),
    );
    const { LangConfigurator, createAddLangsMacro, addCustomMessageFileInclude } =
      requireFromBuilder('app-builder-lib/out/targets/nsis/nsisLang') as {
        LangConfigurator: new (options: unknown) => { langs: string[]; isMultiLang: boolean };
        createAddLangsMacro: (
          generator: { macro: (name: string, lines: string[]) => void },
          configurator: unknown,
        ) => void;
        addCustomMessageFileInclude: (
          input: string,
          packager: { getTempFile: (name: string) => Promise<string> },
          generator: { include: (file: string) => void },
          configurator: unknown,
        ) => Promise<void>;
      };
    const configurator = new LangConfigurator(nsis);
    expect(configurator.isMultiLang).toBe(true);
    expect(configurator.langs).toEqual(['en_US', 'de_DE']);

    const macros: Record<string, string[]> = {};
    createAddLangsMacro(
      {
        macro: (name, lines) => {
          macros[name] = lines;
        },
      },
      configurator,
    );
    expect(macros.addLangs).toEqual([
      '!insertmacro MUI_LANGUAGE "English"',
      '!insertmacro MUI_LANGUAGE "German"',
    ]);

    // NSIS picks the Windows UI language on an exact match, then on the primary language (so
    // de-AT and de-CH get German), else the first language table the script creates. That is
    // not the order of installerLanguages: electron-builder includes the LangStrings of
    // messages.yml and assistedMessages.yml in the script header, before addLangs, so the
    // first LangString creates the first table. It must be English (LCID 1033).
    const scratch = mkdtempSync(join(tmpdir(), 'kryptris-nsis-lang-'));
    try {
      for (const input of ['messages.yml', 'assistedMessages.yml']) {
        const file = join(scratch, `${input}.nsh`);
        let included: string | undefined;
        await addCustomMessageFileInclude(
          input,
          {
            getTempFile: () => {
              writeFileSync(file, '');
              return Promise.resolve(file);
            },
          },
          {
            include: (path) => {
              included = path;
            },
          },
          configurator,
        );
        expect(included, input).toBe(file);
        const lcids = [...readFileSync(file, 'utf8').matchAll(/^LangString \S+ (\d+) /gmu)].map(
          (match) => match[1],
        );
        expect(lcids[0], input).toBe('1033');
        expect(new Set(lcids), input).toEqual(new Set(['1033', '1031']));
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('build and packaging scripts', () => {
  it('name the product Kryptris, not Vaulta, in their messages', () => {
    // Identifiers such as window.vaulta, VAULTA_* and .vaulta-e2e-copy stay; they are lower or
    // upper case and do not match.
    const offenders = readdirSync('scripts')
      .filter((file) => /\.(?:cjs|mjs)$/u.test(file))
      .filter((file) => /\bVaulta\b/u.test(readFileSync(`scripts/${file}`, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
