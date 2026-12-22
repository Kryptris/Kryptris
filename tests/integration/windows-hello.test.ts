import { createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import type * as FeaturesModule from '../../src/shared/features.generated';

const dialogMock = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
}));

const webauthn = vi.hoisted(() => ({
  generateAuthenticationOptions: vi.fn(),
  generateRegistrationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
}));

/** WINDOWS_HELLO_AVAILABLE as main sees it; the cases switch it. */
const features = vi.hoisted(() => ({ windowsHello: true }));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: dialogMock,
  nativeImage: { createFromPath: vi.fn() },
}));

vi.mock('@simplewebauthn/server', () => webauthn);

vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const original = await importOriginal<typeof FeaturesModule>();
  return {
    ...original,
    get WINDOWS_HELLO_AVAILABLE() {
      return features.windowsHello;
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

import { FakeWindowsHello } from '../../src/e2e-support/fake-windows-hello';
import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import { ERROR_LOG_FILE, ErrorLog } from '../../src/main/diagnostics/error-log';
import type { WindowsHelloAdapter } from '../../src/main/native/windows-hello';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { WINDOWS_HELLO_MAX_ATTEMPTS } from '../../src/main/services/quick-unlock-service';
import { TotpService } from '../../src/main/services/totp-service';
import { VaultaController } from '../../src/main/vaulta-controller';
import { HELLO_CREDENTIAL_PREFIX } from '../../src/shared/features.generated';
import { setLanguage } from '../../src/shared/i18n';
import type { AppState, AuditEventType, UnlockResult } from '../../src/shared/models';

const MASTER_PASSWORD = 'Synthetisches-Hello-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Synthetisches-Masterpasswort!456';
const PACKAGE_PASSWORD = 'Synthetisches-Paketpasswort!789';
const CREDENTIAL_ID = 'credential-identifier-hello-1234';
const DAY_MS = 24 * 60 * 60 * 1_000;
const REMOVED = expect.stringContaining('Windows Hello wurde für Kryptris entfernt') as unknown;
const roots: string[] = [];
const controllers: VaultaController[] = [];
let derive: MockInstance<KeyDerivationService['derive']>;
let challengeCount = 0;

/** A FIDO2 key with hmac-secret, as in the direct-unlock suite. */
class FakeSecurityKey {
  private readonly withUv = randomBytes(32);
  private readonly withoutUv = randomBytes(32);

  public prf(saltBase64Url: string, userVerified: boolean): string {
    return createHmac('sha256', userVerified ? this.withUv : this.withoutUv)
      .update(Buffer.from(saltBase64Url, 'base64url'))
      .digest('base64url');
  }

  public assertion(options: unknown) {
    const authenticatorData = Buffer.alloc(37);
    authenticatorData[32] = 0x05;
    return {
      id: CREDENTIAL_ID,
      rawId: CREDENTIAL_ID,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        authenticatorData: authenticatorData.toString('base64url'),
        clientDataJSON: (options as { challenge: string }).challenge,
        signature: 'c2lnbmF0dXI',
      },
    };
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  features.windowsHello = true;
  webauthn.generateRegistrationOptions.mockResolvedValue({ challenge: 'registration-challenge' });
  webauthn.generateAuthenticationOptions.mockImplementation((options: object) => {
    challengeCount += 1;
    return Promise.resolve({ ...options, challenge: `challenge-${challengeCount}` });
  });
  webauthn.verifyRegistrationResponse.mockResolvedValue({
    verified: true,
    registrationInfo: {
      credential: {
        id: CREDENTIAL_ID,
        publicKey: Uint8Array.from({ length: 32 }, (_, index) => index),
        counter: 0,
        transports: ['usb'],
      },
    },
  });
  webauthn.verifyAuthenticationResponse.mockImplementation(
    (input: {
      response: { id: string; response: { clientDataJSON: string } };
      expectedChallenge: string;
      credential: { id: string; counter: number };
    }) =>
      Promise.resolve({
        verified:
          input.response.id === input.credential.id &&
          input.response.response.clientDataJSON === input.expectedChallenge,
        authenticationInfo: { newCounter: input.credential.counter + 1 },
      }),
  );
  derive = vi.spyOn(KeyDerivationService.prototype, 'derive');
});

afterEach(async () => {
  vi.useRealTimers();
  installDiagnosticSink(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('Schnellentsperrung mit Windows Hello (ADR 0011)', () => {
  it('entsperrt mit einer Hello-Geste ohne Master-Passwort und ohne Argon2id', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    expect(await storedFactorVersion(harness.root)).toBe(2);
    await harness.controller.lock();

    derive.mockClear();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });

    expect(derive).not.toHaveBeenCalled();
    expect(await harness.controller.getState()).toMatchObject({ locked: false });
    const types = await auditTypes(harness);
    expect(types[0]).toBe('unlocked-with-windows-hello');
    expect(types).toContain('windows-hello-enabled');
    // The prompt came with the window brought to the front and its handle.
    expect(harness.window.focus).toHaveBeenCalled();
    expect(harness.hello.promptWindows.every((window) => window?.equals(WINDOW_HANDLE))).toBe(true);
    expect((await readDevice(harness))?.attempts).toBe(0);
  });

  it('bindet den Wrap genau an Profil, Slot, Epoche und die Passwortfelder des Kopfs', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const first = await readDevice(harness);
    if (first === null) throw new Error('Die Gerätedatei fehlt.');
    const pointer = (await storedFactorData(harness.root))?.quickUnlock?.windowsHello;
    expect(pointer).toMatchObject({ slotId: first.slotId, epoch: 1 });
    expect(first).toMatchObject({
      version: 1,
      profileId: harness.profileId,
      credentialName: harness.credentialName,
      attempts: 0,
    });

    const gateKey = await controllerProfile(harness.controller).withMasterGateKey((key) =>
      Buffer.from(key),
    );
    const header = JSON.parse(await readFile(path.join(harness.root, 'profile.json'), 'utf8')) as {
      access: { kdf: unknown; passwordVerifier: unknown; wrappedMasterGateKey: unknown };
    };
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          header.access.kdf,
          header.access.passwordVerifier,
          header.access.wrappedMasterGateKey,
        ]),
      )
      .digest('hex');
    expect(first.passwordAccessDigest).toBe(digest);
    const challenge = Buffer.from(first.challenge, 'base64url');
    // RSASSA-PKCS1-v1_5 is deterministic: the same challenge gives the same signature again.
    const signature = await harness.hello.sign(harness.credentialName, challenge, null);
    const kek = Buffer.from(
      hkdfSync(
        'sha256',
        signature,
        challenge,
        `kryptris/windows-hello/v1|${harness.profileId}|${first.slotId}`,
        32,
      ),
    );
    const open = (epoch: number, accessDigest: string): Buffer => {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        kek,
        Buffer.from(first.wrapped.nonce, 'base64'),
      );
      decipher.setAAD(
        Buffer.from(
          `kryptris/windows-hello-wrap/v1|${harness.profileId}|${first.slotId}|${epoch}|${accessDigest}`,
        ),
      );
      decipher.setAuthTag(Buffer.from(first.wrapped.tag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(first.wrapped.ciphertext, 'base64')),
        decipher.final(),
      ]);
    };
    expect(open(1, digest).equals(gateKey)).toBe(true);
    expect(() => open(2, digest)).toThrow();
    expect(() => open(1, createHash('sha256').update('anders').digest('hex'))).toThrow();
    // Nothing in the device file is the gate key or the password.
    const deviceText = await readFile(harness.devicePath, 'utf8');
    for (const secret of [gateKey.toString('base64'), gateKey.toString('hex'), MASTER_PASSWORD]) {
      expect(deviceText).not.toContain(secret);
    }

    // Enabling again starts a new slot with the next epoch; the old wrap is gone.
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const second = await readDevice(harness);
    expect(second?.epoch).toBe(2);
    expect(second?.slotId).not.toBe(first.slotId);
    expect((await storedFactorData(harness.root))?.quickUnlock?.windowsHello).toMatchObject({
      slotId: second?.slotId,
      epoch: 2,
    });
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('fragt nach Hello weiter den TOTP-Code ab, über den offenen Codeschritt', async () => {
    const harness = await createProfile({ totp: true });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();

    const result = await harness.controller.quickUnlockHello();
    expect(result).toMatchObject({ status: 'totp-required' });
    expect(await harness.controller.getState()).toMatchObject({ locked: true });
    await expect(
      harness.controller.completeTotpUnlock({
        pendingId: result.pendingId ?? '',
        totpCode: '000000',
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
    await expect(
      harness.controller.completeTotpUnlock({
        pendingId: result.pendingId ?? '',
        totpCode: harness.totpCode(),
      }),
    ).resolves.toMatchObject({ status: 'unlocked' });
    expect((await auditTypes(harness))[0]).toBe('unlocked-with-windows-hello');
  });

  it('verlangt nach Hello weiter den PRF-Sicherheitsschlüssel mit seinem Geheimnis', async () => {
    const harness = await createProfile({ securityKey: true });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();

    const wrong = await harness.controller.quickUnlockHello();
    expect(wrong).toMatchObject({ status: 'security-key-required' });
    const wrongOptions = wrong.securityKeyOptions as { options: unknown; prfSalt: string };
    await expect(
      harness.controller.completeSecurityKey({
        challengeId: wrong.challengeId ?? '',
        response: harness.key.assertion(wrongOptions.options),
        prfResult: harness.key.prf(wrongOptions.prfSalt, false),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(await harness.controller.getState()).toMatchObject({ locked: true });

    const result: UnlockResult = await harness.controller.quickUnlockHello();
    const options = result.securityKeyOptions as { options: unknown; prfSalt: string };
    await expect(
      harness.controller.completeSecurityKey({
        challengeId: result.challengeId ?? '',
        response: harness.key.assertion(options.options),
        prfResult: harness.key.prf(options.prfSalt, true),
      }),
    ).resolves.toEqual({ verified: true, unlocked: true });
    expect((await auditTypes(harness))[0]).toBe('unlocked-with-windows-hello');
  });

  it('pausiert nach fünf Versuchen ohne Erfolg, auch abgebrochenen, bis zum Master-Passwort', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.nextPromptResults.push(
      'user-canceled',
      'user-prefers-password',
      'user-canceled',
      'user-canceled',
      'user-canceled',
    );
    for (let attempt = 0; attempt < WINDOWS_HELLO_MAX_ATTEMPTS; attempt += 1) {
      await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
        code: 'CANCELLED',
      });
    }
    expect((await readDevice(harness))?.attempts).toBe(WINDOWS_HELLO_MAX_ATTEMPTS);
    // A cancel is no failed unlock of the session.
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);

    const signs = harness.hello.calls.filter((call) => call.startsWith('sign:')).length;
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      message: expect.stringContaining('nach 5 Versuchen') as unknown,
    });
    expect(harness.hello.calls.filter((call) => call.startsWith('sign:'))).toHaveLength(signs);
    // The pause keeps the enrolment.
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect((await readDevice(harness))?.attempts).toBe(0);
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('pausiert 7 Tage nach dem letzten Master-Passwort; ein gefälschtes validUntil hilft nicht', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    const profileFile = path.join(harness.root, 'profile.json');
    const original = await readFile(profileFile, 'utf8');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 8 * DAY_MS);

    const signs = () => harness.hello.calls.filter((call) => call.startsWith('sign:')).length;
    const before = signs();
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      message: expect.stringContaining('seit 7 Tagen') as unknown,
    });
    expect(signs()).toBe(before);
    expect((await readDevice(harness))?.attempts).toBe(0);

    // validUntil in the unauthenticated payload pushed forward: the gate's MAC refuses it.
    const header = JSON.parse(original) as { publicFactorData: { payload: string } };
    const payload = JSON.parse(
      Buffer.from(header.publicFactorData.payload, 'base64').toString('utf8'),
    ) as { quickUnlock: { windowsHello: { validUntil: string } } };
    payload.quickUnlock.windowsHello.validUntil = new Date(Date.now() + DAY_MS).toISOString();
    header.publicFactorData.payload = Buffer.from(JSON.stringify(payload)).toString('base64');
    await writeFile(profileFile, `${JSON.stringify(header, null, 2)}\n`);

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message:
        'Windows Hello passt nicht zu diesem Profil. Entsperre Kryptris mit dem Master-Passwort.',
    });
    expect(signs()).toBe(before + 1);
    expect(await harness.controller.getState()).toMatchObject({ locked: true });
    // A MAC failure removes nothing: the header may come back intact.
    expect(await readDevice(harness)).not.toBeNull();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);

    await writeFile(profileFile, original);
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const validUntil = (await storedFactorData(harness.root))?.quickUnlock?.windowsHello
      ?.validUntil;
    expect(Date.parse(validUntil ?? '')).toBeGreaterThan(Date.now() + 6 * DAY_MS);
    expect((await readDevice(harness))?.attempts).toBe(0);
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('verweigert Remotedesktop, ohne einen Versuch zu zählen', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.remoteSession = true;
    const signs = harness.hello.calls.filter((call) => call.startsWith('sign:')).length;

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.',
    });
    expect(harness.hello.calls.filter((call) => call.startsWith('sign:'))).toHaveLength(signs);
    expect((await readDevice(harness))?.attempts).toBe(0);
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('nennt die Gründe einer Ablehnung in der Sprache beim Werfen', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    setLanguage('en');

    harness.hello.remoteSession = true;
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Unlocking with Windows Hello is not possible over Remote Desktop.',
    });
    harness.hello.remoteSession = false;

    harness.hello.nextPromptResults.push('user-prefers-password');
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CANCELLED',
      message: 'Windows Hello was cancelled. Unlock Kryptris with the master password.',
    });
    harness.hello.nextPromptResults.push(
      ...Array<'user-canceled'>(WINDOWS_HELLO_MAX_ATTEMPTS - 1).fill('user-canceled'),
    );
    for (let attempt = 1; attempt < WINDOWS_HELLO_MAX_ATTEMPTS; attempt += 1) {
      await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
        code: 'CANCELLED',
        message: 'Windows Hello was cancelled.',
      });
    }
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      message:
        'Windows Hello is paused after 5 unsuccessful attempts. Unlock Kryptris once with the master password.',
      action: 'Unlock Kryptris once with the master password.',
    });
    setLanguage('de');
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      message:
        'Windows Hello pausiert nach 5 Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.',
      action: 'Entsperre Kryptris einmal mit dem Master-Passwort.',
    });

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.removeKey(harness.credentialName);
    setLanguage('en');
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message:
        'Windows Hello has been removed for Kryptris because its key is missing in Windows or no longer matches (for example after the Windows PIN was reset). Unlock Kryptris with the master password and set up Windows Hello again.',
    });
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Windows Hello is not set up for Kryptris on this PC.',
    });
  });

  it('sagt dem Sperrbildschirm nach dem Ende der Remotesitzung, dass Hello wieder geht', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    harness.hello.remoteSession = true;
    await harness.controller.lock();
    expect((await harness.controller.getState()).factorStatus.windowsHello).toMatchObject({
      paused: 'remote-session',
    });

    // Back at the PC: Windows ends the remote session with a session lock and unlock.
    harness.hello.remoteSession = false;
    harness.onStateChanged.mockClear();
    harness.controller.onSystemLock();
    harness.controller.onSystemUnlock();
    await vi.waitFor(() => expect(harness.onStateChanged).toHaveBeenCalledTimes(1));
    const pushed = harness.onStateChanged.mock.lastCall?.[0];
    expect(pushed?.locked).toBe(true);
    expect(pushed?.factorStatus.windowsHello).toMatchObject({ enrolled: true, paused: 'none' });

    // Unlocked, or with the switch off, there is nothing to tell.
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    harness.onStateChanged.mockClear();
    harness.controller.onSystemUnlock();
    await harness.controller.lock();
    features.windowsHello = false;
    harness.onStateChanged.mockClear();
    harness.controller.onSystemUnlock();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(harness.onStateChanged).not.toHaveBeenCalled();
  });

  it('sagt nach einer Windows-Sperre während der Abfrage nicht, nur das Master-Passwort helfe', async () => {
    const harness = await createProfile({ totp: true });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    // With the default settings the session lock locks and closes the prompt; without them the
    // prompt stays open and is answered after Windows is unlocked again.
    Reflect.set(harness.controller, 'settings', {
      ...(Reflect.get(harness.controller, 'settings') as object),
      lockOnSystemLock: false,
    });
    harness.hello.holdPrompts = true;
    harness.hello.calls.length = 0;
    const unlocking = harness.controller.quickUnlockHello();
    const outcome = expect(unlocking).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Windows wurde gesperrt oder ging in den Standby. Entsperre Kryptris erneut.',
    });
    await vi.waitFor(() => {
      expect(harness.hello.calls.some((call) => call.startsWith('sign:'))).toBe(true);
    });
    harness.controller.onSystemLock();
    harness.hello.releasePrompts();
    await outcome;
    expect(harness.hello.calls).not.toContain('cancelAll');

    // The gate had opened: Windows Hello is still there, and the code step follows as before.
    harness.hello.holdPrompts = false;
    expect((await readDevice(harness))?.attempts).toBe(0);
    await expect(harness.controller.quickUnlockHello()).resolves.toMatchObject({
      status: 'totp-required',
    });
  });

  const NO_TPM =
    'Windows Hello ist auf diesem Gerät nicht nachweisbar an einen Sicherheitschip (TPM) gebunden und wird deshalb nicht unterstützt.';
  const TPM_PENDING =
    'Windows konnte gerade nicht nachweisen, dass Windows Hello an einen Sicherheitschip (TPM) gebunden ist. Kryptris hat nichts eingerichtet. Versuche es später erneut.';

  it.each([
    ['not-supported', NO_TPM],
    ['unknown-error', NO_TPM],
    ['temporary-failure', TPM_PENDING],
  ] as const)(
    'richtet ohne bestätigte TPM-Bindung (%s) nichts ein und löscht den neuen Schlüssel',
    async (attestation, message) => {
      const harness = await createProfile();
      harness.hello.attestation = attestation;
      await expect(
        harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
      ).rejects.toMatchObject({ code: 'CONFLICT', message });
      await expectNothingEnrolled(harness);
    },
  );

  it('meldet einen vorübergehend fehlenden TPM-Nachweis auch auf Englisch', async () => {
    const harness = await createProfile();
    harness.hello.attestation = 'temporary-failure';
    setLanguage('en');
    try {
      await expect(
        harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message:
          'Windows could not verify right now that Windows Hello is bound to a security chip (TPM). Kryptris has not set anything up. Try again later.',
      });
    } finally {
      setLanguage('de');
    }
    await expectNothingEnrolled(harness);
  });

  it('richtet nichts ein, wenn Windows nicht mit RSASSA-PKCS1-v1_5 signiert', async () => {
    const harness = await createProfile();
    harness.hello.scheme = 'pss';
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Diese Windows-Version wird für Windows Hello nicht unterstützt.',
    });
    await expectNothingEnrolled(harness);
  });

  it('verlangt für die Einrichtung das Master-Passwort und ein eingerichtetes Hello', async () => {
    const harness = await createProfile();
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: NEW_MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    harness.hello.supported = false;
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    harness.hello.supported = true;
    harness.hello.nextPromptResults.push('user-canceled');
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    await expectNothingEnrolled(harness);
  });

  it('weist einen zweiten Klick ab, solange Hello offen ist', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();

    const first = harness.controller.quickUnlockHello();
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Windows Hello ist bereits geöffnet.',
    });
    await expect(first).resolves.toEqual({ status: 'unlocked' });
    expect(harness.hello.calls.filter((call) => call.startsWith('sign:'))).toHaveLength(2);
  });

  it('beendet eine offene Hello-Abfrage beim Sperren und beim Beenden', async () => {
    const harness = await createProfile();
    harness.hello.holdPrompts = true;
    const prompted = (step: string) =>
      vi.waitFor(() => {
        expect(harness.hello.calls.some((call) => call.startsWith(step))).toBe(true);
      });

    const settled = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: unknown) => error,
      );
    const enabling = settled(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    );
    await prompted('create:');
    await harness.controller.lock();
    expect(await enabling).toMatchObject({ code: 'CANCELLED' });
    expect(harness.hello.calls).toContain('cancelAll');
    await expectNothingEnrolled(harness);

    harness.hello.holdPrompts = false;
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.holdPrompts = true;
    harness.hello.calls.length = 0;
    const unlocking = settled(harness.controller.quickUnlockHello());
    await prompted('sign:');
    harness.controller.dispose();
    expect(await unlocking).toMatchObject({ code: 'CANCELLED' });
    expect(harness.hello.calls).toContain('cancelAll');
  });

  it('öffnet nach dem Beenden keine weitere Hello-Abfrage', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    // Quitting lands between two Windows calls, while no prompt is open to cancel.
    const open = harness.hello.open.bind(harness.hello);
    harness.hello.open = async (name) => {
      const spki = await open(name);
      harness.controller.dispose();
      return spki;
    };
    harness.hello.calls.length = 0;
    const unlocking = harness.controller.quickUnlockHello().then(
      () => null,
      (error: unknown) => error,
    );
    expect(await unlocking).toMatchObject({ code: 'CANCELLED' });
    expect(harness.hello.calls.some((call) => call.startsWith('sign:'))).toBe(false);
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);
    expect(await readDevice(harness)).not.toBeNull();
  });

  it('übernimmt keine Einrichtung, deren Sitzung während der Abfrage endete', async () => {
    const harness = await createProfile();
    // A prompt that does not end on cancel: the enrolment returns only after the re-unlock.
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const sign = harness.hello.sign.bind(harness.hello);
    let prompted = false;
    harness.hello.sign = async (name, challenge, window) => {
      prompted = true;
      await answered;
      return sign(name, challenge, window);
    };
    const enabling = harness.controller
      .enableWindowsHello({ masterPassword: MASTER_PASSWORD })
      .then(
        () => null,
        (error: unknown) => error,
      );
    await vi.waitFor(() => {
      expect(prompted).toBe(true);
    });
    await harness.controller.lock();
    const unlocking = harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    // The new session holds the keys; its bookkeeping waits for the enrolment to return.
    await vi.waitFor(() => {
      expect(controllerProfile(harness.controller).isUnlocked()).toBe(true);
    });
    answer();
    await unlocking;

    expect(await enabling).toMatchObject({ code: 'LOCKED' });
    await expectNothingEnrolled(harness);
    expect(await auditTypes(harness)).not.toContain('windows-hello-enabled');
  });

  it('löscht nichts, wenn erst die Signatur den Schlüssel nicht findet', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.nextPromptResults.push('not-found');

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    expect((await readDevice(harness))?.attempts).toBe(1);
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('bleibt über Sperren, gesperrten Bildschirm und Standby eingerichtet', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.controller.onSystemLock();
    harness.controller.onSystemSuspend();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
    harness.controller.onSystemSuspend();
    await waitForLocked(harness);
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('meldet Einrichtung, Gültigkeit und Pause im Faktorstatus, gesperrt und entsperrt', async () => {
    const harness = await createProfile();
    const status = async () => (await harness.controller.getState()).factorStatus.windowsHello;
    expect(await status()).toEqual({
      supported: true,
      enrolled: false,
      validUntil: null,
      paused: 'none',
    });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const unlocked = await status();
    expect(unlocked).toMatchObject({ supported: true, enrolled: true, paused: 'none' });
    expect(Date.parse(unlocked?.validUntil ?? '')).toBeGreaterThan(Date.now() + 6 * DAY_MS);
    expect(await harness.controller.getFactorStatus()).toMatchObject({ windowsHello: unlocked });
    await harness.controller.lock();
    expect(await status()).toEqual(unlocked);

    // The status shows no prompt and counts nothing.
    const calls = harness.hello.calls.length;
    harness.hello.remoteSession = true;
    expect(await status()).toMatchObject({ enrolled: true, paused: 'remote-session' });
    harness.hello.remoteSession = false;
    harness.hello.nextPromptResults.push(...Array<'user-canceled'>(5).fill('user-canceled'));
    for (let attempt = 0; attempt < WINDOWS_HELLO_MAX_ATTEMPTS; attempt += 1) {
      await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
        code: 'CANCELLED',
      });
    }
    expect(await status()).toMatchObject({ enrolled: true, paused: 'too-many-attempts' });
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    expect(await status()).toMatchObject({ paused: 'none' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 8 * DAY_MS);
    expect(await status()).toMatchObject({ enrolled: true, paused: 'expired' });
    expect(
      harness.hello.calls
        .slice(calls)
        .filter((call) => call.startsWith('sign:') || call.startsWith('create:')),
    ).toHaveLength(WINDOWS_HELLO_MAX_ATTEMPTS);
  });

  it('meldet Windows Hello als nicht eingerichtet, wenn Windows es nicht anbietet', async () => {
    const hello = new FakeWindowsHello();
    hello.supported = false;
    const harness = await createProfile({ hello });
    expect((await harness.controller.getState()).factorStatus.windowsHello).toEqual({
      supported: false,
      enrolled: false,
      validUntil: null,
      paused: 'none',
    });
  });

  it('meldet ein Profil ohne Einrichtung, ohne etwas zu zählen', async () => {
    const harness = await createProfile();
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Windows Hello ist für Kryptris auf diesem PC nicht eingerichtet.',
    });
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);
    expect(await storedFactorVersion(harness.root)).toBe(1);
  });

  it('schreibt weder Profil-ID, Pfade, Challenge noch Signatur ins Protokoll', async () => {
    const harness = await createProfile();
    const log = new ErrorLog({
      directory: path.join(harness.base, 'logs'),
      appRoot: path.resolve(__dirname, '..', '..'),
      version: '0.9.0',
    });
    installDiagnosticSink(log);
    harness.hello.attestation = 'temporary-failure';
    await expect(
      harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    harness.hello.attestation = 'success';
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const device = await readDevice(harness);
    if (device === null) throw new Error('Die Gerätedatei fehlt.');
    const challenge = Buffer.from(device.challenge, 'base64url');
    const signature = await harness.hello.sign(harness.credentialName, challenge, null);
    await harness.controller.lock();
    harness.hello.nextPromptResults.push('windows-error:0x80090029', 'user-canceled');
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CANCELLED',
    });
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });

    await log.flush();
    const logText = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8');
    expect(logText).toContain('attestation:temporary-failure');
    expect(logText).toContain('sign:windows-error:0x80090029');
    const audit = JSON.stringify(await harness.controller.listAudit({ limit: 100 }));
    const secrets = [
      harness.profileId,
      harness.deviceDir,
      harness.base,
      device.challenge,
      challenge.toString('hex'),
      signature.toString('base64'),
      signature.toString('hex'),
      device.wrapped.ciphertext,
      MASTER_PASSWORD,
    ];
    for (const secret of secrets) {
      expect(logText).not.toContain(secret);
      expect(audit).not.toContain(secret);
    }
  });
});

