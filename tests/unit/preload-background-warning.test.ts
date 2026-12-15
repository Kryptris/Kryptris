import { describe, expect, it, vi } from 'vitest';

const electronState = vi.hoisted(() => {
  const state: {
    exposed: Map<string, unknown>;
    listeners: Map<string, ((event: unknown, value?: unknown) => void)[]>;
  } = { exposed: new Map(), listeners: new Map() };
  return state;
});

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, value: unknown) => electronState.exposed.set(key, value),
  },
  ipcRenderer: {
    invoke: () => Promise.resolve({ ok: true, value: undefined }),
    on: (channel: string, listener: (event: unknown, value?: unknown) => void) => {
      electronState.listeners.set(channel, [
        ...(electronState.listeners.get(channel) ?? []),
        listener,
      ]);
    },
    removeListener: (channel: string, listener: (event: unknown, value?: unknown) => void) => {
      electronState.listeners.set(
        channel,
        (electronState.listeners.get(channel) ?? []).filter((item) => item !== listener),
      );
    },
  },
  webUtils: { getPathForFile: () => '' },
}));

import '../../src/preload/index';
import { IPC_CHANNELS, type VaultaApi } from '../../src/shared/ipc';

const api = () => electronState.exposed.get('vaulta') as VaultaApi;

function fromMain(channel: string, value?: unknown): void {
  for (const listener of electronState.listeners.get(channel) ?? []) listener({}, value);
}

describe('preload: Hintergrundwarnungen', () => {
  it('hebt eine Warnung auf, die vor dem ersten Abonnenten ankommt, und gibt sie ihm', () => {
    const early = { message: 'Infobereich fehlt.', action: 'Starte Kryptris neu.' };
    const later = { message: 'Sicherung fehlgeschlagen.', action: null };
    // main sends held-back warnings at did-finish-load, before the page has subscribed.
    fromMain(IPC_CHANNELS.eventBackgroundWarning, early);

    const received: unknown[] = [];
    const unsubscribe = api().events.onBackgroundWarning((warning) => received.push(warning));
    fromMain(IPC_CHANNELS.eventBackgroundWarning, later);
    unsubscribe();

    expect(received).toEqual([early, later]);
  });

  it('verwirft aufgehobene Warnungen bei einer Sperre', () => {
    fromMain(IPC_CHANNELS.eventBackgroundWarning, { message: 'Alte Sitzung.', action: null });
    fromMain(IPC_CHANNELS.eventLocked);
    const lockWarning = { message: 'Nicht alle Aufräumschritte sind gelungen.', action: null };
    fromMain(IPC_CHANNELS.eventBackgroundWarning, lockWarning);

    const received: unknown[] = [];
    const unsubscribe = api().events.onBackgroundWarning((warning) => received.push(warning));
    unsubscribe();

    expect(received).toEqual([lockWarning]);
  });
});
