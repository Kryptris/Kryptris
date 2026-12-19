import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type * as WorkerThreads from 'node:worker_threads';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import type { BackgroundWarningEvent } from '../../src/shared/models';

const electronMocks = vi.hoisted(() => ({
  clipboard: {
    writeText: vi.fn(),
    readText: vi.fn(() => ''),
    clear: vi.fn(),
  },
}));

const webauthn = vi.hoisted(() => ({
  generateAuthenticationOptions: vi.fn(),
  generateRegistrationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
}));

vi.mock('electron', () => ({
  clipboard: electronMocks.clipboard,
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

/** Set by `holdNextDerivation`: the next Argon2id derivation waits for `released`. */
const derivationHold = vi.hoisted(() => ({
  next: null as { markStarted: () => void; released: Promise<void> } | null,
}));

const derivationWorker = vi.hoisted(() => ({
  /** While set, every Argon2id worker runs this script instead of the real one. */
  script: null as string | null,
  /** While set, no worker thread starts: the constructor fails as it does at the thread limit. */
  refuseThread: false,
  alive: 0,
  onSpawn: null as ((worker: WorkerThreads.Worker) => void) | null,
}));

vi.mock('@simplewebauthn/server', () => webauthn);

vi.mock('node:worker_threads', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerThreads>();
  class ReplaceableWorker extends original.Worker {
    public constructor(file: string | URL, options: WorkerThreads.WorkerOptions = {}) {
      if (derivationWorker.refuseThread) {
        // Node has moved the transfer list into the worker's port by the time the start fails.
        for (const buffer of options.transferList ?? []) {
          structuredClone(buffer, { transfer: [buffer as ArrayBuffer] });
        }
        throw Object.assign(new Error('EAGAIN'), { code: 'ERR_WORKER_INIT_FAILED' });
      }
      if (derivationWorker.script === null) super(file, options);
      else super(derivationWorker.script, { ...options, eval: true });
      derivationWorker.alive += 1;
      this.once('exit', () => {
        derivationWorker.alive -= 1;
      });
      derivationWorker.onSpawn?.(this);
    }
  }
  return {
    ...original,
    default: { ...original, Worker: ReplaceableWorker },
    Worker: ReplaceableWorker,
  };
});

/**
 * The controller creates its ProfileService itself; only the Argon2id cost is reduced here, and a
 * test can hold one derivation open to let a lock land while it is pending.
 */
vi.mock('../../src/main/services/profile-service', async (importOriginal) => {
  const original = await importOriginal<typeof ProfileServiceModule>();
  const { KeyDerivationService } = await import('../../src/main/security/key-derivation');

  class HoldableKeyDerivation extends KeyDerivationService {
    public override async derive(
      ...input: Parameters<InstanceType<typeof KeyDerivationService>['derive']>
    ): Promise<Buffer> {
      const hold = derivationHold.next;
      derivationHold.next = null;
      if (hold !== null) {
        hold.markStarted();
        await hold.released;
      }
      return super.derive(...input);
    }
  }

  class TestProfileService extends original.ProfileService {
    public constructor(options: ConstructorParameters<typeof original.ProfileService>[0]) {
      super({
        ...options,
        keyDerivation: new HoldableKeyDerivation({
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

import { CryptoService } from '../../src/main/security/crypto-service';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { TotpService } from '../../src/main/services/totp-service';
import { VaultaController } from '../../src/main/vaulta-controller';
import { setLanguage } from '../../src/shared/i18n';
import { holdsSecret } from '../unit/reachable-secret';

const MASTER_PASSWORD = 'Synthetisches-Entsperr-Masterpasswort!123';
const WRONG_PASSWORD = 'Synthetisches-Entsperr-Masterpasswort!124';
const CREDENTIAL_ID = 'credential-identifier-1234';
const PRF_RESULT = Buffer.alloc(32, 7).toString('base64url');
const ARGON2_WORKER_FILE = fileURLToPath(
  new URL('../../src/main/security/argon2-worker.cjs', import.meta.url),
);
const roots: string[] = [];

let derive: MockInstance<KeyDerivationService['derive']>;

beforeEach(() => {
  vi.clearAllMocks();
  derivationHold.next = null;
  derivationWorker.script = null;
  derivationWorker.refuseThread = false;
  derivationWorker.onSpawn = null;
  webauthn.generateRegistrationOptions.mockResolvedValue({ challenge: 'registration-challenge' });
  webauthn.generateAuthenticationOptions.mockResolvedValue({
    challenge: 'authentication-challenge',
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
  webauthn.verifyAuthenticationResponse.mockResolvedValue({
    verified: true,
    authenticationInfo: { newCounter: 1 },
  });
  derive = vi.spyOn(KeyDerivationService.prototype, 'derive');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('Entsperren: Anzahl der Argon2id-Ableitungen', () => {
  it('leitet bei reinem Master-Passwort genau einmal ab', async () => {
    const { controller } = await createLockedProfile();
    const derivations = await countDerivations(() =>
      expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
        status: 'unlocked',
      }),
    );
    expect(derivations).toBe(1);
    expect(await controller.getState()).toMatchObject({ locked: false });
    expect((await controller.listAudit()).map((event) => event.type)).toContain('unlocked');
    controller.dispose();
  });

  it('leitet auch beim zweiten Entsperren desselben Prozesses genau einmal ab', async () => {
    const { controller } = await createLockedProfile();
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    await controller.lock();
    const derivations = await countDerivations(() =>
      controller.unlock({ masterPassword: MASTER_PASSWORD }),
    );
    expect(derivations).toBe(1);
    controller.dispose();
  });

  it('leitet mit TOTP je Abgabe einmal ab und prüft den Code erst nach dem Passwort', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });

    const first = await countDerivations(() =>
      expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
        status: 'totp-required',
        pendingId: expect.any(String) as unknown,
      }),
    );
    expect(first).toBe(1);
    expect(await controller.getState()).toMatchObject({ locked: true });

    const wrongCode = await countDerivations(() =>
      expect(
        controller.unlock({ masterPassword: MASTER_PASSWORD, totpCode: wrongTotpCode(totpSecret) }),
      ).rejects.toMatchObject({
        code: 'AUTH_FACTOR_REQUIRED',
        message: 'Ein gültiger TOTP-Code ist erforderlich.',
      }),
    );
    expect(wrongCode).toBe(1);
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });

    const second = await countDerivations(() =>
      expect(
        controller.unlock({ masterPassword: MASTER_PASSWORD, totpCode: totpCode(totpSecret) }),
      ).resolves.toEqual({ status: 'unlocked' }),
    );
    expect(second).toBe(1);
    expect(await controller.getState()).toMatchObject({ locked: false });
    controller.dispose();
  });

  it('leitet mit TOTP genau einmal ab, wenn der Code ohne Passwort nachgereicht wird', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    const gateKeys = recordMasterGateKeys();

    let pendingId = '';
    const password = await countDerivations(async () => {
      const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
      expect(result).toEqual({ status: 'totp-required', pendingId: expect.any(String) as unknown });
      pendingId = result.pendingId ?? '';
    });
    expect(password).toBe(1);
    expect(await controller.getState()).toMatchObject({
      locked: true,
      factorStatus: { totpEnabled: false },
    });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(factorServiceHoldsPassword(controller)).toBe(false);

    const wrongCode = await countDerivations(() =>
      expect(
        controller.completeTotpUnlock({ pendingId, totpCode: wrongTotpCode(totpSecret) }),
      ).rejects.toMatchObject({
        code: 'AUTH_FACTOR_REQUIRED',
        message: 'Ein gültiger TOTP-Code ist erforderlich.',
      }),
    );
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });

    const code = await countDerivations(() =>
      expect(
        controller.completeTotpUnlock({ pendingId, totpCode: totpCode(totpSecret) }),
      ).resolves.toEqual({ status: 'unlocked' }),
    );
    expect([password, wrongCode, code]).toEqual([1, 0, 0]);
    expect(await controller.getState()).toMatchObject({
      locked: false,
      factorStatus: { totpEnabled: true },
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    const audit = (await controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(audit.filter((type) => type === 'unlock-failed')).toHaveLength(1);
    expect(audit.filter((type) => type === 'unlocked')).toHaveLength(1);
    expect(gateKeys()).toHaveLength(1);
    expect(gateKeys()[0]?.every((byte) => byte === 0)).toBe(true);
    controller.dispose();
  });

  it('verwirft die Codeabfrage nach fünf falschen Codes und löscht den Schlüssel', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    const gateKeys = recordMasterGateKeys();
    const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(
        controller.completeTotpUnlock({
          pendingId: pendingId ?? '',
          totpCode: wrongTotpCode(totpSecret),
        }),
      ).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
    }
    expect(gateKeys()[0]?.some((byte) => byte !== 0)).toBe(true);
    await expect(
      controller.completeTotpUnlock({
        pendingId: pendingId ?? '',
        totpCode: wrongTotpCode(totpSecret),
      }),
    ).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Zu viele ungültige TOTP-Codes. Gib das Master-Passwort erneut ein.',
    });

    expect(failureCounters(controller)).toEqual({ failedUnlocks: 5, pendingFailedAuditEvents: 5 });
    expect(blockedUntil(controller)).toBeGreaterThan(performance.now());
    expect(pendingTotpUnlock(controller)).toBeNull();
    expect(gateKeys()).toHaveLength(1);
    expect(gateKeys()[0]?.every((byte) => byte === 0)).toBe(true);
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    controller.dispose();
  });

  it('hält die Codeabfrage während der Wartezeit nach Fehlversuchen, ohne abzuleiten', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    Reflect.set(controller, 'blockedUntil', performance.now() + 60_000);

    const blocked = await countDerivations(() =>
      expect(
        controller.completeTotpUnlock({
          pendingId: pendingId ?? '',
          totpCode: totpCode(totpSecret),
        }),
      ).rejects.toMatchObject({ code: 'AUTH_RATE_LIMITED' }),
    );
    expect(blocked).toBe(0);
    expect(pendingTotpUnlock(controller)).not.toBeNull();
    expect(await controller.getState()).toMatchObject({ locked: true });

    Reflect.set(controller, 'blockedUntil', 0);
    await expect(
      controller.completeTotpUnlock({ pendingId: pendingId ?? '', totpCode: totpCode(totpSecret) }),
    ).resolves.toEqual({ status: 'unlocked' });
    controller.dispose();
  });

  it.each<[string, (controller: VaultaController) => Promise<unknown>]>([
    ['Sperre', (controller) => controller.lock()],
    [
      'Zurück',
      (controller) =>
        controller.cancelTotpUnlock({
          pendingId: Reflect.get(pendingTotpUnlock(controller) ?? {}, 'id') as string,
        }),
    ],
    [
      'Bildschirmsperre',
      (controller) => {
        controller.onSystemLock();
        return Promise.resolve();
      },
    ],
    [
      'Standby',
      (controller) => {
        controller.onSystemSuspend();
        return Promise.resolve();
      },
    ],
    ['neuem Entsperren', (controller) => controller.unlock({ masterPassword: MASTER_PASSWORD })],
    [
      'Ablauf',
      (controller) => {
        // As if the two minutes had passed while the timer was held up, e.g. in standby.
        Reflect.set(pendingTotpUnlock(controller) ?? {}, 'expiresAt', Date.now() - 1);
        return Promise.resolve();
      },
    ],
    [
      'Programmende',
      (controller) => {
        controller.dispose();
        return Promise.resolve();
      },
    ],
  ])('verwirft die Codeabfrage bei %s und löscht den Schlüssel', async (_, end) => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    const gateKeys = recordMasterGateKeys();
    const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });

    await end(controller);

    // A code for a discarded step is no failed unlock: nothing was guessed.
    await expect(
      controller.completeTotpUnlock({ pendingId: pendingId ?? '', totpCode: totpCode(totpSecret) }),
    ).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    expect(gateKeys()[0]?.every((byte) => byte === 0)).toBe(true);
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    controller.dispose();
  });

  it('zählt einen Code nach abgelaufener Abfrage nicht für die Wartezeit', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_FAILED',
      });
    }
    const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    Reflect.set(pendingTotpUnlock(controller) ?? {}, 'expiresAt', Date.now() - 1);

    await expect(
      controller.completeTotpUnlock({ pendingId: pendingId ?? '', totpCode: totpCode(totpSecret) }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 4, pendingFailedAuditEvents: 4 });
    expect(blockedUntil(controller)).toBe(0);
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toMatchObject({
      status: 'totp-required',
    });
    controller.dispose();
  });

  it.each<[string, (controller: VaultaController) => void]>([
    ['Bildschirmsperre', (controller) => controller.onSystemLock()],
    ['Standby', (controller) => controller.onSystemSuspend()],
  ])(
    'verwirft die Codeabfrage bei %s während der Ableitung, auch ohne Sperre dabei',
    async (_, systemEvent) => {
      const { controller, totpSecret } = await createLockedProfile({ totp: true });
      Reflect.set(controller, 'settings', {
        ...(Reflect.get(controller, 'settings') as object),
        lockOnSystemLock: false,
        lockOnSuspend: false,
      });
      const gateKeys = recordMasterGateKeys();
      const derivation = holdNextDerivation();

      const unlocking = controller.unlock({ masterPassword: MASTER_PASSWORD });
      const outcome = expect(unlocking).rejects.toMatchObject({
        code: 'LOCKED',
        message:
          'Windows wurde gesperrt oder ging in den Standby. Gib das Master-Passwort erneut ein.',
      });
      await derivation.started;
      systemEvent(controller);
      derivation.release();
      await outcome;

      expect(pendingTotpUnlock(controller)).toBeNull();
      expect(gateKeys()).toHaveLength(1);
      expect(gateKeys()[0]?.every((byte) => byte === 0)).toBe(true);
      expect(failureCounters(controller)).toEqual({
        failedUnlocks: 0,
        pendingFailedAuditEvents: 0,
      });
      expect(await controller.getState()).toMatchObject({ locked: true });

      // The next unlock is not held up and works as usual.
      const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });
      await expect(
        controller.completeTotpUnlock({
          pendingId: pendingId ?? '',
          totpCode: totpCode(totpSecret),
        }),
      ).resolves.toEqual({ status: 'unlocked' });
      controller.dispose();
    },
  );

  it('verwirft die Codeabfrage, wenn Windows sperrt, während ein falscher Code geprüft wird', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    Reflect.set(controller, 'settings', {
      ...(Reflect.get(controller, 'settings') as object),
      lockOnSystemLock: false,
    });
    const gateKeys = recordMasterGateKeys();
    const { pendingId } = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    const totpService = Reflect.get(
      Reflect.get(controller, 'factors') as object,
      'totp',
    ) as TotpService;
    vi.spyOn(totpService, 'verify').mockImplementationOnce(() => {
      controller.onSystemLock();
      return false;
    });

    await expect(
      controller.completeTotpUnlock({
        pendingId: pendingId ?? '',
        totpCode: wrongTotpCode(totpSecret),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });

    expect(pendingTotpUnlock(controller)).toBeNull();
    expect(gateKeys()[0]?.every((byte) => byte === 0)).toBe(true);
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    await expect(
      controller.completeTotpUnlock({ pendingId: pendingId ?? '', totpCode: totpCode(totpSecret) }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    controller.dispose();
  });

  it('lehnt ein falsches Passwort mit TOTP vor jeder Faktorabfrage ab', async () => {
    const { controller, totpSecret } = await createLockedProfile({ totp: true });
    const withoutCode = await countDerivations(() =>
      expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'Das Master-Passwort ist falsch.',
      }),
    );
    const withCode = await countDerivations(() =>
      expect(
        controller.unlock({ masterPassword: WRONG_PASSWORD, totpCode: totpCode(totpSecret) }),
      ).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'Das Master-Passwort ist falsch.',
      }),
    );
    expect([withoutCode, withCode]).toEqual([1, 1]);
    controller.dispose();
  });

  it.each(['prf', 'presence'] as const)(
    'leitet mit Sicherheitsschlüssel (%s) nur beim Passwortschritt ab',
    async (mode) => {
      const { controller } = await createLockedProfile({ securityKey: mode });

      let challengeId = '';
      const begin = await countDerivations(async () => {
        const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
        expect(result.status).toBe('security-key-required');
        challengeId = result.challengeId ?? '';
      });
      expect(begin).toBe(1);
      expect(await controller.getState()).toMatchObject({ locked: true });
      expect(controllerProfile(controller).isUnlocked()).toBe(false);
      // Neither the pending challenge nor the service around it keeps the master password.
      expect(pendingChallengeCount(controller)).toBe(1);
      expect(factorServiceHoldsPassword(controller)).toBe(false);

      const complete = await countDerivations(() =>
        expect(
          controller.completeSecurityKey({
            challengeId,
            response: { id: CREDENTIAL_ID },
            ...(mode === 'prf' ? { prfResult: PRF_RESULT } : {}),
          }),
        ).resolves.toEqual({ verified: true, unlocked: true }),
      );
      expect(complete).toBe(0);
      expect(await controller.getState()).toMatchObject({ locked: false });
      controller.dispose();
    },
  );

  it('leitet mit TOTP und Sicherheitsschlüssel je Passwortabgabe einmal und danach nicht mehr ab', async () => {
    const { controller, totpSecret } = await createLockedProfile({
      totp: true,
      securityKey: 'prf',
    });

    const first = await countDerivations(() =>
      expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
        status: 'totp-required',
        pendingId: expect.any(String) as unknown,
      }),
    );
    let challengeId = '';
    const second = await countDerivations(async () => {
      const result = await controller.unlock({
        masterPassword: MASTER_PASSWORD,
        totpCode: totpCode(totpSecret),
      });
      expect(result.status).toBe('security-key-required');
      challengeId = result.challengeId ?? '';
    });
    const complete = await countDerivations(() =>
      expect(
        controller.completeSecurityKey({
          challengeId,
          response: { id: CREDENTIAL_ID },
          prfResult: PRF_RESULT,
        }),
      ).resolves.toEqual({ verified: true, unlocked: true }),
    );

    expect([first, second, complete]).toEqual([1, 1, 0]);
    expect(await controller.getState()).toMatchObject({ locked: false });
    controller.dispose();
  });

  it('leitet mit TOTP und Sicherheitsschlüssel genau einmal ab, wenn der Code nachgereicht wird', async () => {
    const { controller, totpSecret } = await createLockedProfile({
      totp: true,
      securityKey: 'prf',
    });

    let pendingId = '';
    const password = await countDerivations(async () => {
      const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
      expect(result.status).toBe('totp-required');
      pendingId = result.pendingId ?? '';
    });
    let challengeId = '';
    const code = await countDerivations(async () => {
      const result = await controller.completeTotpUnlock({
        pendingId,
        totpCode: totpCode(totpSecret),
      });
      expect(result.status).toBe('security-key-required');
      challengeId = result.challengeId ?? '';
    });
    expect(pendingTotpUnlock(controller)).toBeNull();
    expect(pendingChallengeCount(controller)).toBe(1);
    expect(await controller.getState()).toMatchObject({ locked: true });
    const key = await countDerivations(() =>
      expect(
        controller.completeSecurityKey({
          challengeId,
          response: { id: CREDENTIAL_ID },
          prfResult: PRF_RESULT,
        }),
      ).resolves.toEqual({ verified: true, unlocked: true }),
    );

    expect([password, code, key]).toEqual([1, 0, 0]);
    expect(await controller.getState()).toMatchObject({ locked: false });
    controller.dispose();
  });

  it('weist ein falsches PRF-Geheimnis ohne weitere Ableitung ab und zählt den Versuch', async () => {
    const { controller } = await createLockedProfile({ securityKey: 'prf' });
    const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    const derivations = await countDerivations(() =>
      expect(
        controller.completeSecurityKey({
          challengeId: result.challengeId ?? '',
          response: { id: CREDENTIAL_ID },
          prfResult: Buffer.alloc(32, 8).toString('base64url'),
        }),
      ).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'Der zusätzliche Entsperrfaktor ist ungültig.',
      }),
    );
    expect(derivations).toBe(0);
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });
    // The challenge is single-use: a second answer is refused before any key work.
    await expect(
      controller.completeSecurityKey({
        challengeId: result.challengeId ?? '',
        response: { id: CREDENTIAL_ID },
        prfResult: PRF_RESULT,
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    controller.dispose();
  });

  it('zählt eine Signatur, die sich nicht prüfen lässt, als Fehlversuch', async () => {
    const { controller } = await createLockedProfile({ securityKey: 'presence' });
    const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    // What the WebAuthn library throws for a signature that is not even well-formed.
    webauthn.verifyAuthenticationResponse.mockRejectedValueOnce(
      new Error('Data does not match to ECDSASigValue ASN1 schema.'),
    );

    await expect(
      controller.completeSecurityKey({
        challengeId: result.challengeId ?? '',
        response: { id: CREDENTIAL_ID },
      }),
    ).rejects.toMatchObject({
      name: 'VaultaError',
      code: 'AUTH_FAILED',
      message: 'Der Sicherheitsschlüssel wurde nicht bestätigt.',
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(pendingChallengeCount(controller)).toBe(0);
    controller.dispose();
  });

  it('gibt den gehaltenen Schlüssel bei Abbruch und Sperre frei', async () => {
    const { controller } = await createLockedProfile({ securityKey: 'presence' });

    const cancelled = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    await controller.cancelSecurityKey({ challengeId: cancelled.challengeId ?? '' });
    expect(pendingChallengeCount(controller)).toBe(0);
    await expect(
      controller.completeSecurityKey({
        challengeId: cancelled.challengeId ?? '',
        response: { id: CREDENTIAL_ID },
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });

    const locked = await controller.unlock({ masterPassword: MASTER_PASSWORD });
    await controller.lock();
    expect(pendingChallengeCount(controller)).toBe(0);
    await expect(
      controller.completeSecurityKey({
        challengeId: locked.challengeId ?? '',
        response: { id: CREDENTIAL_ID },
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(await controller.getState()).toMatchObject({ locked: true });
    controller.dispose();
  });
});

describe('Entsperren mit Sicherheitsschlüssel: Signaturzähler in profile.json', () => {
  it.each(['prf', 'presence'] as const)(
    'schreibt profile.json nicht neu, wenn der Schlüssel (%s) denselben Zählerstand meldet',
    async (mode) => {
      const { controller, root } = await createLockedProfile({ securityKey: mode });
      const profilePath = path.join(root, 'profile.json');
      // Registered with counter 0, and the key reports 0 again, as synced passkeys do.
      webauthn.verifyAuthenticationResponse.mockResolvedValue({
        verified: true,
        authenticationInfo: { newCounter: 0 },
      });
      const before = await readFile(profilePath);
      const identityBefore = await stat(profilePath, { bigint: true });

      await expect(unlockWithSecurityKey(controller, mode)).resolves.toEqual({
        verified: true,
        unlocked: true,
      });

      expect(await readFile(profilePath)).toEqual(before);
      const identity = await stat(profilePath, { bigint: true });
      expect([identity.ino, identity.mtimeNs]).toEqual([
        identityBefore.ino,
        identityBefore.mtimeNs,
      ]);
      const [latest] = await controller.listAudit({ limit: 1 });
      expect(latest?.type).toBe('unlocked');
      controller.dispose();
    },
  );

  it('speichert einen gestiegenen Zählerstand und prüft die nächste Antwort dagegen', async () => {
    const { controller, root } = await createLockedProfile({ securityKey: 'presence' });
    const profilePath = path.join(root, 'profile.json');
    const before = await readFile(profilePath);

    await unlockWithSecurityKey(controller, 'presence');

    expect(await readFile(profilePath)).not.toEqual(before);
    await controller.lock();
    await unlockWithSecurityKey(controller, 'presence');
    const counters = webauthn.verifyAuthenticationResponse.mock.calls.map(
      ([input]) => (input as { credential: { counter: number } }).credential.counter,
    );
    expect(counters).toEqual([0, 1]);
    controller.dispose();
  });
});

describe('Entsperren: falsches Master-Passwort bleibt unverändert', () => {
  it('kostet eine Ableitung, meldet denselben Fehler und schreibt nichts', async () => {
    const { controller, root } = await createLockedProfile();
    const before = await snapshot(root);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const derivations = await countDerivations(() =>
        expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
          name: 'VaultaError',
          code: 'AUTH_FAILED',
          message: 'Das Master-Passwort ist falsch.',
        }),
      );
      expect(derivations).toBe(1);
      expect(failureCounters(controller)).toEqual({
        failedUnlocks: attempt,
        pendingFailedAuditEvents: attempt,
      });
      expect(blockedUntil(controller)).toBe(0);
      expect(await controller.getState()).toMatchObject({ locked: true });
      expect(controllerProfile(controller).isUnlocked()).toBe(false);
    }
    expect(await snapshot(root)).toEqual(before);
    controller.dispose();
  });

  it('sperrt nach dem fünften Fehlversuch und leitet während der Sperre nicht ab', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
      const { controller } = await createLockedProfile();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
          code: 'AUTH_FAILED',
        });
      }
      expect(blockedUntil(controller)).toBe(performance.now() + 1_000);

      const blocked = await countDerivations(() =>
        expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
          code: 'AUTH_RATE_LIMITED',
          message: 'Zu viele fehlgeschlagene Versuche. Warte noch 1 Sekunde.',
        }),
      );
      expect(blocked).toBe(0);
      expect(failureCounters(controller)).toEqual({
        failedUnlocks: 5,
        pendingFailedAuditEvents: 5,
      });
      setLanguage('en');
      await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_RATE_LIMITED',
        message: 'Too many failed attempts. Wait 1 more second.',
      });
      setLanguage('de');

      vi.advanceTimersByTime(1_001);
      await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_FAILED',
      });
      expect(blockedUntil(controller)).toBe(performance.now() + 2_000);
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hält die Sperre auch dann, wenn die Systemuhr vor- oder zurückgestellt wird', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
      const { controller } = await createLockedProfile();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
          code: 'AUTH_FAILED',
        });
      }

      vi.setSystemTime(new Date('2026-03-02T10:00:00.000Z'));
      await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_RATE_LIMITED',
      });
      vi.setSystemTime(new Date('2026-02-01T10:00:00.000Z'));
      await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
        code: 'AUTH_RATE_LIMITED',
        message: 'Zu viele fehlgeschlagene Versuche. Warte noch 1 Sekunde.',
      });

      vi.advanceTimersByTime(1_001);
      await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
        status: 'unlocked',
      });
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('protokolliert Fehlversuche beim nächsten Erfolg und setzt den Zähler zurück', async () => {
    const { controller } = await createLockedProfile();
    const eventsBefore = (await unlockedAuditTypes(controller)).length;
    await controller.lock();

    await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await controller.unlock({ masterPassword: MASTER_PASSWORD });

    const types = (await controller.listAudit({ limit: 100 })).map((event) => event.type);
    const added = types.slice(0, types.length - eventsBefore);
    expect([...added].reverse()).toEqual(['locked', 'unlock-failed', 'unlock-failed', 'unlocked']);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    controller.dispose();
  });
});

