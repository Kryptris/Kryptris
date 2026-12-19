import { createHmac, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type * as KeyUnlockWrapModule from '../../src/main/security/key-unlock-wrap';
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

/** KEY_UNLOCK_AVAILABLE as main sees it; the cases switch it. */
const features = vi.hoisted(() => ({ keyUnlock: true }));

/** Every kek and every released gate key, to check that each one is erased afterwards. */
const wrapOutputs = vi.hoisted(() => ({ buffers: [] as Buffer[] }));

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
    get KEY_UNLOCK_AVAILABLE() {
      return features.keyUnlock;
    },
  };
});

vi.mock('../../src/main/security/key-unlock-wrap', async (importOriginal) => {
  const original = await importOriginal<typeof KeyUnlockWrapModule>();
  return {
    ...original,
    deriveKeyUnlockKek: (...input: Parameters<typeof original.deriveKeyUnlockKek>) => {
      const kek = original.deriveKeyUnlockKek(...input);
      wrapOutputs.buffers.push(kek);
      return kek;
    },
    unwrapForKeyUnlock: (...input: Parameters<typeof original.unwrapForKeyUnlock>) => {
      const released = original.unwrapForKeyUnlock(...input);
      wrapOutputs.buffers.push(released.gateKey);
      if (released.additionalSecret !== null) wrapOutputs.buffers.push(released.additionalSecret);
      return released;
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

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import { ERROR_LOG_FILE, ErrorLog } from '../../src/main/diagnostics/error-log';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { FactorService } from '../../src/main/services/factor-service';
import { TotpService } from '../../src/main/services/totp-service';
import { VaultaController } from '../../src/main/vaulta-controller';
import { setLanguage } from '../../src/shared/i18n';
import type { AppState, BackgroundWarningEvent } from '../../src/shared/models';
import { holdsSecret } from '../unit/reachable-secret';

const MASTER_PASSWORD = 'Synthetisches-Schluessel-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Synthetisches-Masterpasswort!456';
const CREDENTIAL_ID = 'credential-identifier-direkt-1234';
const KEY_WITHOUT_PIN =
  'Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.';
const roots: string[] = [];
const controllers: VaultaController[] = [];
let derive: MockInstance<KeyDerivationService['derive']>;
let challengeCount = 0;

/**
 * A FIDO2 key with hmac-secret as CTAP 2.1 §12.5 describes it: the PRF output comes from
 * CredRandomWithUV when the key verified its PIN and from CredRandomWithoutUV otherwise.
 */
class FakeSecurityKey {
  private readonly withUv = randomBytes(32);
  private readonly withoutUv = randomBytes(32);
  private counter = 0;

  public constructor(public readonly credentialId = CREDENTIAL_ID) {}

  public prf(saltBase64Url: string, userVerified: boolean): string {
    return createHmac('sha256', userVerified ? this.withUv : this.withoutUv)
      .update(Buffer.from(saltBase64Url, 'base64url'))
      .digest('base64url');
  }

  /** `uvFlag` is what the authenticatorData claims; a modified client may set it without a PIN. */
  public assertion(options: unknown, uvFlag: boolean) {
    this.counter += 1;
    const authenticatorData = Buffer.alloc(37);
    authenticatorData[32] = 0x01 | (uvFlag ? 0x04 : 0);
    authenticatorData.writeUInt32BE(this.counter, 33);
    return {
      id: this.credentialId,
      rawId: this.credentialId,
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
  features.keyUnlock = true;
  wrapOutputs.buffers = [];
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
  // Stands in for the signature check: the answer must belong to the challenge and, where
  // required, carry the UV flag.
  webauthn.verifyAuthenticationResponse.mockImplementation(
    (input: {
      response: { id: string; response: { clientDataJSON: string; authenticatorData: string } };
      expectedChallenge: string;
      credential: { id: string; counter: number };
      requireUserVerification: boolean;
    }) => {
      const flags = Buffer.from(input.response.response.authenticatorData, 'base64url')[32] ?? 0;
      const verified =
        input.response.id === input.credential.id &&
        input.response.response.clientDataJSON === input.expectedChallenge &&
        (!input.requireUserVerification || (flags & 0x04) !== 0);
      return Promise.resolve({
        verified,
        authenticationInfo: { newCounter: input.credential.counter + 1 },
      });
    },
  );
  derive = vi.spyOn(KeyDerivationService.prototype, 'derive');
});

afterEach(async () => {
  installDiagnosticSink(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('Direktentsperrung mit Sicherheitsschlüssel (ADR 0011)', () => {
  it('entsperrt mit Schlüssel und PIN ohne Master-Passwort, ohne TOTP und ohne Argon2id', async () => {
    const harness = await createProfile({ totp: true });
    expect(await storedFactorVersion(harness.root)).toBe(1);
    await enrol(harness);
    expect(await storedFactorVersion(harness.root)).toBe(2);
    await harness.controller.lock();

    derive.mockClear();
    await expect(unlockWithKey(harness)).resolves.toEqual({ verified: true, unlocked: true });

    expect(derive).not.toHaveBeenCalled();
    expect(await harness.controller.getState()).toMatchObject({ locked: false });
    const types = (await harness.controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(types).toContain('key-unlock-enabled');
    expect(types[0]).toBe('unlocked-with-key');
    // The slot, the PRF salts and the key counter stay in version 2.
    expect(await storedFactorVersion(harness.root)).toBe(2);

    // The password path still asks for the code.
    await harness.controller.lock();
    await expect(
      harness.controller.unlock({ masterPassword: MASTER_PASSWORD }),
    ).resolves.toMatchObject({ status: 'totp-required' });
  });

  it('erlaubt mehrere Entsperrungen nacheinander und zählt den Signaturzähler weiter', async () => {
    const harness = await createProfile();
    await enrol(harness);
    for (let round = 0; round < 3; round += 1) {
      await harness.controller.lock();
      await expect(unlockWithKey(harness)).resolves.toMatchObject({ unlocked: true });
    }
    // Registration 0, two enrolment assertions, three unlocks.
    expect((await storedFactorData(harness.root))?.securityKeys[0]?.counter).toBe(5);
  });

  it('entsperrt nie mit einem PRF-Ergebnis ohne Benutzerverifikation', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.lock();
    const before = await readFile(path.join(harness.root, 'profile.json'), 'utf8');

    // A modified client claims UV, but the key answered from CredRandomWithoutUV.
    await expect(unlockWithKey(harness, { uvFlag: true, prfWithUv: false })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    // An honest answer without UV is refused before any key material is touched.
    await expect(unlockWithKey(harness, { uvFlag: false, prfWithUv: false })).rejects.toMatchObject(
      { code: 'AUTH_FAILED' },
    );

    expect(await harness.controller.getState()).toMatchObject({ locked: true });
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(2);
    // The slot stays: a wrong key is the usual cause.
    expect(await readFile(path.join(harness.root, 'profile.json'), 'utf8')).toBe(before);
    await expect(unlockWithKey(harness)).resolves.toMatchObject({ unlocked: true });
    const types = (await harness.controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(types.filter((type) => type === 'unlock-failed')).toHaveLength(2);
  });

  it('zählt Fehlversuche wie beim Master-Passwort und sperrt nach fünf', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.lock();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(unlockWithKey(harness, { prfWithUv: false })).rejects.toMatchObject({
        code: 'AUTH_FAILED',
      });
    }
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
    });
  });

  it('verweigert die Einrichtung ohne PIN und lässt Version 1 stehen', async () => {
    const harness = await createProfile();
    const started = await harness.controller.beginKeyUnlockEnrolment({
      keyId: await keyId(harness),
      masterPassword: MASTER_PASSWORD,
    });
    await expect(
      harness.controller.completeKeyUnlockEnrolment({
        enrolmentId: started.enrolmentId,
        first: {
          response: harness.key.assertion(started.first.options, false),
          prfResult: harness.key.prf(started.first.prfSalt, false),
        },
        second: {
          response: harness.key.assertion(started.second.options, false),
          prfResult: harness.key.prf(started.second.prfSalt, false),
        },
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED', message: KEY_WITHOUT_PIN });
    expect(await storedFactorVersion(harness.root)).toBe(1);
  });

  it('meldet die fehlende PIN auf Englisch mit demselben Text wie die Einstellungen', async () => {
    const harness = await createProfile();
    const started = await harness.controller.beginKeyUnlockEnrolment({
      keyId: await keyId(harness),
      masterPassword: MASTER_PASSWORD,
    });
    setLanguage('en');
    try {
      await expect(
        harness.controller.completeKeyUnlockEnrolment({
          enrolmentId: started.enrolmentId,
          first: {
            response: harness.key.assertion(started.first.options, false),
            prfResult: harness.key.prf(started.first.prfSalt, false),
          },
          second: {
            response: harness.key.assertion(started.second.options, false),
            prfResult: harness.key.prf(started.second.prfSalt, false),
          },
        }),
      ).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'The security key has no PIN. Set up a PIN for the key first.',
      });
    } finally {
      setLanguage('de');
    }
    expect(await storedFactorVersion(harness.root)).toBe(1);
  });

  it('verweigert die Einrichtung für einen ohne PIN registrierten Schlüssel', async () => {
    const harness = await createProfile({ registeredWithUv: false });
    await expect(enrol(harness)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: expect.stringContaining('ohne PIN registriert') as unknown,
    });
    expect(await storedFactorVersion(harness.root)).toBe(1);
  });

  it('verlangt für die Einrichtung das Master-Passwort und einen PRF-Schlüssel', async () => {
    const harness = await createProfile();
    await expect(
      harness.controller.beginKeyUnlockEnrolment({
        keyId: await keyId(harness),
        masterPassword: NEW_MASTER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });

    const presence = await createProfile({ securityKey: 'presence' });
    await expect(
      presence.controller.beginKeyUnlockEnrolment({
        keyId: await keyId(presence),
        masterPassword: MASTER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('richtet höchstens 16 Slots ein, bevor ein Schlüssel berührt wird', async () => {
    const harness = await createProfile();
    await enrol(harness);
    for (let index = 2; index <= 16; index += 1) {
      const key = new FakeSecurityKey(
        `credential-identifier-weitere-${String(index).padStart(4, '0')}`,
      );
      await enrol(harness, key, await registerPrfKey(harness, key));
    }
    const seventeenth = await registerPrfKey(
      harness,
      new FakeSecurityKey('credential-identifier-weitere-0017'),
    );
    const challenges = webauthn.generateAuthenticationOptions.mock.calls.length;

    await expect(
      harness.controller.beginKeyUnlockEnrolment({
        keyId: seventeenth,
        masterPassword: MASTER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(webauthn.generateAuthenticationOptions.mock.calls.length).toBe(challenges);
    expect((await storedFactorData(harness.root))?.quickUnlock?.keySlots).toHaveLength(16);
    await harness.controller.lock();
    await expect(unlockWithKey(harness)).resolves.toMatchObject({ unlocked: true });
  });

  it('öffnet den verpflichtenden PRF-Wrap nur mit dem eingebetteten Geheimnis', async () => {
    const harness = await createProfile();
    const profile = controllerProfile(harness.controller);
    const gateKey = await profile.withMasterGateKey((key) => Buffer.from(key));
    await harness.controller.lock();

    const gate = await profile.openMasterGateWithKey(gateKey, () => undefined);
    try {
      await expect(gate.unlock()).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
      await expect(
        // The locked status still lists the IDs of the keys the profile requires.
        gate.unlock({ keyId: await keyId(harness), secret: Buffer.alloc(32, 9) }),
      ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
      expect(profile.isUnlocked()).toBe(false);
    } finally {
      gate.close();
    }
    expect(gateKey.equals(Buffer.alloc(32))).toBe(true);
  });

  it('lehnt einen Gate-Key ab, der die Faktordaten nicht authentifiziert', async () => {
    const harness = await createProfile();
    await harness.controller.lock();
    const wrongKey = Buffer.alloc(32, 5);
    await expect(
      controllerProfile(harness.controller).openMasterGateWithKey(wrongKey, () => undefined),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(wrongKey.equals(Buffer.alloc(32))).toBe(true);
  });

  it('überschreibt kek, Gate-Key und Schlüsselgeheimnis nach Einrichtung und Entsperrung', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.lock();
    await unlockWithKey(harness);
    await harness.controller.lock();
    await expect(unlockWithKey(harness, { prfWithUv: false })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });

    // Enrolment: one kek; first unlock: kek, gate key, secret; second unlock: kek only.
    expect(wrapOutputs.buffers).toHaveLength(5);
    for (const buffer of wrapOutputs.buffers) expect(buffer.equals(Buffer.alloc(32))).toBe(true);
  });

  it('hält nach Einrichtung und Entsperrung kein PRF-Ergebnis und schreibt keines ins Protokoll', async () => {
    const harness = await createProfile();
    const log = new ErrorLog({
      directory: path.join(harness.base, 'logs'),
      appRoot: path.resolve(__dirname, '..', '..'),
      version: '0.9.0',
    });
    installDiagnosticSink(log);
    const outputs = await enrol(harness);
    await harness.controller.lock();
    const challenge = await harness.controller.beginKeyUnlock();
    const directSalt = challenge.prfSalts[CREDENTIAL_ID] ?? '';
    await expect(
      harness.controller.completeKeyUnlock({
        challengeId: challenge.challengeId,
        response: harness.key.assertion(challenge.options, true),
        prfResult: harness.key.prf(directSalt, false),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    await unlockWithKey(harness);

    const secrets = [...outputs, harness.key.prf(directSalt, true), MASTER_PASSWORD];
    for (const secret of secrets) {
      expect(holdsSecret(Reflect.get(harness.controller, 'factors'), secret)).toBe(false);
    }
    await log.flush();
    const logText = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8').catch(
      () => '',
    );
    const audit = JSON.stringify(await harness.controller.listAudit({ limit: 100 }));
    const warnings = JSON.stringify(harness.events.onBackgroundWarning.mock.calls);
    for (const secret of [...secrets, directSalt, CREDENTIAL_ID]) {
      expect(logText).not.toContain(secret);
      expect(audit).not.toContain(secret);
      expect(warnings).not.toContain(secret);
    }
  });

  it('verwirft die offene Schlüsselabfrage beim Sperren', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.lock();
    const challenge = await harness.controller.beginKeyUnlock();
    await harness.controller.lock();
    await expect(
      harness.controller.completeKeyUnlock({
        challengeId: challenge.challengeId,
        response: harness.key.assertion(challenge.options, true),
        prfResult: harness.key.prf(challenge.prfSalts[CREDENTIAL_ID] ?? '', true),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(await harness.controller.getState()).toMatchObject({ locked: true });
  });

  it('meldet ein Profil ohne Slot und nimmt keine Passwort-Abfrage als Schlüsselabfrage an', async () => {
    const harness = await createProfile();
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Dieser Schlüssel ist nicht für die direkte Entsperrung eingerichtet.',
    });

    const password = await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    await expect(
      harness.controller.completeKeyUnlock({
        challengeId: password.challengeId ?? '',
        response: harness.key.assertion({ challenge: 'challenge-x' }, true),
        prfResult: harness.key.prf(Buffer.alloc(32).toString('base64url'), true),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(
      Reflect.get(Reflect.get(harness.controller, 'factors') as object, 'authentications'),
    ).toHaveProperty('size', 0);
  });
});

describe('Direktentsperrung im Faktorstatus', () => {
  it('nennt gesperrt nur, ob ein Schlüssel direkt entsperrt, entsperrt auch welcher', async () => {
    const harness = await createProfile({ totp: true });
    const second = new FakeSecurityKey('credential-identifier-direkt-5678');
    await registerPrfKey(harness, second);
    expect(await harness.controller.getFactorStatus()).not.toHaveProperty('keyUnlock');
    const id = await keyId(harness);
    await enrol(harness);

    const unlocked = await harness.controller.getFactorStatus();
    expect(unlocked.keyUnlock).toBe(true);
    expect(unlocked.securityKeys.map((key) => key.directUnlock)).toEqual([true, undefined]);
    expect(unlocked.securityKeys[0]?.id).toBe(id);

    await harness.controller.lock();
    const locked = (await harness.controller.getState()).factorStatus;
    expect(locked.keyUnlock).toBe(true);
    // Locked, nothing says which key, nor that TOTP is set up.
    expect(locked.totpEnabled).toBe(false);
    expect(locked.securityKeys.every((key) => key.directUnlock === undefined)).toBe(true);
    expect(JSON.stringify(locked)).not.toContain('credential-identifier');

    await unlockWithKey(harness);
    await harness.controller.disableKeyUnlock({ keyId: id });
    expect(await harness.controller.getFactorStatus()).not.toHaveProperty('keyUnlock');
    await harness.controller.lock();
    expect((await harness.controller.getState()).factorStatus).not.toHaveProperty('keyUnlock');
  });
});

describe('Direktentsperrung: wann der Slot entfällt', () => {
  it('entfällt beim Ausschalten ohne Master-Passwort und schreibt wieder Version 1', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.disableKeyUnlock({ keyId: await keyId(harness) });

    expect(await storedFactorVersion(harness.root)).toBe(1);
    const types = (await harness.controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(types[0]).toBe('key-unlock-disabled');
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('entfällt mit dem Schlüssel', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.removeSecurityKey({
      id: await keyId(harness),
      masterPassword: MASTER_PASSWORD,
    });

    expect(await storedFactorVersion(harness.root)).toBe(1);
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('entfällt bei der Wiederherstellung mit dem Wiederherstellungsschlüssel', async () => {
    const harness = await createProfile({ recovery: true });
    await enrol(harness);
    await harness.controller.lock();
    await harness.controller.recover({
      recoveryKey: harness.recoveryKey,
      newMasterPassword: NEW_MASTER_PASSWORD,
    });

    expect(await storedFactorVersion(harness.root)).toBe(1);
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('bleibt in einer älteren Kopie von profile.json bis zur Rotation nutzbar (ADR 0011)', async () => {
    const harness = await createProfile({ recovery: true });
    await enrol(harness);
    const profileFile = path.join(harness.root, 'profile.json');
    const copy = await readFile(profileFile, 'utf8');
    await harness.controller.lock();
    await harness.controller.recover({
      recoveryKey: harness.recoveryKey,
      newMasterPassword: NEW_MASTER_PASSWORD,
    });
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Documented limit, not a goal: the static profile key keeps such a copy usable.
    await writeFile(profileFile, copy);
    await expect(unlockWithKey(harness)).resolves.toMatchObject({ unlocked: true });
  });

  it('entfällt bei der Backup-Wiederherstellung mit Master-Passwort', async () => {
    const harness = await createProfile();
    await enrol(harness);
    const backup = await rawBackup(harness);
    await harness.controller.disableKeyUnlock({ keyId: await keyId(harness) });
    await harness.controller.lock();

    derive.mockClear();
    await expect(
      restoreFrom(harness.controller, backup, {
        credential: { type: 'master', value: MASTER_PASSWORD },
      }),
    ).resolves.toMatchObject({ locked: true });

    // The slot of the backup is gone before the first unlock; that costs one extra derivation.
    expect(await storedFactorVersion(harness.root)).toBe(1);
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      harness.controller.unlock({ masterPassword: MASTER_PASSWORD }),
    ).resolves.toMatchObject({ status: 'security-key-required' });
  });

  it('nimmt die Backup-Wiederherstellung zurück, wenn der Slot nicht entfernt werden kann', async () => {
    const harness = await createProfile();
    await enrol(harness);
    const backup = await rawBackup(harness);
    await harness.controller.disableKeyUnlock({ keyId: await keyId(harness) });
    await harness.controller.lock();
    const before = await readFile(path.join(harness.root, 'profile.json'), 'utf8');
    vi.spyOn(FactorService.prototype, 'removeQuickUnlockAfterRestore').mockRejectedValueOnce(
      new Error('Schreibfehler'),
    );

    await expect(
      restoreFrom(harness.controller, backup, {
        credential: { type: 'master', value: MASTER_PASSWORD },
      }),
    ).rejects.toThrow('Schreibfehler');

    expect(await readFile(path.join(harness.root, 'profile.json'), 'utf8')).toBe(before);
    await expect(
      harness.controller.unlock({ masterPassword: MASTER_PASSWORD }),
    ).resolves.toMatchObject({ status: 'security-key-required' });
  });

  it('kostet bei der Backup-Wiederherstellung ohne Slot keine zusätzliche Ableitung', async () => {
    const harness = await createProfile();
    const backup = await rawBackup(harness);
    await harness.controller.lock();
    const before = derive.mock.calls.length;
    await restoreFrom(harness.controller, backup, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    const withSlotsRemoved = derive.mock.calls.length - before;

    const second = await createProfile();
    await enrol(second);
    const slotBackup = await rawBackup(second);
    await second.controller.lock();
    const slotBefore = derive.mock.calls.length;
    await restoreFrom(second.controller, slotBackup, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    expect(derive.mock.calls.length - slotBefore).toBe(withSlotsRemoved + 1);
  });

  it('entfällt bei der Backup-Wiederherstellung mit dem Wiederherstellungsschlüssel', async () => {
    const harness = await createProfile({ recovery: true });
    await enrol(harness);
    const backup = await rawBackup(harness);
    await harness.controller.lock();

    await restoreFrom(harness.controller, backup, {
      credential: { type: 'recovery', value: harness.recoveryKey },
      newMasterPassword: NEW_MASTER_PASSWORD,
    });

    expect(await storedFactorVersion(harness.root)).toBe(1);
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('bleibt beim Wechsel des Master-Passworts gültig', async () => {
    const harness = await createProfile();
    await enrol(harness);
    await harness.controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: NEW_MASTER_PASSWORD,
    });
    await harness.controller.lock();

    await expect(unlockWithKey(harness)).resolves.toMatchObject({ unlocked: true });
  });

  it('fehlt in einem neu eingerichteten Profil', async () => {
    const harness = await createProfile({ securityKey: 'none' });
    expect(await storedFactorVersion(harness.root)).toBe(1);
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('Direktentsperrung bei ausgeschaltetem Schalter', () => {
  it('lehnt jeden Einstieg mit FEATURE_DISABLED ab und ändert nichts', async () => {
    const harness = await createProfile();
    await enrol(harness);
    features.keyUnlock = false;
    const id = await keyId(harness);
    const before = await readFile(path.join(harness.root, 'profile.json'), 'utf8');

    const calls: Array<() => Promise<unknown>> = [
      () =>
        harness.controller.beginKeyUnlockEnrolment({ keyId: id, masterPassword: MASTER_PASSWORD }),
      () =>
        harness.controller.completeKeyUnlockEnrolment({
          enrolmentId: 'enrolment',
          first: { response: {} },
          second: { response: {} },
        }),
      () => harness.controller.disableKeyUnlock({ keyId: id }),
      () => harness.controller.beginKeyUnlock(),
      () =>
        harness.controller.completeKeyUnlock({
          challengeId: '00000000-0000-4000-8000-000000000000',
          response: {},
        }),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    }
    await harness.controller.lock();
    await expect(harness.controller.beginKeyUnlock()).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);
    expect(await readFile(path.join(harness.root, 'profile.json'), 'utf8')).toBe(before);
    // Nor does the status mention the slot, locked or unlocked.
    expect((await harness.controller.getState()).factorStatus).not.toHaveProperty('keyUnlock');
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const status = await harness.controller.getFactorStatus();
    expect(status).not.toHaveProperty('keyUnlock');
    expect(status.securityKeys[0]).not.toHaveProperty('directUnlock');
  });
});

type Harness = Awaited<ReturnType<typeof createProfile>>;

/** A profile with one registered security key (PRF unless asked otherwise), left unlocked. */
async function createProfile(
  options: {
    totp?: boolean;
    recovery?: boolean;
    securityKey?: 'prf' | 'presence' | 'none';
    registeredWithUv?: boolean;
  } = {},
) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-direkt-'));
  roots.push(base);
  const root = path.join(base, 'profil');
  const events = {
    onStateChanged: vi.fn<(state: AppState) => void>(),
    onBackgroundWarning: vi.fn<(warning: BackgroundWarningEvent) => void>(),
  };
  const controller = new VaultaController({
    rootDir: root,
    version: 'test',
    getWindow: () =>
      ({
        isDestroyed: () => false,
        setContentProtection: vi.fn(),
        webContents: { send: vi.fn() },
      }) as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged: events.onStateChanged,
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: events.onBackgroundWarning,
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
  if (options.totp === true) {
    const setup = await controller.beginTotp({ masterPassword: MASTER_PASSWORD });
    const totp = new TotpService();
    await controller.completeTotp({
      setupId: setup.setupId,
      code: totp.getCode(totp.parseOtpAuthUri(setup.uri)).code,
    });
  }
  const key = new FakeSecurityKey();
  const mode = options.securityKey ?? 'prf';
  if (mode !== 'none') {
    const registration = await controller.beginSecurityKey({
      name: 'Testschlüssel',
      masterPassword: MASTER_PASSWORD,
    });
    await controller.completeSecurityKeyRegistration({
      challengeId: registration.challengeId,
      response: {},
      ...(mode === 'prf'
        ? { prfResult: key.prf(registration.prfSalt, options.registeredWithUv ?? true) }
        : {}),
    });
  }
  return { base, root, controller, events, key, recoveryKey: recovery?.displayKey ?? '' };
}

async function keyId(harness: Harness): Promise<string> {
  const id = (await harness.controller.getFactorStatus()).securityKeys[0]?.id;
  if (id === undefined) throw new Error('Kein Sicherheitsschlüssel registriert.');
  return id;
}

/** Enables direct unlock with two UV assertions; returns the PRF outputs the key gave. */
async function enrol(harness: Harness, key = harness.key, id?: string): Promise<string[]> {
  const started = await harness.controller.beginKeyUnlockEnrolment({
    keyId: id ?? (await keyId(harness)),
    masterPassword: MASTER_PASSWORD,
  });
  const first = key.prf(started.first.prfSalt, true);
  const second = key.prf(started.second.prfSalt, true);
  await harness.controller.completeKeyUnlockEnrolment({
    enrolmentId: started.enrolmentId,
    first: { response: key.assertion(started.first.options, true), prfResult: first },
    second: { response: key.assertion(started.second.options, true), prfResult: second },
  });
  return [first, second];
}

/** Registers one more PRF key with its own credential ID; returns its key ID. */
async function registerPrfKey(harness: Harness, key: FakeSecurityKey): Promise<string> {
  webauthn.verifyRegistrationResponse.mockResolvedValueOnce({
    verified: true,
    registrationInfo: {
      credential: {
        id: key.credentialId,
        publicKey: Uint8Array.from({ length: 32 }, (_, index) => index),
        counter: 0,
        transports: ['usb'],
      },
    },
  });
  const registration = await harness.controller.beginSecurityKey({
    name: 'Weiterer Testschlüssel',
    masterPassword: MASTER_PASSWORD,
  });
  await harness.controller.completeSecurityKeyRegistration({
    challengeId: registration.challengeId,
    response: {},
    prfResult: key.prf(registration.prfSalt, true),
  });
  const id = (await harness.controller.getFactorStatus()).securityKeys.at(-1)?.id;
  if (id === undefined) throw new Error('Der weitere Schlüssel fehlt.');
  return id;
}

async function unlockWithKey(
  harness: Harness,
  options: { uvFlag?: boolean; prfWithUv?: boolean } = {},
) {
  const challenge = await harness.controller.beginKeyUnlock();
  expect(challenge.options).toMatchObject({ userVerification: 'required' });
  const salt = challenge.prfSalts[CREDENTIAL_ID];
  if (salt === undefined) throw new Error('Die Abfrage nennt keinen Salt für den Schlüssel.');
  return harness.controller.completeKeyUnlock({
    challengeId: challenge.challengeId,
    response: harness.key.assertion(challenge.options, options.uvFlag ?? true),
    prfResult: harness.key.prf(salt, options.prfWithUv ?? true),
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
    securityKeys: Array<{ counter: number }>;
    quickUnlock?: { keySlots: unknown[] };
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
