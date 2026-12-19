import { Buffer } from 'node:buffer';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const webauthn = vi.hoisted(() => ({
  generateAuthenticationOptions: vi.fn(),
  generateRegistrationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
}));

vi.mock('@simplewebauthn/server', () => webauthn);

import { FactorService, type FactorProfileAdapter } from '../../src/main/services/factor-service';
import type { MasterGate, ProfileFactorStateUpdate } from '../../src/main/services/profile-service';
import { TotpService } from '../../src/main/services/totp-service';
import { setLanguage } from '../../src/shared/i18n';
import type { TotpConfiguration } from '../../src/shared/models';
import { holdsSecret } from './reachable-secret';

class MemoryFactorProfile implements FactorProfileAdapter {
  public unlocked = true;
  public publicData: unknown = null;
  public protectedData: unknown = null;
  public lockCount = 0;
  public factorCommitCount = 0;
  public readonly addedWraps: Array<{
    keyId: string;
    secret: Buffer;
    requireForUnlock: boolean;
  }> = [];
  public readonly removedWraps: Array<{
    keyId: string;
    restoreMasterOnlyAccess: boolean;
  }> = [];
  public policy = {
    recoveryEnabled: true,
    masterOnlyAccess: true,
    additionalKeyIds: [] as string[],
  };

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public verifyMasterPassword(masterPassword: string): Promise<boolean> {
    return Promise.resolve(masterPassword === 'master-passwort');
  }

  public openCount = 0;
  public readonly gates: Array<{ closed: boolean; unlockCount: number }> = [];

  public openMasterGate(masterPassword: string): Promise<MasterGate> {
    this.openCount += 1;
    if (masterPassword !== 'master-passwort') {
      return Promise.reject(new Error('ungueltiges Passwort'));
    }
    const state = { closed: false, unlockCount: 0 };
    this.gates.push(state);
    return Promise.resolve({
      publicFactorData: structuredClone(this.publicData) as MasterGate['publicFactorData'],
      unlock: (additional) => {
        if (state.closed) return Promise.reject(new Error('Schluessel bereits geloescht'));
        if (additional !== undefined && additional.secret.length !== 32) {
          return Promise.reject(new Error('ungueltiges Zusatzgeheimnis'));
        }
        state.unlockCount += 1;
        this.unlocked = true;
        return Promise.resolve();
      },
      replacePublicFactorData: (value) => {
        if (state.closed) return Promise.reject(new Error('Schluessel bereits geloescht'));
        this.publicData = structuredClone(value);
        return Promise.resolve();
      },
      close: () => {
        state.closed = true;
      },
    });
  }

  // Direct unlock with a security key is covered with the real profile in tests/integration.
  public openMasterGateWithKey(): Promise<MasterGate> {
    return Promise.reject(new Error('nicht nachgebildet'));
  }

  public readUnverifiedPublicFactorData(): Promise<{
    profileId: string;
    publicFactorData: MasterGate['publicFactorData'];
  }> {
    return Promise.resolve({
      profileId: 'profil',
      publicFactorData: structuredClone(this.publicData) as MasterGate['publicFactorData'],
    });
  }

  public withMasterGateKey<T>(): Promise<T> {
    return Promise.reject(new Error('nicht nachgebildet'));
  }

  public verifyAdditionalKeySecret(): Promise<boolean> {
    return Promise.reject(new Error('nicht nachgebildet'));
  }

  public lock(): void {
    this.unlocked = false;
    this.lockCount += 1;
  }

  public getAccessPolicy(): Promise<{
    recoveryEnabled: boolean;
    masterOnlyAccess: boolean;
    additionalKeyIds: string[];
  }> {
    return Promise.resolve(structuredClone(this.policy));
  }

  public getProtectedMetadata<T>(namespace: string): Promise<T | null> {
    void namespace;
    return Promise.resolve(this.protectedData as T | null);
  }

  public setProtectedMetadata(namespace: string, value: unknown): Promise<void> {
    void namespace;
    this.protectedData = structuredClone(value);
    return Promise.resolve();
  }

  public deleteProtectedMetadata(namespace: string): Promise<void> {
    void namespace;
    this.protectedData = null;
    return Promise.resolve();
  }

  public getPublicFactorData<T>(): Promise<T | null> {
    return Promise.resolve(this.publicData as T | null);
  }

  public setPublicFactorData(value: unknown): Promise<void> {
    this.publicData = structuredClone(value);
    return Promise.resolve();
  }

  public addAdditionalKeyWrap(input: {
    keyId: string;
    secret: Buffer;
    requireForUnlock: boolean;
  }): Promise<void> {
    this.addedWraps.push(input);
    return Promise.resolve();
  }

  public removeAdditionalKeyWrap(
    keyId: string,
    options: { restoreMasterOnlyAccess: boolean },
  ): Promise<void> {
    this.removedWraps.push({ keyId, ...options });
    return Promise.resolve();
  }

