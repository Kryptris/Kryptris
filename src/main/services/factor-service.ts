import { randomBytes, randomUUID } from 'node:crypto';

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
import QRCode from 'qrcode';
import { z } from 'zod';

import { VaultaError } from '../../shared/errors';
import type {
  FactorStatus,
  TotpConfiguration,
  UnlockResult,
  WebAuthnAuthenticationResult,
  WebAuthnRegistrationResult,
} from '../../shared/models';
import { storedTimestampSchema } from '../../shared/schemas';
import type { MasterGate, ProfileFactorStateUpdate } from './profile-service';
import { TotpService } from './totp-service';

const FACTOR_NAMESPACE = 'factors';
const RP_ID = 'localhost';
const PENDING_LIFETIME_MS = 2 * 60 * 1_000;
const MAX_TOTP_ATTEMPTS = 5;

const securityKeySchema = z
  .object({
    keyId: z.string().uuid(),
    credentialId: z.string().min(16).max(2_048),
    publicKey: z.string().min(16).max(8_192),
    counter: z.number().int().nonnegative(),
    transports: z
      .array(z.enum(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']))
      .max(10),
    mode: z.enum(['prf', 'presence']),
    createdAt: storedTimestampSchema,
  })
  .strict();

const base64Schema = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/u);

/** A direct-unlock slot of a PRF security key (ADR 0011). */
const keySlotSchema = z
  .object({
    slotId: z.string().uuid(),
    keyId: z.string().uuid(),
    credentialId: z.string().min(16).max(2_048),
    directSalt: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    epoch: z.number().int().positive(),
    wrapped: z
      .object({
        algorithm: z.literal('AES-256-GCM'),
        nonce: base64Schema.length(16),
        ciphertext: base64Schema.min(44).max(88),
        tag: base64Schema.length(24),
      })
      .strict(),
  })
  .strict();

const publicFactorFields = {
  totpEnabled: z.boolean(),
  prfSalt: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/u),
  securityKeys: z.array(securityKeySchema),
};

/**
 * Version 1 is what Kryptris 2.0.0 reads. Version 2 adds the quick-unlock slots and is stored
 * only while at least one slot exists, so a profile without one stays readable by 2.0.0
 * (docs/data-migrations.md). `windowsHello` is reserved for stage 7-4 and always null for now.
 */
const publicFactorSchema = z
  .discriminatedUnion('version', [
    z.object({ version: z.literal(1), ...publicFactorFields }).strict(),
    z
      .object({
        version: z.literal(2),
        ...publicFactorFields,
        quickUnlock: z
          .object({ keySlots: z.array(keySlotSchema).min(1).max(16), windowsHello: z.null() })
          .strict(),
      })
      .strict(),
  ])
  .refine((data) => {
    const slots = keySlotsOf(data);
    return (
      new Set(slots.map((slot) => slot.slotId)).size === slots.length &&
      new Set(slots.map((slot) => slot.keyId)).size === slots.length &&
      slots.every((slot) =>
        data.securityKeys.some(
          (key) =>
            key.keyId === slot.keyId &&
            key.credentialId === slot.credentialId &&
            key.mode === 'prf',
        ),
      )
    );
  });

type PublicFactorData = z.infer<typeof publicFactorSchema>;
type KeySlot = z.infer<typeof keySlotSchema>;

function keySlotsOf(data: { version: 1 } | { version: 2; quickUnlock: { keySlots: KeySlot[] } }) {
  return data.version === 2 ? data.quickUnlock.keySlots : [];
}

/** The factor data with these slots: version 2 with at least one slot, version 1 without. */
function withKeySlots(data: PublicFactorData, keySlots: KeySlot[]): PublicFactorData {
  const { totpEnabled, prfSalt, securityKeys } = data;
  if (keySlots.length === 0) return { version: 1, totpEnabled, prfSalt, securityKeys };
  return {
    version: 2,
    totpEnabled,
    prfSalt,
    securityKeys,
    quickUnlock: { keySlots, windowsHello: null },
  };
}

interface ProtectedFactorData {
  totp: TotpConfiguration | null;
  keyNames: Record<string, string>;
}

interface AccessPolicy {
  recoveryEnabled: boolean;
  masterOnlyAccess: boolean;
  additionalKeyIds: string[];
}

