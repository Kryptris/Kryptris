/**
 * Step 8: the browser bridge in the app (ADR 0012). The release build has
 * BROWSER_BRIDGE_AVAILABLE off and shows nothing of it; `pnpm test:e2e-flags` runs
 * dist-e2e-flags/, where main uses the node:net fake pipe and a registration in memory
 * (src/e2e-support/fake-browser-bridge.ts). The spec plays the extension over that pipe with the
 * protocol of src/shared/browser-protocol.ts and the user in the window.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { E2E_BROWSER_PIPE_FILE } from '../../src/e2e-support/fake-browser-bridge';
import { FakePipeClient } from '../../src/e2e-support/fake-browser-pipe';
import {
  ExtensionPairing,
  parseAppMessage,
  startExtensionSession,
  type AppConfirmMessage,
  type HelloOkMessage,
  type PairAppMessage,
  type SealedEnvelope,
} from '../../src/shared/browser-protocol';
import {
  closeVaulta,
  E2E_FLAGS_BUILD,
  launchVaulta,
  openSettings,
  setUpProfile,
  type VaultaElectronApp,
} from './electron-app';

test.use({ trace: 'off' });

test.skip(
  process.env.CODEX_SHELL === '1',
  'Die Codex-Desktop-Sandbox darf keine echte Workspace-GUI starten; Windows CI führt diesen Test aus.',
);

const TITLE = 'Browser-Anbindung (Chrome und Edge)';
const TOGGLE = 'Browser-Anbindung';
const ORIGIN = 'https://login.example.invalid';
const PASSWORD = 'Synthetisches-Geheimnis-7!xQ#42';

/**
 * The native pipe the release build would listen on, as browserPipeName in
 * src/main/native/browser-pipe.ts derives it. The prefix comes from the release variant itself:
 * features.generated may hold the values of the e2e-flags build in this process.
 */
async function releasePipeName(appData: string): Promise<string> {
  const { featuresFor } = (await import(
    pathToFileURL(path.resolve('scripts/write-features.mjs')).href
  )) as { featuresFor: (variant: string) => { PIPE_PREFIX: string } };
  const lower = appData.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  const digest = createHash('sha256').update(lower, 'utf8').digest('hex').slice(0, 32);
  return `\\\\.\\pipe\\${featuresFor('release').PIPE_PREFIX}${digest}`;
}

async function withApp(
  prefix: string,
  run: (page: Page, userData: string, masterPassword: string) => Promise<void>,
): Promise<void> {
  const testRoot = await mkdtemp(path.join(os.tmpdir(), prefix));
  const userData = path.join(testRoot, 'user-data');
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    app = await launchVaulta(userData);
    const page = await app.firstWindow();
    await setUpProfile(page, masterPassword);
    await run(page, userData, masterPassword);
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
}

test('zeigt im Release-Build nichts von der Browser-Anbindung', async () => {
  test.skip(E2E_FLAGS_BUILD, 'Nur im Release-Build (Browser-Anbindung ausgeschaltet).');
  test.setTimeout(120_000);
  await withApp('kryptris-bridge-release-', async (page, userData, masterPassword) => {
    await openSettings(page);
    await expect(page.getByText(TITLE)).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: TOGGLE })).toHaveCount(0);
    await expect(page.getByText('Verbundene Browser')).toHaveCount(0);
    // Main refuses every channel and has no pipe to offer.
    expect(
      await page.evaluate(async (password) => {
        const codeOf = (call: () => Promise<unknown>) =>
          call().then(
            () => 'ok',
            (error: unknown) => (error as { code?: string }).code ?? 'unknown',
          );
        const pairingId = 'A'.repeat(22);
        return [
          await codeOf(() => window.vaulta.browser.status()),
          await codeOf(() =>
            window.vaulta.browser.setEnabled({ enabled: true, masterPassword: password }),
          ),
          await codeOf(() => window.vaulta.browser.confirmReregistration()),
          await codeOf(() => window.vaulta.browser.revoke({ pairingId })),
          await codeOf(() => window.vaulta.browser.resume({ pairingId })),
          await codeOf(() =>
            window.vaulta.browser.answerPairing({
              requestId: '00000000-0000-4000-8000-000000000000',
              accept: false,
            }),
          ),
        ];
      }, masterPassword),
    ).toEqual(Array.from({ length: 6 }, () => 'FEATURE_DISABLED'));
    await expect(readFile(path.join(userData, E2E_BROWSER_PIPE_FILE), 'utf8')).rejects.toThrow();
    // The real pipe, too: the launch sets APPDATA to userData (electron-app.ts).
    if (process.platform === 'win32') {
      await expect(FakePipeClient.connect(await releasePipeName(userData))).rejects.toThrow();
    }
  });
});