  public commitFactorState(input: ProfileFactorStateUpdate): Promise<void> {
    if (JSON.stringify(this.publicData) !== JSON.stringify(input.expectedPublicFactorData)) {
      return Promise.reject(new Error('Faktor-Konflikt'));
    }
    this.factorCommitCount += 1;
    if (input.keyMutation?.type === 'add') {
      this.addedWraps.push({
        keyId: input.keyMutation.keyId,
        secret: input.keyMutation.secret,
        requireForUnlock: input.keyMutation.requireForUnlock,
      });
    } else if (input.keyMutation?.type === 'remove') {
      this.removedWraps.push({
        keyId: input.keyMutation.keyId,
        restoreMasterOnlyAccess: input.keyMutation.restoreMasterOnlyAccess,
      });
    }
    this.publicData = structuredClone(input.publicFactorData);
    this.protectedData = structuredClone(input.protectedMetadata);
    return Promise.resolve();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  webauthn.generateRegistrationOptions.mockResolvedValue({ challenge: 'registration-challenge' });
  webauthn.generateAuthenticationOptions.mockResolvedValue({
    challenge: 'authentication-challenge',
  });
  webauthn.verifyRegistrationResponse.mockResolvedValue({
    verified: true,
    registrationInfo: {
      credential: {
        id: 'credential-identifier-1234',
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
});

describe('FactorService ohne reale Hardware', () => {
  it('richtet TOTP lokal ein und erzwingt den Code beim Entsperren', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    const setup = await service.beginTotpSetup('master-passwort');

    expect(setup.secret).toMatch(/^[A-Z2-7]+$/u);
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\//u);
    expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/u);
    expect(setup.explanation).toContain('vollständige Kopie');
    expect(new TotpService().parseOtpAuthUri(setup.uri).account).toBe('Lokales Profil');

    const totp = new TotpService();
    const config = totp.parseOtpAuthUri(setup.uri);
    const code = totp.getCode(config).code;
    await service.completeTotpSetup(setup.setupId, code);
    expect(profile.factorCommitCount).toBe(1);
    expect(profile.publicData).toMatchObject({ totpEnabled: true });
    expect(profile.protectedData).toMatchObject({ totp: { secret: setup.secret } });

    profile.unlocked = false;
    await expect(service.beginUnlock('master-passwort')).resolves.toEqual({
      status: 'totp-required',
      pendingId: expect.stringMatching(UUID) as unknown,
    });
    await expect(service.beginUnlock('master-passwort', '000000')).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
    });
    expect(profile.unlocked).toBe(false);
    await expect(service.beginUnlock('master-passwort', code)).resolves.toEqual({
      status: 'unlocked',
    });
  });

  it('entfernt TOTP-Secret und Public-Flag in einem Faktorcommit', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactors([], true);
    profile.protectedData = protectedFactors();
    const service = createService(profile);

    await service.removeTotp('master-passwort');

    expect(profile.factorCommitCount).toBe(1);
    expect(profile.publicData).toMatchObject({ totpEnabled: false });
    expect(profile.protectedData).toMatchObject({ totp: null });
  });