describe('Windows Hello: wann die Einrichtung entfällt', () => {
  it('entfällt beim Ausschalten ohne Master-Passwort', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.disableWindowsHello();

    await expectNothingEnrolled(harness);
    expect((await auditTypes(harness))[0]).toBe('windows-hello-disabled');
    await expect(harness.controller.disableWindowsHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('entfällt beim Wechsel des Master-Passworts', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: NEW_MASTER_PASSWORD,
    });
    await expectNothingEnrolled(harness);
    expectPushedNotEnrolled(harness);
    expect((await auditTypes(harness))[0]).toBe('windows-hello-disabled');
  });

  it('entfällt bei der Wiederherstellung mit dem Wiederherstellungsschlüssel', async () => {
    const harness = await createProfile({ recovery: true });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    await harness.controller.recover({
      recoveryKey: harness.recoveryKey,
      newMasterPassword: NEW_MASTER_PASSWORD,
    });
    await expectNothingEnrolled(harness);
  });

  it('entfällt bei der Backup-Wiederherstellung mit Master-Passwort', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const backup = await rawBackup(harness);
    await harness.controller.lock();

    await expect(
      restoreFrom(harness.controller, backup, {
        credential: { type: 'master', value: MASTER_PASSWORD },
      }),
    ).resolves.toMatchObject({ locked: true });
    expect(await storedFactorVersion(harness.root)).toBe(1);
    expect(await readDevice(harness)).toBeNull();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(false);
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('entfällt bei der Backup-Wiederherstellung mit dem Wiederherstellungsschlüssel', async () => {
    const harness = await createProfile({ recovery: true });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    const backup = await rawBackup(harness);
    await harness.controller.lock();
    await restoreFrom(harness.controller, backup, {
      credential: { type: 'recovery', value: harness.recoveryKey },
      newMasterPassword: NEW_MASTER_PASSWORD,
    });
    await expectNothingEnrolled(harness);
  });

  it('entfällt beim Import eines Tresor-Pakets', async () => {
    const harness = await createProfile();
    const vaultId = (await harness.controller.listVaults())[0]?.id ?? '';
    const file = path.join(harness.base, 'paket.kryptris-vault');
    dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: file });
    await harness.controller.exportVaultPackage({
      vaultId,
      exportPassword: PACKAGE_PASSWORD,
      includeAttachments: false,
    });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
    const preview = await harness.controller.previewVaultPackage({
      exportPassword: PACKAGE_PASSWORD,
    });
    if (preview === null) throw new Error('Die Paketvorschau fehlt.');
    await harness.controller.importVaultPackage({
      token: preview.token,
      exportPassword: PACKAGE_PASSWORD,
      targetVaultName: 'Importiert',
      allowNameConflict: false,
    });
    await expectNothingEnrolled(harness);
    expectPushedNotEnrolled(harness);
  });

  it.each([
    ['dem Einrichten von TOTP', 'totp-add'],
    ['dem Entfernen von TOTP', 'totp-remove'],
    ['dem Registrieren eines Sicherheitsschlüssels', 'key-add'],
    ['dem Entfernen eines Sicherheitsschlüssels', 'key-remove'],
  ] as const)('entfällt mit %s', async (_name, change) => {
    const harness = await createProfile({
      totp: change === 'totp-remove',
      securityKey: change === 'key-remove',
    });
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    if (change === 'totp-add') await enableTotp(harness.controller);
    if (change === 'totp-remove')
      await harness.controller.removeTotp({ masterPassword: MASTER_PASSWORD });
    if (change === 'key-add') await registerKey(harness.controller, harness.key);
    if (change === 'key-remove') {
      const id = (await harness.controller.getFactorStatus()).securityKeys[0]?.id ?? '';
      await harness.controller.removeSecurityKey({ id, masterPassword: MASTER_PASSWORD });
    }
    expect((await storedFactorData(harness.root))?.quickUnlock?.windowsHello).toBeUndefined();
    expect(await readDevice(harness)).toBeNull();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(false);
    expectPushedNotEnrolled(harness);
    expect(await auditTypes(harness)).toContain('windows-hello-disabled');
  });

  it('entfällt, wenn der Wrap der Gerätedatei nicht aufgeht', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    const device = await readDevice(harness);
    if (device === null) throw new Error('Die Gerätedatei fehlt.');
    const ciphertext = Buffer.from(device.wrapped.ciphertext, 'base64');
    ciphertext[0] = (ciphertext[0] ?? 0) ^ 0x01;
    await writeFile(
      harness.devicePath,
      JSON.stringify({
        ...device,
        wrapped: { ...device.wrapped, ciphertext: ciphertext.toString('base64') },
      }),
    );

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: REMOVED,
    });
    expect(await readDevice(harness)).toBeNull();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(false);
    // The pointer leaves the header at the next unlock with the master password.
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect(await storedFactorVersion(harness.root)).toBe(1);
    expect((await auditTypes(harness))[0]).toBe('windows-hello-disabled');
  });

  it('entfällt, wenn der Schlüssel in Windows fehlt, ohne einen Fehlversuch zu zählen', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.removeKey(harness.credentialName);

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: REMOVED,
    });
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);
    expect(await readDevice(harness)).toBeNull();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect(await storedFactorVersion(harness.root)).toBe(1);
  });

  it('entfällt, wenn unter dem Namen ein anderer Schlüssel liegt', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.replaceKey(harness.credentialName);

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: REMOVED,
    });
    // Refused before any prompt.
    expect(harness.hello.calls.filter((call) => call.startsWith('sign:'))).toHaveLength(1);
    expect(await readDevice(harness)).toBeNull();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(false);
  });

  it.each([
    ['kdf', 'salt'],
    ['passwordVerifier', 'ciphertext'],
    ['wrappedMasterGateKey', 'tag'],
  ] as const)(
    'bleibt, wenn %s.%s in profile.json verändert wird: Ablehnung am Gate, nichts gelöscht',
    async (field, key) => {
      const harness = await createProfile();
      await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
      await harness.controller.lock();
      const profileFile = path.join(harness.root, 'profile.json');
      const original = await readFile(profileFile, 'utf8');
      const header = JSON.parse(original) as {
        access: Record<string, Record<string, string>>;
      };
      const value = header.access[field]?.[key] ?? '';
      expect(value).not.toBe('');
      (header.access[field] as Record<string, string>)[key] =
        `${value.startsWith('A') ? 'B' : 'A'}${value.slice(1)}`;
      await writeFile(profileFile, `${JSON.stringify(header, null, 2)}\n`);

      await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message:
          'Windows Hello passt nicht zu diesem Profil. Entsperre Kryptris mit dem Master-Passwort.',
      });
      expect(await harness.controller.getState()).toMatchObject({ locked: true });
      expect((await readDevice(harness))?.attempts).toBe(1);
      expect(harness.hello.hasKey(harness.credentialName)).toBe(true);

      // The original header back: Windows Hello works again.
      await writeFile(profileFile, original);
      await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
    },
  );

  it('bleibt, wenn eine Signatur beim Entsperren nicht zum Schlüssel passt', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    harness.hello.scheme = 'pss';

    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Diese Windows-Version wird für Windows Hello nicht unterstützt.',
    });
    expect((await readDevice(harness))?.attempts).toBe(1);
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);
    harness.hello.scheme = 'pkcs1';
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it('entfällt beim Master-Passwort, wenn die Gerätedatei für andere Passwortfelder gilt', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    const device = await readDevice(harness);
    if (device === null) throw new Error('Die Gerätedatei fehlt.');
    // As after a password change in another copy of the profile.
    await writeFile(
      harness.devicePath,
      JSON.stringify({ ...device, passwordAccessDigest: 'a'.repeat(64) }),
    );

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await expectNothingEnrolled(harness);
    expect((await auditTypes(harness))[0]).toBe('windows-hello-disabled');
  });

  it('nimmt nach einem unterbrochenen Schreiben die vorige Gerätedatei zurück', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    await harness.controller.lock();
    // The state between the writer's two renames: only the previous generation is left.
    await rename(harness.devicePath, `${harness.devicePath}.previous`);

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect((await storedFactorData(harness.root))?.quickUnlock?.windowsHello).toBeTruthy();
    expect(harness.hello.hasKey(harness.credentialName)).toBe(true);
    expect(await readDevice(harness)).not.toBeNull();
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).resolves.toEqual({ status: 'unlocked' });
  });

  it.each([
    ['gesperrt', (file: string) => rm(file).then(() => mkdir(file))],
    ['beschädigt', (file: string) => writeFile(file, '{')],
  ] as const)(
    'bleibt, solange die Gerätedatei nur nicht lesbar ist (%s), bis zum Ausschalten',
    async (_state, damage) => {
      const harness = await createProfile();
      await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
      await harness.controller.lock();
      await damage(harness.devicePath);

      await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
        code: 'INTERNAL',
        message: expect.stringContaining('nicht lesen') as unknown,
      });
      await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
      expect((await storedFactorData(harness.root))?.quickUnlock?.windowsHello).toBeTruthy();
      expect(harness.hello.hasKey(harness.credentialName)).toBe(true);
      expect(await auditTypes(harness)).not.toContain('windows-hello-disabled');

      await rm(harness.devicePath, { recursive: true, force: true });
      await writeFile(harness.devicePath, '{');
      await harness.controller.disableWindowsHello();
      await expectNothingEnrolled(harness);
    },
  );

  it('entfernt beim Einrichten eines neuen Profils jede Gerätedatei dieses Builds', async () => {
    const hello = new FakeWindowsHello();
    const harness = await createProfile({
      hello,
      beforeSetup: async (deviceDir) => {
        await mkdir(deviceDir, { recursive: true });
        await writeFile(path.join(deviceDir, 'windows-hello-altes-profil.json'), '{}');
        await writeFile(path.join(deviceDir, 'andere-datei.json'), '{}');
        await hello.create(`${HELLO_CREDENTIAL_PREFIX}altes-profil`, null);
      },
    });
    expect(await readdir(harness.deviceDir)).toEqual(['andere-datei.json']);
    expect(hello.hasKey(`${HELLO_CREDENTIAL_PREFIX}altes-profil`)).toBe(false);
  });
});

