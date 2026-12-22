import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import {
  WINDOWS_HELLO_MAX_ATTEMPTS,
  WINDOWS_HELLO_VALIDITY_DAYS,
  WINDOWS_HELLO_VALIDITY_MS,
  type UnlockResult,
  type WindowsHelloStatus,
} from '../../shared/models';
import { storedTimestampSchema } from '../../shared/schemas';
import { reportDiagnostic } from '../diagnostics/diagnostics';
import type { WindowsHelloError } from '../native/windows-hello';
import { toWindowsHelloError, type WindowsHelloAdapter } from '../native/windows-hello';
import { CryptoService } from '../security/crypto-service';
import {
  HELLO_CHALLENGE_BYTES,
  deriveHelloKek,
  unwrapForHello,
  verifyHelloSignature,
  wrapForHello,
  type WindowsHelloBinding,
} from '../security/windows-hello-wrap';
import { AtomicFileWriter } from '../storage/atomic-file';
import type { FactorService, UnlockMethod } from './factor-service';
import type { ProfileService } from './profile-service';

// Shared with the renderer, which names them on the lock screen (ADR 0013).
export { WINDOWS_HELLO_MAX_ATTEMPTS, WINDOWS_HELLO_VALIDITY_MS };
/** How long the status keeps Windows' answer whether Windows Hello is set up. */
const SUPPORTED_CACHE_MS = 30_000;

const DEVICE_FILE = /^windows-hello-([A-Za-z0-9-]{1,64})\.json$/u;
const PROFILE_ID = /^[A-Za-z0-9-]{1,64}$/u;
const base64Schema = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/u);

/** The device file (ADR 0011): no secret in plain text, never in a backup, never roaming. */
const deviceFileSchema = z
  .object({
    version: z.literal(1),
    profileId: z.string().regex(PROFILE_ID),
    slotId: z.string().uuid(),
    epoch: z.number().int().positive(),
    credentialName: z.string().min(1).max(128),
    challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    publicKeySha256: z.string().regex(/^[0-9a-f]{64}$/u),
    /** The header's password fields at enrolment; part of the AAD, compared at the gate. */
    passwordAccessDigest: z.string().regex(/^[0-9a-f]{64}$/u),
    wrapped: z
      .object({
        algorithm: z.literal('AES-256-GCM'),
        nonce: base64Schema.length(16),
        ciphertext: base64Schema.length(44),
        tag: base64Schema.length(24),
      })
      .strict(),
    attempts: z.number().int().min(0).max(1_000),
    createdAt: storedTimestampSchema,
  })
  .strict();

type DeviceFile = z.infer<typeof deviceFileSchema>;

/**
 * A device file that exists but cannot be used now: locked by another program, damaged or from
 * another version. Unlike a missing one, it never ends the enrolment on its own.
 */
const UNREADABLE = 'unreadable';

/** Main's refusals of Windows Hello, read when they are thrown (ADR 0013). */
function helloText() {
  return messages().errors.windowsHello;
}

/** The remote-session refusal; the lock screen shows the same text before a prompt. */
function remoteSession(): VaultaError {
  return new VaultaError('CONFLICT', messages().windowsHello.remoteSession);
}

export interface QuickUnlockServiceOptions {
  factors: FactorService;
  profile: Pick<
    ProfileService,
    'verifyMasterPassword' | 'withMasterGateKey' | 'passwordAccessDigest'
  >;
  /** The native adapter, or null when Windows Hello is not available in this build or on this PC. */
  loadAdapter: () => WindowsHelloAdapter | null;
  /** `%LOCALAPPDATA%\<data folder name>\device`; null without LOCALAPPDATA: no Windows Hello. */
  deviceDir: string | null;
  /** HELLO_CREDENTIAL_PREFIX of the build variant. */
  credentialPrefix: string;
  now?: () => number;
}

/**
 * The quick unlock with Windows Hello (ADR 0011, part 2): enrolment, the unlock up to the opened
 * gate, the device file and every way the enrolment ends. The controller serialises the calls
 * and owns the authentication session; the header pointer belongs to the FactorService.
 */
