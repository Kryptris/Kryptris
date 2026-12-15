import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';

import type * as HashWasm from 'hash-wasm';

import { VaultaError } from '../../shared/errors';
import { reportDiagnostic } from '../diagnostics/diagnostics';

export const PRODUCT_ARGON2_MEMORY_KIB = 256 * 1024;
export const PRODUCT_ARGON2_TARGET_MS = 1_000;
const PRODUCT_ARGON2_MAX_ITERATIONS = 8;
const PRODUCT_ARGON2_MAX_MEMORY_KIB = 512 * 1024;
const PRODUCT_ARGON2_MAX_PARALLELISM = 4;

export interface Argon2idParameters {
  algorithm: 'argon2id';
  memorySizeKiB: number;
  iterations: number;
  parallelism: number;
  hashLength: 32;
}

export const PRODUCT_ARGON2ID_PARAMETERS: Readonly<Argon2idParameters> = Object.freeze({
  algorithm: 'argon2id',
  memorySizeKiB: PRODUCT_ARGON2_MEMORY_KIB,
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
});

export interface KeyDerivationServiceOptions {
  parameters?: Argon2idParameters;
  /** Must only be enabled in automated tests. */
  allowUnsafeParametersForTests?: boolean;
  /** Deterministic calibration hook for automated tests. */
  calibrationProbe?: (parameters: Argon2idParameters) => Promise<number>;
  targetDurationMs?: number;
  /** How long one derivation may take before its worker is stopped; shorter only in tests. */
  derivationTimeoutMs?: number;
}

/** A derivation takes about a second; one that has not answered after a minute is stuck. */
export const DERIVATION_TIMEOUT_MS = 60_000;

const ARGON2_WORKER_PATH = path.join(__dirname, 'argon2-worker.cjs');

/**
 * At most one derivation runs at a time in the whole process. Argon2id therefore never holds more
 * than one memory matrix, whichever services or IPC calls derive concurrently.
 */
let derivationQueue: Promise<void> = Promise.resolve();

interface TimedDerivation {
  derived: Buffer;
  /** Duration of the Argon2id call alone, measured inside the worker. */
  elapsedMs: number;
}

function derivationFailed(cause: unknown): VaultaError {
  reportDiagnostic('derivation.failed', cause);
  return new VaultaError(
    'INTERNAL',
    'Die Schlüsselableitung konnte nicht ausgeführt werden.',
    'Schließe speicherintensive Programme und versuche es erneut.',
    { cause },
  );
}

function componentMissing(cause: unknown): VaultaError {
  reportDiagnostic('derivation.failed', cause);
  return new VaultaError(
    'INTERNAL',
    'Eine Programmkomponente von Kryptris konnte nicht geladen werden.',
    'Installiere Kryptris neu; die Installation ist unvollständig oder wurde verändert.',
    { cause },
  );
}

/**
 * A worker that fails before it went online, or whose file or module cannot be found or parsed,
 * never started the derivation. Node reports a missing or broken module after the worker went
 * online, so the code decides. Any other error happened during the derivation.
 */
function isLoadFailure(error: unknown, beforeOnline: boolean): boolean {
  if (beforeOnline) return true;
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  return (
    code === 'MODULE_NOT_FOUND' ||
    code === 'ERR_MODULE_NOT_FOUND' ||
    code === 'ERR_WORKER_PATH' ||
    code === 'ERR_WORKER_INIT_FAILED' ||
    name === 'SyntaxError'
  );
}

/** The worker could not be started or loaded: the derivation never began. */
class WorkerStartFailure extends Error {
  public constructor(cause: unknown) {
    super('Argon2id worker could not be started', { cause });
    this.name = 'WorkerStartFailure';
  }
}

export interface DerivationFallbackNotice {
  /** Node error code of the start failure, such as ERR_WORKER_INIT_FAILED; never a message. */
  readonly code: string | null;
}

let fallbackListener: ((notice: DerivationFallbackNotice) => void) | null = null;

/**
 * Main shows a hint before a derivation runs in this thread. Returns a function that removes
 * the listener again, unless another one has replaced it meanwhile.
 */
export function setDerivationFallbackListener(
  listener: ((notice: DerivationFallbackNotice) => void) | null,
): () => void {
  fallbackListener = listener;
  return () => {
    if (fallbackListener === listener) fallbackListener = null;
  };
}

