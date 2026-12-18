import path from 'node:path';

import { WINDOWS_HELLO_AVAILABLE } from '../../shared/features.generated';
import { reportDiagnostic } from '../diagnostics/diagnostics';

/**
 * Windows Hello for the quick unlock (ADR 0011): the calls of the native module, behind an
 * interface that the tests and the e2e build replace with a fake. The module is the only native
 * code of Kryptris; main loads it on first use, only when WINDOWS_HELLO_AVAILABLE is on and
 * Kryptris runs on Windows (ADR 0004, ADR 0010). This file is the only one in src/ that names it.
 */

/** The codes the native module rejects with; anything else becomes 'unknown-error'. */
const ERROR_CODES = [
  'not-supported',
  'not-found',
  'user-canceled',
  'user-prefers-password',
  'already-exists',
  'security-device-locked',
  'unknown-error',
  'timeout',
  'invalid-argument',
] as const;

const HRESULT_CODE = /^windows-error:0x[0-9a-f]{8}$/u;

export type WindowsHelloErrorCode = (typeof ERROR_CODES)[number] | `windows-error:0x${string}`;

/** A failed Windows Hello call. The message is the code only, never data. */
export class WindowsHelloError extends Error {
  public constructor(public readonly code: WindowsHelloErrorCode) {
    super(code);
    this.name = 'WindowsHelloError';
  }
}

export function toWindowsHelloError(error: unknown): WindowsHelloError {
  if (error instanceof WindowsHelloError) return error;
  const message = error instanceof Error ? error.message : '';
  const known = (ERROR_CODES as readonly string[]).includes(message) || HRESULT_CODE.test(message);
  return new WindowsHelloError(known ? (message as WindowsHelloErrorCode) : 'unknown-error');
}

/** `KeyCredentialAttestationStatus`; only 'success' is accepted (ADR 0011, allowlist). */
export type WindowsHelloAttestation =
  'success' | 'not-supported' | 'temporary-failure' | 'unknown-error';

const ATTESTATIONS: readonly WindowsHelloAttestation[] = [
  'success',
  'not-supported',
  'temporary-failure',
  'unknown-error',
];

export interface WindowsHelloAdapter {
  /** Windows Hello is set up for this Windows account. Never rejects. */
  isSupported(): Promise<boolean>;
  /** A Remote Desktop session (`GetSystemMetrics(SM_REMOTESESSION)`). */
  isRemoteSession(): boolean;
  /** Creates or replaces the key `name` (Hello prompt); the public key as SPKI (DER). */
  create(
    name: string,
    window: Buffer | null,
  ): Promise<{ spki: Buffer; attestation: WindowsHelloAttestation }>;
  /** The public key (SPKI) of an existing key, without a prompt. */
  open(name: string): Promise<Buffer>;
  /** The signature of `challenge` with the key `name` (Hello prompt). */
  sign(name: string, challenge: Buffer, window: Buffer | null): Promise<Buffer>;
  delete(name: string): Promise<void>;
  /**
   * Cancels every call made before it (an open prompt included, also one not yet started); each
   * rejects with 'user-canceled'. Quitting and locking use it, so that they never wait for a prompt.
   */
  cancelAll(): void;
}

/** The exports of the native module (native/kryptris-native/src/hello.rs). */
interface NativeModule {
  helloIsSupported(): Promise<boolean>;
  helloIsRemoteSession(): boolean;
  helloCreate(name: string, window?: Buffer): Promise<{ spki: Buffer; attestationStatus: string }>;
  helloOpen(name: string): Promise<Buffer>;
  helloSign(name: string, challenge: Buffer, window: Buffer): Promise<Buffer>;
  helloDelete(name: string): Promise<void>;
  helloCancelAll(): void;
}

const NATIVE_FUNCTIONS = [
  'helloIsSupported',
  'helloIsRemoteSession',
  'helloCreate',
  'helloOpen',
  'helloSign',
  'helloDelete',
  'helloCancelAll',
] as const;

/** Where electron-builder puts the module: resources/native/ next to app.asar. */
export const NATIVE_MODULE_FILE = 'kryptris_native.node';

function isNativeModule(value: unknown): value is NativeModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    NATIVE_FUNCTIONS.every((name) => typeof (value as Record<string, unknown>)[name] === 'function')
  );
}

function requireBuffer(value: unknown): Buffer {
  if (!Buffer.isBuffer(value) || value.length === 0) throw new WindowsHelloError('unknown-error');
  return value;
}

async function call<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toWindowsHelloError(error);
  }
}

/** Wraps the loaded module: every rejection becomes a WindowsHelloError, every result is checked. */
export function adaptNativeModule(native: NativeModule): WindowsHelloAdapter {
  const empty = Buffer.alloc(0);
  return {
    isSupported: () =>
      native.helloIsSupported().then(
        (value) => value === true,
        () => false,
      ),
    isRemoteSession: () => {
      try {
        return native.helloIsRemoteSession() !== false;
      } catch {
        // Unknown counts as remote: the unlock is refused rather than allowed.
        return true;
      }
    },
    create: (name, window) =>
      call(async () => {
        const created = await native.helloCreate(name, window ?? empty);
        const attestation = ATTESTATIONS.find((status) => status === created.attestationStatus);
        return { spki: requireBuffer(created.spki), attestation: attestation ?? 'unknown-error' };
      }),
    open: (name) => call(async () => requireBuffer(await native.helloOpen(name))),
    sign: (name, challenge, window) =>
      call(async () => requireBuffer(await native.helloSign(name, challenge, window ?? empty))),
    delete: (name) => call(() => native.helloDelete(name)),
    cancelAll: () => {
      try {
        native.helloCancelAll();
      } catch {
        // Best effort: without it, a call ends at its own time limit.
      }
    },
  };
}

export interface WindowsHelloLoaderOptions {
  available?: boolean;
  platform?: NodeJS.Platform;
  /** Electron's process.resourcesPath. */
  resourcesPath?: string;
  /** process.dlopen; a test passes its own. */
  dlopen?: (module: { exports: unknown }, filename: string) => void;
}

/**
 * The adapter of the native module, loaded on the first call and cached, failure included. Null
 * when the feature is off, outside Windows, or when the module cannot be loaded; then only Windows
 * Hello is missing, Kryptris itself works as before.
 */
export function createWindowsHelloLoader(
  options: WindowsHelloLoaderOptions = {},
): () => WindowsHelloAdapter | null {
  let loaded: { adapter: WindowsHelloAdapter | null } | null = null;
  return () => {
    if (loaded !== null) return loaded.adapter;
    if (!(options.available ?? WINDOWS_HELLO_AVAILABLE)) return null;
    if ((options.platform ?? process.platform) !== 'win32') return null;
    loaded = { adapter: null };
    try {
      const resourcesPath = options.resourcesPath ?? process.resourcesPath;
      const module = { exports: {} as unknown };
      const dlopen = options.dlopen ?? ((target, file) => process.dlopen(target, file));
      dlopen(module, path.join(resourcesPath, 'native', NATIVE_MODULE_FILE));
      if (!isNativeModule(module.exports)) {
        reportDiagnostic('windows-hello.load', undefined, { reason: 'missing-exports' });
        return null;
      }
      loaded.adapter = adaptNativeModule(module.exports);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      reportDiagnostic('windows-hello.load', undefined, {
        reason: typeof code === 'string' ? code : 'load-failed',
      });
    }
    return loaded.adapter;
  };
}