export class QuickUnlockService {
  private readonly factors: FactorService;
  private readonly profile: QuickUnlockServiceOptions['profile'];
  private readonly loadAdapter: () => WindowsHelloAdapter | null;
  private readonly deviceDir: string | null;
  private readonly credentialPrefix: string;
  private readonly now: () => number;
  private readonly crypto = new CryptoService();
  private readonly writer = new AtomicFileWriter();
  private supportedCache: { at: number; value: boolean } | null = null;
  /** Raised by cancelPrompts: an enrolment or unlock that began before asks for no new prompt. */
  private cancelGeneration = 0;

  public constructor(options: QuickUnlockServiceOptions) {
    this.factors = options.factors;
    this.profile = options.profile;
    this.loadAdapter = options.loadAdapter;
    this.deviceDir = options.deviceDir;
    this.credentialPrefix = options.credentialPrefix;
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Enrolment from an unlocked session with the master password entered again: a new Hello key,
   * the TPM attestation (allowlist: success only), one signature checked as RSASSA-PKCS1-v1_5,
   * the gate key wrapped under a kek from that signature. Device file first, header pointer
   * second; if the header fails, file and key are removed again. `assertAuthorized` throws once
   * the session that started the enrolment has ended; it is checked after every prompt and before
   * each write, so a later session never commits it.
   */
  public async enable(
    masterPassword: string,
    window: () => Buffer | null,
    assertAuthorized: () => void,
  ): Promise<void> {
    if (!(await this.profile.verifyMasterPassword(masterPassword))) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.invalid);
    }
    const adapter = this.requireAdapter();
    if (adapter.isRemoteSession()) throw remoteSession();
    if (!(await adapter.isSupported()))
      throw VaultaError.from('NOT_FOUND', helloText().notInAccount);