/** Lets the hint leave for the window before the in-process derivation blocks this thread. */
export const FALLBACK_HINT_DELAY_MS = 50;

/**
 * The same hash-wasm call with the same parameters as argon2-worker.cjs, in this thread. It is
 * the fallback for a worker that cannot start, and blocks the main process for about one
 * derivation: the timeout cannot interrupt it.
 */
async function deriveInProcess(
  password: string,
  salt: Buffer,
  parameters: Argon2idParameters,
): Promise<TimedDerivation> {
  let argon2id: typeof HashWasm.argon2id;
  try {
    ({ argon2id } = await import('hash-wasm'));
  } catch (error) {
    throw componentMissing(error);
  }
  // Dedicated, unpooled copies that this function erases, as the worker path does.
  const passwordBytes = new Uint8Array(Buffer.byteLength(password, 'utf8'));
  Buffer.from(passwordBytes.buffer).write(password, 'utf8');
  const saltBytes = Uint8Array.from(salt);
  try {
    // Only the Argon2id call is timed, as in the worker: calibration uses this duration.
    const startedAt = performance.now();
    const hash = await argon2id({
      password: passwordBytes,
      salt: saltBytes,
      parallelism: parameters.parallelism,
      iterations: parameters.iterations,
      memorySize: parameters.memorySizeKiB,
      hashLength: parameters.hashLength,
      outputType: 'binary',
    });
    const elapsedMs = performance.now() - startedAt;
    const derived = Buffer.alloc(hash.byteLength);
    derived.set(hash);
    hash.fill(0);
    if (derived.byteLength !== parameters.hashLength) {
      derived.fill(0);
      throw new Error('Unexpected Argon2id result length');
    }
    return { derived, elapsedMs };
  } catch (error) {
    throw derivationFailed(error);
  } finally {
    passwordBytes.fill(0);
    saltBytes.fill(0);
  }
}

function derivationTimedOut(): VaultaError {
  reportDiagnostic('derivation.timeout');
  return new VaultaError(
    'INTERNAL',
    'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
    'Versuche es erneut. Falls das wiederholt passiert, starte Kryptris neu.',
  );
}

/** Accepts only the reply of argon2-worker.cjs; anything else is never used as a key. */
function readWorkerReply(message: unknown, hashLength: number): TimedDerivation | null {
  if (typeof message !== 'object' || message === null) return null;
  const { derived, elapsedMs } = message as { derived?: unknown; elapsedMs?: unknown };
  if (!(derived instanceof Uint8Array)) return null;
  if (derived.byteLength !== hashLength || typeof elapsedMs !== 'number') {
    derived.fill(0);
    return null;
  }
  // Wraps the transferred memory without copying: the caller owns and erases the only copy.
  return {
    derived: Buffer.from(derived.buffer, derived.byteOffset, derived.byteLength),
    elapsedMs,
  };
}

/**
 * Runs exactly one Argon2id derivation in its own worker thread, so that the main process stays
 * responsive meanwhile. The result is delivered only once the worker has exited: by then its
 * WebAssembly memory and its copy of the password are released. A worker that has not answered
 * within `timeoutMs` is stopped and the derivation rejected, so that the queue moves on.
 */
