import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

// Stage 7-2 is on in the release build since the owner's acceptance (docs/acceptance.md). This
// suite runs main with the generated release features, unmocked: the five direct-unlock entry
// points pass the switch. Windows Hello (windows-hello-release-main) and the language choice
// (language-release-main) are on as well; the browser bridge stays off.

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

import { VaultaController } from '../../src/main/vaulta-controller';
import * as features from '../../src/shared/features.generated';

const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('Release-Main und die Direktentsperrung', () => {
  it('schaltet Direktentsperrung, Windows Hello und Sprachauswahl ein, die Browser-Anbindung nicht', () => {
    expect(features.BUILD_VARIANT).toBe('release');
    expect({
      KEY_UNLOCK_AVAILABLE: features.KEY_UNLOCK_AVAILABLE,
      WINDOWS_HELLO_AVAILABLE: features.WINDOWS_HELLO_AVAILABLE,
      BROWSER_BRIDGE_AVAILABLE: features.BROWSER_BRIDGE_AVAILABLE,
      LANGUAGE_CHOICE_AVAILABLE: features.LANGUAGE_CHOICE_AVAILABLE,
    }).toEqual({
      KEY_UNLOCK_AVAILABLE: true,
      WINDOWS_HELLO_AVAILABLE: true,
      BROWSER_BRIDGE_AVAILABLE: false,
      LANGUAGE_CHOICE_AVAILABLE: true,
    });
  });

  it('lehnt keinen der fünf Einstiege mit FEATURE_DISABLED ab', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-key-unlock-release-'));
    roots.push(base);
    const controller = new VaultaController({
      rootDir: path.join(base, 'data'),
      version: 'test',
      getWindow: () => null,
      getOrigin: () => 'https://vaulta.invalid',
      onStateChanged: vi.fn(),
      onLocked: vi.fn(),
      onClipboardCleared: vi.fn(),
      onBackgroundWarning: vi.fn(),
      windowsHello: { deviceDir: path.join(base, 'device') },
    });
    controllers.push(controller);
    await controller.initialize();

    // Without a profile each call fails, but past the switch, in the controller or its service.
    const calls: Array<() => Promise<unknown>> = [
      () => controller.beginKeyUnlock(),
      () =>
        controller.completeKeyUnlock({
          challengeId: '00000000-0000-4000-8000-000000000000',
          response: {},
        }),
      () =>
        controller.beginKeyUnlockEnrolment({ keyId: 'key', masterPassword: 'Passwort-123456!' }),
      () =>
        controller.completeKeyUnlockEnrolment({
          enrolmentId: 'enrolment',
          first: { response: {} },
          second: { response: {} },
        }),
      () => controller.disableKeyUnlock({ keyId: 'key' }),
    ];
    for (const call of calls) {
      const error = await call().then(
        () => null,
        (reason: unknown) => reason as { code?: string },
      );
      expect(error).not.toBeNull();
      expect(error?.code).toBeDefined();
      expect(error?.code).not.toBe('FEATURE_DISABLED');
    }
  });
});