    const assertNotCancelled = this.cancelCheck();
    const previous = await this.factors.getWindowsHelloPointer();
    const { profileId } = await this.factors.readUnverifiedWindowsHello();
    const name = this.credentialName(profileId);
    const slotId = randomUUID();
    const epoch = (previous?.epoch ?? 0) + 1;
    const challenge = randomBytes(HELLO_CHALLENGE_BYTES);
    let signature: Buffer | null = null;
    let created = false;
    try {
      assertNotCancelled();
      const { spki, attestation } = await adapter.create(name, window()).catch((error: unknown) => {
        throw helloFailure(error, 'create');
      });
      created = true;
      assertAuthorized();
      if (attestation !== 'success') {
        reportDiagnostic('windows-hello.failed', undefined, {
          reason: `attestation:${attestation}`,
        });
        throw VaultaError.from(
          'CONFLICT',
          attestation === 'temporary-failure' ? helloText().tpmPending : helloText().noTpm,
        );
      }
      assertNotCancelled();
      signature = await adapter.sign(name, challenge, window()).catch((error: unknown) => {
        throw helloFailure(error, 'sign');
      });
      assertAuthorized();
      if (!verifyHelloSignature(spki, challenge, signature)) {
        reportDiagnostic('windows-hello.failed', undefined, { reason: 'signature-scheme' });
        throw VaultaError.from('CONFLICT', helloText().unsupportedWindows);
      }
      const passwordAccessDigest = await this.profile.passwordAccessDigest();
      const binding: WindowsHelloBinding = { profileId, slotId, epoch, passwordAccessDigest };
      const releasedSignature = signature;
      const wrapped = await this.profile.withMasterGateKey((gateKey, currentProfileId) => {
        assertAuthorized();
        if (currentProfileId !== profileId) {
          throw VaultaError.from('CONFLICT', helloText().profileReplaced);
        }
        const kek = deriveHelloKek(releasedSignature, challenge, binding);
        try {
          return wrapForHello(this.crypto, kek, gateKey, binding);
        } finally {
          this.crypto.erase(kek);
        }
      });
      assertAuthorized();
      await this.writeDeviceFile({
        version: 1,
        profileId,
        slotId,
        epoch,
        credentialName: name,
        challenge: challenge.toString('base64url'),
        publicKeySha256: createHash('sha256').update(spki).digest('hex'),
        passwordAccessDigest,
        wrapped,
        attempts: 0,
        createdAt: new Date(this.now()).toISOString(),
      });
      try {
        assertAuthorized();
        await this.factors.setWindowsHelloPointer({
          slotId,
          epoch,
          validUntil: new Date(this.now() + WINDOWS_HELLO_VALIDITY_MS).toISOString(),
        });
      } catch (error) {
        await this.removeDeviceFile(profileId);
        throw error;
      }
      created = false;
    } catch (error) {
      throw error instanceof WindowsHelloFailure ? error.toVaultaError() : error;
    } finally {
      this.crypto.erase(signature);
      this.crypto.erase(challenge);
      if (created) await this.deleteCredential(adapter, profileId);
    }
  }

  /**
   * The unlock up to the opened gate (steps 2–7 of ADR 0011). Every Windows Hello result other
   * than success counts towards the pause: the counter goes up before the prompt and back to 0
   * once the gate opened. Device file and key are removed only when the cause lies on this PC for
   * sure: the key is missing or replaced, or the wrap does not open. The AAD takes every value
   * from the device file, the password digest included, so an edited profile.json cannot break
   * the wrap; the gate compares that digest with the authenticated header and refuses instead.
   */
  public async unlock(window: () => Buffer | null): Promise<UnlockResult> {
    const adapter = this.loadAdapter();
    if (adapter === null || this.deviceDir === null)
      throw VaultaError.from('NOT_FOUND', helloText().notSetUp);
    if (adapter.isRemoteSession()) throw remoteSession();
    const assertNotCancelled = this.cancelCheck();

    const { profileId, pointer } = await this.factors.readUnverifiedWindowsHello();
    const device = await this.readDeviceFile(profileId);
    if (device === UNREADABLE) {
      throw VaultaError.from('INTERNAL', helloText().deviceUnreadable);
    }
    if (device === null || pointer?.slotId !== device.slotId || pointer.epoch !== device.epoch) {
      throw VaultaError.from('NOT_FOUND', helloText().notSetUp);
    }
    if (device.attempts >= WINDOWS_HELLO_MAX_ATTEMPTS) {
      throw new VaultaError(
        'AUTH_RATE_LIMITED',
        messages().windowsHello.tooManyAttempts(WINDOWS_HELLO_MAX_ATTEMPTS),
        helloText().passwordAction,
      );
    }
    // Not yet authenticated; the authenticated value is checked again once the gate opens.
    if (Date.parse(pointer.validUntil) <= this.now()) {
      throw new VaultaError(
        'AUTH_RATE_LIMITED',
        messages().windowsHello.expired(WINDOWS_HELLO_VALIDITY_DAYS),
        helloText().passwordAction,
      );
    }

    const name = this.credentialName(profileId);
    await this.writeDeviceFile({ ...device, attempts: device.attempts + 1 });
    let signature: Buffer | null = null;
    let kek: Buffer | null = null;
    try {
      assertNotCancelled();
      const spki = await adapter.open(name).catch((error: unknown) => {
        throw helloFailure(error, 'open');
      });
      if (createHash('sha256').update(spki).digest('hex') !== device.publicKeySha256) {
        await this.forget(profileId, adapter);
        throw VaultaError.from('AUTH_FAILED', helloText().removed);
      }
      const challenge = Buffer.from(device.challenge, 'base64url');
      assertNotCancelled();
      signature = await adapter.sign(name, challenge, window()).catch((error: unknown) => {
        throw helloFailure(error, 'sign');
      });
      // A signature that does not verify says nothing about the device file: refuse, keep it.
      if (!verifyHelloSignature(spki, challenge, signature)) {
        reportDiagnostic('windows-hello.failed', undefined, { reason: 'signature-scheme' });
        throw VaultaError.from('CONFLICT', helloText().unsupportedWindows);
      }
      const binding: WindowsHelloBinding = {
        profileId,
        slotId: device.slotId,
        epoch: device.epoch,
        passwordAccessDigest: device.passwordAccessDigest,
      };
      kek = deriveHelloKek(signature, challenge, binding);
      let gateKey: Buffer;
      try {
        gateKey = unwrapForHello(this.crypto, kek, device.wrapped, binding);
      } catch (error) {
        await this.forget(profileId, adapter);
        throw VaultaError.from('AUTH_FAILED', helloText().removed, { cause: error });
      }
      // The gate takes the key over; it erases it on every path.
      const result = await this.factors.beginWindowsHelloUnlock(gateKey, binding);
      await this.writeDeviceFile({ ...device, attempts: 0 }).catch((error: unknown) => {
        reportDiagnostic('windows-hello.failed', error, { reason: 'attempts-reset' });
      });
      return result;
    } catch (error) {
      if (
        error instanceof WindowsHelloFailure &&
        error.failure.code === 'not-found' &&
        error.step === 'open'
      ) {
        // OpenAsync found no key of this name, and the device file is local: the key is really
        // gone (PIN reset, TPM cleared). A not-found of another step only counts as an attempt.
        await this.forget(profileId, adapter);
        throw VaultaError.from('NOT_FOUND', helloText().removed, { cause: error });
      }
      throw error instanceof WindowsHelloFailure ? error.toVaultaError() : error;
    } finally {
      this.crypto.erase(signature);
      this.crypto.erase(kek);
    }
  }

  /**
   * Bookkeeping in the unlocked session after every unlock. One that began with the master
   * password extends `validUntil` by 7 days and resets the counter. A pointer without a matching
   * device file (removed while locked), a device file without a pointer, or an enrolment for
   * other password fields than the header's now (the password changed in another copy of the
   * profile) is removed. A device file that exists but cannot be read leaves everything as it
   * is. Returns whether an enrolment was removed, for the audit log.
   */
  public async afterUnlock(method: UnlockMethod): Promise<boolean> {
    const pointer = await this.factors.getWindowsHelloPointer();
    const { profileId } = await this.factors.readUnverifiedWindowsHello();
    const device = this.deviceDir === null ? null : await this.readDeviceFile(profileId);
    if (device === UNREADABLE) {
      reportDiagnostic('windows-hello.failed', undefined, { reason: 'device-unreadable' });
      return false;
    }
    if (pointer === null && device === null) return false;
    if (
      pointer?.slotId !== device?.slotId ||
      pointer?.epoch !== device?.epoch ||
      device?.passwordAccessDigest !== (await this.profile.passwordAccessDigest())
    ) {
      await this.factors.setWindowsHelloPointer(null);
      await this.forget(profileId, this.loadAdapter());
      return true;
    }
    if (method === 'password' && pointer !== null && device !== null) {
      await this.factors.setWindowsHelloPointer({
        ...pointer,
        validUntil: new Date(this.now() + WINDOWS_HELLO_VALIDITY_MS).toISOString(),
      });
      if (device.attempts !== 0) await this.writeDeviceFile({ ...device, attempts: 0 });
    }
    return false;
  }

  /**
   * What the lock screen and the settings show. `authenticated` reads the pointer through the MAC
   * (unlocked session); otherwise the header is read unchecked, which only decides whether the
   * button is offered. Never shows a prompt; with no adapter, Windows Hello is unsupported.
   */
  public async status(authenticated: boolean): Promise<WindowsHelloStatus> {
    const adapter = this.loadAdapter();
    const supported =
      adapter !== null && this.deviceDir !== null && (await this.isSupported(adapter));
    const { profileId, pointer: unverified } = await this.factors.readUnverifiedWindowsHello();
    const pointer = authenticated ? await this.factors.getWindowsHelloPointer() : unverified;
    const device = this.deviceDir === null ? null : await this.readDeviceFile(profileId);
    // An unreadable file still counts as enrolled: the unlock then says why it cannot be used.
    const enrolled =
      pointer !== null &&
      device !== null &&
      (device === UNREADABLE ||
        (device.slotId === pointer.slotId && device.epoch === pointer.epoch));
    if (!enrolled) return { supported, enrolled: false, validUntil: null, paused: 'none' };
    let paused: WindowsHelloStatus['paused'] = 'none';
    if (device !== UNREADABLE && device.attempts >= WINDOWS_HELLO_MAX_ATTEMPTS) {
      paused = 'too-many-attempts';
    } else if (Date.parse(pointer.validUntil) <= this.now()) {
      paused = 'expired';
    } else if (adapter?.isRemoteSession() === true) {
      paused = 'remote-session';
    }
    return { supported, enrolled: true, validUntil: pointer.validUntil, paused };
  }

  /**
   * `isSupported` asks Windows (up to 10 s); every state update reads the status, so the answer is
   * kept for a short while. Enrolment and unlock ask Windows themselves.
   */
  private async isSupported(adapter: WindowsHelloAdapter): Promise<boolean> {
    const now = this.now();
    if (this.supportedCache === null || now - this.supportedCache.at >= SUPPORTED_CACHE_MS) {
      this.supportedCache = { at: now, value: await adapter.isSupported() };
    }
    return this.supportedCache.value;
  }

  /**
   * Ends the enrolment of the unlocked profile: pointer, device file, Hello key. Returns whether
   * there was one. Used by "Windows Hello ausschalten" and by every invalidation in the session.
   */
  public async disable(): Promise<boolean> {
    const pointer = await this.factors.getWindowsHelloPointer();
    const { profileId } = await this.factors.readUnverifiedWindowsHello();
    const device = this.deviceDir === null ? null : await this.readDeviceFile(profileId);
    if (pointer !== null) await this.factors.setWindowsHelloPointer(null);
    // An unreadable device file is removed too: this ends the enrolment whatever its state.
    if (device !== null || pointer !== null) await this.forget(profileId, this.loadAdapter());
    return device !== null || pointer !== null;
  }

  /**
   * Removes every device file of this build's folder and the Hello key of each (a new profile, a
   * discarded setup, a restored backup). The keys are named from the file names, which carry only
   * a profile ID; a name inside a file is never used.
   */
  public async forgetAll(): Promise<void> {
    if (this.deviceDir === null) return;
    const entries = await readdir(this.deviceDir).catch(() => [] as string[]);
    const adapter = this.loadAdapter();
    for (const entry of entries) {
      const profileId = DEVICE_FILE.exec(entry)?.[1];
      if (profileId !== undefined) await this.forget(profileId, adapter);
    }
  }

  /**
   * Ends an open Windows Hello prompt, and keeps a running enrolment or unlock from opening the
   * next one; only when a call runs, so the module is loaded already.
   */
  public cancelPrompts(): void {
    this.cancelGeneration += 1;
    this.loadAdapter()?.cancelAll();
  }

  /** Throws CANCELLED once cancelPrompts ran after this call; checked before every prompt. */
  private cancelCheck(): () => void {
    const generation = this.cancelGeneration;
    return () => {
      if (this.cancelGeneration !== generation) {
        throw VaultaError.from('CANCELLED', helloText().cancelled);
      }
    };
  }

  /** Device file first, then the key; a key that is already gone is fine. */
  private async forget(profileId: string, adapter: WindowsHelloAdapter | null): Promise<void> {
    await this.removeDeviceFile(profileId);
    if (adapter !== null) await this.deleteCredential(adapter, profileId);
  }

  private async deleteCredential(adapter: WindowsHelloAdapter, profileId: string): Promise<void> {
    try {
      await adapter.delete(this.credentialName(profileId));
    } catch (error) {
      const code = toWindowsHelloError(error).code;
      if (code !== 'not-found')
        reportDiagnostic('windows-hello.failed', undefined, { reason: code });
    }
  }

  private requireAdapter(): WindowsHelloAdapter {
    const adapter = this.loadAdapter();
    if (adapter === null || this.deviceDir === null)
      throw VaultaError.from('NOT_FOUND', helloText().notAvailable);
    return adapter;
  }

  /** Always computed from the build's prefix and the profile ID, never read from a file. */
  private credentialName(profileId: string): string {
    if (!PROFILE_ID.test(profileId)) throw VaultaError.from('CORRUPT_DATA', helloText().notSetUp);
    return `${this.credentialPrefix}${profileId}`;
  }

  private devicePath(profileId: string): string {
    if (this.deviceDir === null || !PROFILE_ID.test(profileId))
      throw VaultaError.from('NOT_FOUND', helloText().notSetUp);
    return path.join(this.deviceDir, `windows-hello-${profileId}.json`);
  }

  /**
   * The device file of this profile; null only when there is none. A write that was interrupted
   * between the writer's two renames left only the previous generation, which is taken back
   * first. Any other failure (a locked file, damaged or foreign content) is UNREADABLE.
   */
  private async readDeviceFile(profileId: string): Promise<DeviceFile | null | typeof UNREADABLE> {
    const file = this.devicePath(profileId);
    let raw: string;
    try {
      raw = await this.writer.readCommitted(file, async () => readFile(file, 'utf8'));
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : UNREADABLE;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return UNREADABLE;
    }
    const result = deviceFileSchema.safeParse(parsed);
    if (!result.success || result.data.profileId !== profileId) return UNREADABLE;
    if (result.data.credentialName !== this.credentialName(profileId)) return UNREADABLE;
    return result.data;
  }

  private async writeDeviceFile(device: DeviceFile): Promise<void> {
    await this.writer.writeFile(
      this.devicePath(device.profileId),
      Buffer.from(`${JSON.stringify(device, null, 2)}\n`, 'utf8'),
    );
  }

  private async removeDeviceFile(profileId: string): Promise<void> {
    if (this.deviceDir === null) return;
    const file = this.devicePath(profileId);
    await rm(file, { force: true });
    await rm(`${file}.previous`, { force: true });
  }
}