  it('legt initiale Public-Faktordaten an und gibt gesperrt keine lokalen Namen preis', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.policy.additionalKeyIds = ['11111111-1111-4111-8111-111111111111'];
    const status = await createService(profile).getStatus();

    expect(status).toMatchObject({
      totpEnabled: false,
      recoveryEnabled: true,
      securityKeys: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Kryptografischer Sicherheitsschlüssel 1',
          mode: 'prf',
        },
      ],
    });
    expect(profile.publicData).toBeNull();
  });

  it('gibt waehrend der Faktorauthentifizierung trotz geladenem Profilschluessel keine Namen preis', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = true;
    profile.policy.additionalKeyIds = [prfKey.keyId];
    profile.publicData = publicFactors([prfKey]);
    profile.protectedData = {
      ...protectedFactors(),
      keyNames: { [prfKey.keyId]: 'Geheimer Schluesselname' },
    };

    const status = await createService(profile).getStatus(false);

    expect(status.securityKeys).toEqual([
      expect.objectContaining({
        id: prfKey.keyId,
        name: 'Kryptografischer Sicherheitsschlüssel 1',
      }),
    ]);
    expect(JSON.stringify(status)).not.toContain('Geheimer Schluesselname');
  });

  it('liefert Erklärung, Warnung und Ersatznamen in der aktuellen Sprache', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    setLanguage('en');

    const setup = await service.beginTotpSetup('master-passwort');
    expect(setup.explanation).toBe(
      'TOTP is an additional local access lock. It does not give equivalent protection against a complete copy of the device and tampering with it.',
    );
    // Created data: the authenticator app and the key keep the names of the setup's language.
    expect(new TotpService().parseOtpAuthUri(setup.uri).account).toBe('Local profile');
    const pending = await service.beginSecurityKeyRegistration({
      name: 'Backup-Key',
      masterPassword: 'master-passwort',
    });
    expect(webauthn.generateRegistrationOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ userDisplayName: 'Kryptris – local profile' }),
    );
    await expect(
      service.completeSecurityKeyRegistration({ challengeId: pending.challengeId, response: {} }),
    ).resolves.toEqual({
      verified: true,
      mode: 'presence',
      warning:
        'This key does not support the PRF extension. It serves only as a visible presence check and is cryptographically weaker.',
    });

    profile.policy.additionalKeyIds = [prfKey.keyId];
    profile.publicData = publicFactors([prfKey]);
    profile.protectedData = protectedFactors();
    expect((await service.getStatus()).securityKeys).toEqual([
      expect.objectContaining({ id: prfKey.keyId, name: 'Security key 1' }),
    ]);
    expect((await service.getStatus(false)).securityKeys).toEqual([
      expect.objectContaining({ id: prfKey.keyId, name: 'Cryptographic security key 1' }),
    ]);
    setLanguage('de');
    expect((await service.getStatus()).securityKeys).toEqual([
      expect.objectContaining({ id: prfKey.keyId, name: 'Sicherheitsschlüssel 1' }),
    ]);
  });

  it('verweigert manipulierte Public-Faktordaten', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = {
      version: 1,
      totpEnabled: false,
      prfSalt: 'zu-kurz',
      securityKeys: [],
    };
    await expect(createService(profile).getStatus()).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
    });
  });

  it('validiert das PRF-Ergebnis vor jeder Schluesselmutation', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    const pending = await service.beginSecurityKeyRegistration({
      name: 'YubiKey',
      masterPassword: 'master-passwort',
    });

    await expect(
      service.completeSecurityKeyRegistration({
        challengeId: pending.challengeId,
        response: {},
        prfResult: 'ungueltig',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(profile.addedWraps).toEqual([]);
  });

  it('speichert keine Faktordaten, die es beim naechsten Lesen selbst ablehnen wuerde', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    await service.getStatus();
    const before = JSON.stringify(profile.publicData);
    webauthn.verifyRegistrationResponse.mockResolvedValueOnce({
      verified: true,
      registrationInfo: {
        credential: {
          id: 'kurz',
          publicKey: Uint8Array.from({ length: 32 }, (_, index) => index),
          counter: 0,
          transports: ['usb'],
        },
      },
    });
    const pending = await service.beginSecurityKeyRegistration({
      name: 'YubiKey',
      masterPassword: 'master-passwort',
    });

    await expect(
      service.completeSecurityKeyRegistration({
        challengeId: pending.challengeId,
        response: {},
        prfResult: Buffer.alloc(32, 7).toString('base64url'),
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(profile.factorCommitCount).toBe(0);
    expect(JSON.stringify(profile.publicData)).toBe(before);
    await expect(service.getStatus()).resolves.toBeDefined();
  });

  it('registriert ein gueltiges PRF als kryptografischen Faktor und nullt den Puffer', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    const pending = await service.beginSecurityKeyRegistration({
      name: 'Backup-Key',
      masterPassword: 'master-passwort',
    });
    expect(webauthn.generateRegistrationOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ userDisplayName: 'Kryptris – lokales Profil' }),
    );
    const prfResult = Buffer.alloc(32, 7).toString('base64url');

    await expect(
      service.completeSecurityKeyRegistration({
        challengeId: pending.challengeId,
        response: {},
        prfResult,
      }),
    ).resolves.toEqual({ verified: true, mode: 'prf', warning: null });
    expect(profile.factorCommitCount).toBe(1);
    expect(profile.addedWraps).toHaveLength(1);
    expect(profile.addedWraps[0]).toMatchObject({ requireForUnlock: true });
    expect(profile.addedWraps[0]?.secret.every((byte) => byte === 0)).toBe(true);
    expect(profile.publicData).toMatchObject({
      securityKeys: [{ mode: 'prf', credentialId: 'credential-identifier-1234' }],
    });
  });

  it('entfernt PRF-Wrap und beide Metadatenansichten in einem Faktorcommit', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactors([prfKey]);
    profile.protectedData = {
      ...protectedFactors(),
      keyNames: { [prfKey.keyId]: 'Backup-Key' },
    };
    const service = createService(profile);

    await service.removeSecurityKey(prfKey.keyId, 'master-passwort');

    expect(profile.factorCommitCount).toBe(1);
    expect(profile.removedWraps).toEqual([{ keyId: prfKey.keyId, restoreMasterOnlyAccess: true }]);
    expect(profile.publicData).toMatchObject({ securityKeys: [] });
    expect(profile.protectedData).toMatchObject({ keyNames: {} });
  });

  it('entsperrt bei einem Presence-Schluessel erst nach der WebAuthn-Bestaetigung', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([presenceKey]);
    const service = createService(profile);

    const pending = await service.beginUnlock('master-passwort');

    expect(pending.status).toBe('security-key-required');
    expect(profile.unlocked).toBe(false);
    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(pending),
        response: { id: presenceKey.credentialId },
      }),
    ).resolves.toEqual({ verified: true, unlocked: true });
    expect(profile.unlocked).toBe(true);
  });

  it('bleibt bei einem ungueltigen TOTP ohne Sicherheitsschluessel gesperrt', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([], true);
    profile.protectedData = protectedFactors();
    const service = createService(profile, rejectingTotp());

    await expect(service.beginUnlock('master-passwort', '123456')).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
    });
    expect(profile.unlocked).toBe(false);
  });

  it('sperrt nach einem ungueltigen TOTP auch eine erfolgreiche PRF-Entsperrung wieder', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([prfKey], true);
    profile.protectedData = protectedFactors();
    const service = createService(profile, rejectingTotp());
    const pending = await service.beginUnlock('master-passwort', '123456');

    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(pending),
        response: { id: prfKey.credentialId },
        prfResult: Buffer.alloc(32, 9).toString('base64url'),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
    expect(profile.unlocked).toBe(false);
  });

  it('akzeptiert fuer eine PRF-Challenge keinen Presence-Schluessel', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([prfKey, presenceKey]);
    const service = createService(profile);
    const pending = await service.beginUnlock('master-passwort');

    expect(webauthn.generateAuthenticationOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        allowCredentials: [expect.objectContaining({ id: prfKey.credentialId })],
      }),
    );
    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(pending),
        response: { id: presenceKey.credentialId },
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(profile.unlocked).toBe(false);
  });

  it('verwirft eine offene WebAuthn-Anfrage nach dem echten Timeout', async () => {
    vi.useFakeTimers();
    try {
      const profile = new MemoryFactorProfile();
      profile.unlocked = false;
      profile.publicData = publicFactors([presenceKey]);
      const expired = vi.fn();
      const service = new FactorService({
        profile,
        origin: () => 'http://localhost:4173',
        onAuthenticationExpired: expired,
      });
      const pending = await service.beginUnlock('master-passwort');
      const challengeId = requiredChallengeId(pending);

      await vi.advanceTimersByTimeAsync(2 * 60 * 1_000);

      expect(expired).toHaveBeenCalledWith(challengeId);
      expect(profile.unlocked).toBe(false);
      await expect(
        service.completeUnlock({ challengeId, response: { id: presenceKey.credentialId } }),
      ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('bricht eine offene WebAuthn-Anfrage explizit und idempotent ab', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([presenceKey]);
    const service = createService(profile);
    const pending = await service.beginUnlock('master-passwort');
    const challengeId = requiredChallengeId(pending);

    expect(service.cancelAuthentication(challengeId)).toBe(true);
    expect(service.cancelAuthentication(challengeId)).toBe(false);
    expect(profile.unlocked).toBe(false);
    await expect(
      service.completeUnlock({ challengeId, response: { id: presenceKey.credentialId } }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
  });

  it('oeffnet das Master-Gate pro Entsperrversuch genau einmal und loescht den Schluessel danach', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    const service = createService(profile);

    await expect(service.beginUnlock('master-passwort')).resolves.toEqual({ status: 'unlocked' });

    expect(profile.openCount).toBe(1);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 1 }]);
  });

  it('haelt den Gate-Schluessel fuer den Code und loescht ihn beim naechsten Entsperrversuch', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([], true);
    profile.protectedData = protectedFactors();
    const service = createService(profile, rejectingTotp());

    await expect(service.beginUnlock('master-passwort')).resolves.toEqual({
      status: 'totp-required',
      pendingId: expect.stringMatching(UUID) as unknown,
    });
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
    expect(profile.unlocked).toBe(false);

    await expect(service.beginUnlock('master-passwort', '123456')).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
    });
    expect(profile.openCount).toBe(2);
    expect(profile.gates).toEqual([
      { closed: true, unlockCount: 0 },
      { closed: true, unlockCount: 1 },
    ]);
    expect(profile.unlocked).toBe(false);
  });

  it('haelt fuer die WebAuthn-Abfrage den Gate-Schluessel statt des Master-Passworts', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([prfKey]);
    const service = createService(profile);

    const pending = await service.beginUnlock('master-passwort');

    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
    const stored = [
      ...(Reflect.get(service, 'authentications') as Map<string, Record<string, unknown>>).values(),
    ];
    expect(stored).toHaveLength(1);
    expect(stored[0]).not.toHaveProperty('masterPassword');
    // Not at the top level of the pending entry, not nested in it, not elsewhere in the service.
    expect(holdsSecret(service, 'master-passwort')).toBe(false);
    expect(
      holdsSecret({ nested: [{ bytes: Buffer.from('master-passwort') }] }, 'master-passwort'),
    ).toBe(true);

    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(pending),
        response: { id: prfKey.credentialId },
        prfResult: Buffer.alloc(32, 9).toString('base64url'),
      }),
    ).resolves.toEqual({ verified: true, unlocked: true });
    expect(profile.openCount).toBe(1);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 1 }]);
  });

  it.each<[string, (service: FactorService, challengeId: string) => Promise<void>]>([
    [
      'Abbruch',
      (service, challengeId) => {
        service.cancelAuthentication(challengeId);
        return Promise.resolve();
      },
    ],
    [
      'Abbruch ohne Kennung',
      (service) => {
        service.cancelAuthentication();
        return Promise.resolve();
      },
    ],
    [
      'Sperre',
      (service) => {
        service.clearPending();
        return Promise.resolve();
      },
    ],
    [
      'neuen Entsperrversuch',
      async (service) => {
        await service.beginUnlock('falsches-passwort').catch(() => undefined);
      },
    ],
  ])('loescht den gehaltenen Gate-Schluessel bei: %s', async (_label, release) => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([presenceKey]);
    const service = createService(profile);
    const pending = await service.beginUnlock('master-passwort');
    expect(profile.gates[0]).toEqual({ closed: false, unlockCount: 0 });

    await release(service, requiredChallengeId(pending));

    expect(profile.gates[0]).toEqual({ closed: true, unlockCount: 0 });
    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(pending),
        response: { id: presenceKey.credentialId },
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(profile.unlocked).toBe(false);
  });

  it('loescht den gehaltenen Gate-Schluessel nach Ablauf und nach einer abgelehnten Antwort', async () => {
    vi.useFakeTimers();
    try {
      const profile = new MemoryFactorProfile();
      profile.unlocked = false;
      profile.publicData = publicFactors([presenceKey]);
      const service = createService(profile);
      await service.beginUnlock('master-passwort');
      await vi.advanceTimersByTimeAsync(2 * 60 * 1_000);
      expect(profile.gates[0]).toEqual({ closed: true, unlockCount: 0 });

      webauthn.verifyAuthenticationResponse.mockResolvedValueOnce({ verified: false });
      const pending = await service.beginUnlock('master-passwort');
      await expect(
        service.completeUnlock({
          challengeId: requiredChallengeId(pending),
          response: { id: presenceKey.credentialId },
        }),
      ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
      expect(profile.gates[1]).toEqual({ closed: true, unlockCount: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('loescht den Gate-Schluessel, wenn die Abfrage nicht erzeugt werden kann', async () => {
    const profile = new MemoryFactorProfile();
    profile.unlocked = false;
    profile.publicData = publicFactors([presenceKey]);
    webauthn.generateAuthenticationOptions.mockRejectedValueOnce(new Error('kein WebAuthn'));

    await expect(createService(profile).beginUnlock('master-passwort')).rejects.toThrow(
      'kein WebAuthn',
    );
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 0 }]);
  });
});

describe('FactorService: Code nach dem Master-Passwort', () => {
  it('entsperrt mit Passwort und Code ueber dasselbe Gate', async () => {
    const { profile, service } = totpProfile();
    const pendingId = await requireTotp(service);
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
    expect(webauthn.generateAuthenticationOptions).not.toHaveBeenCalled();

    await expect(service.completeTotpUnlock(pendingId, currentCode())).resolves.toEqual({
      status: 'unlocked',
    });
    expect(profile.openCount).toBe(1);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 1 }]);
    expect(profile.unlocked).toBe(true);
    // The code step is single-use.
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
    });
  });

  it('haelt das Gate nach einem falschen Code fuer den naechsten Versuch', async () => {
    const { profile, service } = totpProfile();
    const pendingId = await requireTotp(service);

    await expect(service.completeTotpUnlock(pendingId, wrongCode())).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
      message: 'Ein gültiger TOTP-Code ist erforderlich.',
    });
    expect(profile.unlocked).toBe(false);
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 1 }]);

    await expect(service.completeTotpUnlock(pendingId, currentCode())).resolves.toEqual({
      status: 'unlocked',
    });
    expect(profile.openCount).toBe(1);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 2 }]);
  });

  it('verwirft das Gate nach fuenf falschen Codes', async () => {
    const { profile, service } = totpProfile();
    const pendingId = await requireTotp(service);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(service.completeTotpUnlock(pendingId, wrongCode())).rejects.toMatchObject({
        code: 'AUTH_FACTOR_REQUIRED',
      });
      expect(profile.gates[0]?.closed).toBe(false);
    }
    await expect(service.completeTotpUnlock(pendingId, wrongCode())).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Zu viele ungültige TOTP-Codes. Gib das Master-Passwort erneut ein.',
    });
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 5 }]);
    expect(profile.unlocked).toBe(false);
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
    });
  });

  it('meldet Codeschritt und Master-Passwort in der Sprache beim Werfen', async () => {
    const { service } = totpProfile();
    const pendingId = await requireTotp(service);
    setLanguage('en');

    await expect(service.completeTotpUnlock(pendingId, wrongCode())).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
      message: 'A valid TOTP code is required.',
    });
    for (let attempt = 2; attempt <= 4; attempt += 1) {
      await service.completeTotpUnlock(pendingId, wrongCode()).catch(() => undefined);
    }
    await expect(service.completeTotpUnlock(pendingId, wrongCode())).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Too many invalid TOTP codes. Enter the master password again.',
    });
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'The code prompt has expired. Enter the master password again.',
    });
    setLanguage('de');
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
    });

    const unlocked = new MemoryFactorProfile();
    const settings = createService(unlocked);
    setLanguage('en');
    await expect(settings.beginTotpSetup('falsch')).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'The master password is incorrect.',
    });
    setLanguage('de');
    await expect(settings.beginTotpSetup('falsch')).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist ungültig.',
    });
  });

  it('verwirft das Gate nach zwei Minuten', async () => {
    vi.useFakeTimers();
    try {
      const { profile, service } = totpProfile();
      const pendingId = await requireTotp(service);

      await vi.advanceTimersByTimeAsync(2 * 60 * 1_000 - 1);
      expect(profile.gates[0]?.closed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(profile.gates).toEqual([{ closed: true, unlockCount: 0 }]);
      await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
        code: 'LOCKED',
      });
      expect(profile.unlocked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['Sperre', (service: FactorService) => service.clearPending()],
    ['Abbruch aller Anfragen', (service: FactorService) => void service.cancelAuthentication()],
    [
      'neues Entsperren',
      (service: FactorService) =>
        void service.beginUnlock('master-passwort').catch(() => undefined),
    ],
  ])('verwirft das Gate bei %s', async (_, cancel) => {
    const { profile, service } = totpProfile();
    const pendingId = await requireTotp(service);

    cancel(service);
    await Promise.resolve();

    expect(profile.gates[0]).toEqual({ closed: true, unlockCount: 0 });
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
    });
    expect(profile.gates[0]?.unlockCount).toBe(0);
  });

  it('verwirft das Gate, wenn der Codeschritt verlassen wird, aber nur fuer seine ID', async () => {
    const { profile, service } = totpProfile();
    const pendingId = await requireTotp(service);

    service.cancelTotpUnlock('33333333-3333-4333-8333-333333333333');
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
    service.cancelTotpUnlock(pendingId);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 0 }]);
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
    });
    expect(profile.unlocked).toBe(false);
  });

  it('weist eine fremde Abfrage-ID ab, ohne das Gate anzufassen', async () => {
    const { profile, service } = totpProfile();
    await requireTotp(service);

    await expect(
      service.completeTotpUnlock('33333333-3333-4333-8333-333333333333', currentCode()),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
  });

  it('meldet TOTP gesperrt auch waehrend der Codeabfrage nicht', async () => {
    const { service } = totpProfile();
    await requireTotp(service);

    await expect(service.getStatus()).resolves.toMatchObject({ totpEnabled: false });
  });

  it('fragt mit Sicherheitsschluessel erst den Code und dann den Schluessel, ohne neues Gate', async () => {
    const { profile, service } = totpProfile([prfKey]);
    const pendingId = await requireTotp(service);
    expect(webauthn.generateAuthenticationOptions).not.toHaveBeenCalled();

    const challenge = await service.completeTotpUnlock(pendingId, currentCode());
    expect(challenge.status).toBe('security-key-required');
    // The challenge took the gate over: it is still open and the session still locked.
    expect(profile.gates).toEqual([{ closed: false, unlockCount: 0 }]);
    expect(profile.unlocked).toBe(false);
    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toMatchObject({
      code: 'LOCKED',
    });

    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(challenge),
        response: { id: prfKey.credentialId },
        prfResult: Buffer.alloc(32, 9).toString('base64url'),
      }),
    ).resolves.toEqual({ verified: true, unlocked: true });
    expect(profile.openCount).toBe(1);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 1 }]);
  });

  it('haelt das Gate mit Sicherheitsschluessel insgesamt hoechstens zwei Minuten', async () => {
    vi.useFakeTimers();
    try {
      const { profile, service } = totpProfile([prfKey]);
      const pendingId = await requireTotp(service);
      await vi.advanceTimersByTimeAsync(119_000);

      const challenge = await service.completeTotpUnlock(pendingId, currentCode());
      expect(challenge.status).toBe('security-key-required');
      // The key prompt gets only the time the code step had left.
      expect(webauthn.generateAuthenticationOptions).toHaveBeenCalledWith(
        expect.objectContaining({ timeout: 1_000 }),
      );
      await vi.advanceTimersByTimeAsync(999);
      expect(profile.gates[0]?.closed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(profile.gates).toEqual([{ closed: true, unlockCount: 0 }]);
      await expect(
        service.completeUnlock({
          challengeId: requiredChallengeId(challenge),
          response: { id: prfKey.credentialId },
          prfResult: Buffer.alloc(32, 9).toString('base64url'),
        }),
      ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
      expect(profile.unlocked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('prueft den Code mit Sicherheitsschluessel nach dem Schluessel und sperrt bei falschem Code', async () => {
    const { profile, service } = totpProfile([prfKey]);
    const pendingId = await requireTotp(service);
    const challenge = await service.completeTotpUnlock(pendingId, wrongCode());

    await expect(
      service.completeUnlock({
        challengeId: requiredChallengeId(challenge),
        response: { id: prfKey.credentialId },
        prfResult: Buffer.alloc(32, 9).toString('base64url'),
      }),
    ).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
    expect(profile.unlocked).toBe(false);
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 1 }]);
  });

  it('loescht das Gate, wenn die Schluesselabfrage nach dem Code nicht erzeugt werden kann', async () => {
    const { profile, service } = totpProfile([presenceKey]);
    const pendingId = await requireTotp(service);
    webauthn.generateAuthenticationOptions.mockRejectedValueOnce(new Error('kein WebAuthn'));

    await expect(service.completeTotpUnlock(pendingId, currentCode())).rejects.toThrow(
      'kein WebAuthn',
    );
    expect(profile.gates).toEqual([{ closed: true, unlockCount: 0 }]);
    expect(profile.unlocked).toBe(false);
  });
});

describe('FactorService: Faktordaten Version 2 mit Schnellentsperr-Slots', () => {
  it('liest Version 2 und behält Slot und Version bei anderen Faktoränderungen', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactorsV2([prfKey, presenceKey], [keySlot()]);
    profile.protectedData = protectedFactors();
    const service = createService(profile);

    await expect(service.getStatus()).resolves.toMatchObject({
      securityKeys: [{ id: prfKey.keyId }, { id: presenceKey.keyId }],
    });
    await service.removeTotp('master-passwort');
    await service.removeSecurityKey(presenceKey.keyId, 'master-passwort');

    expect(profile.publicData).toEqual(publicFactorsV2([prfKey], [keySlot()]));
  });

  it('schreibt wieder Version 1, sobald der Schlüssel des letzten Slots entfernt ist', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactorsV2([prfKey, presenceKey], [keySlot()]);
    profile.protectedData = protectedFactors();

    await createService(profile).removeSecurityKey(prfKey.keyId, 'master-passwort');

    expect(profile.publicData).toEqual(publicFactors([presenceKey]));
    // Kryptris 2.0.0 opens the profile again.
    expect(release200PublicFactorSchema.safeParse(profile.publicData).success).toBe(true);
  });

  it('lässt Profile ohne Slot bei jeder Faktoränderung in Version 1', async () => {
    const profile = new MemoryFactorProfile();
    const service = createService(profile);
    const pending = await service.beginSecurityKeyRegistration({
      name: 'Backup-Key',
      masterPassword: 'master-passwort',
    });
    await service.completeSecurityKeyRegistration({
      challengeId: pending.challengeId,
      response: {},
      prfResult: Buffer.alloc(32, 7).toString('base64url'),
    });
    const setup = await service.beginTotpSetup('master-passwort');
    const totp = new TotpService();
    await service.completeTotpSetup(
      setup.setupId,
      totp.getCode(totp.parseOtpAuthUri(setup.uri)).code,
    );

    expect(profile.publicData).toMatchObject({ version: 1, totpEnabled: true });
    expect(profile.publicData).not.toHaveProperty('quickUnlock');
    expect(release200PublicFactorSchema.safeParse(profile.publicData).success).toBe(true);
  });

  it('liest Version 2 mit nur einem Windows-Hello-Zeiger und schreibt ohne ihn wieder Version 1', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactors([prfKey]);
    profile.protectedData = protectedFactors();
    const service = createService(profile);

    await expect(service.setWindowsHelloPointer(helloPointer)).resolves.toBe(true);
    expect(profile.publicData).toEqual(publicFactorsWithHello([prfKey], helloPointer));
    await expect(service.getWindowsHelloPointer()).resolves.toEqual(helloPointer);
    await expect(service.setWindowsHelloPointer(helloPointer)).resolves.toBe(false);

    await expect(service.setWindowsHelloPointer(null)).resolves.toBe(true);
    expect(profile.publicData).toEqual(publicFactors([prfKey]));
  });

  it('nimmt den Windows-Hello-Zeiger mit jeder Faktoränderung heraus', async () => {
    const profile = new MemoryFactorProfile();
    profile.publicData = publicFactorsWithHello([prfKey, presenceKey], helloPointer);
    profile.protectedData = protectedFactors();

    await createService(profile).removeSecurityKey(presenceKey.keyId, 'master-passwort');

    expect(profile.publicData).toEqual(publicFactors([prfKey]));
  });

  it('wird von Kryptris 2.0.0 als Version 2 abgelehnt (Abwärtsregel)', () => {
    expect(
      release200PublicFactorSchema.safeParse(publicFactorsV2([prfKey], [keySlot()])).success,
    ).toBe(false);
  });

  it.each([
    ['Version 2 ohne Slot', () => publicFactorsV2([prfKey], [])],
    ['Version 2 mit Slot für einen unbekannten Schlüssel', () => publicFactorsV2([], [keySlot()])],
    [
      'Version 2 mit Slot für einen Anwesenheitsschlüssel',
      () =>
        publicFactorsV2(
          [presenceKey],
          [keySlot({ keyId: presenceKey.keyId, credentialId: presenceKey.credentialId })],
        ),
    ],
    [
      'Version 2 mit abweichender Credential-ID',
      () => publicFactorsV2([prfKey], [keySlot({ credentialId: 'andere-credential-id-1234' })]),
    ],
    [
      'Version 2 mit zwei Slots für denselben Schlüssel',
      () =>
        publicFactorsV2(
          [prfKey],
          [keySlot(), keySlot({ slotId: '44444444-4444-4444-8444-444444444444', epoch: 2 })],
        ),
    ],
    [
      'Version 2 mit unvollständigem Windows-Hello-Zeiger',
      () => ({
        ...publicFactorsV2([prfKey], [keySlot()]),
        quickUnlock: { keySlots: [keySlot()], windowsHello: { slotId: helloPointer.slotId } },
      }),
    ],
    [
      'Version 2 mit Windows-Hello-Zeiger in Epoche 0',
      () => publicFactorsWithHello([prfKey], { ...helloPointer, epoch: 0 }),
    ],
    [
      'Version 2 mit unbekanntem Feld im Windows-Hello-Zeiger',
      () => publicFactorsWithHello([prfKey], { ...helloPointer, name: 'Kryptris-1' }),
    ],
    [
      'Version 2 mit unbekanntem Feld im Slot',
      () => publicFactorsV2([prfKey], [{ ...keySlot(), extra: true }]),
    ],
    ['Version 2 mit Epoche 0', () => publicFactorsV2([prfKey], [keySlot({ epoch: 0 })])],
    [
      'Version 2 mit zu kurzem Salt',
      () => publicFactorsV2([prfKey], [keySlot({ directSalt: 'zu-kurz' })]),
    ],
    ['Version 1 mit Slots', () => ({ ...publicFactorsV2([prfKey], [keySlot()]), version: 1 })],
    ['Version 3', () => ({ ...publicFactorsV2([prfKey], [keySlot()]), version: 3 })],
  ])('verweigert Faktordaten %s', async (_name, data) => {
    const profile = new MemoryFactorProfile();
    profile.publicData = data();
    await expect(createService(profile).getStatus()).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
    });
  });
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const prfKey = {
  keyId: '11111111-1111-4111-8111-111111111111',
  credentialId: 'prf-credential-identifier-1234',
  publicKey: Buffer.alloc(32, 1).toString('base64url'),
  counter: 0,
  transports: ['usb'],
  mode: 'prf',
  createdAt: '2026-01-01T00:00:00.000Z',
} as const;

