import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import type * as FeaturesModule from '../../src/shared/features.generated';

/** BROWSER_BRIDGE_AVAILABLE as main sees it; the cases switch it. */
const features = vi.hoisted(() => ({ browserBridge: true }));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const original = await importOriginal<typeof FeaturesModule>();
  return {
    ...original,
    get BROWSER_BRIDGE_AVAILABLE() {
      return features.browserBridge;
    },
  };
});

/** Real ProfileService with the small, test-only Argon2id parameters of the storage suites. */
vi.mock('../../src/main/services/profile-service', async (importOriginal) => {
  const original = await importOriginal<typeof ProfileServiceModule>();
  const { KeyDerivationService } = await import('../../src/main/security/key-derivation');

  class TestProfileService extends original.ProfileService {
    public constructor(options: ConstructorParameters<typeof original.ProfileService>[0]) {
      super({
        ...options,
        keyDerivation: new KeyDerivationService({
          parameters: {
            algorithm: 'argon2id',
            memorySizeKiB: 64,
            iterations: 1,
            parallelism: 1,
            hashLength: 32,
          },
          allowUnsafeParametersForTests: true,
        }),
      });
    }
  }

  return { ...original, ProfileService: TestProfileService };
});

import {
  FakeBrowserPipe,
  FakePipeClient,
  fakePipeName,
} from '../../src/e2e-support/fake-browser-pipe';
import type { RegistrationState } from '../../src/main/browser-registration';
import { type BrowserBridgeAdapters, VaultaController } from '../../src/main/vaulta-controller';
import {
  ExtensionPairing,
  parseAppMessage,
  startExtensionSession,
  type AppConfirmMessage,
  type ExtensionPairingResult,
  type ExtensionSession,
  type HelloOkMessage,
  type PairAppMessage,
  type SealedEnvelope,
} from '../../src/shared/browser-protocol';
import { messages, setLanguage } from '../../src/shared/i18n';
import {
  BROWSER_PAIRING_CONNECT_DELAY_MS,
  type BackgroundWarningEvent,
  type BrowserPairingRequestDto,
} from '../../src/shared/models';

const MASTER_PASSWORD = 'Synthetisches-Bruecken-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Synthetisches-Masterpasswort!456';
const PASSWORD = 'Synthetisches-Geheimnis-7!xQ#42';
const ORIGIN = 'https://login.example.invalid';
const roots: string[] = [];
const controllers: VaultaController[] = [];
const clients: FakePipeClient[] = [];

interface Harness {
  controller: VaultaController;
  pipe: FakeBrowserPipe;
  pipeName: string;
  requests: Array<BrowserPairingRequestDto | null>;
  notify: ReturnType<typeof vi.fn<(text: string) => void>>;
  flash: ReturnType<typeof vi.fn<(on: boolean) => void>>;
  onChanged: ReturnType<typeof vi.fn<() => void>>;
  registered: () => RegistrationState['state'];
  /** The keys point to another Kryptris from the next registration sync on. */
  foreignKeys: () => void;
  backgroundWarning: ReturnType<typeof vi.fn<(warning: BackgroundWarningEvent) => void>>;
  recoveryKey: string;
  entryId: string;
}

beforeEach(() => {
  features.browserBridge = true;
  setLanguage('de');
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.end();
  for (const controller of controllers.splice(0)) {
    await controller.lock().catch(() => undefined);
    controller.dispose();
  }
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  setLanguage('de');
  vi.restoreAllMocks();
});