function deriveInWorker(
  password: string,
  salt: Buffer,
  parameters: Argon2idParameters,
  timeoutMs: number,
): Promise<TimedDerivation> {
  return new Promise<TimedDerivation>((resolve, reject) => {
    // Dedicated, unpooled buffers: they are moved into the worker, not copied.
    const passwordBytes = new Uint8Array(Buffer.byteLength(password, 'utf8'));
    Buffer.from(passwordBytes.buffer).write(password, 'utf8');
    const saltBytes = Uint8Array.from(salt);

    let worker: Worker;
    try {
      worker = new Worker(ARGON2_WORKER_PATH, {
        workerData: {
          password: passwordBytes,
          salt: saltBytes,
          parallelism: parameters.parallelism,
          iterations: parameters.iterations,
          memorySize: parameters.memorySizeKiB,
          hashLength: parameters.hashLength,
        },
        transferList: [passwordBytes.buffer, saltBytes.buffer],
      });
    } catch (error) {
      // A thread that fails to start has already taken the buffers over: the view is then
      // detached, and filling it would throw instead of reporting the failure.
      if (passwordBytes.byteLength > 0) passwordBytes.fill(0);
      reject(new WorkerStartFailure(error));
      return;
    }

    let result: TimedDerivation | null = null;
    let failure: unknown = null;
    let timedOut = false;
    let online = false;
    let loadFailed = false;
    const watchdog = setTimeout(() => {
      timedOut = true;
      void worker.terminate();
      reject(derivationTimedOut());
    }, timeoutMs);
    worker.once('message', (message: unknown) => {
      result = readWorkerReply(message, parameters.hashLength);
      if (result === null) failure = new Error('Unexpected Argon2id worker reply');
      void worker.terminate();
    });
    worker.once('online', () => {
      online = true;
    });
    worker.on('error', (error) => {
      if (failure === null) loadFailed = isLoadFailure(error, !online);
      failure ??= error;
    });
    worker.once('exit', (code) => {
      clearTimeout(watchdog);
      if (timedOut) {
        // A key that arrives after the timeout is never used.
        result?.derived.fill(0);
        return;
      }
      if (result !== null) {
        resolve(result);
      } else if (loadFailed) {
        reject(new WorkerStartFailure(failure));
      } else {
        reject(derivationFailed(failure ?? new Error(`Argon2id worker exited with code ${code}`)));
      }
    });
  });
}

function validateInteger(value: number, minimum: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new VaultaError('INVALID_INPUT', `${label} ist ungültig.`);
  }
}

export class KeyDerivationService {
  public readonly parameters: Argon2idParameters;
  private readonly allowUnsafeParametersForTests: boolean;
  private readonly calibrationProbe: (parameters: Argon2idParameters) => Promise<number>;
  private readonly targetDurationMs: number;
  private readonly derivationTimeoutMs: number;
  private readonly calibrateOnDemand: boolean;
  private calibration: Promise<Argon2idParameters> | null = null;

  public constructor(options: KeyDerivationServiceOptions = {}) {
    this.parameters = options.parameters ?? { ...PRODUCT_ARGON2ID_PARAMETERS };
    this.allowUnsafeParametersForTests = options.allowUnsafeParametersForTests === true;
    this.calibrateOnDemand = options.parameters === undefined;
    this.targetDurationMs = options.targetDurationMs ?? PRODUCT_ARGON2_TARGET_MS;
    this.derivationTimeoutMs = options.derivationTimeoutMs ?? DERIVATION_TIMEOUT_MS;
    this.calibrationProbe =
      options.calibrationProbe ?? ((parameters) => this.measureSingleIteration(parameters));
    this.validateParameters(this.parameters);
    if (!Number.isFinite(this.targetDurationMs) || this.targetDurationMs < 100) {
      throw new VaultaError('INVALID_INPUT', 'Die Argon2id-Zieldauer ist ungültig.');
    }
  }

  /**
   * Measures this device once and chooses a stored iteration count close to the product target.
   * An explicitly injected parameter set is treated as already calibrated (primarily for tests).
   */
  public async calibrate(): Promise<Argon2idParameters> {
    if (!this.calibrateOnDemand) return { ...this.parameters };
    const calibration = (this.calibration ??= this.runCalibration());
    try {
      return { ...(await calibration) };
    } catch (error) {
      // A failed measurement is not a result: the next call measures again.
      if (this.calibration === calibration) this.calibration = null;
      throw error;
    }
  }

  public async derive(
    password: string,
    salt: Buffer,
    parameters: Argon2idParameters = this.parameters,
  ): Promise<Buffer> {
    return (await this.deriveTimed(password, salt, parameters)).derived;
  }

  public validateParameters(parameters: Argon2idParameters): void {
    if (parameters.algorithm !== 'argon2id' || parameters.hashLength !== 32) {
      throw new VaultaError('INVALID_INPUT', 'Die Argon2id-Parameter werden nicht unterstützt.');
    }
    validateInteger(parameters.memorySizeKiB, 8, 'Der Argon2id-Speicherbedarf');
    validateInteger(parameters.iterations, 1, 'Die Argon2id-Iterationszahl');
    validateInteger(parameters.parallelism, 1, 'Die Argon2id-Parallelität');

    if (
      parameters.memorySizeKiB < PRODUCT_ARGON2_MEMORY_KIB &&
      !this.allowUnsafeParametersForTests
    ) {
      throw new VaultaError(
        'INVALID_INPUT',
        'Produktive Argon2id-Parameter müssen mindestens 256 MiB Speicher verwenden.',
      );
    }
    if (
      parameters.memorySizeKiB > PRODUCT_ARGON2_MAX_MEMORY_KIB ||
      parameters.iterations > PRODUCT_ARGON2_MAX_ITERATIONS ||
      parameters.parallelism > PRODUCT_ARGON2_MAX_PARALLELISM
    ) {
      throw new VaultaError(
        'INVALID_INPUT',
        'Die Argon2id-Parameter überschreiten die unterstützten Sicherheitsgrenzen.',
      );
    }
  }