test('koppelt eine Erweiterung über den Dialog, übergibt Anmeldedaten und trennt sie', async () => {
  test.skip(!E2E_FLAGS_BUILD, 'Nur im e2e-flags-Build (nachgebildete Pipe statt nativer).');
  test.setTimeout(180_000);
  await withApp('kryptris-bridge-', async (page, userData, masterPassword) => {
    const entryId = await page.evaluate(
      async ({ origin, password }) => {
        const state = await window.vaulta.system.getState();
        const entry = await window.vaulta.entries.create({
          vaultId: state.activeVaultId ?? '',
          entry: {
            title: 'Firmenportal',
            folderId: null,
            tags: [],
            favorite: false,
            note: '',
            customFields: [],
            data: {
              type: 'credential',
              value: {
                username: 'synthetisch@example.invalid',
                password,
                websites: [`${origin}/anmelden`],
                appNames: [],
              },
            },
          },
        });
        return entry.id;
      },
      { origin: ORIGIN, password: PASSWORD },
    );

    // Switching on asks for the master password.
    await openSettings(page);
    await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
    const toggle = page.getByRole('checkbox', { name: TOGGLE });
    await expect(toggle).not.toBeChecked();
    await toggle.click({ force: true });
    const enable = page.getByRole('dialog', { name: 'Browser-Anbindung einschalten?' });
    await enable.getByLabel('Master-Passwort').fill(masterPassword);
    await enable.getByRole('button', { name: 'Einschalten' }).click();
    await expect(enable).toBeHidden();
    await expect(toggle).toBeChecked();
    await expect(page.getByText(/^Bereit: Die Erweiterung erreicht Kryptris/u)).toBeVisible();
    await expect(page.getByText('Noch kein Browser verbunden.')).toBeVisible();

    // The extension asks to pair; the dialog shows the code it has to type.
    const pipeName = await readFile(path.join(userData, E2E_BROWSER_PIPE_FILE), 'utf8');
    const client = await FakePipeClient.connect(pipeName);
    const exchange = async (message: unknown): Promise<unknown> => {
      client.send(Buffer.from(JSON.stringify(message), 'utf8'));
      return JSON.parse((await client.next()).toString('utf8')) as unknown;
    };
    try {
      const extension = await ExtensionPairing.start();
      const app = parseAppMessage(await exchange(extension.commitMessage()));
      expect(await exchange(await extension.receiveApp(app as PairAppMessage))).toEqual({
        v: 1,
        t: 'pair-shown',
      });
      const dialog = page.getByRole('dialog', { name: 'Browser-Erweiterung verbinden?' });
      await expect(dialog).toBeVisible();
      const connect = dialog.getByRole('button', { name: 'Verbinden' });
      await expect(connect).toBeDisabled();
      const name = dialog.getByLabel('Name dieses Browsers');
      await expect(name).toBeFocused();
      // Enter in the first moment connects nothing, and there is no default button.
      await name.press('Enter');
      await expect(dialog).toBeVisible();
      const code = (await dialog.locator('.browser-pairing__code strong').textContent()) ?? '';
      expect(code).toMatch(/^\d{6}$/u);
      // "Verbinden" waits for the code in the extension, also after the 1.5 s.
      await expect(dialog.getByText(/sobald du den Code in der Erweiterung/u)).toBeVisible();
      await page.waitForTimeout(1_600);
      await expect(connect).toBeDisabled();

      client.send(Buffer.from(JSON.stringify(await extension.confirm(code)), 'utf8'));
      await name.fill('Chrome E2E');
      await expect(connect).toBeEnabled({ timeout: 5_000 });
      await name.press('Enter');
      await expect(dialog).toBeVisible();
      await connect.click();
      await expect(dialog).toBeHidden();
      const reply = JSON.parse((await client.next()).toString('utf8')) as AppConfirmMessage;
      const pairing = await extension.finish(reply);
      client.end();

      const list = page.getByRole('list', { name: 'Verbundene Browser' });
      await expect(list.getByRole('listitem')).toHaveCount(1);
      await expect(list).toContainText('Chrome E2E');

      // A find and a get, as after a click in the extension's popup.
      const session = await FakePipeClient.connect(pipeName);
      try {
        const start = startExtensionSession(pairing.pairingId, pairing.secret);
        session.send(Buffer.from(JSON.stringify(start.hello), 'utf8'));
        const opened = await start.accept(
          JSON.parse((await session.next()).toString('utf8')) as HelloOkMessage,
        );
        const ask = async (envelope: SealedEnvelope) => {
          session.send(Buffer.from(JSON.stringify(envelope), 'utf8'));
          return opened.open(JSON.parse((await session.next()).toString('utf8')) as SealedEnvelope);
        };
        expect(await ask(await opened.seal('find', { origin: ORIGIN }))).toMatchObject({
          t: 'find-result',
          body: { matches: [{ entryId, title: 'Firmenportal' }] },
        });
        expect(await ask(await opened.seal('get', { origin: ORIGIN, entryId }))).toEqual({
          t: 'get-result',
          body: { username: 'synthetisch@example.invalid', password: PASSWORD },
        });
      } finally {
        session.end();
      }
      await expect(page.getByRole('list', { name: 'Letzte Übergaben' })).toContainText(
        'Chrome E2E · login.example.invalid',
      );

      await page.getByRole('button', { name: 'Chrome E2E trennen' }).click();
      await expect(page.getByText('Noch kein Browser verbunden.')).toBeVisible();
    } finally {
      client.end();
    }

    // Locking ends the pipe: nothing reaches Kryptris while it is locked.
    await page.evaluate(() => window.vaulta.system.lock());
    await expect(page.getByLabel('Master-Passwort')).toBeVisible();
    await expect(FakePipeClient.connect(pipeName)).rejects.toThrow();
  });
});