const presenceKey = {
  keyId: '22222222-2222-4222-8222-222222222222',
  credentialId: 'presence-credential-identifier-1234',
  publicKey: Buffer.alloc(32, 2).toString('base64url'),
  counter: 0,
  transports: ['usb'],
  mode: 'presence',
  createdAt: '2026-01-02T00:00:00.000Z',
} as const;

function publicFactors(
  securityKeys: readonly (typeof prfKey | typeof presenceKey)[],
  totpEnabled = false,
) {
  return {
    version: 1,
    totpEnabled,
    prfSalt: Buffer.alloc(32, 3).toString('base64url'),
    securityKeys: structuredClone(securityKeys),
  };
}

const keySlotDefaults = {
  slotId: '33333333-3333-4333-8333-333333333333',
  keyId: prfKey.keyId as string,
  credentialId: prfKey.credentialId as string,
  directSalt: Buffer.alloc(32, 4).toString('base64url'),
  epoch: 1,
  wrapped: {
    algorithm: 'AES-256-GCM',
    nonce: Buffer.alloc(12, 5).toString('base64'),
    ciphertext: Buffer.alloc(64, 6).toString('base64'),
    tag: Buffer.alloc(16, 7).toString('base64'),
  },
};

function keySlot(overrides: Partial<typeof keySlotDefaults> = {}) {
  return { ...structuredClone(keySlotDefaults), ...overrides };
}