export interface FactorProfileAdapter {
  isUnlocked(): boolean;
  verifyMasterPassword(masterPassword: string): Promise<boolean>;
  openMasterGate(masterPassword: string): Promise<MasterGate>;
  lock(): void;
  getAccessPolicy(): Promise<AccessPolicy>;
  getProtectedMetadata<T>(namespace: string): Promise<T | null>;
  getPublicFactorData<T>(): Promise<T | null>;
  setPublicFactorData(value: unknown): Promise<void>;
  commitFactorState(input: ProfileFactorStateUpdate): Promise<void>;
}

interface PendingRegistration {
  id: string;
  challenge: string;
  keyId: string;
  name: string;
  expiresAt: number;
}

interface PendingAuthentication {
  id: string;
  challenge: string;
  publicData: PublicFactorData;
  allowedKeyIds: string[];
  gate: MasterGate;
  totpCode: Buffer | null;
  expiresAt: number;
  timer: NodeJS.Timeout | null;
}

interface PendingTotp {
  id: string;
  config: TotpConfiguration;
  expiresAt: number;
}

/** An opened gate that waits for the TOTP code, so the code step needs no second Argon2id run. */
interface PendingTotpUnlock {
  id: string;
  gate: MasterGate;
  publicData: PublicFactorData;
  failures: number;
  expiresAt: number;
  timer: NodeJS.Timeout | null;
}

export interface FactorServiceOptions {
  profile: FactorProfileAdapter;
  origin: () => string;
  totp?: TotpService;
  now?: () => number;
  setTimer?: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  clearTimer?: (timer: NodeJS.Timeout) => void;
  onAuthenticationExpired?: (challengeId: string) => void;
}

function emptyPublicFactors(): PublicFactorData {
  return {
    version: 1,
    totpEnabled: false,
    prfSalt: randomBytes(32).toString('base64url'),
    securityKeys: [],
  };
}

function emptyProtectedFactors(): ProtectedFactorData {
  return { totp: null, keyNames: {} };
}

export class FactorService {
  private readonly profile: FactorProfileAdapter;
  private readonly getOrigin: () => string;
  private readonly totp: TotpService;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  private readonly clearTimer: (timer: NodeJS.Timeout) => void;
  private readonly onAuthenticationExpired: (challengeId: string) => void;
  private readonly registrations = new Map<string, PendingRegistration>();
  private readonly authentications = new Map<string, PendingAuthentication>();
  private readonly totpSetups = new Map<string, PendingTotp>();
  private pendingTotpUnlock: PendingTotpUnlock | null = null;

  public constructor(options: FactorServiceOptions) {
    this.profile = options.profile;
    this.getOrigin = options.origin;
    this.totp = options.totp ?? new TotpService();
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? setTimeout;
    this.clearTimer = options.clearTimer ?? clearTimeout;
    this.onAuthenticationExpired = options.onAuthenticationExpired ?? (() => undefined);
  }

  public async getStatus(revealProtected = this.profile.isUnlocked()): Promise<FactorStatus> {
    const policy = await this.profile.getAccessPolicy();
    if (!revealProtected || !this.profile.isUnlocked()) {
      return {
        totpEnabled: false,
        securityKeys: policy.additionalKeyIds.map((id, index) => ({
          id,
          name: `Kryptografischer Sicherheitsschlüssel ${index + 1}`,
          mode: 'prf' as const,
          createdAt: '',
        })),
        recoveryEnabled: policy.recoveryEnabled,
      };
    }
    const publicData = await this.readPublic();
    let names: Record<string, string> = {};
    if (this.profile.isUnlocked()) names = (await this.readProtected()).keyNames;
    return {
      totpEnabled: publicData.totpEnabled,
      securityKeys: publicData.securityKeys.map((key, index) => ({
        id: key.keyId,
        name: names[key.keyId] ?? `Sicherheitsschlüssel ${index + 1}`,
        mode: key.mode,
        createdAt: key.createdAt,
      })),
      recoveryEnabled: policy.recoveryEnabled,
    };
  }