describe('Windows Hello bei ausgeschaltetem Schalter', () => {
  it('lädt das Modul nie, auch nicht beim Entsperren und bei Faktoränderungen', async () => {
    features.windowsHello = false;
    const harness = await createProfile({ recovery: true });
    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await enableTotp(harness.controller);
    await registerKey(harness.controller, harness.key);
    await harness.controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: NEW_MASTER_PASSWORD,
    });
    const backup = await rawBackup(harness);
    await harness.controller.lock();
    await restoreFrom(harness.controller, backup, {
      credential: { type: 'recovery', value: harness.recoveryKey },
      newMasterPassword: MASTER_PASSWORD,
    });
    expect((await harness.controller.getState()).factorStatus).not.toHaveProperty('windowsHello');
    expect(harness.loadAdapter).not.toHaveBeenCalled();
    expect(harness.hello.calls).toEqual([]);
  });

  it('lehnt jeden Einstieg mit FEATURE_DISABLED ab und ändert nichts', async () => {
    const harness = await createProfile();
    await harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD });
    features.windowsHello = false;
    harness.loadAdapter.mockClear();
    const profileBefore = await readFile(path.join(harness.root, 'profile.json'), 'utf8');
    const deviceBefore = await readFile(harness.devicePath, 'utf8');

    const calls: Array<() => Promise<unknown>> = [
      () => harness.controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
      () => harness.controller.disableWindowsHello(),
      () => harness.controller.quickUnlockHello(),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    }
    await harness.controller.lock();
    await expect(harness.controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);
    expect(harness.loadAdapter).not.toHaveBeenCalled();
    expect(await readFile(harness.devicePath, 'utf8')).toBe(deviceBefore);
    expect(await readFile(path.join(harness.root, 'profile.json'), 'utf8')).toBe(profileBefore);
  });
});

