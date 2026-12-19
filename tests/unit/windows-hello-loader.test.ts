import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import {
  createWindowsHelloLoader,
  NATIVE_MODULE_FILE,
  WindowsHelloError,
} from '../../src/main/native/windows-hello';
import { WINDOWS_HELLO_AVAILABLE } from '../../src/shared/features.generated';

// ADR 0011 / ADR 0004: main loads the native module only when WINDOWS_HELLO_AVAILABLE is on and
// Kryptris runs on Windows. A load failure turns off Windows Hello and nothing else.

function nativeModule(overrides: Record<string, unknown> = {}) {
  return {
    isSupported: () => true,
    helloIsSupported: vi.fn(() => Promise.resolve(true)),
    helloIsRemoteSession: vi.fn(() => false),
    helloCreate: vi.fn(() =>
      Promise.resolve({ spki: Buffer.from([1, 2, 3]), attestationStatus: 'success' }),
    ),
    helloOpen: vi.fn(() => Promise.resolve(Buffer.from([4, 5, 6]))),
    helloSign: vi.fn(() => Promise.resolve(Buffer.from([7, 8, 9]))),
    helloDelete: vi.fn(() => Promise.resolve()),
    helloCancelAll: vi.fn(),
    ...overrides,
  };
}

function sink() {
  const record = vi.fn();
  installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: vi.fn() });
  return record;
}

afterEach(() => {
  installDiagnosticSink(null);
});

describe('Windows Hello: Laden des nativen Moduls', () => {
  it('lädt in der Release-Variante unter Windows, mit ausgeschaltetem Schalter nie', () => {
    // On in the release variant since the owner's acceptance (docs/acceptance.md, Stufe 7-4).
    expect(WINDOWS_HELLO_AVAILABLE).toBe(true);
    const native = nativeModule();
    const release = vi.fn<(module: { exports: unknown }, filename: string) => void>((module) => {
      module.exports = native;
    });
    expect(
      createWindowsHelloLoader({ platform: 'win32', resourcesPath: 'C:\\r', dlopen: release })(),
    ).not.toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    const dlopen = vi.fn();
    const load = createWindowsHelloLoader({
      available: false,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen,
    });
    expect(load()).toBeNull();
    expect(load()).toBeNull();
    expect(dlopen).not.toHaveBeenCalled();
  });

  it('lädt außerhalb von Windows nie', () => {
    const dlopen = vi.fn();
    expect(createWindowsHelloLoader({ available: true, platform: 'linux', dlopen })()).toBeNull();
    expect(createWindowsHelloLoader({ available: true, platform: 'darwin', dlopen })()).toBeNull();
    expect(dlopen).not.toHaveBeenCalled();
  });

  it('lädt einmal aus resources/native/ und merkt sich das Ergebnis', () => {
    const native = nativeModule();
    const dlopen = vi.fn<(module: { exports: unknown }, filename: string) => void>((module) => {
      module.exports = native;
    });
    const resourcesPath = path.join('C:', 'Programme', 'Kryptris', 'resources');
    const load = createWindowsHelloLoader({
      available: true,
      platform: 'win32',
      resourcesPath,
      dlopen,
    });
    const adapter = load();
    expect(adapter).not.toBeNull();
    expect(load()).toBe(adapter);
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(path.join(resourcesPath, 'native', NATIVE_MODULE_FILE));
  });

  it('schaltet bei einem Ladefehler nur Windows Hello ab und meldet nur einen Code', () => {
    const record = sink();
    const dlopen = vi.fn(() => {
      throw Object.assign(new Error('C:\\Users\\Name\\geheim\\kryptris_native.node fehlt'), {
        code: 'ERR_DLOPEN_FAILED',
      });
    });
    const load = createWindowsHelloLoader({
      available: true,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen,
    });
    expect(load()).toBeNull();
    expect(load()).toBeNull();
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('windows-hello.load', undefined, {
      reason: 'ERR_DLOPEN_FAILED',
    });
  });

  it('lehnt ein Modul ohne die erwarteten Funktionen ab', () => {
    const record = sink();
    const load = createWindowsHelloLoader({
      available: true,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen: (module) => {
        module.exports = { isSupported: () => true };
      },
    });
    expect(load()).toBeNull();
    expect(record).toHaveBeenCalledWith('windows-hello.load', undefined, {
      reason: 'missing-exports',
    });
  });
});