describe('Browser-Anbindung im Controller (ADR 0012)', () => {
  it('gibt es ohne Freischaltung nicht', async () => {
    features.browserBridge = false;
    const harness = await createProfile();
    await expect(harness.controller.getBrowserBridgeStatus()).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    await expect(
      harness.controller.setBrowserBridgeEnabled({
        enabled: true,
        masterPassword: MASTER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    expect(harness.pipe.starts).toEqual([]);
  });

  it('schaltet nur mit dem Master-Passwort ein und registriert dann das Relay', async () => {
    const harness = await createProfile();
    expect(await harness.controller.getBrowserBridgeStatus()).toEqual({
      enabled: false,
      listening: false,
      registration: 'unregistered',
      blocker: null,
      pairings: [],
      handovers: [],
      pairingRequest: null,
    });
    await expect(
      harness.controller.setBrowserBridgeEnabled({ enabled: true, masterPassword: 'falsch' }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    await expect(
      harness.controller.setBrowserBridgeEnabled({ enabled: true }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(harness.pipe.starts).toEqual([]);

    const status = await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    expect(status).toMatchObject({ enabled: true, listening: true, registration: 'registered' });
    expect(harness.pipe.starts).toEqual([harness.pipeName]);

    await harness.controller.setBrowserBridgeEnabled({ enabled: false });
    expect(harness.pipe.listening).toBe(false);
    expect(harness.registered()).toBe('unregistered');
  });

  it('koppelt erst nach 1,5 Sekunden, meldet die Übergabe und protokolliert ohne Adresse', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    const paired = await pair(harness, 'Chrome Arbeit');
    const [pairing] = (await harness.controller.getBrowserBridgeStatus()).pairings;
    expect(pairing).toMatchObject({ pairingId: paired.pairingId, browserName: 'Chrome Arbeit' });
    expect(harness.flash).toHaveBeenCalledWith(true);
    expect(harness.flash).toHaveBeenLastCalledWith(false);

    setLanguage('en');
    const connection = await open(harness, paired);
    const found = await ask(connection, 'find', { origin: ORIGIN });
    expect(found).toEqual({
      t: 'find-result',
      body: {
        matches: [
          {
            entryId: harness.entryId,
            title: 'Firmenportal',
            username: 'synthetisch@example.invalid',
          },
        ],
      },
    });
    const got = await ask(connection, 'get', { origin: ORIGIN, entryId: harness.entryId });
    expect(got).toEqual({
      t: 'get-result',
      body: { username: 'synthetisch@example.invalid', password: PASSWORD },
    });

    // The notification names the browser in the language of the moment, never the host.
    expect(harness.notify).toHaveBeenCalledWith(
      'Kryptris has handed login details over to Chrome Arbeit.',
    );
    expect(harness.notify.mock.calls.flat().join(' ')).not.toContain('example.invalid');
    const status = await harness.controller.getBrowserBridgeStatus();
    expect(status.handovers).toEqual([
      {
        at: expect.any(String) as unknown,
        pairingId: paired.pairingId,
        browserName: 'Chrome Arbeit',
        host: 'login.example.invalid',
      },
    ]);
    expect(harness.onChanged).toHaveBeenCalled();

    const [event] = (await harness.controller.listAudit({ limit: 100 })).filter(
      (candidate) => candidate.type === 'browser-credentials-handed-over',
    );
    expect(event).toMatchObject({ entryId: harness.entryId, pairingId: paired.pairingId });
    expect(JSON.stringify(event)).not.toMatch(/example\.invalid|Chrome Arbeit/u);
  });

  it('trennt und aktiviert eine Kopplung über ihre ID', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    const paired = await pair(harness, 'Edge');
    await expect(
      harness.controller.resumeBrowserPairing({ pairingId: 'AAAAAAAAAAAAAAAAAAAAAA' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const status = await harness.controller.revokeBrowserPairing({ pairingId: paired.pairingId });
    expect(status.pairings).toEqual([]);
  });

  it('lehnt eine Antwort ab, die zu früh oder zu keiner offenen Anfrage kommt', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    await expect(
      harness.controller.answerBrowserPairing({
        requestId: '00000000-0000-4000-8000-000000000000',
        accept: false,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const client = await connect(harness);
    const extension = await ExtensionPairing.start();
    const app = parseAppMessage(await exchange(client, extension.commitMessage()));
    await exchange(client, await extension.receiveApp(app as PairAppMessage));
    const request = await openRequest(harness);
    expect((await harness.controller.getBrowserBridgeStatus()).pairingRequest).toEqual(request);
    await expect(
      harness.controller.answerBrowserPairing({
        requestId: request.requestId,
        accept: true,
        browserName: 'Chrome',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Locking ends the open request and the pipe.
    await harness.controller.lock();
    expect(harness.requests.at(-1)).toBeNull();
    expect(harness.pipe.listening).toBe(false);
    await client.closed;
  });

  it('nimmt „Verbinden“ erst an, wenn die Erweiterung den Code geschickt hat', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    const client = await connect(harness);
    const extension = await ExtensionPairing.start();
    const app = parseAppMessage(await exchange(client, extension.commitMessage()));
    await exchange(client, await extension.receiveApp(app as PairAppMessage));
    const request = await openRequest(harness);
    expect(request.entered).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, BROWSER_PAIRING_CONNECT_DELAY_MS + 50));

    // "Verbinden" before the code was typed: refused, and the dialog with the code stays open.
    await expect(
      harness.controller.answerBrowserPairing({
        requestId: request.requestId,
        accept: true,
        browserName: 'Chrome',
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: messages().browserBridge.errors.notEntered.message,
    });
    expect(harness.requests.at(-1)).toEqual(request);
    expect((await harness.controller.getBrowserBridgeStatus()).pairingRequest).toEqual(request);

    client.send(Buffer.from(JSON.stringify(await extension.confirm(request.code)), 'utf8'));
    await vi.waitFor(() => expect(harness.requests.at(-1)).toEqual({ ...request, entered: true }));
    await harness.controller.answerBrowserPairing({
      requestId: request.requestId,
      accept: true,
      browserName: 'Chrome',
    });
    const reply = JSON.parse((await client.next()).toString('utf8')) as AppConfirmMessage;
    const result = await extension.finish(reply);
    const status = await harness.controller.getBrowserBridgeStatus();
    expect(status.pairingRequest).toBeNull();
    expect(status.pairings).toEqual([
      expect.objectContaining({ pairingId: result.pairingId, browserName: 'Chrome' }),
    ]);
  });

  it('beendet nach einer Wiederherstellung alle Kopplungen und lauscht wieder', async () => {
    const harness = await createProfile({ recovery: true });
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    await pair(harness, 'Chrome');
    await harness.controller.lock();
    expect(harness.pipe.listening).toBe(false);

    await harness.controller.recover({
      recoveryKey: harness.recoveryKey,
      newMasterPassword: NEW_MASTER_PASSWORD,
    });
    await vi.waitFor(() => expect(harness.pipe.listening).toBe(true));
    await vi.waitFor(async () =>
      expect((await harness.controller.getBrowserBridgeStatus()).pairings).toEqual([]),
    );
    expect((await harness.controller.getBrowserBridgeStatus()).enabled).toBe(true);
  });

  it('nennt im Hinweis auf fremde Einträge den Ort mit den Namen der App', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    await harness.controller.lock();
    harness.foreignKeys();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await vi.waitFor(() =>
      expect(harness.backgroundWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          message: messages().browserBridge.warnings.stale.message,
          action: 'Öffne Einstellungen › Sicherheit › „Browser-Anbindung (Chrome und Edge)“.',
        }),
      ),
    );
  });

  it('lauscht nach dem Entsperren wieder, wenn die Einstellung an ist', async () => {
    const harness = await createProfile();
    await harness.controller.setBrowserBridgeEnabled({
      enabled: true,
      masterPassword: MASTER_PASSWORD,
    });
    await pair(harness, 'Chrome');
    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await vi.waitFor(() => expect(harness.pipe.listening).toBe(true));
    expect((await harness.controller.getBrowserBridgeStatus()).pairings).toHaveLength(1);
  });
});

async function createProfile(options: { recovery?: boolean } = {}): Promise<Harness> {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-bridge-'));
  roots.push(base);
  const pipe = new FakeBrowserPipe();
  const pipeName = fakePipeName(base);
  let found: RegistrationState['state'] = 'unregistered';
  let foreign = false;
  const backgroundWarning = vi.fn<(warning: BackgroundWarningEvent) => void>();
  const requests: Array<BrowserPairingRequestDto | null> = [];
  const notify = vi.fn<(text: string) => void>();
  const flash = vi.fn<(on: boolean) => void>();
  const onChanged = vi.fn<() => void>();
  const state = (): Promise<RegistrationState> =>
    Promise.resolve({ state: found } as RegistrationState);
  const adapters: BrowserBridgeAdapters = {
    registration: {
      blocker: () => Promise.resolve(null),
      state,
      sync: (enabled) => {
        found = enabled ? (foreign ? 'stale' : 'registered') : 'unregistered';
        return state();
      },
      register: () => {
        found = 'registered';
        return state();
      },
      unregister: () => {
        found = 'unregistered';
        return state();
      },
    },
    loadTransport: () => pipe,
    pipeName: () => pipeName,
    notify,
    flash,
    onPairingRequest: (request) => requests.push(request),
    onChanged,
  };
  const window = {
    isDestroyed: () => false,
    setContentProtection: vi.fn(),
    webContents: { send: vi.fn() },
  };
  const controller = new VaultaController({
    rootDir: path.join(base, 'profil'),
    version: 'test',
    getWindow: () => window as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: backgroundWarning,
    browserBridge: adapters,
  });
  controllers.push(controller);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: options.recovery === true,
    vaultName: 'Privat',
  });
  const recovery = pending.recovery;
  await controller.completeSetup({
    pendingId: pending.pendingId,
    confirmation:
      recovery === null
        ? {}
        : Object.fromEntries(
            recovery.confirmationIndexes.map((index) => [
              String(index),
              recovery.groups[index] as string,
            ]),
          ),
  });
  const [vault] = await controller.listVaults();
  const entry = await controller.createEntry({
    vaultId: vault?.id ?? '',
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
          password: PASSWORD,
          websites: ['https://intranet.example.invalid', `${ORIGIN}/anmelden`],
          appNames: [],
        },
      },
    },
  });
  return {
    controller,
    pipe,
    pipeName,
    requests,
    notify,
    flash,
    onChanged,
    registered: () => found,
    foreignKeys: () => {
      foreign = true;
    },
    backgroundWarning,
    recoveryKey: recovery?.displayKey ?? '',
    entryId: entry.id,
  };
}

async function connect(harness: Harness): Promise<FakePipeClient> {
  const client = await FakePipeClient.connect(harness.pipeName);
  clients.push(client);
  return client;
}

async function exchange(client: FakePipeClient, message: unknown): Promise<unknown> {
  client.send(Buffer.from(JSON.stringify(message), 'utf8'));
  return JSON.parse((await client.next()).toString('utf8')) as unknown;
}

async function openRequest(harness: Harness): Promise<BrowserPairingRequestDto> {
  await vi.waitFor(() => expect(harness.requests.at(-1)).toBeTruthy());
  return harness.requests.at(-1) as BrowserPairingRequestDto;
}

/** The whole pairing as the extension and the user do it, with "Verbinden" after 1.5 s. */
async function pair(harness: Harness, browserName: string): Promise<ExtensionPairingResult> {
  const client = await connect(harness);
  const extension = await ExtensionPairing.start();
  const app = parseAppMessage(await exchange(client, extension.commitMessage()));
  expect(await exchange(client, await extension.receiveApp(app as PairAppMessage))).toEqual({
    v: 1,
    t: 'pair-shown',
  });
  const request = await openRequest(harness);
  client.send(Buffer.from(JSON.stringify(await extension.confirm(request.code)), 'utf8'));
  await vi.waitFor(() => expect(harness.requests.at(-1)).toEqual({ ...request, entered: true }));
  await new Promise((resolve) => setTimeout(resolve, BROWSER_PAIRING_CONNECT_DELAY_MS + 50));
  await harness.controller.answerBrowserPairing({
    requestId: request.requestId,
    accept: true,
    browserName,
  });
  const reply = JSON.parse((await client.next()).toString('utf8')) as AppConfirmMessage;
  const result = await extension.finish(reply);
  client.end();
  return result;
}

interface Session {
  client: FakePipeClient;
  session: ExtensionSession;
}

async function open(harness: Harness, pairing: ExtensionPairingResult): Promise<Session> {
  const client = await connect(harness);
  const start = startExtensionSession(pairing.pairingId, pairing.secret);
  const ok = await exchange(client, start.hello);
  return { client, session: await start.accept(ok as HelloOkMessage) };
}

async function ask(
  connection: Session,
  type: 'find' | 'get',
  body: { origin: string; entryId?: string },
): Promise<{ t: string; body: unknown }> {
  const envelope =
    type === 'find'
      ? await connection.session.seal('find', { origin: body.origin })
      : await connection.session.seal('get', { origin: body.origin, entryId: body.entryId ?? '' });
  const reply = await exchange(connection.client, envelope);
  return connection.session.open(reply as SealedEnvelope);
}
