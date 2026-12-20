import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FakeBrowserPipe,
  FakePipeClient,
  fakePipeName,
} from '../../src/e2e-support/fake-browser-pipe';
import { createBrowserPipeLoader } from '../../src/main/native/browser-pipe';
import {
  BROWSER_PAIRINGS_NAMESPACE,
  BrowserBridgeError,
  BrowserBridgeService,
  type BrowserLoginCandidate,
  type ConfirmPairing,
} from '../../src/main/services/browser-bridge-service';
import {
  AppPairing,
  ExtensionPairing,
  encodeBase64Url,
  parseAppMessage,
  startExtensionSession,
  type AppConfirmMessage,
  type ExtensionPairingResult,
  type ExtensionSession,
  type HelloOkMessage,
  type PairAppMessage,
  type SealedEnvelope,
} from '../../src/shared/browser-protocol';
import { setLanguage } from '../../src/shared/i18n';

interface Login extends Omit<BrowserLoginCandidate, 'websites'> {
  website: string;
  /** Further websites of the entry, listed before `website`. */
  otherWebsites?: string[];
  password: string;
}

interface Session {
  client: FakePipeClient;
  session: ExtensionSession;
}

const START = Date.parse('2026-12-18T10:00:00.000Z');

describe('BrowserBridgeService', () => {
  let directory: string;
  let socketPath: string;
  let pipe: FakeBrowserPipe;
  let unlocked: boolean;
  let clock: number;
  let stored: Map<string, unknown>;
  let writes: number;
  /** Holds a write of protected metadata open while set. */
  let writeHook: (() => Promise<void>) | null;
  let onUnavailable: ReturnType<typeof vi.fn<(code: string) => void>>;
  let logins: Login[];
  let shownCodes: string[];
  let confirm: ConfirmPairing;
  let notify: ReturnType<typeof vi.fn<(text: string) => void>>;
  let recordHandover: ReturnType<
    typeof vi.fn<(event: { entryId: string; pairingId: string }) => Promise<void>>
  >;
  let verifyMasterPassword: ReturnType<typeof vi.fn<(password: string) => Promise<void>>>;
  let loadTransport: () => FakeBrowserPipe | null;
  let service: BrowserBridgeService;
  const clients: FakePipeClient[] = [];

  function login(website: string, title = website): Login {
    return {
      entryId: randomUUID(),
      title,
      username: `nutzer@${title}`,
      website,
      password: 'geheim',
    };
  }

  function createService(pairingTimeoutMs?: number): BrowserBridgeService {
    return new BrowserBridgeService({
      store: {
        getProtectedMetadata: <T>(namespace: string) =>
          Promise.resolve(
            stored.has(namespace) ? (JSON.parse(JSON.stringify(stored.get(namespace))) as T) : null,
          ),
        setProtectedMetadata: (namespace, value) => {
          // The same rule as ProfileService.validateNamespace.
          expect(namespace).toMatch(/^[a-z][a-z0-9-]{0,63}$/u);
          writes += 1;
          const copy = JSON.parse(JSON.stringify(value)) as unknown;
          return (writeHook?.() ?? Promise.resolve()).then(() => {
            stored.set(namespace, copy);
          });
        },
      },
      logins: {
        candidates: () =>
          Promise.resolve(
            logins.map(({ entryId, title, username, website, otherWebsites = [] }) => ({
              entryId,
              title,
              username,
              websites: [...otherWebsites, website],
            })),
          ),
        get: (entryId) => {
          const entry = logins.find((candidate) => candidate.entryId === entryId);
          return Promise.resolve(
            entry === undefined
              ? null
              : {
                  websites: [...(entry.otherWebsites ?? []), entry.website],
                  username: entry.username,
                  password: entry.password,
                },
          );
        },
      },
      loadTransport: () => loadTransport(),
      pipeName: () => socketPath,
      isUnlocked: () => unlocked,
      verifyMasterPassword,
      confirmPairing: (request) => confirm(request),
      notify,
      recordHandover,
      onUnavailable,
      now: () => clock,
      ...(pairingTimeoutMs === undefined ? {} : { pairingTimeoutMs }),
    });
  }

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'kryptris-bridge-'));
    socketPath = fakePipeName(directory);
    pipe = new FakeBrowserPipe();
    unlocked = true;
    clock = START;
    stored = new Map();
    writes = 0;
    writeHook = null;
    onUnavailable = vi.fn<(code: string) => void>();
    logins = [];
    shownCodes = [];
    confirm = ({ code }) => {
      shownCodes.push(code);
      return Promise.resolve({ browserName: 'Chrome' });
    };
    notify = vi.fn<(text: string) => void>();
    recordHandover = vi.fn<(event: { entryId: string; pairingId: string }) => Promise<void>>(() =>
      Promise.resolve(),
    );
    verifyMasterPassword = vi.fn<(password: string) => Promise<void>>((password) =>
      password === 'richtig' ? Promise.resolve() : Promise.reject(new Error('wrong')),
    );
    loadTransport = () => pipe;
    service = createService();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.end();
    await service.stop();
    await pipe.stop();
    await rm(directory, { recursive: true, force: true });
  });

  async function connect(): Promise<FakePipeClient> {
    const client = await FakePipeClient.connect(socketPath);
    clients.push(client);
    return client;
  }

  async function exchange(client: FakePipeClient, message: unknown): Promise<unknown> {
    client.send(Buffer.from(JSON.stringify(message), 'utf8'));
    return JSON.parse((await client.next()).toString('utf8')) as unknown;
  }

  async function enable(): Promise<void> {
    await service.setEnabled(true, 'richtig');
    expect(pipe.listening).toBe(true);
  }

  async function pair(): Promise<ExtensionPairingResult> {
    const client = await connect();
    const extension = await ExtensionPairing.start();
    const app = parseAppMessage(await exchange(client, extension.commitMessage()));
    const reveal = await extension.receiveApp(app as PairAppMessage);
    expect(await exchange(client, reveal)).toEqual({ v: 1, t: 'pair-shown' });
    const typed = shownCodes.at(-1) ?? '';
    const reply = await exchange(client, await extension.confirm(typed));
    const result = await extension.finish(reply as AppConfirmMessage);
    client.end();
    return result;
  }

  async function open(pairing: ExtensionPairingResult): Promise<Session> {
    const client = await connect();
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
        : await connection.session.seal('get', {
            origin: body.origin,
            entryId: body.entryId ?? '',
          });
    const reply = await exchange(connection.client, envelope);
    return connection.session.open(reply as SealedEnvelope);
  }

  function storedBridge(): {
    enabled: boolean;
    pairings: Array<{
      pairingId: string;
      paused: boolean;
      lastUsedAt: string | null;
      handedOverAt: string[];
    }>;
  } {
    return stored.get(BROWSER_PAIRINGS_NAMESPACE) as ReturnType<typeof storedBridge>;
  }

  describe('Schalter', () => {
    it('lauscht standardmäßig nicht und schreibt nichts', async () => {
      await service.sync();
      expect(pipe.starts).toEqual([]);
      expect(writes).toBe(0);
      expect(await service.isEnabled()).toBe(false);
    });

    it('lädt bei abgeschalteter Funktion kein natives Modul und schreibt nichts', async () => {
      const dlopen = vi.fn();
      const loader = createBrowserPipeLoader({ available: false, platform: 'win32', dlopen });
      loadTransport = () => loader() as FakeBrowserPipe | null;
      await expect(service.setEnabled(true, 'richtig')).rejects.toEqual(
        new BrowserBridgeError('unavailable'),
      );
      await service.sync();
      expect(dlopen).not.toHaveBeenCalled();
      expect(writes).toBe(0);
      expect(service.isListening).toBe(false);
    });

    it('verlangt das Master-Passwort und ein entsperrtes Kryptris', async () => {
      await expect(service.setEnabled(true, 'falsch')).rejects.toThrow('wrong');
      expect(writes).toBe(0);
      unlocked = false;
      await expect(service.setEnabled(true, 'richtig')).rejects.toEqual(
        new BrowserBridgeError('locked'),
      );
      expect(pipe.starts).toEqual([]);
    });

    it('nimmt das Einschalten zurück, wenn ein anderer Prozess den Namen hält', async () => {
      const squatter = new FakeBrowserPipe();
      await squatter.start(socketPath, {
        onOpen: () => undefined,
        onFrame: () => undefined,
        onClose: () => undefined,
        onError: () => undefined,
      });
      try {
        await expect(service.setEnabled(true, 'richtig')).rejects.toEqual(
          new BrowserBridgeError('squatted'),
        );
        expect(storedBridge().enabled).toBe(false);
        expect(service.isListening).toBe(false);
      } finally {
        await squatter.stop();
      }
    });

    it('meldet einen beim Entsperren besetzten Namen und lässt den Schalter an', async () => {
      await enable();
      await pair();
      await service.stop();
      const squatter = new FakeBrowserPipe();
      await squatter.start(socketPath, {
        onOpen: () => undefined,
        onFrame: () => undefined,
        onClose: () => undefined,
        onError: () => undefined,
      });
      try {
        await service.sync();
        expect(onUnavailable).toHaveBeenCalledWith('squatted');
        expect(service.isListening).toBe(false);
        expect(storedBridge().enabled).toBe(true);

        // Switching on again while the name is held leaves switch and pairings as they were.
        const before = JSON.stringify(storedBridge());
        const writesBefore = writes;
        await expect(service.setEnabled(true, 'richtig')).rejects.toEqual(
          new BrowserBridgeError('squatted'),
        );
        expect(JSON.stringify(storedBridge())).toBe(before);
        expect(storedBridge().pairings).toHaveLength(1);
        expect(writes).toBe(writesBefore);
      } finally {
        await squatter.stop();
      }
    });

    it('startet bei einem Doppelklick nur einmal', async () => {
      await Promise.all([service.setEnabled(true, 'richtig'), service.setEnabled(true, 'richtig')]);
      expect(pipe.starts).toEqual([socketPath]);
      expect(storedBridge().enabled).toBe(true);
    });

    it('lauscht nach dem Entsperren nur, wenn die Einstellung an ist', async () => {
      await enable();
      await service.stop();
      expect(pipe.listening).toBe(false);
      await service.sync();
      expect(pipe.listening).toBe(true);
      unlocked = false;
      await service.sync();
      expect(pipe.listening).toBe(false);
    });

    it('löscht beim Ausschalten alle Kopplungen', async () => {
      await enable();
      const paired = await pair();
      const connection = await open(paired);
      await service.setEnabled(false);
      await connection.client.closed;
      expect(pipe.listening).toBe(false);
      expect(storedBridge()).toEqual({ version: 1, enabled: false, pairings: [] });
      await enable();
      expect(await service.pairings()).toEqual([]);
    });

    it('vergisst bei Wiederherstellung und Backup-Rückspielen alle Kopplungen', async () => {
      await enable();
      await pair();
      expect(await service.pairings()).toHaveLength(1);
      await service.forgetPairings();
      expect(await service.pairings()).toEqual([]);
      expect(storedBridge().enabled).toBe(true);
    });
  });

  describe('Kopplung', () => {
    it('speichert die Kopplung mit dem Browsernamen aus dem Dialog, ohne Geheimnis nach außen', async () => {
      await enable();
      const paired = await pair();
      expect(await service.pairings()).toEqual([
        {
          pairingId: paired.pairingId,
          browserName: 'Chrome',
          createdAt: new Date(START).toISOString(),
          paused: false,
          lastUsedAt: null,
        },
      ]);
    });

    it('lehnt ab, wenn der Benutzer „Ablehnen“ wählt', async () => {
      confirm = ({ code }) => {
        shownCodes.push(code);
        return new Promise((resolve) => setTimeout(() => resolve(null), 20));
      };
      await enable();
      const client = await connect();
      const extension = await ExtensionPairing.start();
      const app = parseAppMessage(await exchange(client, extension.commitMessage()));
      await exchange(client, await extension.receiveApp(app as PairAppMessage));
      const reply = await exchange(client, await extension.confirm(shownCodes[0] ?? ''));
      expect(reply).toEqual({ v: 1, t: 'error', code: 'REJECTED' });
      await client.closed;
      expect(await service.pairings()).toEqual([]);
    });

    it('meldet dem Dialog den Code erst nach einer gültigen Bestätigung der Erweiterung', async () => {
      let entered = false;
      let decide: (decision: { browserName: string }) => void = () => undefined;
      confirm = (request) => {
        shownCodes.push(request.code);
        void request.entered.then(() => {
          entered = true;
        });
        return new Promise((resolve) => {
          decide = resolve;
        });
      };
      await enable();
      const client = await connect();
      const extension = await ExtensionPairing.start();
      const app = parseAppMessage(await exchange(client, extension.commitMessage()));
      await exchange(client, await extension.receiveApp(app as PairAppMessage));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(entered).toBe(false);
      client.send(Buffer.from(JSON.stringify(await extension.confirm(shownCodes[0] ?? ''))));
      await vi.waitFor(() => expect(entered).toBe(true));
      decide({ browserName: 'Chrome' });
      const reply = JSON.parse((await client.next()).toString('utf8')) as AppConfirmMessage;
      await extension.finish(reply);
      expect(await service.pairings()).toHaveLength(1);
    });

    it('verwirft eine Kopplung, deren Bestätigung wegen Sperrens nicht mehr ankommt', async () => {
      await enable();
      const client = await connect();
      const extension = await ExtensionPairing.start();
      const app = parseAppMessage(await exchange(client, extension.commitMessage()));
      await exchange(client, await extension.receiveApp(app as PairAppMessage));
      let release: () => void = () => undefined;
      writeHook = () =>
        new Promise<void>((resolve) => {
          release = resolve;
        });
      const writesBefore = writes;
      client.send(Buffer.from(JSON.stringify(await extension.confirm(shownCodes[0] ?? ''))));
      await vi.waitFor(() => expect(writes).toBe(writesBefore + 1));
      // Auto-lock while the pairing is being written.
      unlocked = false;
      const stopping = service.stop();
      writeHook = null;
      release();
      await stopping;
      await expect(client.next()).rejects.toThrow('closed');
      expect(storedBridge().pairings).toEqual([]);
    });

    it('lässt einen Angreifer in der Mitte nicht koppeln', async () => {
      await enable();
      const client = await connect();
      const extension = await ExtensionPairing.start();
      const commit = extension.commitMessage();
      // The attacker answers the extension with its own values and relays the rest to Kryptris.
      const fake = await AppPairing.start(commit);
      const real = await exchange(client, commit);
      expect(real).toMatchObject({ t: 'pair-app' });
      const reveal = await extension.receiveApp(fake.appMessage());
      await exchange(client, reveal);
      // The user types the code of the real Kryptris dialog into the extension.
      await expect(extension.confirm(shownCodes[0] ?? '')).rejects.toMatchObject({
        code: 'CODE_MISMATCH',
      });
      // A forged confirmation without the keys ends the connection without a pairing.
      client.send(
        Buffer.from(
          JSON.stringify({ v: 1, t: 'pair-confirm', mac: encodeBase64Url(new Uint8Array(32)) }),
        ),
      );
      await client.closed;
      expect(await service.pairings()).toEqual([]);
    });

    it('erlaubt nur eine offene Kopplung zur Zeit', async () => {
      confirm = () => new Promise(() => undefined);
      await enable();
      const first = await connect();
      const extension = await ExtensionPairing.start();
      expect(await exchange(first, extension.commitMessage())).toMatchObject({ t: 'pair-app' });
      const second = await connect();
      const other = await ExtensionPairing.start();
      expect(await exchange(second, other.commitMessage())).toEqual({
        v: 1,
        t: 'error',
        code: 'BUSY',
      });
      await second.closed;
    });

    it('erlaubt höchstens fünf Kopplungsversuche in zehn Minuten', async () => {
      await enable();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const client = await connect();
        const extension = await ExtensionPairing.start();
        expect(await exchange(client, extension.commitMessage())).toMatchObject({
          t: 'pair-app',
        });
        client.end();
        await client.closed;
        await vi.waitFor(() => expect(pipe.openConnections).toBe(0));
      }
      const client = await connect();
      const extension = await ExtensionPairing.start();
      expect(await exchange(client, extension.commitMessage())).toEqual({
        v: 1,
        t: 'error',
        code: 'RATE_LIMITED',
      });
      clock += 10 * 60_000 + 1;
      const later = await connect();
      expect(await exchange(later, (await ExtensionPairing.start()).commitMessage())).toMatchObject(
        { t: 'pair-app' },
      );
    });

    it('beendet eine Kopplung nach Ablauf der Frist und schließt den Dialog', async () => {
      const signals: AbortSignal[] = [];
      confirm = ({ code, signal }) => {
        shownCodes.push(code);
        signals.push(signal);
        return new Promise(() => undefined);
      };
      await service.stop();
      service = createService(50);
      await enable();
      const client = await connect();
      const extension = await ExtensionPairing.start();
      const app = parseAppMessage(await exchange(client, extension.commitMessage()));
      await exchange(client, await extension.receiveApp(app as PairAppMessage));
      const reply = await exchange(client, await extension.confirm(shownCodes[0] ?? ''));
      expect(reply).toEqual({ v: 1, t: 'error', code: 'TIMEOUT' });
      expect(signals[0]?.aborted).toBe(true);
      await client.closed;
      expect(await service.pairings()).toEqual([]);
    });
  });

  describe('find und get', () => {
    let example: Login;
    let withoutScheme: Login;
    let subdomain: Login;
    let insecure: Login;
    let otherPort: Login;

    beforeEach(() => {
      example = login('https://example.com/login', 'Beispiel');
      withoutScheme = login('example.com', 'Ohne Schema');
      subdomain = login('https://login.example.com', 'Subdomain');
      insecure = login('http://example.com', 'Unsicher');
      otherPort = login('https://example.com:8443', 'Anderer Port');
      logins = [example, withoutScheme, subdomain, insecure, otherPort];
    });

    it('findet nur die exakte https-Origin und übergibt danach Anmeldedaten', async () => {
      await enable();
      const paired = await pair();
      const connection = await open(paired);
      const found = await ask(connection, 'find', { origin: 'https://example.com' });
      expect(found).toEqual({
        t: 'find-result',
        body: {
          matches: [
            { entryId: example.entryId, title: 'Beispiel', username: 'nutzer@Beispiel' },
            {
              entryId: withoutScheme.entryId,
              title: 'Ohne Schema',
              username: 'nutzer@Ohne Schema',
            },
          ],
        },
      });
      expect(JSON.stringify(found)).not.toContain('geheim');
      const got = await ask(connection, 'get', {
        origin: 'https://example.com',
        entryId: example.entryId,
      });
      expect(got).toEqual({
        t: 'get-result',
        body: { username: 'nutzer@Beispiel', password: 'geheim' },
      });
      expect(notify).toHaveBeenCalledWith('Kryptris hat Anmeldedaten an Chrome übergeben.');
      expect(recordHandover).toHaveBeenCalledWith({
        entryId: example.entryId,
        pairingId: paired.pairingId,
      });
      expect(service.handovers()).toEqual([
        {
          at: new Date(START).toISOString(),
          pairingId: paired.pairingId,
          browserName: 'Chrome',
          host: 'example.com',
        },
      ]);
      await vi.waitFor(() =>
        expect(storedBridge().pairings[0]?.lastUsedAt).toBe(new Date(START).toISOString()),
      );
    });

    it('meldet die Übergabe in der Sprache, die beim Übergeben gilt (ADR 0013)', async () => {
      await enable();
      const connection = await open(await pair());
      await ask(connection, 'find', { origin: 'https://example.com' });
      setLanguage('en');
      await ask(connection, 'get', { origin: 'https://example.com', entryId: example.entryId });

      expect(notify).toHaveBeenCalledExactlyOnceWith(
        'Kryptris has handed login details over to Chrome.',
      );
    });

    it('findet und übergibt einen Eintrag über jede seiner Websites', async () => {
      const several = {
        ...login('https://example.com', 'Mehrere'),
        otherWebsites: ['https://login.example.com', 'http://example.com'],
      };
      logins = [several];
      await enable();
      const connection = await open(await pair());
      expect(await ask(connection, 'find', { origin: 'https://example.com' })).toEqual({
        t: 'find-result',
        body: {
          matches: [{ entryId: several.entryId, title: 'Mehrere', username: 'nutzer@Mehrere' }],
        },
      });
      expect(
        await ask(connection, 'get', { origin: 'https://example.com', entryId: several.entryId }),
      ).toEqual({ t: 'get-result', body: { username: 'nutzer@Mehrere', password: 'geheim' } });
    });

    it('gibt nichts für eine Subdomain, einen anderen Port oder eine fremde Origin heraus', async () => {
      await enable();
      const connection = await open(await pair());
      await ask(connection, 'find', { origin: 'https://example.com' });
      for (const entry of [subdomain, otherPort, insecure]) {
        expect(
          await ask(connection, 'get', { origin: 'https://example.com', entryId: entry.entryId }),
        ).toEqual({ t: 'refused', body: { code: 'NOT_FOUND' } });
      }
      // Refused gets count as well: at most three a minute.
      clock += 61_000;
      await ask(connection, 'find', { origin: 'https://example.com' });
      expect(
        await ask(connection, 'get', {
          origin: 'https://login.example.com',
          entryId: subdomain.entryId,
        }),
      ).toEqual({ t: 'refused', body: { code: 'NO_RECENT_FIND' } });
      expect(
        await ask(connection, 'get', { origin: 'https://example.com', entryId: randomUUID() }),
      ).toEqual({ t: 'refused', body: { code: 'NOT_FOUND' } });
      expect(notify).not.toHaveBeenCalled();
      expect(recordHandover).not.toHaveBeenCalled();
    });

    it('lehnt http und ungültige Origins ab', async () => {
      await enable();
      const connection = await open(await pair());
      expect(await ask(connection, 'find', { origin: 'http://example.com' })).toEqual({
        t: 'refused',
        body: { code: 'NOT_HTTPS' },
      });
      expect(
        await ask(connection, 'get', { origin: 'http://example.com', entryId: insecure.entryId }),
      ).toEqual({ t: 'refused', body: { code: 'NOT_HTTPS' } });
      expect(await ask(connection, 'find', { origin: 'null' })).toEqual({
        t: 'refused',
        body: { code: 'INVALID_ORIGIN' },
      });
      expect(await ask(connection, 'find', { origin: 'https://example.com/pfad' })).toEqual({
        t: 'refused',
        body: { code: 'INVALID_ORIGIN' },
      });
    });

    it('übergibt nur innerhalb von 60 Sekunden nach einem find für dieselbe Origin', async () => {
      await enable();
      const connection = await open(await pair());
      await ask(connection, 'find', { origin: 'https://example.com' });
      clock += 60_001;
      expect(
        await ask(connection, 'get', { origin: 'https://example.com', entryId: example.entryId }),
      ).toEqual({ t: 'refused', body: { code: 'NO_RECENT_FIND' } });
    });

    it('pausiert die Kopplung nach mehr als 30 find pro Minute', async () => {
      await enable();
      const paired = await pair();
      const connection = await open(paired);
      for (let index = 0; index < 30; index += 1) {
        expect((await ask(connection, 'find', { origin: 'https://example.com' })).t).toBe(
          'find-result',
        );
      }
      expect(await ask(connection, 'find', { origin: 'https://example.com' })).toEqual({
        t: 'refused',
        body: { code: 'RATE_LIMITED' },
      });
      expect(storedBridge().pairings[0]?.paused).toBe(true);
      expect(await ask(connection, 'find', { origin: 'https://example.com' })).toEqual({
        t: 'refused',
        body: { code: 'PAUSED' },
      });
      const again = await connect();
      expect(
        await exchange(again, startExtensionSession(paired.pairingId, paired.secret).hello),
      ).toEqual({ v: 1, t: 'error', code: 'PAUSED' });
      await service.resume(paired.pairingId);
      const resumed = await open(paired);
      expect((await ask(resumed, 'find', { origin: 'https://example.com' })).t).toBe('find-result');
    });

    it('pausiert die Kopplung nach mehr als 3 get pro Minute', async () => {
      await enable();
      const connection = await open(await pair());
      await ask(connection, 'find', { origin: 'https://example.com' });
      for (let index = 0; index < 3; index += 1) {
        const reply = await ask(connection, 'get', {
          origin: 'https://example.com',
          entryId: example.entryId,
        });
        expect(reply.t).toBe('get-result');
      }
      expect(
        await ask(connection, 'get', { origin: 'https://example.com', entryId: example.entryId }),
      ).toEqual({ t: 'refused', body: { code: 'RATE_LIMITED' } });
      expect(storedBridge().pairings[0]?.paused).toBe(true);
      expect(notify).toHaveBeenCalledTimes(3);
    });

    it('pausiert die Kopplung nach mehr als 30 get pro Stunde', async () => {
      await enable();
      const connection = await open(await pair());
      for (let round = 0; round < 10; round += 1) {
        await ask(connection, 'find', { origin: 'https://example.com' });
        for (let index = 0; index < 3; index += 1) {
          const reply = await ask(connection, 'get', {
            origin: 'https://example.com',
            entryId: example.entryId,
          });
          expect(reply.t).toBe('get-result');
        }
        clock += 61_000;
      }
      await ask(connection, 'find', { origin: 'https://example.com' });
      expect(
        await ask(connection, 'get', { origin: 'https://example.com', entryId: example.entryId }),
      ).toEqual({ t: 'refused', body: { code: 'RATE_LIMITED' } });
      expect(storedBridge().pairings[0]?.paused).toBe(true);
    });
  });

  describe('Grenzen über einen Neustart', () => {
    it('hält die Stundengrenze für get auch nach einem Neustart', async () => {
      const example = login('https://example.com/login', 'Beispiel');
      logins = [example];
      await enable();
      const paired = await pair();
      const connection = await open(paired);
      for (let round = 0; round < 10; round += 1) {
        await ask(connection, 'find', { origin: 'https://example.com' });
        for (let index = 0; index < 3; index += 1) {
          const reply = await ask(connection, 'get', {
            origin: 'https://example.com',
            entryId: example.entryId,
          });
          expect(reply.t).toBe('get-result');
        }
        clock += 61_000;
      }
      expect(storedBridge().pairings[0]?.handedOverAt).toHaveLength(30);
      // Quit and start again (a new service on the same profile), then unlock.
      await service.stop();
      service = createService();
      await service.sync();
      const restarted = await open(paired);
      await ask(restarted, 'find', { origin: 'https://example.com' });
      expect(
        await ask(restarted, 'get', { origin: 'https://example.com', entryId: example.entryId }),
      ).toEqual({ t: 'refused', body: { code: 'RATE_LIMITED' } });
      expect(storedBridge().pairings[0]?.paused).toBe(true);
      expect(notify).toHaveBeenCalledTimes(30);

      // "Wieder aktivieren" starts the limits afresh, the stored handovers included.
      await service.resume(paired.pairingId);
      expect(storedBridge().pairings[0]?.handedOverAt).toEqual([]);
      await service.stop();
      service = createService();
      await service.sync();
      const resumed = await open(paired);
      await ask(resumed, 'find', { origin: 'https://example.com' });
      expect(
        (await ask(resumed, 'get', { origin: 'https://example.com', entryId: example.entryId })).t,
      ).toBe('get-result');
    });
  });

  describe('Sitzungen', () => {
    it('kennt eine unbekannte Kopplung nicht', async () => {
      await enable();
      const client = await connect();
      const unknown = await pair();
      await service.revoke(unknown.pairingId);
      expect(
        await exchange(client, startExtensionSession(unknown.pairingId, unknown.secret).hello),
      ).toEqual({ v: 1, t: 'error', code: 'UNKNOWN_PAIRING' });
      await client.closed;
    });

    it('beendet beim Trennen sofort offene Sitzungen', async () => {
      await enable();
      const paired = await pair();
      const connection = await open(paired);
      await service.revoke(paired.pairingId);
      await connection.client.closed;
      expect(await service.pairings()).toEqual([]);
    });

    it('schließt beim Sperren alle Verbindungen und vergisst die Übergaben', async () => {
      logins = [login('https://example.com')];
      await enable();
      const connection = await open(await pair());
      await ask(connection, 'find', { origin: 'https://example.com' });
      await ask(connection, 'get', {
        origin: 'https://example.com',
        entryId: logins[0]?.entryId ?? '',
      });
      expect(service.handovers()).toHaveLength(1);
      unlocked = false;
      await service.stop();
      await connection.client.closed;
      expect(pipe.listening).toBe(false);
      expect(service.handovers()).toEqual([]);
      await expect(FakePipeClient.connect(socketPath)).rejects.toThrow();
    });

    it('antwortet einem gesperrten Kryptris nicht', async () => {
      logins = [login('https://example.com')];
      await enable();
      const connection = await open(await pair());
      unlocked = false;
      const envelope = await connection.session.seal('find', { origin: 'https://example.com' });
      connection.client.send(Buffer.from(JSON.stringify(envelope)));
      await connection.client.closed;
      await expect(connection.client.next()).rejects.toThrow('closed');
    });

    it('beendet die Verbindung bei ungültiger Eingabe, falschem Tag und Wiederholung', async () => {
      await enable();
      const paired = await pair();

      const garbage = await connect();
      garbage.send(Buffer.from('kein json'));
      await garbage.closed;

      const tampered = await open(paired);
      const envelope = await tampered.session.seal('find', { origin: 'https://example.com' });
      const flipped = envelope.ct.startsWith('A')
        ? `B${envelope.ct.slice(1)}`
        : `A${envelope.ct.slice(1)}`;
      tampered.client.send(Buffer.from(JSON.stringify({ ...envelope, ct: flipped })));
      await tampered.client.closed;

      const replayed = await open(paired);
      const first = await replayed.session.seal('find', { origin: 'https://example.com' });
      await exchange(replayed.client, first);
      replayed.client.send(Buffer.from(JSON.stringify(first)));
      await replayed.client.closed;

      const early = await connect();
      early.send(Buffer.from(JSON.stringify(first)));
      await early.closed;
    });
  });
});