  private async runCalibration(): Promise<Argon2idParameters> {
    const probeParameters: Argon2idParameters = {
      ...this.parameters,
      memorySizeKiB: Math.max(this.parameters.memorySizeKiB, PRODUCT_ARGON2_MEMORY_KIB),
      iterations: 1,
    };
    let elapsedMs: number;
    try {
      elapsedMs = await this.calibrationProbe(probeParameters);
    } catch (error) {
      // A derivation that could not run is reported as that, not as a failed authentication.
      if (error instanceof VaultaError && error.code === 'INTERNAL') throw error;
      throw new VaultaError(
        'AUTH_FAILED',
        'Das Gerät konnte die sichere Argon2id-Kalibrierung mit 256 MiB nicht zuverlässig ausführen.',
        'Schließe speicherintensive Programme und versuche die Einrichtung erneut.',
        { cause: error },
      );
    }
    if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
      throw new VaultaError('INVALID_INPUT', 'Die Argon2id-Kalibrierung lieferte kein Ergebnis.');
    }
    const iterations = Math.min(
      PRODUCT_ARGON2_MAX_ITERATIONS,
      Math.max(1, Math.round(this.targetDurationMs / elapsedMs)),
    );
    const calibrated = { ...probeParameters, iterations };
    this.validateParameters(calibrated);
    return calibrated;
  }

  private async deriveTimed(
    password: string,
    salt: Buffer,
    parameters: Argon2idParameters,
  ): Promise<TimedDerivation> {
    if (password.length === 0) {
      throw new VaultaError('INVALID_INPUT', 'Das Master-Passwort darf nicht leer sein.');
    }
    if (salt.length < 16) {
      throw new VaultaError('INVALID_INPUT', 'Der Argon2id-Salt ist zu kurz.');
    }
    this.validateParameters(parameters);

    const run = derivationQueue.then(() =>
      deriveInWorker(password, salt, parameters, this.derivationTimeoutMs).catch((error: unknown) =>
        this.deriveAfterStartFailure(error, password, salt, parameters),
      ),
    );
    derivationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * A worker that cannot start or load does not end the derivation: it runs once in this thread,
   * inside the same queue slot, after main had a moment to show the hint. A timeout or a worker
   * that failed after it started keeps its error. The next derivation tries the worker again.
   */
  private async deriveAfterStartFailure(
    error: unknown,
    password: string,
    salt: Buffer,
    parameters: Argon2idParameters,
  ): Promise<TimedDerivation> {
    if (!(error instanceof WorkerStartFailure)) throw error;
    reportDiagnostic('derivation.worker-start', error.cause);
    const code = (error.cause as { code?: unknown } | null | undefined)?.code;
    try {
      fallbackListener?.({ code: typeof code === 'string' ? code : null });
    } catch {
      // The hint is optional; the derivation is not.
    }
    await new Promise((resolve) => setTimeout(resolve, FALLBACK_HINT_DELAY_MS));
    // The same parameters as for the worker, checked again: the fallback never weakens them.
    this.validateParameters(parameters);
    return deriveInProcess(password, salt, parameters);
  }

  private async measureSingleIteration(parameters: Argon2idParameters): Promise<number> {
    const salt = randomBytes(16);
    let derived: Buffer | null = null;
    try {
      const timed = await this.deriveTimed('vaulta-calibration-probe-v1', salt, parameters);
      derived = timed.derived;
      // The worker's own Argon2id time: queueing, thread start and module load are not part of
      // it. runCalibration rejects a value that is not a positive finite number.
      return timed.elapsedMs;
    } finally {
      salt.fill(0);
      derived?.fill(0);
    }
  }
}
