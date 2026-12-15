import { describe, expect, it, vi } from 'vitest';

const electronState = vi.hoisted(() => {
  const state: { exposed: Map<string, unknown>; answer: unknown } = {
    exposed: new Map(),
    answer: { ok: true, value: undefined },
  };
  return state;
});

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, value: unknown) => electronState.exposed.set(key, value),
  },
  ipcRenderer: {
    invoke: () => Promise.resolve(electronState.answer),
    on: () => undefined,
    removeListener: () => undefined,
  },
  webUtils: { getPathForFile: () => '' },
}));

import '../../src/preload/index';
import type { VaultaApi } from '../../src/shared/ipc';

const api = () => electronState.exposed.get('vaulta') as VaultaApi;

describe('preload invoke', () => {
  it('rejects with a plain object that keeps main’s code and action across contextBridge', async () => {
    electronState.answer = {
      ok: false,
      error: {
        code: 'CONFLICT',
        message: 'Die Datei ist gesperrt.',
        action: 'Warte einen Moment und versuche es erneut.',
      },
    };
    const rejection: unknown = await api()
      .system.lock()
      .then(
        () => 'resolved',
        (error: unknown) => error,
      );
    expect(rejection).not.toBeInstanceOf(Error);
    expect(rejection).toStrictEqual({
      name: 'KryptrisError',
      code: 'CONFLICT',
      message: 'Die Datei ist gesperrt.',
      action: 'Warte einen Moment und versuche es erneut.',
    });
    // What contextBridge does to a value: only plain data survives the copy.
    expect(structuredClone(rejection)).toStrictEqual(rejection);
  });

  it('resolves with the value of a successful answer', async () => {
    electronState.answer = { ok: true, value: true };
    await expect(api().system.clearClipboard()).resolves.toBe(true);
  });
});