const WINDOW_HANDLE = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);

type Harness = Awaited<ReturnType<typeof createProfile>>;

/** A profile with Windows Hello in software, left unlocked. */
async function createProfile(
  options: {
    totp?: boolean;
    recovery?: boolean;
    securityKey?: boolean;
    hello?: FakeWindowsHello;
    beforeSetup?: (deviceDir: string) => Promise<void>;
  } = {},
) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-hello-'));
  roots.push(base);
  const root = path.join(base, 'profil');
  const deviceDir = path.join(base, 'device');
  const hello = options.hello ?? new FakeWindowsHello();
  const loadAdapter = vi.fn<() => WindowsHelloAdapter | null>(() => hello);
  const window = {
    isDestroyed: () => false,
    setContentProtection: vi.fn(),
    webContents: { send: vi.fn() },
    isMinimized: vi.fn(() => true),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    getNativeWindowHandle: vi.fn(() => WINDOW_HANDLE),
  };
  const onStateChanged = vi.fn<(state: AppState) => void>();
  const controller = new VaultaController({
    rootDir: root,
    version: 'test',
    getWindow: () => window as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged,
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
    windowsHello: { deviceDir, loadAdapter },
  });
  controllers.push(controller);
  await options.beforeSetup?.(deviceDir);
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
  const totpCode = options.totp === true ? await enableTotp(controller) : () => '';
  const key = new FakeSecurityKey();
  if (options.securityKey === true) await registerKey(controller, key);
  const profileId = (
    JSON.parse(await readFile(path.join(root, 'profile.json'), 'utf8')) as { profileId: string }
  ).profileId;
  return {
    base,
    root,
    deviceDir,
    devicePath: path.join(deviceDir, `windows-hello-${profileId}.json`),
    controller,
    onStateChanged,
    hello,
    loadAdapter,
    window,
    key,
    totpCode,
    profileId,
    credentialName: `${HELLO_CREDENTIAL_PREFIX}${profileId}`,
    recoveryKey: recovery?.displayKey ?? '',
  };
}