describe('Entsperren: technisch gescheiterte Schlüsselableitung', () => {
  it('meldet einen internen Fehler statt eines falschen Passworts, zählt nichts und schreibt nichts', async () => {
    const { controller, root } = await createLockedProfile();
    const before = await snapshot(root);

    derivationWorker.script = "throw new Error('boom');";
    for (const masterPassword of [MASTER_PASSWORD, WRONG_PASSWORD]) {
      const derivations = await countDerivations(() =>
        expect(controller.unlock({ masterPassword })).rejects.toMatchObject({
          name: 'VaultaError',
          code: 'INTERNAL',
          message: 'Die Schlüsselableitung konnte nicht ausgeführt werden.',
        }),
      );
      expect(derivations).toBe(1);
      expect(failureCounters(controller)).toEqual({
        failedUnlocks: 0,
        pendingFailedAuditEvents: 0,
      });
      expect(blockedUntil(controller)).toBe(0);
      expect(await controller.getState()).toMatchObject({ locked: true });
      expect(controllerProfile(controller).isUnlocked()).toBe(false);
    }
    expect(await snapshot(root)).toEqual(before);

    // With a working derivation a wrong password is still a wrong password, and still counted.
    derivationWorker.script = null;
    await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });
    expect(await snapshot(root)).toEqual(before);

    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    const types = (await controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(types.filter((type) => type === 'unlock-failed')).toHaveLength(1);
    controller.dispose();
  });

  it('entsperrt im Hauptprozess, wenn kein Thread gestartet werden kann, und weist einmal je Sitzung darauf hin', async () => {
    const { controller, warnings } = await createLockedProfile();
    const hint = {
      message:
        'Die Schlüsselableitung läuft ausnahmsweise im Hauptprozess. Das Fenster kann kurz nicht reagieren.',
      action: 'Installiere Kryptris neu, falls dieser Hinweis wiederholt erscheint.',
    };
    warnings.mockClear();

    derivationWorker.refuseThread = true;
    // A wrong password is still a wrong password when the derivation runs in this thread.
    await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    expect(derivationWorker.alive).toBe(0);
    // One derivation after another needs the fallback, but the hint is shown once per session.
    await controller.beginTotp({ masterPassword: MASTER_PASSWORD });
    expect(warnings.mock.calls).toEqual([[hint]]);

    await controller.lock();
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    expect(warnings.mock.calls).toEqual([[hint], [hint]]);

    // The next derivation with a working worker does not fall back and shows nothing.
    derivationWorker.refuseThread = false;
    await controller.lock();
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    expect(warnings).toHaveBeenCalledTimes(2);
    const types = (await controller.listAudit({ limit: 100 })).map((event) => event.type);
    expect(types.filter((type) => type === 'unlock-failed')).toHaveLength(1);
    controller.dispose();
  });
});

