import { randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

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
import { KEY_UNLOCK_AVAILABLE } from '../../shared/features.generated';
import type {
  FactorStatus,
  KeyUnlockChallenge,
  KeyUnlockEnrolmentStarted,
  TotpConfiguration,
  UnlockResult,
  WebAuthnAuthenticationResult,
  WebAuthnRegistrationResult,
} from '../../shared/models';
import { storedTimestampSchema } from '../../shared/schemas';
import { CryptoService } from '../security/crypto-service';
import {
  deriveKeyUnlockKek,
  unwrapForKeyUnlock,
  wrapForKeyUnlock,
  type KeyUnlockSlotBinding,
} from '../security/key-unlock-wrap';
import type {
  AdditionalUnlockKey,
  MasterGate,
  ProfileFactorStateUpdate,
  ProtectedMetadataValue,
} from './profile-service';
import { TotpService } from './totp-service';

const FACTOR_NAMESPACE = 'factors';
const RP_ID = 'localhost';
const PENDING_LIFETIME_MS = 2 * 60 * 1_000;
const MAX_TOTP_ATTEMPTS = 5;
const KEY_UNLOCK_NOT_SET_UP =
  'Dieser Schlüssel ist nicht für die direkte Entsperrung eingerichtet.';
const WINDOWS_HELLO_MISMATCH =
  'Windows Hello passt nicht zu diesem Profil. Entsperre Kryptris mit dem Master-Passwort.';
const WINDOWS_HELLO_EXPIRED =
  'Windows Hello pausiert, weil Kryptris seit 7 Tagen nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.';
const KEY_WITHOUT_PIN =
  'Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.';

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

/** Upper bound of direct-unlock slots in one profile; the parser rejects more. */
const MAX_KEY_SLOTS = 16;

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

/**
 * The header's pointer to the Windows Hello enrolment of this PC (ADR 0011, part 2). The wrap
 * itself lives only in the device file; `validUntil` is a rule of the interface, covered by the
 * HMAC so that a later date cannot be forged.
 */
const windowsHelloPointerSchema = z
  .object({
    slotId: z.string().uuid(),
    epoch: z.number().int().positive(),
    validUntil: storedTimestampSchema,
  })
  .strict();

const publicFactorFields = {
  totpEnabled: z.boolean(),
  prfSalt: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/u),
  securityKeys: z.array(securityKeySchema),
};

/**
 * Version 1 is what Kryptris 2.0.0 reads. Version 2 adds the quick unlock: key slots and the
 * Windows Hello pointer. It is stored only while a slot or the pointer exists, so a profile
 * without either stays readable by 2.0.0 (docs/data-migrations.md).
 */