function publicFactorsV2(
  securityKeys: readonly (typeof prfKey | typeof presenceKey)[],
  keySlots: readonly object[],
) {
  return {
    ...publicFactors(securityKeys),
    version: 2,
    quickUnlock: { keySlots: structuredClone(keySlots), windowsHello: null },
  };
}

const helloPointer = {
  slotId: '55555555-5555-4555-8555-555555555555',
  epoch: 1,
  validUntil: '2026-01-08T00:00:00.000Z',
};

function publicFactorsWithHello(
  securityKeys: readonly (typeof prfKey | typeof presenceKey)[],
  windowsHello: object,
) {
  return { ...publicFactorsV2(securityKeys, []), quickUnlock: { keySlots: [], windowsHello } };
}

/** The public factor schema of Kryptris 2.0.0, frozen here to check the downgrade rule. */
const release200PublicFactorSchema = z
  .object({
    version: z.literal(1),
    totpEnabled: z.boolean(),
    prfSalt: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/u),
    securityKeys: z.array(
      z
        .object({
          keyId: z.string().uuid(),
          credentialId: z.string().min(16).max(2_048),
          publicKey: z.string().min(16).max(8_192),
          counter: z.number().int().nonnegative(),
          transports: z
            .array(z.enum(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']))
            .max(10),
          mode: z.enum(['prf', 'presence']),
          createdAt: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

function protectedFactors() {
  return {
    totp: {
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'Vaulta',
      account: 'Lokal',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    },
    keyNames: {},
  };
}

function totpProfile(securityKeys: readonly (typeof prfKey | typeof presenceKey)[] = []) {
  const profile = new MemoryFactorProfile();
  profile.unlocked = false;
  profile.publicData = publicFactors(securityKeys, true);
  profile.protectedData = protectedFactors();
  return { profile, service: createService(profile) };
}

async function requireTotp(service: FactorService): Promise<string> {
  const result = await service.beginUnlock('master-passwort');
  if (result.status !== 'totp-required' || result.pendingId === undefined)
    throw new Error('Codeabfrage wurde nicht erzeugt');
  return result.pendingId;
}

function storedTotp(): TotpConfiguration {
  return protectedFactors().totp as TotpConfiguration;
}

function currentCode(): string {
  return new TotpService().getCode(storedTotp()).code;
}

function wrongCode(): string {
  const totp = new TotpService();
  const config = storedTotp();
  for (let candidate = 0; candidate < 1_000_000; candidate += 1) {
    const code = String(candidate).padStart(6, '0');
    if (!totp.verify(config, code, { window: 1 })) return code;
  }
  throw new Error('kein ungültiger Code gefunden');
}

function rejectingTotp(): TotpService {
  return { verify: () => false } as unknown as TotpService;
}

function requiredChallengeId(result: Awaited<ReturnType<FactorService['beginUnlock']>>): string {
  if (result.challengeId === undefined) throw new Error('Challenge wurde nicht erzeugt');
  return result.challengeId;
}

function createService(profile: MemoryFactorProfile, totp?: TotpService): FactorService {
  return new FactorService({
    profile,
    origin: () => 'http://localhost:4173',
    ...(totp === undefined ? {} : { totp }),
  });
}