describe('Entsperren: Sperre während der Schlüsselableitung', () => {
  it.each<[string, { totp?: boolean; securityKey?: 'prf' | 'presence' }]>([
    ['reinem Master-Passwort', {}],
    ['TOTP', { totp: true }],
    ['Sicherheitsschlüssel (prf)', { securityKey: 'prf' }],
    ['Sicherheitsschlüssel (presence)', { securityKey: 'presence' }],
  ])('bricht bei %s ab, zählt keinen Fehlversuch und hält keinen Schlüssel', async (_, options) => {
    const { controller } = await createLockedProfile(options);
    const gateKeys = recordMasterGateKeys();
    const derivation = holdNextDerivation();

    const unlocking = controller.unlock({ masterPassword: MASTER_PASSWORD });
    const outcome = expect(unlocking).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Entsperrung wurde abgebrochen.',
    });
    await derivation.started;
    await controller.lock();
    derivation.release();
    await outcome;

    expect(derive).toHaveBeenCalledTimes(1);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(pendingChallengeCount(controller)).toBe(0);
    expect(gateKeys()).toHaveLength(1);
    expect(gateKeys().every((key) => key.every((byte) => byte === 0))).toBe(true);
    controller.dispose();
  });

  it('liefert keinen Schlüssel, wenn die Sperre eintrifft, während der Worker rechnet', async () => {
    const { controller } = await createLockedProfile();
    const gateKeys = recordMasterGateKeys();
    derive.mockClear();
    // The real worker, but it starts deriving only when the test tells it to.
    derivationWorker.script = `
      require('node:worker_threads').parentPort.once('message', () => {
        require(${JSON.stringify(ARGON2_WORKER_FILE)});
      });
    `;
    const spawned = new Promise<WorkerThreads.Worker>((resolve) => {
      derivationWorker.onSpawn = resolve;
    });

    const unlocking = controller.unlock({ masterPassword: MASTER_PASSWORD });
    const outcome = expect(unlocking).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Entsperrung wurde abgebrochen.',
    });
    const worker = await spawned;
    await controller.lock();
    // The lock did not wait for the derivation: its worker is still alive.
    expect(derivationWorker.alive).toBe(1);
    worker.postMessage('derive');
    await outcome;

    expect(derivationWorker.alive).toBe(0);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 0, pendingFailedAuditEvents: 0 });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(await controller.getState()).toMatchObject({ locked: true });
    // The derivation completed and the gate key was unwrapped, but it was erased, not installed.
    expect(gateKeys()).toHaveLength(1);
    expect(gateKeys().every((key) => key.every((byte) => byte === 0))).toBe(true);
    derivationWorker.script = null;
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    controller.dispose();
  });

  it('zählt ein falsches Passwort auch dann, wenn die Sperre während der Ableitung eintrifft', async () => {
    const { controller } = await createLockedProfile({ securityKey: 'prf' });
    const gateKeys = recordMasterGateKeys();
    const derivation = holdNextDerivation();

    const unlocking = controller.unlock({ masterPassword: WRONG_PASSWORD });
    const outcome = expect(unlocking).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    await derivation.started;
    await controller.lock();
    derivation.release();
    await outcome;

    expect(derive).toHaveBeenCalledTimes(1);
    expect(failureCounters(controller)).toEqual({ failedUnlocks: 1, pendingFailedAuditEvents: 1 });
    expect(controllerProfile(controller).isUnlocked()).toBe(false);
    expect(await controller.getState()).toMatchObject({ locked: true });
    expect(pendingChallengeCount(controller)).toBe(0);
    expect(gateKeys()).toEqual([]);
    controller.dispose();
  });
});