/** Turns TOTP on; returns a function for the current code. */
async function enableTotp(controller: VaultaController): Promise<() => string> {
  const setup = await controller.beginTotp({ masterPassword: MASTER_PASSWORD });
  const totp = new TotpService();
  const configuration = totp.parseOtpAuthUri(setup.uri);
  await controller.completeTotp({
    setupId: setup.setupId,
    code: totp.getCode(configuration).code,
  });
  return () => totp.getCode(configuration).code;
}

async function registerKey(controller: VaultaController, key: FakeSecurityKey): Promise<void> {
  const registration = await controller.beginSecurityKey({
    name: 'Testschlüssel',
    masterPassword: MASTER_PASSWORD,
  });
  await controller.completeSecurityKeyRegistration({
    challengeId: registration.challengeId,
    response: {},
    prfResult: key.prf(registration.prfSalt, true),
  });
}

async function auditTypes(harness: Harness): Promise<AuditEventType[]> {
  return (await harness.controller.listAudit({ limit: 100 })).map((event) => event.type);
}

interface DeviceFile {
  version: number;
  profileId: string;
  slotId: string;
  epoch: number;
  credentialName: string;
  challenge: string;
  passwordAccessDigest: string;
  attempts: number;
  wrapped: { algorithm: string; nonce: string; ciphertext: string; tag: string };
}