const publicFactorSchema = z
  .discriminatedUnion('version', [
    z.object({ version: z.literal(1), ...publicFactorFields }).strict(),
    z
      .object({
        version: z.literal(2),
        ...publicFactorFields,
        quickUnlock: z
          .object({
            keySlots: z.array(keySlotSchema).max(MAX_KEY_SLOTS),
            windowsHello: windowsHelloPointerSchema.nullable(),
          })
          .strict()
          .refine((quick) => quick.keySlots.length > 0 || quick.windowsHello !== null),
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
type SecurityKey = PublicFactorData['securityKeys'][number];
type KeySlot = z.infer<typeof keySlotSchema>;
export type WindowsHelloPointer = z.infer<typeof windowsHelloPointerSchema>;

/** How an unlock began; the Windows Hello bookkeeping and the audit event depend on it. */
export type UnlockMethod = 'password' | 'windows-hello' | 'key';

function keySlotsOf(data: { version: 1 } | { version: 2; quickUnlock: { keySlots: KeySlot[] } }) {
  return data.version === 2 ? data.quickUnlock.keySlots : [];
}

function windowsHelloOf(data: PublicFactorData): WindowsHelloPointer | null {
  return data.version === 2 ? data.quickUnlock.windowsHello : null;
}

/** The factor data with this quick unlock: version 2 while a slot or the pointer exists. */
function withQuickUnlock(
  data: PublicFactorData,
  keySlots: KeySlot[],
  windowsHello: WindowsHelloPointer | null,
): PublicFactorData {
  const { totpEnabled, prfSalt, securityKeys } = data;
  if (keySlots.length === 0 && windowsHello === null)
    return { version: 1, totpEnabled, prfSalt, securityKeys };
  return {
    version: 2,
    totpEnabled,
    prfSalt,
    securityKeys,
    quickUnlock: { keySlots, windowsHello },
  };
}

/** The factor data with these slots; the Windows Hello pointer stays as it is. */
function withKeySlots(data: PublicFactorData, keySlots: KeySlot[]): PublicFactorData {
  return withQuickUnlock(data, keySlots, windowsHelloOf(data));
}

/**
 * The factor data after adding or removing TOTP or a security key: the Windows Hello pointer
 * ends with it (ADR 0011, conservative; enrolling again is cheap).
 */
function withoutWindowsHello(data: PublicFactorData): PublicFactorData {
  return withQuickUnlock(data, keySlotsOf(data), null);
}

/** What the caller of an unlock is told to do when the code step ended. */
function restartHint(method: UnlockMethod): string {
  return method === 'password'
    ? 'Gib das Master-Passwort erneut ein.'
    : 'Entsperre Kryptris erneut.';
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
  openMasterGateWithKey(
    masterGateKey: Buffer,
    assertSlot: (
      publicFactorData: ProtectedMetadataValue,
      profileId: string,
      passwordAccessDigest: string,
    ) => void,
    mismatchMessage?: string,
  ): Promise<MasterGate>;
  readUnverifiedPublicFactorData(): Promise<{
    profileId: string;
    publicFactorData: ProtectedMetadataValue;
  }>;
  withMasterGateKey<T>(
    operation: (masterGateKey: Buffer, profileId: string) => Promise<T> | T,
  ): Promise<T>;
  verifyAdditionalKeySecret(keyId: string, secret: Buffer): Promise<boolean>;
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
  /** The gate the master password opened; null for a direct unlock, where the key opens it. */
  gate: MasterGate | null;
  /** Direct unlock only: the profile the slots were read from, not yet authenticated. */
  directUnlockProfileId: string | null;
  totpCode: Buffer | null;
  method: UnlockMethod;
  expiresAt: number;
  timer: NodeJS.Timeout | null;
}

/** Enabling direct unlock: two assertions of the same key with UV (ADR 0011). */
interface PendingKeyUnlockEnrolment {
  id: string;
  keyId: string;
  challenges: [first: string, second: string];
  directSalt: string;
  expiresAt: number;
}

export interface KeyAssertionInput {
  response: unknown;
  prfResult?: string;
}

export interface CompleteKeyUnlockInput extends KeyAssertionInput {
  challengeId: string;
}

export interface CompleteKeyUnlockEnrolmentInput {
  enrolmentId: string;
  first: KeyAssertionInput;
  second: KeyAssertionInput;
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
  method: UnlockMethod;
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
  private readonly keyUnlockEnrolments = new Map<string, PendingKeyUnlockEnrolment>();
  private pendingTotpUnlock: PendingTotpUnlock | null = null;
  /** How the last code step began, for the hint once it has ended. */
  private lastTotpMethod: UnlockMethod = 'password';
  /** How the session that just opened began; read once by `takeUnlockMethod`. */
  private unlockedWith: UnlockMethod | null = null;
  private readonly crypto = new CryptoService();

  public constructor(options: FactorServiceOptions) {
    this.profile = options.profile;
    this.getOrigin = options.origin;
    this.totp = options.totp ?? new TotpService();
    this.now = options.now ?? (() => Date.now());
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
        // Locked, only whether any key opens directly: the lock screen needs no more.
        ...(KEY_UNLOCK_AVAILABLE && (await this.hasUnverifiedKeySlot())
          ? { keyUnlock: true as const }
          : {}),
      };
    }
    const publicData = await this.readPublic();
    let names: Record<string, string> = {};
    if (this.profile.isUnlocked()) names = (await this.readProtected()).keyNames;
    const slotKeyIds = new Set(
      KEY_UNLOCK_AVAILABLE ? keySlotsOf(publicData).map((slot) => slot.keyId) : [],
    );
    return {
      totpEnabled: publicData.totpEnabled,
      securityKeys: publicData.securityKeys.map((key, index) => ({
        id: key.keyId,
        name: names[key.keyId] ?? `Sicherheitsschlüssel ${index + 1}`,
        mode: key.mode,
        createdAt: key.createdAt,
        ...(slotKeyIds.has(key.keyId) ? { directUnlock: true as const } : {}),
      })),
      recoveryEnabled: policy.recoveryEnabled,
      ...(slotKeyIds.size > 0 ? { keyUnlock: true as const } : {}),
    };
  }

  /** Whether the header names a slot, before its MAC can be checked: only a lock-screen hint. */
  private async hasUnverifiedKeySlot(): Promise<boolean> {
    try {
      const unverified = await this.profile.readUnverifiedPublicFactorData();
      return keySlotsOf(this.parsePublic(unverified.publicFactorData)).length > 0;
    } catch {
      // No hint then; the unlock itself reports unreadable factor data.
      return false;
    }
  }

  public async beginUnlock(masterPassword: string, totpCode?: string): Promise<UnlockResult> {
    this.pruneExpired();
    this.cancelAuthentications();
    this.unlockedWith = null;
    let gate: MasterGate;
    try {
      gate = await this.profile.openMasterGate(masterPassword);
    } catch (error) {
      this.profile.lock();
      throw error;
    }
    return this.continueAfterGate(gate, totpCode, 'password');
  }

  /**
   * The unlock with Windows Hello (ADR 0011) after the device file released `gateKey`: the gate
   * opens only when the key authenticates the current header, the pointer names exactly this slot
   * and epoch and is still valid, and the password fields are the ones the wrap was bound to.
   * Then it goes on as after the master password: code step, security key, or the session.
   */
  public async beginWindowsHelloUnlock(
    gateKey: Buffer,
    expected: { profileId: string; slotId: string; epoch: number; passwordAccessDigest: string },
  ): Promise<UnlockResult> {
    this.pruneExpired();
    this.cancelAuthentications();
    this.unlockedWith = null;
    let gate: MasterGate;
    try {
      // The gate owns the released gate key from here on and erases it, also when it refuses.
      gate = await this.profile.openMasterGateWithKey(
        gateKey,
        (verified, profileId, passwordAccessDigest) => {
          const pointer = windowsHelloOf(this.parsePublic(verified));
          if (
            profileId !== expected.profileId ||
            passwordAccessDigest !== expected.passwordAccessDigest ||
            pointer?.slotId !== expected.slotId ||
            pointer.epoch !== expected.epoch
          ) {
            throw new VaultaError('AUTH_FAILED', WINDOWS_HELLO_MISMATCH);
          }
          if (Date.parse(pointer.validUntil) <= this.now()) {
            throw new VaultaError('AUTH_FAILED', WINDOWS_HELLO_EXPIRED);
          }
        },
        WINDOWS_HELLO_MISMATCH,
      );
    } catch (error) {
      this.profile.lock();
      throw error;
    }
    return this.continueAfterGate(gate, undefined, 'windows-hello');
  }

  /** How the session that just opened began; null when no unlock finished since the last call. */
  public takeUnlockMethod(): UnlockMethod | null {
    const method = this.unlockedWith;
    this.unlockedWith = null;
    return method;
  }

  /**
   * The factor steps after an opened gate: the code step when TOTP is on and no code came along,
   * otherwise the challenge of the registered keys, otherwise the session. Takes over `gate`.
   */
  private async continueAfterGate(
    opened: MasterGate,
    totpCode: string | undefined,
    method: UnlockMethod,
  ): Promise<UnlockResult> {
    let gate: MasterGate | null = opened;
    try {
      const publicData = this.parsePublic(opened.publicFactorData);
      if (publicData.totpEnabled && totpCode === undefined) {
        const result = this.awaitTotp(opened, publicData, method);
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
          opened,
          totpCode,
          method,
        );
        // The pending challenge owns the gate key from here on.
        gate = null;
        this.profile.lock();
        return result;
      }

      await opened.unlock();
      await this.verifyTotpGate(publicData, totpCode);
      this.unlockedWith = method;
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
    this.unlockedWith = null;
    const pending = this.pendingTotpUnlock;
    if (pending?.id !== pendingId) {
      // Not a failed attempt: the step ended (expiry, a lock, Windows) and nothing was guessed.
      throw new VaultaError(
        'LOCKED',
        `Die Codeabfrage ist abgelaufen. ${restartHint(this.lastTotpMethod)}`,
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
          pending.method,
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
            `Zu viele ungültige TOTP-Codes. ${restartHint(pending.method)}`,
            null,
            { cause: error },
          );
        }
        // A lock while the code was checked has already discarded the gate.
        keepPending = this.pendingTotpUnlock === pending;
        throw error;
      }
      this.unlockedWith = pending.method;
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
    this.unlockedWith = null;
    const pending = this.authentications.get(input.challengeId);
    if (pending === undefined)
      throw new VaultaError('AUTH_FAILED', 'Die Sicherheitsabfrage ist abgelaufen.');
    this.authentications.delete(input.challengeId);
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;

    try {
      const gate = pending.gate;
      if (gate === null)
        throw new VaultaError('AUTH_FAILED', 'Die Sicherheitsabfrage ist abgelaufen.');
      const response = input.response as AuthenticationResponseJSON;
      const key = pending.publicData.securityKeys.find(
        (candidate) =>
          candidate.credentialId === response.id && pending.allowedKeyIds.includes(candidate.keyId),
      );
      if (key === undefined)
        throw new VaultaError('AUTH_FAILED', 'Dieser Sicherheitsschlüssel ist nicht registriert.');

      const newCounter = await this.verifyAssertion(response, pending.challenge, key, false);

      if (key.mode === 'prf') {
        if (input.prfResult === undefined) {
          throw new VaultaError(
            'AUTH_FAILED',
            'Der Sicherheitsschlüssel liefert kein PRF-Geheimnis.',
          );
        }
        const secret = decodePrf(input.prfResult);
        try {
          await gate.unlock({ keyId: key.keyId, secret });
        } finally {
          secret.fill(0);
        }
      } else {
        await gate.unlock();
      }
      await this.verifyTotpGate(pending.publicData, pending.totpCode?.toString('utf8'));
      await this.storeCounter(key, newCounter);
      this.unlockedWith = pending.method;
      return { verified: true, unlocked: true };
    } catch (error) {
      this.profile.lock();
      throw error;
    } finally {
      pending.gate?.close();
      pending.totpCode?.fill(0);
    }
  }

  /**
   * Starts a direct unlock with a security key (ADR 0011): one challenge for every key with a
   * slot, UV required, each credential with its own PRF salt. The slots come from the header
   * before its MAC can be checked; `completeKeyUnlock` checks them against the authenticated data.
   */
  public async beginKeyUnlock(): Promise<KeyUnlockChallenge> {
    this.pruneExpired();
    this.cancelAuthentications();
    const unverified = await this.profile.readUnverifiedPublicFactorData();
    const publicData = this.parsePublic(unverified.publicFactorData);
    const slots = keySlotsOf(publicData);
    if (slots.length === 0) throw new VaultaError('NOT_FOUND', KEY_UNLOCK_NOT_SET_UP);
    const keys = slots.map((slot) => requireSlotKey(publicData, slot));
    const expiresAt = this.now() + PENDING_LIFETIME_MS;
    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      allowCredentials: keys.map((key) => ({ id: key.credentialId, transports: key.transports })),
      userVerification: 'required',
      timeout: 60_000,
    });
    const id = randomUUID();
    this.trackAuthentication({
      id,
      challenge: options.challenge,
      publicData: structuredClone(publicData),
      allowedKeyIds: keys.map((key) => key.keyId),
      gate: null,
      directUnlockProfileId: unverified.profileId,
      totpCode: null,
      method: 'key',
      expiresAt,
      timer: null,
    });
    return {
      challengeId: id,
      options,
      prfSalts: Object.fromEntries(slots.map((slot) => [slot.credentialId, slot.directSalt])),
    };
  }

  /**
   * Finishes a direct unlock: the assertion with UV releases the slot's kek, the slot the gate
   * key. No master password, no Argon2id, no TOTP (F1). Every failure is AUTH_FAILED and leaves
   * the slot in place.
   */
  public async completeKeyUnlock(
    input: CompleteKeyUnlockInput,
  ): Promise<WebAuthnAuthenticationResult> {
    this.pruneExpired();
    this.unlockedWith = null;
    const pending = this.authentications.get(input.challengeId);
    if (pending === undefined)
      throw new VaultaError('AUTH_FAILED', 'Die Sicherheitsabfrage ist abgelaufen.');
    this.authentications.delete(input.challengeId);
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;

    let directPrf: Buffer | null = null;
    let kek: Buffer | null = null;
    let additionalSecret: Buffer | null = null;
    let gate: MasterGate | null = null;
    try {
      const profileId = pending.directUnlockProfileId;
      if (profileId === null || pending.gate !== null)
        throw new VaultaError('AUTH_FAILED', 'Die Sicherheitsabfrage ist abgelaufen.');
      const response = input.response as AuthenticationResponseJSON;
      const slot = keySlotsOf(pending.publicData).find(
        (candidate) => candidate.credentialId === response.id,
      );
      if (slot === undefined) throw new VaultaError('AUTH_FAILED', KEY_UNLOCK_NOT_SET_UP);
      const key = requireSlotKey(pending.publicData, slot);
      const newCounter = await this.verifyAssertion(response, pending.challenge, key, true);
      if (input.prfResult === undefined)
        throw new VaultaError(
          'AUTH_FAILED',
          'Der Sicherheitsschlüssel liefert kein PRF-Geheimnis.',
        );

      directPrf = decodePrf(input.prfResult);
      const binding = slotBinding(profileId, slot);
      kek = deriveKeyUnlockKek(directPrf, Buffer.from(slot.directSalt, 'base64url'), binding);
      const released = unwrapForKeyUnlock(this.crypto, kek, slot.wrapped, binding);
      additionalSecret = released.additionalSecret;
      // The gate owns the released gate key from here on and erases it, also when it refuses.
      gate = await this.profile.openMasterGateWithKey(released.gateKey, (verified, current) => {
        const data = this.parsePublic(verified);
        if (
          current !== profileId ||
          !isDeepStrictEqual(
            keySlotsOf(data).find((candidate) => candidate.slotId === slot.slotId),
            slot,
          ) ||
          !isDeepStrictEqual(
            data.securityKeys.find((candidate) => candidate.keyId === key.keyId),
            key,
          )
        ) {
          throw new VaultaError('AUTH_FAILED', KEY_UNLOCK_NOT_SET_UP);
        }
      });
      await this.continueWithGate(
        gate,
        additionalSecret === null ? undefined : { keyId: key.keyId, secret: additionalSecret },
      );
      await this.storeCounter(key, newCounter);
      this.unlockedWith = 'key';
      return { verified: true, unlocked: true };
    } catch (error) {
      this.profile.lock();
      throw error;
    } finally {
      this.crypto.erase(directPrf);
      this.crypto.erase(kek);
      this.crypto.erase(additionalSecret);
      gate?.close();
      // A password gate sent here by mistake is discarded like the challenge it belonged to.
      pending.gate?.close();
    }
  }

  /**
   * Enabling direct unlock for a registered PRF key, step 1: master password again, then two
   * challenges for this key with UV required. The first evaluates PRF with the existing prfSalt,
   * the second with a new directSalt for the slot.
   */
  public async beginKeyUnlockEnrolment(input: {
    keyId: string;
    masterPassword: string;
  }): Promise<KeyUnlockEnrolmentStarted> {
    this.requireUnlocked();
    this.pruneExpired();
    if (!(await this.profile.verifyMasterPassword(input.masterPassword))) {
      throw new VaultaError('AUTH_FAILED', 'Das Master-Passwort ist ungültig.');
    }
    const publicData = await this.readPublic();
    const key = requireEnrolableKey(publicData, input.keyId);
    const allowCredentials = [{ id: key.credentialId, transports: key.transports }];
    const challengeOptions = () =>
      generateAuthenticationOptions({
        rpID: RP_ID,
        allowCredentials,
        userVerification: 'required',
        timeout: 60_000,
      });
    const first = await challengeOptions();
    const second = await challengeOptions();
    const directSalt = randomBytes(32).toString('base64url');
    const enrolmentId = randomUUID();
    this.keyUnlockEnrolments.set(enrolmentId, {
      id: enrolmentId,
      keyId: key.keyId,
      challenges: [first.challenge, second.challenge],
      directSalt,
      expiresAt: this.now() + PENDING_LIFETIME_MS,
    });
    return {
      enrolmentId,
      first: { options: first, prfSalt: publicData.prfSalt },
      second: { options: second, prfSalt: directSalt },
    };
  }

  /**
   * Step 2: both assertions must carry UV. The first PRF output must be the secret the key was
   * registered with, so the slot can satisfy the mandatory PRF wrap; the second derives the kek
   * that wraps the gate key and that secret. Intermediates are erased on every path.
   */
  public async completeKeyUnlockEnrolment(input: CompleteKeyUnlockEnrolmentInput): Promise<void> {
    this.requireUnlocked();
    this.pruneExpired();
    const pending = this.keyUnlockEnrolments.get(input.enrolmentId);
    if (pending === undefined)
      throw new VaultaError('AUTH_FAILED', 'Die Einrichtung ist abgelaufen.');
    this.keyUnlockEnrolments.delete(input.enrolmentId);

    const publicData = await this.readPublic();
    const key = requireEnrolableKey(publicData, pending.keyId);
    let additionalSecret: Buffer | null = null;
    let directPrf: Buffer | null = null;
    try {
      const firstCounter = await this.verifyAssertion(
        input.first.response as AuthenticationResponseJSON,
        pending.challenges[0],
        key,
        true,
        KEY_WITHOUT_PIN,
      );
      const secondCounter = await this.verifyAssertion(
        input.second.response as AuthenticationResponseJSON,
        pending.challenges[1],
        { ...key, counter: firstCounter },
        true,
        KEY_WITHOUT_PIN,
      );
      if (input.first.prfResult === undefined || input.second.prfResult === undefined)
        throw new VaultaError(
          'AUTH_FAILED',
          'Der Sicherheitsschlüssel liefert kein PRF-Geheimnis.',
        );
      additionalSecret = decodePrf(input.first.prfResult);
      directPrf = decodePrf(input.second.prfResult);
      if (!(await this.profile.verifyAdditionalKeySecret(key.keyId, additionalSecret))) {
        // A key registered before it had a PIN answers with UV from its other PRF secret.
        throw new VaultaError(
          'AUTH_FAILED',
          'Dieser Sicherheitsschlüssel wurde ohne PIN registriert. Entferne ihn und registriere ihn nach dem Einrichten einer PIN erneut.',
        );
      }
      // Always embedded: it opens this key's PRF wrap, which every unlock with a PRF key needs.
      const embedded = additionalSecret;
      const prf = directPrf;
      const slots = keySlotsOf(publicData);
      const slot = await this.profile.withMasterGateKey((gateKey, profileId): KeySlot => {
        const partial = {
          slotId: randomUUID(),
          keyId: key.keyId,
          credentialId: key.credentialId,
          directSalt: pending.directSalt,
          epoch: Math.max(0, ...slots.map((candidate) => candidate.epoch)) + 1,
        };
        const binding = slotBinding(profileId, partial);
        const kek = deriveKeyUnlockKek(prf, Buffer.from(pending.directSalt, 'base64url'), binding);
        try {
          return {
            ...partial,
            wrapped: wrapForKeyUnlock(this.crypto, kek, gateKey, embedded, binding),
          };
        } finally {
          this.crypto.erase(kek);
        }
      });
      await this.commitFactorState({
        namespace: FACTOR_NAMESPACE,
        expectedPublicFactorData: publicData,
        publicFactorData: withKeySlots(withCounter(publicData, key.keyId, secondCounter), [
          ...slots,
          slot,
        ]),
        protectedMetadata: await this.readProtected(),
      });
    } finally {
      this.crypto.erase(additionalSecret);
      this.crypto.erase(directPrf);
    }
  }

  /** Turns direct unlock off for one key. No master password: it only strengthens protection. */
  public async disableKeyUnlock(keyId: string): Promise<void> {
    this.requireUnlocked();
    const publicData = await this.readPublic();
    const slots = keySlotsOf(publicData);
    if (!slots.some((slot) => slot.keyId === keyId))
      throw new VaultaError('NOT_FOUND', KEY_UNLOCK_NOT_SET_UP);
    await this.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      publicFactorData: withKeySlots(
        publicData,
        slots.filter((slot) => slot.keyId !== keyId),
      ),
      protectedMetadata: await this.readProtected(),
    });
  }

  /**
   * A restored backup brings back the quick unlock it had when it was made: key slots and the
   * Windows Hello pointer. Both end with the restore (ADR 0011). Only a restored header that has
   * any costs one Argon2id run to open its gate.
   */
  public async removeQuickUnlockAfterRestore(masterPassword: string): Promise<void> {
    const unverified = await this.profile.readUnverifiedPublicFactorData();
    let hasQuickUnlock = true;
    try {
      hasQuickUnlock = this.parsePublic(unverified.publicFactorData).version === 2;
    } catch {
      // Unreadable: decide on the authenticated data below.
    }
    if (!hasQuickUnlock) return;
    const gate = await this.profile.openMasterGate(masterPassword);
    try {
      const publicData = this.parsePublic(gate.publicFactorData);
      if (publicData.version === 2)
        await gate.replacePublicFactorData(withQuickUnlock(publicData, [], null));
    } finally {
      gate.close();
    }
  }

  /**
   * The Windows Hello pointer and the profile ID of the current header, before its MAC can be
   * checked: only to find the device file while locked. The unlock checks the authenticated
   * pointer afterwards (`beginWindowsHelloUnlock`).
   */
  public async readUnverifiedWindowsHello(): Promise<{
    profileId: string;
    pointer: WindowsHelloPointer | null;
  }> {
    const unverified = await this.profile.readUnverifiedPublicFactorData();
    let pointer: WindowsHelloPointer | null = null;
    try {
      pointer = windowsHelloOf(this.parsePublic(unverified.publicFactorData));
    } catch {
      // Unreadable: no pointer; the unlock then reports that Windows Hello is not set up.
    }
    return { profileId: unverified.profileId, pointer };
  }

  /** The authenticated Windows Hello pointer of the unlocked session. */
  public async getWindowsHelloPointer(): Promise<WindowsHelloPointer | null> {
    this.requireUnlocked();
    return windowsHelloOf(await this.readPublic());
  }

  /** Sets or removes the pointer in one header write; false when nothing changed. */
  public async setWindowsHelloPointer(pointer: WindowsHelloPointer | null): Promise<boolean> {
    this.requireUnlocked();
    const publicData = await this.readPublic();
    if (isDeepStrictEqual(windowsHelloOf(publicData), pointer)) return false;
    await this.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      publicFactorData: withQuickUnlock(publicData, keySlotsOf(publicData), pointer),
      protectedMetadata: await this.readProtected(),
    });
    return true;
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
    await this.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: previousPublic,
      publicFactorData: withoutWindowsHello({ ...previousPublic, totpEnabled: true }),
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
    await this.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      publicFactorData: withoutWindowsHello({ ...publicData, totpEnabled: false }),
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
    const nextPublic = withoutWindowsHello({
      ...publicData,
      securityKeys: [...publicData.securityKeys, key],
    });
    const nextProtected: ProtectedFactorData = {
      ...protectedData,
      keyNames: { ...protectedData.keyNames, [pending.keyId]: pending.name },
    };

    try {
      await this.commitFactorState({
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
    await this.commitFactorState({
      namespace: FACTOR_NAMESPACE,
      expectedPublicFactorData: publicData,
      // A direct-unlock slot never outlives its key; Windows Hello ends with any key change.
      publicFactorData: withQuickUnlock(
        { ...publicData, securityKeys: remaining },
        keySlotsOf(publicData).filter((slot) => slot.keyId !== keyId),
        null,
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
    this.keyUnlockEnrolments.clear();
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

  private awaitTotp(
    gate: MasterGate,
    publicData: PublicFactorData,
    method: UnlockMethod,
  ): UnlockResult {
    const id = randomUUID();
    this.lastTotpMethod = method;
    const pending: PendingTotpUnlock = {
      id,
      gate,
      publicData: structuredClone(publicData),
      method,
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
    method: UnlockMethod,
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
    this.trackAuthentication({
      id,
      challenge: options.challenge,
      publicData: structuredClone(publicData),
      allowedKeyIds: keys.map((key) => key.keyId),
      gate,
      directUnlockProfileId: null,
      totpCode: totpCode === null || totpCode === undefined ? null : Buffer.from(totpCode, 'utf8'),
      method,
      expiresAt,
      timer: null,
    });
    return {
      status: 'security-key-required',
      challengeId: id,
      securityKeyOptions: {
        options,
        prfSalt: keys.some((key) => key.mode === 'prf') ? publicData.prfSalt : null,
      },
    };
  }

  /** Arms the expiry of a key challenge; lock, standby and a new unlock cancel it as well. */
  private trackAuthentication(pending: PendingAuthentication): void {
    pending.timer = this.setTimer(
      () => this.expireAuthentication(pending.id),
      Math.max(0, pending.expiresAt - this.now()),
    );
    pending.timer.unref?.();
    this.authentications.set(pending.id, pending);
  }

  /**
   * Verifies a key's assertion (origin, RP ID, signature, counter) and returns the new counter.
   * With `requireUserVerification` the UV flag of the signed authenticatorData must be set.
   */
  private async verifyAssertion(
    response: AuthenticationResponseJSON,
    expectedChallenge: string,
    key: SecurityKey,
    requireUserVerification: boolean,
    withoutPinMessage = 'Der Sicherheitsschlüssel wurde ohne seine PIN bestätigt.',
  ): Promise<number> {
    if (response.id !== key.credentialId)
      throw new VaultaError('AUTH_FAILED', 'Dieser Sicherheitsschlüssel ist nicht registriert.');
    if (requireUserVerification && !userVerified(response))
      throw new VaultaError('AUTH_FAILED', withoutPinMessage);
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
      expectedChallenge,
      expectedOrigin: this.getOrigin(),
      expectedRPID: RP_ID,
      credential,
      requireUserVerification,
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
    return verification.authenticationInfo.newCounter;
  }

  /** Many passkeys report the same signature counter every time (0): nothing to store then. */
  private async storeCounter(key: SecurityKey, newCounter: number): Promise<void> {
    if (newCounter === key.counter) return;
    const next = withCounter(await this.readPublic(), key.keyId, newCounter);
    assertStorable(next);
    await this.profile.setPublicFactorData(next);
  }

  /**
   * Opens the session from a gate a quick-unlock slot released (ADR 0011). A mandatory PRF wrap
   * opens only with the secret embedded in the slot; without it the profile refuses with
   * AUTH_FACTOR_REQUIRED. TOTP is not asked on this path (owner decision F1).
   */
  private async continueWithGate(
    gate: MasterGate,
    additionalKey: AdditionalUnlockKey | undefined,
  ): Promise<void> {
    await gate.unlock(additionalKey);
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

  /** Never stores factor data that parsePublic would reject on the next read. */
  private async commitFactorState(input: ProfileFactorStateUpdate): Promise<void> {
    assertStorable(input.publicFactorData);
    await this.profile.commitFactorState(input);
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
    for (const [id, pending] of this.keyUnlockEnrolments)
      if (pending.expiresAt <= now) this.keyUnlockEnrolments.delete(id);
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
    pending.gate?.close();
    pending.totpCode?.fill(0);
  }
}

function withCounter(data: PublicFactorData, keyId: string, counter: number): PublicFactorData {
  return {
    ...data,
    securityKeys: data.securityKeys.map((candidate) =>
      candidate.keyId === keyId ? { ...candidate, counter } : candidate,
    ),
  };
}

/** The schema guarantees a registered PRF key for every slot. */
function requireSlotKey(data: PublicFactorData, slot: KeySlot): SecurityKey {
  const key = data.securityKeys.find((candidate) => candidate.keyId === slot.keyId);
  if (key === undefined)
    throw new VaultaError('CORRUPT_DATA', 'Die Daten der Zusatzfaktoren wurden manipuliert.');
  return key;
}

function assertStorable(publicFactorData: unknown): void {
  if (!publicFactorSchema.safeParse(publicFactorData).success)
    throw new VaultaError('INTERNAL', 'Die Zusatzfaktoren konnten nicht gespeichert werden.');
}

function requireEnrolableKey(data: PublicFactorData, keyId: string): SecurityKey {
  const key = data.securityKeys.find((candidate) => candidate.keyId === keyId);
  if (key === undefined)
    throw new VaultaError('NOT_FOUND', 'Der Sicherheitsschlüssel wurde nicht gefunden.');
  if (key.mode !== 'prf')
    throw new VaultaError(
      'INVALID_INPUT',
      'Nur ein Sicherheitsschlüssel mit PRF-Erweiterung kann Kryptris direkt entsperren.',
    );
  if (keySlotsOf(data).some((slot) => slot.keyId === keyId))
    throw new VaultaError(
      'CONFLICT',
      'Dieser Sicherheitsschlüssel entsperrt Kryptris bereits direkt.',
    );
  if (keySlotsOf(data).length >= MAX_KEY_SLOTS)
    throw new VaultaError(
      'CONFLICT',
      `Höchstens ${MAX_KEY_SLOTS} Sicherheitsschlüssel können Kryptris direkt entsperren. Schalte die Direktentsperrung für einen anderen Schlüssel aus.`,
    );
  return key;
}

function slotBinding(
  profileId: string,
  slot: Pick<KeySlot, 'keyId' | 'credentialId' | 'slotId' | 'epoch'>,
): KeyUnlockSlotBinding {
  return {
    profileId,
    keyId: slot.keyId,
    credentialId: slot.credentialId,
    slotId: slot.slotId,
    epoch: slot.epoch,
  };
}

/** The UV flag (bit 2) of the authenticatorData; the signature over it is checked separately. */
function userVerified(response: AuthenticationResponseJSON): boolean {
  const inner: unknown = (response as { response?: unknown }).response;
  if (typeof inner !== 'object' || inner === null) return false;
  const encoded: unknown = (inner as { authenticatorData?: unknown }).authenticatorData;
  if (typeof encoded !== 'string') return false;
  const flags = Buffer.from(encoded, 'base64url')[32];
  return flags !== undefined && (flags & 0x04) !== 0;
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