describe('Master-Passwort ändern: Sperre während der Schlüsselableitung', () => {
  it('ändert das Passwort nicht, wenn während der Ableitung gesperrt und neu entsperrt wird', async () => {
    const { controller, root } = await createLockedProfile();
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    const before = await readFile(path.join(root, 'profile.json'));
    const currentPassword = holdNextDerivation();

    const changing = controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: WRONG_PASSWORD,
    });
    const outcome = expect(changing).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Kryptris wurde während des Vorgangs gesperrt.',
    });
    await currentPassword.started;
    const newPassword = holdNextDerivation();
    currentPassword.release();
    await newPassword.started;
    // The session that asked for the change ends; a new one is open when the derivation returns.
    await controller.lock();
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    newPassword.release();
    await outcome;

    expect(await readFile(path.join(root, 'profile.json'))).toEqual(before);
    await controller.lock();
    await expect(controller.unlock({ masterPassword: WRONG_PASSWORD })).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    controller.dispose();
  });
});

async function unlockWithSecurityKey(controller: VaultaController, mode: 'prf' | 'presence') {
  const result = await controller.unlock({ masterPassword: MASTER_PASSWORD });
  return controller.completeSecurityKey({
    challengeId: result.challengeId ?? '',
    response: { id: CREDENTIAL_ID },
    ...(mode === 'prf' ? { prfResult: PRF_RESULT } : {}),
  });
}