async function readDevice(harness: Harness): Promise<DeviceFile | null> {
  try {
    return JSON.parse(await readFile(harness.devicePath, 'utf8')) as DeviceFile;
  } catch {
    return null;
  }
}

/** Neither a device file, nor a Hello key, nor a pointer in the header. */
async function expectNothingEnrolled(harness: Harness): Promise<void> {
  expect(await readDevice(harness)).toBeNull();
  expect(harness.hello.hasKey(harness.credentialName)).toBe(false);
  expect((await storedFactorData(harness.root))?.quickUnlock?.windowsHello).toBeUndefined();
  expect(await storedFactorVersion(harness.root)).toBe(1);
}

/** The renderer learns of the ended enrolment from main's last push, not only on request. */
function expectPushedNotEnrolled(harness: Harness): void {
  const pushed = harness.onStateChanged.mock.lastCall?.[0];
  expect(pushed?.locked).toBe(false);
  expect(pushed?.factorStatus.windowsHello).toMatchObject({ enrolled: false });
}

async function waitForLocked(harness: Harness): Promise<void> {
  await vi.waitFor(async () => {
    expect(await harness.controller.getState()).toMatchObject({ locked: true });
  });
}

function controllerProfile(controller: VaultaController): ProfileServiceModule.ProfileService {
  return Reflect.get(controller, 'profile') as ProfileServiceModule.ProfileService;
}