/** A Windows Hello call that failed, with the step it failed in, until it is shown to the user. */
class WindowsHelloFailure extends Error {
  public constructor(
    public readonly failure: WindowsHelloError,
    public readonly step: 'create' | 'open' | 'sign',
  ) {
    super(failure.code, { cause: failure });
    this.name = 'WindowsHelloFailure';
  }

  public toVaultaError(): VaultaError {
    const code = this.failure.code;
    switch (code) {
      case 'user-canceled':
        return VaultaError.from('CANCELLED', helloText().cancelled, { cause: this });
      case 'user-prefers-password':
        return VaultaError.from('CANCELLED', helloText().cancelledForPassword, { cause: this });
      case 'not-supported':
        return VaultaError.from('NOT_FOUND', helloText().notInAccount, { cause: this });
      case 'security-device-locked':
        return VaultaError.from('AUTH_FAILED', helloText().securityChipLocked, { cause: this });
      case 'timeout':
        return VaultaError.from(
          this.step === 'open' ? 'INTERNAL' : 'AUTH_FAILED',
          helloText().timeout,
          { cause: this },
        );
      default:
        return VaultaError.from(
          this.step === 'open' ? 'INTERNAL' : 'AUTH_FAILED',
          this.step === 'create' ? helloText().setupFailed : helloText().notConfirmed,
          { cause: this },
        );
    }
  }
}

/** Logs the code only and keeps the step for the message. */
function helloFailure(error: unknown, step: 'create' | 'open' | 'sign'): WindowsHelloFailure {
  const failure = toWindowsHelloError(error);
  if (failure.code !== 'user-canceled' && failure.code !== 'not-found') {
    reportDiagnostic('windows-hello.failed', undefined, { reason: `${step}:${failure.code}` });
  }
  return new WindowsHelloFailure(failure, step);
}