async function countDerivations(operation: () => Promise<unknown>): Promise<number> {
  const before = derive.mock.calls.length;
  await operation();
  return derive.mock.calls.length - before;
}

/**
 * Holds the next Argon2id derivation until `release()`, so a lock can land while it is pending.
 * Call it after the profile is set up: it also resets the derivation count.
 */
function holdNextDerivation(): { started: Promise<void>; release: () => void } {
  let markStarted = (): void => undefined;
  let release = (): void => undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  derive.mockClear();
  derivationHold.next = { markStarted, released };
  return { started, release };
}

/** Records every buffer that leaves the master-gate unwrap from now on. */
function recordMasterGateKeys(): () => Buffer[] {
  const unwrapKey = vi.spyOn(CryptoService.prototype, 'unwrapKey');
  return () =>
    unwrapKey.mock.results.flatMap((result, index) =>
      result.type === 'return' && unwrapKey.mock.calls[index]?.[2].endsWith(':master-gate') === true
        ? [result.value]
        : [],
    );
}

async function createLockedProfile(
  options: { totp?: boolean; securityKey?: 'prf' | 'presence' } = {},
): Promise<{
  controller: VaultaController;
  root: string;
  totpSecret: string;
  warnings: MockInstance<(warning: BackgroundWarningEvent) => void>;
}> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-unlock-count-'));
  roots.push(root);
  const warnings = vi.fn<(warning: BackgroundWarningEvent) => void>();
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
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: warnings,
  });
  await controller.initialize();
  const started = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    vaultName: 'Privat',
    enableRecovery: false,
  });
  await controller.completeSetup({ pendingId: started.pendingId, confirmation: {} });

  let totpSecret = '';
  if (options.totp === true) {
    const setup = await controller.beginTotp({ masterPassword: MASTER_PASSWORD });
    totpSecret = setup.secret;
    await controller.completeTotp({ setupId: setup.setupId, code: totpCode(totpSecret) });
  }
  if (options.securityKey !== undefined) {
    const pending = await controller.beginSecurityKey({
      name: 'Testschlüssel',
      masterPassword: MASTER_PASSWORD,
    });
    await controller.completeSecurityKeyRegistration({
      challengeId: pending.challengeId,
      response: {},
      ...(options.securityKey === 'prf' ? { prfResult: PRF_RESULT } : {}),
    });
  }
  await controller.lock();
  return { controller, root, totpSecret, warnings };
}