  public async beginUnlock(masterPassword: string, totpCode?: string): Promise<UnlockResult> {
    this.pruneExpired();
    this.cancelAuthentications();
    let gate: MasterGate | null = null;
    try {
      gate = await this.profile.openMasterGate(masterPassword);
      const publicData = this.parsePublic(gate.publicFactorData);
      if (publicData.totpEnabled && totpCode === undefined) {
        const result = this.awaitTotp(gate, publicData);
        // The pending code step owns the gate key from here on.
        gate = null;
        return result;
      }
      const prfKeys = publicData.securityKeys.filter((key) => key.mode === 'prf');
      const allowedKeys = prfKeys.length > 0 ? prfKeys : publicData.securityKeys;
      if (allowedKeys.length > 0) {
        const result = await this.createAuthenticationChallenge(
          allowedKeys,
          publicData,
          gate,
          totpCode,
        );
        // The pending challenge owns the gate key from here on.
        gate = null;
        this.profile.lock();
        return result;
      }

      await gate.unlock();
      await this.verifyTotpGate(publicData, totpCode);
      return { status: 'unlocked' };
    } catch (error) {
      this.profile.lock();
      throw error;
    } finally {
      gate?.close();
    }
  }

  /**
   * The code step after `beginUnlock` returned `totp-required`. Without a security key the gate
   * opens the session and the code is checked against the stored seed; a wrong code keeps the
   * gate for another try, up to MAX_TOTP_ATTEMPTS. With a security key the seed is only readable
   * after the key, so the challenge carries the code and `completeUnlock` checks it, as before.
   */
  public async completeTotpUnlock(pendingId: string, totpCode: string): Promise<UnlockResult> {
    this.pruneExpired();
    const pending = this.pendingTotpUnlock;
    if (pending?.id !== pendingId) {
      // Not a failed attempt: the step ended (expiry, a lock, Windows) and nothing was guessed.
      throw new VaultaError(
        'LOCKED',
        'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
      );
    }
    const prfKeys = pending.publicData.securityKeys.filter((key) => key.mode === 'prf');
    const allowedKeys = prfKeys.length > 0 ? prfKeys : pending.publicData.securityKeys;
    let keepPending = false;
    let gateHandedOver = false;
    try {
      if (allowedKeys.length > 0) {
        // The key challenge keeps the code step's deadline: the gate opened by the password is
        // held at most PENDING_LIFETIME_MS in all.
        const result = await this.createAuthenticationChallenge(
          allowedKeys,
          pending.publicData,
          pending.gate,
          totpCode,
          pending.expiresAt,
        );
        gateHandedOver = true;
        return result;
      }

      await pending.gate.unlock();
      try {
        await this.verifyTotpGate(pending.publicData, totpCode);
      } catch (error) {
        if (!(error instanceof VaultaError) || error.code !== 'AUTH_FACTOR_REQUIRED') throw error;
        pending.failures += 1;
        if (pending.failures >= MAX_TOTP_ATTEMPTS) {
          throw new VaultaError(
            'AUTH_FAILED',
            'Zu viele ungültige TOTP-Codes. Gib das Master-Passwort erneut ein.',
            null,
            { cause: error },
          );
        }
        // A lock while the code was checked has already discarded the gate.
        keepPending = this.pendingTotpUnlock === pending;
        throw error;
      }
      return { status: 'unlocked' };
    } catch (error) {
      this.profile.lock();
      throw error;
    } finally {
      if (!keepPending) this.endTotpUnlock(pending, !gateHandedOver);
    }
  }

  public async completeUnlock(input: {
    challengeId: string;
    response: unknown;
    prfResult?: string;
  }): Promise<WebAuthnAuthenticationResult> {
    this.pruneExpired();
    const pending = this.authentications.get(input.challengeId);
    if (pending === undefined)
      throw new VaultaError('AUTH_FAILED', 'Die Sicherheitsabfrage ist abgelaufen.');
    this.authentications.delete(input.challengeId);
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;

    try {
      const response = input.response as AuthenticationResponseJSON;
      const key = pending.publicData.securityKeys.find(
        (candidate) =>
          candidate.credentialId === response.id && pending.allowedKeyIds.includes(candidate.keyId),
      );
      if (key === undefined)
        throw new VaultaError('AUTH_FAILED', 'Dieser Sicherheitsschlüssel ist nicht registriert.');

      const credential: WebAuthnCredential = {
        id: key.credentialId,
        publicKey: Buffer.from(key.publicKey, 'base64url'),
        counter: key.counter,
        transports: key.transports,
      };
      // The library throws for an answer it cannot verify (malformed signature, wrong challenge
      // or origin). That is a failed attempt like a rejected signature, not an internal error.
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: this.getOrigin(),
        expectedRPID: RP_ID,
        credential,
        requireUserVerification: false,
      }).catch((error: unknown) => {
        throw new VaultaError(
          'AUTH_FAILED',
          'Der Sicherheitsschlüssel wurde nicht bestätigt.',
          null,
          { cause: error },
        );
      });
      if (!verification.verified)
        throw new VaultaError('AUTH_FAILED', 'Der Sicherheitsschlüssel wurde nicht bestätigt.');

