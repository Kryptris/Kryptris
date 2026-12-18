import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import { registerIpcHandlers } from '../../src/main/ipc/register-handlers';
import type { VaultaController } from '../../src/main/vaulta-controller';
import { VaultaError } from '../../src/shared/errors';
import type { Language } from '../../src/shared/i18n';
import { IPC_CHANNELS, type IpcResult } from '../../src/shared/ipc';
import type { AppState } from '../../src/shared/models';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

/** Locked and without a profile: the language works before any setup (ADR 0013). */
const LOCKED_WITHOUT_PROFILE = { hasProfile: false, locked: true } as AppState;

function setup(language?: { get(): Language; set(language: Language): void }) {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, input: unknown) => unknown>();
  const onLanguageChanged = vi.fn(() => Promise.resolve(LOCKED_WITHOUT_PROFILE));
  const frame = { url: 'https://kryptris.invalid/' };
  registerIpcHandlers({
    ipcMain: {
      handle: (channel: string, handler: (event: IpcMainInvokeEvent, input: unknown) => unknown) =>
        handlers.set(channel, handler),
    } as unknown as IpcMain,
    // Only the language reaches the controller; any other call would throw here.
    controller: { onLanguageChanged } as unknown as VaultaController,
    getWindow: () => ({ isDestroyed: () => false, webContents: { id: 1 } }) as never,
    getAllowedOrigin: () => 'https://kryptris.invalid',
    openErrorLog: () => Promise.resolve({ empty: true }),
    ...(language === undefined ? {} : { language }),
  });
  const event = { sender: { id: 1, mainFrame: frame }, senderFrame: frame } as never;
  const invoke = async (channel: string, input: unknown) =>
    (await handlers.get(channel)?.(event, input)) as IpcResult<unknown>;
  return { invoke, onLanguageChanged };
}

describe('IPC: Sprache (ADR 0013)', () => {
  it('nimmt für setLanguage nur de oder en und keine weiteren Felder an', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.systemSetLanguage];
    if (schema === undefined) throw new Error('Das Schema für setLanguage fehlt.');
    expect(schema.safeParse({ language: 'de' }).success).toBe(true);
    expect(schema.safeParse({ language: 'en' }).success).toBe(true);
    for (const input of [
      { language: 'fr' },
      { language: 'EN' },
      { language: 'en', persist: false },
      {},
      'en',
      undefined,
    ]) {
      expect(schema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
    const getSchema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.systemGetLanguage];
    expect(getSchema?.safeParse(undefined).success).toBe(true);
    expect(getSchema?.safeParse({}).success).toBe(false);
  });

  it('antwortet bei ausgeschaltetem Schalter de und lehnt jeden Wechsel ab', async () => {
    const { invoke, onLanguageChanged } = setup();

    await expect(invoke(IPC_CHANNELS.systemGetLanguage, undefined)).resolves.toEqual({
      ok: true,
      value: 'de',
    });
    await expect(invoke(IPC_CHANNELS.systemSetLanguage, { language: 'en' })).resolves.toEqual({
      ok: false,
      error: {
        code: 'FEATURE_DISABLED',
        message: 'Die Sprachauswahl ist in dieser Version nicht verfügbar.',
        action: null,
      },
    });
    expect(onLanguageChanged).not.toHaveBeenCalled();
  });

  it('liest die Sprache, ohne den Controller zu fragen', async () => {
    const { invoke, onLanguageChanged } = setup({ get: () => 'en', set: vi.fn() });
    await expect(invoke(IPC_CHANNELS.systemGetLanguage, undefined)).resolves.toEqual({
      ok: true,
      value: 'en',
    });
    expect(onLanguageChanged).not.toHaveBeenCalled();
  });

  it('speichert, schaltet um und gibt den Zustand zurück, auch gesperrt ohne Profil', async () => {
    const order: string[] = [];
    const set = vi.fn((language: Language) => {
      order.push(`set ${language}`);
    });
    const { invoke, onLanguageChanged } = setup({ get: () => 'de', set });
    onLanguageChanged.mockImplementation(() => {
      order.push('changed');
      return Promise.resolve(LOCKED_WITHOUT_PROFILE);
    });

    await expect(invoke(IPC_CHANNELS.systemSetLanguage, { language: 'en' })).resolves.toEqual({
      ok: true,
      value: LOCKED_WITHOUT_PROFILE,
    });
    expect(order).toEqual(['set en', 'changed']);
  });

  it('meldet einen gescheiterten Wechsel und lässt den Controller in Ruhe', async () => {
    const { invoke, onLanguageChanged } = setup({
      get: () => 'de',
      set: () => {
        throw new VaultaError('INTERNAL', 'Die Sprache konnte nicht gespeichert werden.');
      },
    });

    await expect(invoke(IPC_CHANNELS.systemSetLanguage, { language: 'en' })).resolves.toMatchObject(
      { ok: false, error: { code: 'INTERNAL' } },
    );
    expect(onLanguageChanged).not.toHaveBeenCalled();
  });

  it('lehnt eine unbekannte Sprache ab, bevor etwas gespeichert wird', async () => {
    const set = vi.fn();
    const { invoke } = setup({ get: () => 'de', set });
    await expect(invoke(IPC_CHANNELS.systemSetLanguage, { language: 'fr' })).resolves.toMatchObject(
      { ok: false, error: { code: 'INVALID_INPUT' } },
    );
    expect(set).not.toHaveBeenCalled();
  });
});