function totpConfig(secret: string) {
  return {
    secret,
    issuer: 'Vaulta',
    account: 'Lokales Profil',
    algorithm: 'SHA1' as const,
    digits: 6 as const,
    period: 30,
  };
}

function totpCode(secret: string): string {
  return new TotpService().getCode(totpConfig(secret)).code;
}

function wrongTotpCode(secret: string): string {
  const totp = new TotpService();
  const config = totpConfig(secret);
  for (let candidate = 0; candidate < 1_000_000; candidate += 1) {
    const code = String(candidate).padStart(6, '0');
    if (!totp.verify(config, code, { window: 1 })) return code;
  }
  throw new Error('kein ungültiger Code gefunden');
}

function failureCounters(controller: VaultaController) {
  return {
    failedUnlocks: Reflect.get(controller, 'failedUnlocks') as number,
    pendingFailedAuditEvents: Reflect.get(controller, 'pendingFailedAuditEvents') as number,
  };
}

function blockedUntil(controller: VaultaController): number {
  return Reflect.get(controller, 'blockedUntil') as number;
}

function controllerProfile(controller: VaultaController): ProfileServiceModule.ProfileService {
  return Reflect.get(controller, 'profile') as ProfileServiceModule.ProfileService;
}

function pendingChallenges(controller: VaultaController): Map<string, Record<string, unknown>> {
  const factors = Reflect.get(controller, 'factors') as object;
  return Reflect.get(factors, 'authentications') as Map<string, Record<string, unknown>>;
}

function pendingChallengeCount(controller: VaultaController): number {
  return pendingChallenges(controller).size;
}

function pendingTotpUnlock(controller: VaultaController): object | null {
  const factors = Reflect.get(controller, 'factors') as object;
  return Reflect.get(factors, 'pendingTotpUnlock') as object | null;
}

/**
 * True when the master password is reachable from the factor service: in a pending challenge, at
 * any depth, or anywhere else in the service and the profile service behind it.
 */
function factorServiceHoldsPassword(controller: VaultaController): boolean {
  return holdsSecret(Reflect.get(controller, 'factors'), MASTER_PASSWORD);
}

async function unlockedAuditTypes(controller: VaultaController): Promise<string[]> {
  await controller.unlock({ masterPassword: MASTER_PASSWORD });
  return (await controller.listAudit({ limit: 100 })).map((event) => event.type);
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else
        result[path.relative(root, absolute)] = createHash('sha256')
          .update(await readFile(absolute))
          .digest('hex');
    }
  };
  await walk(root);
  return result;
}