      if (key.mode === 'prf') {
        if (input.prfResult === undefined) {
          throw new VaultaError(
            'AUTH_FAILED',
            'Der Sicherheitsschlüssel liefert kein PRF-Geheimnis.',
          );
        }
        const secret = decodePrf(input.prfResult);
        try {
          await pending.gate.unlock({ keyId: key.keyId, secret });
        } finally {
          secret.fill(0);
        }
      } else {
        await pending.gate.unlock();
      }
      await this.verifyTotpGate(pending.publicData, pending.totpCode?.toString('utf8'));

      const { newCounter } = verification.authenticationInfo;
      // Many passkeys report the same signature counter every time (0): nothing to store then.
      if (newCounter !== key.counter) {
        const publicData = await this.readPublic();
        const updated: PublicFactorData = {
          ...publicData,
          securityKeys: publicData.securityKeys.map((candidate) =>
            candidate.keyId === key.keyId ? { ...candidate, counter: newCounter } : candidate,
          ),
        };
        await this.profile.setPublicFactorData(updated);
      }
      return { verified: true, unlocked: true };
    } catch (error) {
      this.profile.lock();
      throw error;
    } finally {
      pending.gate.close();
      pending.totpCode?.fill(0);
    }
  }

  public async beginTotpSetup(masterPassword: string): Promise<{
    setupId: string;
    secret: string;
    uri: string;
    qrDataUrl: string;
    explanation: string;
  }> {
    this.requireUnlocked();
    if (!(await this.profile.verifyMasterPassword(masterPassword))) {
      throw new VaultaError('AUTH_FAILED', 'Das Master-Passwort ist ungültig.');
    }
    const setupId = randomUUID();
    const config: TotpConfiguration = {
      secret: encodeBase32(randomBytes(20)),
      issuer: 'Kryptris',
      account: 'Lokales Profil',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    };
    const uri = this.totp.toOtpAuthUri(config);
    this.totpSetups.set(setupId, {
      id: setupId,
      config,
      expiresAt: this.now() + 10 * 60 * 1_000,
    });
    return {
      setupId,
      secret: config.secret,
      uri,
      qrDataUrl: await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 2, width: 240 }),
      explanation:
        'TOTP ist eine zusätzliche lokale Zugangssperre. Es schützt nicht gleichwertig gegen eine vollständige Kopie und Manipulation des Geräts.',
    };
  }

  public async completeTotpSetup(setupId: string, code: string): Promise<void> {
    this.requireUnlocked();
    this.pruneExpired();
    const pending = this.totpSetups.get(setupId);
    if (pending === undefined || !this.totp.verify(pending.config, code)) {
      throw new VaultaError(
        'AUTH_FAILED',
        'Der TOTP-Code ist ungültig oder die Einrichtung ist abgelaufen.',
      );
    }
    this.totpSetups.delete(setupId);
    const previousPublic = await this.readPublic();
    const previousProtected = await this.readProtected();
    const nextProtected = { ...previousProtected, totp: pending.config };
    await this.profile.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: previousPublic,
      publicFactorData: { ...previousPublic, totpEnabled: true },
      protectedMetadata: nextProtected,
    });
  }

  public async removeTotp(masterPassword: string): Promise<void> {
    this.requireUnlocked();
    if (!(await this.profile.verifyMasterPassword(masterPassword))) {
      throw new VaultaError('AUTH_FAILED', 'Das Master-Passwort ist ungültig.');
    }
    const publicData = await this.readPublic();
    const protectedData = await this.readProtected();
    await this.profile.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      publicFactorData: { ...publicData, totpEnabled: false },
      protectedMetadata: { ...protectedData, totp: null },
    });
  }

  public async beginSecurityKeyRegistration(input: {
    name: string;
    masterPassword: string;
  }): Promise<{ challengeId: string; options: unknown; prfSalt: string }> {
    this.requireUnlocked();
    this.pruneExpired();
    if (!(await this.profile.verifyMasterPassword(input.masterPassword))) {
      throw new VaultaError('AUTH_FAILED', 'Das Master-Passwort ist ungültig.');
    }
    const publicData = await this.readPublic();
    const options = await generateRegistrationOptions({
      rpName: 'Kryptris',
      rpID: RP_ID,
      userName: 'vaulta-local',
      userDisplayName: 'Kryptris – lokales Profil',
      userID: randomBytes(32),
      attestationType: 'none',
      excludeCredentials: publicData.securityKeys.map((key) => ({
        id: key.credentialId,
        transports: key.transports,
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'cross-platform',
        residentKey: 'discouraged',
        userVerification: 'preferred',
      },
      preferredAuthenticatorType: 'securityKey',
      supportedAlgorithmIDs: [-7, -257],
      timeout: 60_000,
    });
    const challengeId = randomUUID();
    this.registrations.set(challengeId, {
      id: challengeId,
      challenge: options.challenge,
      keyId: randomUUID(),
      name: input.name.trim(),
      expiresAt: this.now() + PENDING_LIFETIME_MS,
    });
    return { challengeId, options, prfSalt: publicData.prfSalt };
  }

  public async completeSecurityKeyRegistration(input: {
    challengeId: string;
    response: unknown;
    prfResult?: string;
  }): Promise<WebAuthnRegistrationResult> {
    this.requireUnlocked();
    this.pruneExpired();
    const pending = this.registrations.get(input.challengeId);
    if (pending === undefined)
      throw new VaultaError('AUTH_FAILED', 'Die Registrierung ist abgelaufen.');
    this.registrations.delete(input.challengeId);
    const response = input.response as RegistrationResponseJSON;
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: this.getOrigin(),
      expectedRPID: RP_ID,
      requireUserPresence: true,
      requireUserVerification: false,
      supportedAlgorithmIDs: [-7, -257],
    });
    if (!verification.verified)
      throw new VaultaError('AUTH_FAILED', 'Der Sicherheitsschlüssel wurde nicht registriert.');

    const publicData = await this.readPublic();
    const protectedData = await this.readProtected();
    const prfSecret = input.prfResult === undefined ? null : decodePrf(input.prfResult);
    const mode = prfSecret === null ? 'presence' : 'prf';
    const credential = verification.registrationInfo.credential;
    const key = {
      keyId: pending.keyId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports ?? [],
      mode,
      createdAt: new Date(this.now()).toISOString(),
    } satisfies PublicFactorData['securityKeys'][number];
    const nextPublic = { ...publicData, securityKeys: [...publicData.securityKeys, key] };
    const nextProtected: ProtectedFactorData = {
      ...protectedData,
      keyNames: { ...protectedData.keyNames, [pending.keyId]: pending.name },
    };

    try {
      await this.profile.commitFactorState({
        namespace: FACTOR_NAMESPACE,
        expectedPublicFactorData: publicData,
        publicFactorData: nextPublic,
        protectedMetadata: nextProtected,
        ...(prfSecret === null
          ? {}
          : {
              keyMutation: {
                type: 'add' as const,
                keyId: pending.keyId,
                secret: prfSecret,
                requireForUnlock: true,
              },
            }),
      });
    } finally {
      prfSecret?.fill(0);
    }

    const warning =
      mode === 'prf'
        ? null
        : 'Dieser Schlüssel unterstützt die PRF-Erweiterung nicht. Er dient nur als sichtbare Anwesenheitsprüfung und ist kryptografisch schwächer.';
    return { verified: true, mode, warning };
  }

  public async removeSecurityKey(keyId: string, masterPassword: string): Promise<void> {
    this.requireUnlocked();
    if (!(await this.profile.verifyMasterPassword(masterPassword))) {
      throw new VaultaError('AUTH_FAILED', 'Das Master-Passwort ist ungültig.');
    }
    const publicData = await this.readPublic();
    const target = publicData.securityKeys.find((key) => key.keyId === keyId);
    if (target === undefined)
      throw new VaultaError('NOT_FOUND', 'Der Sicherheitsschlüssel wurde nicht gefunden.');
    const remaining = publicData.securityKeys.filter((key) => key.keyId !== keyId);
    const protectedData = await this.readProtected();
    const keyNames = { ...protectedData.keyNames };
    delete keyNames[keyId];
    await this.profile.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      // A direct-unlock slot never outlives its key.
      publicFactorData: withKeySlots(
        { ...publicData, securityKeys: remaining },
        keySlotsOf(publicData).filter((slot) => slot.keyId !== keyId),
      ),
      protectedMetadata: { ...protectedData, keyNames },
      ...(target.mode === 'prf'
        ? {
            keyMutation: {
              type: 'remove' as const,
              keyId,
              restoreMasterOnlyAccess: !remaining.some((key) => key.mode === 'prf'),
            },
          }
        : {}),
    });
  }

  public clearPending(): void {
    this.cancelAuthentications();
    this.registrations.clear();
    this.totpSetups.clear();
    this.profile.lock();
  }

  public cancelAuthentication(challengeId?: string): boolean {
    if (challengeId === undefined) {
      const hadPending = this.authentications.size > 0;
      this.cancelAuthentications();
      this.profile.lock();
      return hadPending;
    }
    const pending = this.authentications.get(challengeId);
    if (pending === undefined) {
      this.profile.lock();
      return false;
    }
    this.authentications.delete(challengeId);
    this.clearAuthentication(pending);
    this.profile.lock();
    return true;
  }

  /** Ends the code step the user left; any other id, e.g. of an ended step, changes nothing. */
  public cancelTotpUnlock(pendingId: string): void {
    const pending = this.pendingTotpUnlock;
    if (pending?.id === pendingId) this.endTotpUnlock(pending, true);
  }

  private awaitTotp(gate: MasterGate, publicData: PublicFactorData): UnlockResult {
    const id = randomUUID();
    const pending: PendingTotpUnlock = {
      id,
      gate,
      publicData: structuredClone(publicData),
      failures: 0,
      expiresAt: this.now() + PENDING_LIFETIME_MS,
      timer: null,
    };
    pending.timer = this.setTimer(() => this.endTotpUnlock(pending, true), PENDING_LIFETIME_MS);
    pending.timer.unref?.();
    this.pendingTotpUnlock = pending;
    return { status: 'totp-required', pendingId: id };
  }

  /** Ends a pending code step; `closeGate` is false only when a challenge took the gate over. */
  private endTotpUnlock(pending: PendingTotpUnlock, closeGate: boolean): void {
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;
    if (this.pendingTotpUnlock === pending) this.pendingTotpUnlock = null;
    if (closeGate) pending.gate.close();
  }

  private async createAuthenticationChallenge(
    keys: PublicFactorData['securityKeys'],
    publicData: PublicFactorData,
    gate: MasterGate,
    totpCode: string | null | undefined,
    deadline = Number.POSITIVE_INFINITY,
  ): Promise<UnlockResult> {
    const expiresAt = Math.min(this.now() + PENDING_LIFETIME_MS, deadline);
    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      allowCredentials: keys.map((key) => ({ id: key.credentialId, transports: key.transports })),
      userVerification: 'preferred',
      timeout: Math.min(60_000, expiresAt - this.now()),
    });
    const id = randomUUID();
    const pending: PendingAuthentication = {
      id,
      challenge: options.challenge,
      publicData: structuredClone(publicData),
      allowedKeyIds: keys.map((key) => key.keyId),
      gate,
      totpCode: totpCode === null || totpCode === undefined ? null : Buffer.from(totpCode, 'utf8'),
      expiresAt,
      timer: null,
    };
    pending.timer = this.setTimer(
      () => this.expireAuthentication(id),
      Math.max(0, expiresAt - this.now()),
    );
    pending.timer.unref?.();
    this.authentications.set(id, pending);
    return {
      status: 'security-key-required',
      challengeId: id,
      securityKeyOptions: {
        options,
        prfSalt: keys.some((key) => key.mode === 'prf') ? publicData.prfSalt : null,
      },
    };
  }

  private async verifyTotpGate(publicData: PublicFactorData, code?: string): Promise<void> {
    if (!publicData.totpEnabled) return;
    const protectedData = await this.readProtected();
    if (protectedData.totp === null) {
      throw new VaultaError(
        'CORRUPT_DATA',
        'Die TOTP-Sperre ist inkonsistent. Der Tresor bleibt gesperrt.',
      );
    }
    if (code === undefined || !this.totp.verify(protectedData.totp, code, { window: 1 })) {
      throw new VaultaError('AUTH_FACTOR_REQUIRED', 'Ein gültiger TOTP-Code ist erforderlich.');
    }
  }

  private async readPublic(): Promise<PublicFactorData> {
    const value = await this.profile.getPublicFactorData<unknown>();
    if (value === null) {
      const initialized = emptyPublicFactors();
      await this.profile.setPublicFactorData(initialized);
      return initialized;
    }
    return this.parsePublic(value);
  }

  private parsePublic(value: unknown): PublicFactorData {
    if (value === null) return emptyPublicFactors();
    const result = publicFactorSchema.safeParse(value);
    if (!result.success)
      throw new VaultaError('CORRUPT_DATA', 'Die Daten der Zusatzfaktoren wurden manipuliert.');
    return result.data;
  }

  private async readProtected(): Promise<ProtectedFactorData> {
    const value = await this.profile.getProtectedMetadata<ProtectedFactorData>(FACTOR_NAMESPACE);
    if (value === null) return emptyProtectedFactors();
    if (
      typeof value !== 'object' ||
      typeof value.keyNames !== 'object' ||
      value.keyNames === null ||
      (value.totp !== null && typeof value.totp !== 'object')
    ) {
      throw new VaultaError('CORRUPT_DATA', 'Die geschützten Faktordaten sind ungültig.');
    }
    return value;
  }

  private requireUnlocked(): void {
    if (!this.profile.isUnlocked()) throw new VaultaError('LOCKED', 'Kryptris ist gesperrt.');
  }

  private pruneExpired(): void {
    const now = this.now();
    for (const [id, pending] of this.registrations)
      if (pending.expiresAt <= now) this.registrations.delete(id);
    for (const [id, pending] of this.totpSetups)
      if (pending.expiresAt <= now) this.totpSetups.delete(id);
    for (const [id, pending] of this.authentications) {
      if (pending.expiresAt > now) continue;
      this.expireAuthentication(id);
    }
    if (this.pendingTotpUnlock !== null && this.pendingTotpUnlock.expiresAt <= now)
      this.endTotpUnlock(this.pendingTotpUnlock, true);
  }

  private expireAuthentication(id: string): void {
    const pending = this.authentications.get(id);
    if (pending === undefined) return;
    this.authentications.delete(id);
    this.clearAuthentication(pending);
    this.profile.lock();
    this.onAuthenticationExpired(id);
  }

  /** Cancels every unlock in flight: the security-key challenges and the pending code step. */
  private cancelAuthentications(): void {
    for (const pending of this.authentications.values()) this.clearAuthentication(pending);
    this.authentications.clear();
    if (this.pendingTotpUnlock !== null) this.endTotpUnlock(this.pendingTotpUnlock, true);
  }

  private clearAuthentication(pending: PendingAuthentication): void {
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;
    pending.gate.close();
    pending.totpCode?.fill(0);
  }
}

function decodePrf(encoded: string): Buffer {
  if (!/^[A-Za-z0-9_-]{43,44}$/u.test(encoded)) {
    throw new VaultaError('INVALID_INPUT', 'Das PRF-Ergebnis ist ungültig.');
  }
  const result = Buffer.from(encoded, 'base64url');
  if (result.length !== 32)
    throw new VaultaError('INVALID_INPUT', 'Das PRF-Ergebnis hat die falsche Länge.');
  return result;
}

function encodeBase32(input: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let bitCount = 0;
  let output = '';
  for (const byte of input) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      output += alphabet[(bits >>> bitCount) & 31];
    }
  }
  if (bitCount > 0) output += alphabet[(bits << (5 - bitCount)) & 31];
  return output;
}
