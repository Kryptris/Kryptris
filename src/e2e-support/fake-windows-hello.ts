import {
  constants,
  createHash,
  createPublicKey,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto';

import {
  WindowsHelloError,
  type WindowsHelloAdapter,
  type WindowsHelloAttestation,
  type WindowsHelloErrorCode,
} from '../main/native/windows-hello';
import { FAKE_ADAPTER_MARKER } from './index';

/**
 * A Windows Hello in software for tests and the e2e-flags build (ADR 0011): RSA-2048 keys in
 * memory, signatures with RSASSA-PKCS1-v1_5 and SHA-256 like Windows, and switches for every
 * answer the real one can give. Never part of a release build (FAKE_ADAPTER_MARKER).
 */
export class FakeWindowsHello implements WindowsHelloAdapter {
  public readonly marker = FAKE_ADAPTER_MARKER;
  public supported = true;
  public remoteSession = false;
  public attestation: WindowsHelloAttestation = 'success';
  /** 'pss' stands in for a Windows that signs with RSA-PSS, which the enrolment must refuse. */
  public scheme: 'pkcs1' | 'pss' = 'pkcs1';
  /** The answers of the next prompts (create or sign), oldest first; empty means success. */
  public readonly nextPromptResults: WindowsHelloErrorCode[] = [];
  /** Prompts stay open until releasePrompts() or cancelAll(), like a dialog nobody answers. */
  public holdPrompts = false;
  /** Every call with its key name, in order; never a challenge or a signature. */
  public readonly calls: string[] = [];
  /** The windows the prompts were shown for (null without a window). */
  public readonly promptWindows: Array<Buffer | null> = [];
  private readonly keys = new Map<string, KeyObject>();
  private held: Array<{ resolve: () => void; reject: (error: WindowsHelloError) => void }> = [];

  public isSupported(): Promise<boolean> {
    this.calls.push('isSupported');
    return Promise.resolve(this.supported);
  }

  public isRemoteSession(): boolean {
    this.calls.push('isRemoteSession');
    return this.remoteSession;
  }

  public create(
    name: string,
    window: Buffer | null,
  ): Promise<{ spki: Buffer; attestation: WindowsHelloAttestation }> {
    this.calls.push(`create:${name}`);
    this.promptWindows.push(window);
    return this.prompt().then(() => {
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      this.keys.set(name, privateKey);
      return { spki: this.spki(privateKey), attestation: this.attestation };
    });
  }

  public open(name: string): Promise<Buffer> {
    this.calls.push(`open:${name}`);
    if (!this.supported) return Promise.reject(new WindowsHelloError('not-supported'));
    const key = this.keys.get(name);
    if (key === undefined) return Promise.reject(new WindowsHelloError('not-found'));
    return Promise.resolve(this.spki(key));
  }

  public sign(name: string, challenge: Buffer, window: Buffer | null): Promise<Buffer> {
    this.calls.push(`sign:${name}`);
    this.promptWindows.push(window);
    const key = this.keys.get(name);
    if (key === undefined) return Promise.reject(new WindowsHelloError('not-found'));
    return this.prompt().then(() =>
      this.scheme === 'pkcs1'
        ? sign('sha256', challenge, key)
        : sign('sha256', challenge, { key, padding: constants.RSA_PKCS1_PSS_PADDING }),
    );
  }

  public delete(name: string): Promise<void> {
    this.calls.push(`delete:${name}`);
    if (!this.keys.delete(name)) return Promise.reject(new WindowsHelloError('not-found'));
    return Promise.resolve();
  }

  public cancelAll(): void {
    this.calls.push('cancelAll');
    for (const prompt of this.held.splice(0)) prompt.reject(new WindowsHelloError('user-canceled'));
  }

  /** Answers the prompts held open by holdPrompts. */
  public releasePrompts(): void {
    for (const prompt of this.held.splice(0)) prompt.resolve();
  }

  /** Whether a key of that name exists, as `KeyCredentialManager.OpenAsync` would find it. */
  public hasKey(name: string): boolean {
    return this.keys.has(name);
  }

  /** What a reset Windows PIN or a removed Hello does: the key is gone. */
  public removeKey(name: string): void {
    this.keys.delete(name);
  }

  /** Another process replaced the key under the same name. */
  public replaceKey(name: string): void {
    this.keys.set(name, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey);
  }

  /** The public key fingerprint, for checks that must not see the key itself. */
  public fingerprint(name: string): string | null {
    const key = this.keys.get(name);
    return key === undefined ? null : createHash('sha256').update(this.spki(key)).digest('hex');
  }

  private prompt(): Promise<void> {
    const answer = (): Promise<void> => {
      const result = this.nextPromptResults.shift();
      return result === undefined
        ? Promise.resolve()
        : Promise.reject(new WindowsHelloError(result));
    };
    if (!this.holdPrompts) return answer();
    return new Promise<void>((resolve, reject) => {
      this.held.push({ resolve, reject });
    }).then(answer);
  }

  private spki(privateKey: KeyObject): Buffer {
    return createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  }
}

/**
 * The Windows Hello of the e2e-flags build (src/main/e2e-adapters.generated.ts). The Playwright
 * specs drive it from main through `globalThis.kryptrisFakeWindowsHello`.
 */
export function createE2EWindowsHello(): WindowsHelloAdapter {
  const fake = new FakeWindowsHello();
  (globalThis as { kryptrisFakeWindowsHello?: FakeWindowsHello }).kryptrisFakeWindowsHello = fake;
  return fake;
}