describe('Windows Hello: Adapter des nativen Moduls', () => {
  function adapterFor(native: ReturnType<typeof nativeModule>) {
    const adapter = createWindowsHelloLoader({
      available: true,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen: (module) => {
        module.exports = native;
      },
    })();
    if (adapter === null) throw new Error('Kein Adapter.');
    return adapter;
  }

  it('reicht Daten und Fensterhandle durch', async () => {
    const native = nativeModule();
    const adapter = adapterFor(native);
    const window = Buffer.alloc(8, 1);
    await expect(adapter.create('Kryptris-p', window)).resolves.toEqual({
      spki: Buffer.from([1, 2, 3]),
      attestation: 'success',
    });
    await expect(adapter.sign('Kryptris-p', Buffer.alloc(32), null)).resolves.toEqual(
      Buffer.from([7, 8, 9]),
    );
    expect(native.helloCreate).toHaveBeenCalledWith('Kryptris-p', window);
    // Without a window the module gets an empty buffer.
    expect(native.helloSign).toHaveBeenCalledWith('Kryptris-p', Buffer.alloc(32), Buffer.alloc(0));
  });

  it('macht aus jeder Ablehnung einen erlaubten Fehlercode, nie einen Text', async () => {
    const cases: Array<[string, string]> = [
      ['not-found', 'not-found'],
      ['user-canceled', 'user-canceled'],
      ['windows-error:0x80070005', 'windows-error:0x80070005'],
      ['windows-error:0x8007', 'unknown-error'],
      ['C:\\Users\\Name\\profil.json', 'unknown-error'],
    ];
    for (const [message, code] of cases) {
      const adapter = adapterFor(
        nativeModule({ helloOpen: () => Promise.reject(new Error(message)) }),
      );
      const failure = await adapter.open('Kryptris-p').catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(WindowsHelloError);
      expect(failure).toMatchObject({ code, message: code });
    }
  });

  it('nimmt nur bekannte Nachweise und echte Puffer an', async () => {
    const unknownStatus = adapterFor(
      nativeModule({
        helloCreate: () => Promise.resolve({ spki: Buffer.from([1]), attestationStatus: 'ok' }),
      }),
    );
    await expect(unknownStatus.create('Kryptris-p', null)).resolves.toMatchObject({
      attestation: 'unknown-error',
    });
    const noBuffer = adapterFor(nativeModule({ helloSign: () => Promise.resolve('signatur') }));
    await expect(noBuffer.sign('Kryptris-p', Buffer.alloc(32), null)).rejects.toMatchObject({
      code: 'unknown-error',
    });
  });

  it('meldet ohne Antwort „nicht unterstützt“ und im Zweifel eine Remotesitzung', async () => {
    const adapter = adapterFor(
      nativeModule({
        helloIsSupported: () => Promise.reject(new Error('timeout')),
        helloIsRemoteSession: () => {
          throw new Error('kaputt');
        },
      }),
    );
    await expect(adapter.isSupported()).resolves.toBe(false);
    expect(adapter.isRemoteSession()).toBe(true);
  });

  it('bricht offene Aufrufe ab, ohne je zu werfen', () => {
    const native = nativeModule();
    adapterFor(native).cancelAll();
    expect(native.helloCancelAll).toHaveBeenCalledTimes(1);
    const broken = adapterFor(
      nativeModule({
        helloCancelAll: () => {
          throw new Error('kaputt');
        },
      }),
    );
    expect(() => broken.cancelAll()).not.toThrow();
  });
});