/** The public factor data as stored in profile.json. */
async function storedFactorData(root: string) {
  const header = JSON.parse(await readFile(path.join(root, 'profile.json'), 'utf8')) as {
    publicFactorData: { payload: string };
  };
  return JSON.parse(Buffer.from(header.publicFactorData.payload, 'base64').toString('utf8')) as {
    version: number;
    quickUnlock?: {
      keySlots: unknown[];
      windowsHello?: { slotId: string; epoch: number; validUntil: string } | null;
    };
  } | null;
}

async function storedFactorVersion(root: string): Promise<number | null> {
  return (await storedFactorData(root))?.version ?? null;
}

async function rawBackup(harness: Harness): Promise<string> {
  const destination = path.join(harness.base, 'roh.vaulta-backup');
  const backups = (
    harness.controller as unknown as {
      backups: { createBackup: (input: object) => Promise<unknown> };
    }
  ).backups;
  await backups.createBackup({ destination, replaceExisting: true });
  return destination;
}

async function restoreFrom(
  controller: VaultaController,
  backup: string,
  input: Parameters<VaultaController['restoreBackup']>[0],
): Promise<AppState | null> {
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backup] });
  dialogMock.showMessageBox.mockResolvedValueOnce({ response: 1 });
  return controller.restoreBackup(input);
}
