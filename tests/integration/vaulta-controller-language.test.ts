import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as PasswordStrengthModule from '../../src/main/services/password-strength';

const strength = vi.hoisted(() => ({ cleared: 0 }));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

vi.mock('../../src/main/services/password-strength', async (importOriginal) => {
  const original = await importOriginal<typeof PasswordStrengthModule>();
  return {
    ...original,
    clearPasswordStrengthMemo: () => {
      strength.cleared += 1;
      original.clearPasswordStrengthMemo();
    },
  };
});

import { VaultaController } from '../../src/main/vaulta-controller';

const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('VaultaController: Wechsel der Sprache (ADR 0013)', () => {
  it('verwirft die Anzeigetexte aus Caches und Merkliste und sendet den Zustand', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-'));
    roots.push(root);
    const onStateChanged = vi.fn();
    const controller = new VaultaController({
      rootDir: path.join(root, 'data'),
      version: 'test',
      getWindow: () => null,
      getOrigin: () => 'https://kryptris.invalid',
      onStateChanged,
      onLocked: vi.fn(),
      onClipboardCleared: vi.fn(),
      onBackgroundWarning: vi.fn(),
    });
    controllers.push(controller);
    const entryViews = Reflect.get(controller, 'entryViews') as { clearCaches(): void };
    const localJobs = Reflect.get(controller, 'localJobs') as { discardResults(): void };
    const clearCaches = vi.spyOn(entryViews, 'clearCaches');
    const discardResults = vi.spyOn(localJobs, 'discardResults');
    const clearedBefore = strength.cleared;

    // Locked and without a profile: a switch on the very first screen.
    const state = await controller.onLanguageChanged();

    expect(state).toMatchObject({ hasProfile: false, locked: true });
    expect(onStateChanged).toHaveBeenCalledExactlyOnceWith(state);
    expect(clearCaches).toHaveBeenCalledOnce();
    expect(discardResults).toHaveBeenCalledExactlyOnceWith();
    expect(strength.cleared).toBe(clearedBefore + 1);
  });
});
