import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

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
  it('releases version 2.0.0 as Kryptris by Kryptris', () => {
    // electron-builder writes these into the VersionInfo of Kryptris.exe and the Setup exes:
    // ProductName/FileDescription = productName, CompanyName = author,
    // FileVersion/ProductVersion = version.
    expect(manifest.version).toBe('2.0.0');
    expect(manifest.build?.productName).toBe('Kryptris');
    expect(manifest.author).toBe('Kryptris');
    expect(manifest.build?.appId).toBe('de.kryptris.desktop');
    expect(manifest.build?.win?.signExecutable).toBe(false);
  });

  it('keeps the release artefact names', () => {
    expect(manifest.build?.artifactName).toBe('Kryptris-${version}-${arch}.${ext}');
    expect(manifest.build?.nsis?.artifactName).toBe('Kryptris-${version}-${arch}-Setup.${ext}');
  });

  it('builds a German and English NSIS installer without a language selector', () => {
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
    const { LangConfigurator, createAddLangsMacro } = requireFromBuilder(
      'app-builder-lib/out/targets/nsis/nsisLang',
    ) as {
      LangConfigurator: new (options: unknown) => { langs: string[]; isMultiLang: boolean };
      createAddLangsMacro: (
        generator: { macro: (name: string, lines: string[]) => void },
        configurator: unknown,
      ) => void;
    };
    const configurator = new LangConfigurator(nsis);
    expect(configurator.isMultiLang).toBe(true);
    expect(configurator.langs).toEqual(['en_US', 'de_DE']);

    // NSIS picks the Windows UI language on an exact match, then on the primary language (so
    // de-AT and de-CH get German), else the first language inserted: English must come first.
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
