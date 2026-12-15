import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ERROR_LOG_FILE, ErrorLog } from '../../src/main/diagnostics/error-log';
import { registerIpcHandlers } from '../../src/main/ipc/register-handlers';
import type { VaultaController } from '../../src/main/vaulta-controller';
import { IPC_CHANNELS, type IpcResult } from '../../src/shared/ipc';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** The handler as main wires it, with Electron's shell replaced by a mock. */
async function setup() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-log-'));
  dirs.push(base);
  const directory = path.join(base, 'Max Mustermann', 'logs');
  const log = new ErrorLog({ directory, appRoot: process.cwd(), version: '1' });
  const shell = { showItemInFolder: vi.fn<(file: string) => void>() };
  const handlers = new Map<string, (event: IpcMainInvokeEvent, input: unknown) => unknown>();
  const frame = { url: 'https://vaulta.invalid/' };
  registerIpcHandlers({
    ipcMain: {
      handle: (channel: string, handler: (event: IpcMainInvokeEvent, input: unknown) => unknown) =>
        handlers.set(channel, handler),
    } as unknown as IpcMain,
    controller: {} as VaultaController,
    getWindow: () => ({ isDestroyed: () => false, webContents: { id: 1 } }) as never,
    getAllowedOrigin: () => 'https://vaulta.invalid',
    openErrorLog: () => log.reveal((file) => shell.showItemInFolder(file)),
  });
  const event = { sender: { id: 1, mainFrame: frame }, senderFrame: frame } as never;
  const invoke = async (input: unknown) =>
    (await handlers.get(IPC_CHANNELS.systemOpenErrorLog)?.(event, input)) as IpcResult<unknown>;
  return { directory, log, shell, invoke };
}

describe('Protokoll öffnen', () => {
  it('legt ein leeres Protokoll an, zeigt es im Ordner und gibt keinen Pfad zurück', async () => {
    const { directory, shell, invoke } = await setup();
    const result = await invoke(undefined);
    expect(result).toEqual({ ok: true, value: { empty: true } });
    expect(shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(
      path.join(directory, ERROR_LOG_FILE),
    );
    await expect(readFile(path.join(directory, ERROR_LOG_FILE), 'utf8')).resolves.toBe('');
    expect(JSON.stringify(result)).not.toContain('Mustermann');
  });

  it('schreibt zuerst die wartenden Zeilen und meldet dann ein nicht leeres Protokoll', async () => {
    const { directory, log, invoke } = await setup();
    log.record('renderer.gone', undefined, { reason: 'crashed', exitCode: 1 });
    await expect(invoke(undefined)).resolves.toEqual({ ok: true, value: { empty: false } });
    const text = await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8');
    expect(text).toContain('"area":"renderer.gone"');
  });

  it('nimmt keine Eingabe an und öffnet dann nichts', async () => {
    const { shell, invoke } = await setup();
    await expect(invoke({ path: '/etc' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });
});
