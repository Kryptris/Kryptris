import type * as HashWasm from 'hash-wasm';
import type * as WorkerThreads from 'node:worker_threads';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import { VaultaError } from '../../src/shared/errors';

interface WorkerDataRecord {
  parallelism: number;
  iterations: number;
  memorySize: number;
  hashLength: number;
}

const control = vi.hoisted(() => ({
  spawned: [] as WorkerDataRecord[],
  /** Replaces the worker script for the next spawns (failure injection). */
  script: null as string | null,
  /** Makes the Worker constructor throw, before or after it took over the transfer list. */
  refuseThread: null as 'before-hand-over' | 'after-hand-over' | null,
  /** Emitted as the worker's 'error' right after the spawn, before it can go online. */
  errorBeforeOnline: null as Error | null,
  /** Every argon2id call made in this thread (the test's reference calls included). */
  inProcessCalls: [] as Array<{
    password: unknown;
    salt: unknown;
    parallelism: number;
    iterations: number;
    memorySize: number;
    hashLength: number;
    outputType: unknown;
  }>,
  /** While set, an argon2id call in this thread fails. */
  failInProcess: false,
  /** While set, hash-wasm cannot be loaded in this thread. */
  failImport: false,
}));

vi.mock('node:worker_threads', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerThreads>();
  class ObservedWorker extends original.Worker {
    public constructor(file: string | URL, options: WorkerThreads.WorkerOptions = {}) {
      if (control.refuseThread !== null) {
        if (control.refuseThread === 'after-hand-over') {
          // Node moves the transfer list into the worker's port before it starts the thread.
          for (const buffer of options.transferList ?? []) {
            structuredClone(buffer, { transfer: [buffer as ArrayBuffer] });
          }
        }
        throw Object.assign(new Error('EAGAIN'), { code: 'ERR_WORKER_INIT_FAILED' });
      }
      const data = options.workerData as WorkerDataRecord;
      if (control.script === null) super(file, options);
      else super(control.script, { ...options, eval: true });
      control.spawned.push({
        parallelism: data.parallelism,
        iterations: data.iterations,
        memorySize: data.memorySize,
        hashLength: data.hashLength,
      });
      const early = control.errorBeforeOnline;
      // After the caller attached its listeners, before the thread can report 'online'.
      if (early !== null) queueMicrotask(() => this.emit('error', early));
    }
  }
  return { ...original, default: { ...original, Worker: ObservedWorker }, Worker: ObservedWorker };
});

// Only this thread's hash-wasm is observed; the worker thread loads the real module itself.
vi.mock('hash-wasm', async (importOriginal) => {
  const original = await importOriginal<typeof HashWasm>();
  const argon2id: typeof original.argon2id = (options) => {
    control.inProcessCalls.push({ ...options } as (typeof control.inProcessCalls)[number]);
    if (control.failInProcess) return Promise.reject(new RangeError('out of memory'));
    return original.argon2id(options);
  };
  return {
    ...original,
    get argon2id() {
      if (control.failImport) throw new Error("Cannot find module 'hash-wasm'");
      return argon2id;
    },
  };
});

const { argon2id } = await import('hash-wasm');
const { FALLBACK_HINT_DELAY_MS, KeyDerivationService, setDerivationFallbackListener } =
  await import('../../src/main/security/key-derivation');

const TEST_PARAMETERS = {
  algorithm: 'argon2id' as const,
  memorySizeKiB: 64,
  iterations: 1,
  parallelism: 1,
  hashLength: 32 as const,
};
const PASSWORD = 'ein langes Testpasswort';

function testDerivation(timeoutMs?: number) {
  return new KeyDerivationService({
    parameters: TEST_PARAMETERS,
    allowUnsafeParametersForTests: true,
    ...(timeoutMs === undefined ? {} : { derivationTimeoutMs: timeoutMs }),
  });
}

async function reference(password: string, salt: Buffer): Promise<Buffer> {
  const key = Buffer.from(
    await argon2id({
      password,
      salt,
      parallelism: 1,
      iterations: 1,
      memorySize: 64,
      hashLength: 32,
      outputType: 'binary',
    }),
  );
  control.inProcessCalls.length = 0;
  return key;
}

const notices: unknown[] = [];

afterEach(() => {
  control.script = null;
  control.refuseThread = null;
  control.errorBeforeOnline = null;
  control.failInProcess = false;
  control.failImport = false;
  control.spawned.length = 0;
  control.inProcessCalls.length = 0;
  notices.length = 0;
  setDerivationFallbackListener(null);
  vi.useRealTimers();
});

const START_FAILURES: Array<[string, () => void, string | null]> = [
  [
    'der Worker-Konstruktor vor der Übergabe wirft',
    () => {
      control.refuseThread = 'before-hand-over';
    },
    'ERR_WORKER_INIT_FAILED',
  ],
  [
    'der Worker-Konstruktor nach der Übergabe wirft',
    () => {
      control.refuseThread = 'after-hand-over';
    },
    'ERR_WORKER_INIT_FAILED',
  ],
  [
    'der Worker vor online scheitert',
    () => {
      control.script = 'process.exit(1);';
      control.errorBeforeOnline = Object.assign(new Error('init'), {
        code: 'ERR_WORKER_INIT_FAILED',
      });
    },
    'ERR_WORKER_INIT_FAILED',
  ],
  [
    'die Worker-Datei fehlt',
    () => {
      control.script = "require('/nirgends/argon2-worker.cjs');";
    },
    'MODULE_NOT_FOUND',
  ],
  [
    'hash-wasm im Worker fehlt',
    () => {
      control.script = "require('hash-wasm-fehlt');";
    },
    'MODULE_NOT_FOUND',
  ],
  [
    'die Worker-Datei beschädigt ist',
    () => {
      control.script = 'const = ;';
    },
    null,
  ],
];

describe('Schlüsselableitung im Hauptprozess, wenn der Worker nicht startet', () => {
  it.each(START_FAILURES)(
    'liefert denselben Schlüssel und meldet es genau einmal, wenn %s',
    async (_label, arrange, code) => {
      setDerivationFallbackListener((notice) => notices.push(notice));
      const salt = Buffer.alloc(16, 5);
      const expected = await reference(PASSWORD, salt);
      arrange();
      const derived = await testDerivation().derive(PASSWORD, salt);
      expect(derived.equals(expected)).toBe(true);
      expect(notices).toEqual([{ code }]);
      expect(control.inProcessCalls).toHaveLength(1);
    },
  );

  it('verwendet exakt die Parameter des Workers und löscht Passwort und Salt danach', async () => {
    const salt = Buffer.alloc(16, 5);
    const parameters = { ...TEST_PARAMETERS, memorySizeKiB: 256, iterations: 3, parallelism: 2 };
    await testDerivation().derive(PASSWORD, salt, parameters);
    const [workerData] = control.spawned;

    control.refuseThread = 'before-hand-over';
    await testDerivation().derive(PASSWORD, salt, parameters);
    const [call] = control.inProcessCalls;
    expect(call).toMatchObject({ ...workerData, outputType: 'binary' });
    // The copies handed to hash-wasm are erased; the caller's salt is untouched.
    expect(Buffer.from(call?.password as Uint8Array).toString('hex')).toBe(
      '00'.repeat(Buffer.byteLength(PASSWORD, 'utf8')),
    );
    expect(Buffer.from(call?.salt as Uint8Array).toString('hex')).toBe('00'.repeat(16));
    expect(salt.equals(Buffer.alloc(16, 5))).toBe(true);
  });

  it('meldet den Hinweis, bevor der Hauptprozess rechnet, und lässt ihm Zeit dafür', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const callsAtHint: number[] = [];
    setDerivationFallbackListener(() => callsAtHint.push(control.inProcessCalls.length));
    control.refuseThread = 'before-hand-over';
    const pending = testDerivation().derive(PASSWORD, Buffer.alloc(16, 5));
    // The real event loop: vi.waitUntil would advance the fake clock.
    while (callsAtHint.length === 0) await new Promise((resolve) => setImmediate(resolve));
    expect(callsAtHint).toEqual([0]);
    await vi.advanceTimersByTimeAsync(FALLBACK_HINT_DELAY_MS - 1);
    expect(control.inProcessCalls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await expect(pending).resolves.toHaveLength(32);
    expect(control.inProcessCalls).toHaveLength(1);
    expect(FALLBACK_HINT_DELAY_MS).toBe(50);
  });

  it('versucht bei der nächsten Ableitung wieder den Worker', async () => {
    const derivation = testDerivation();
    control.refuseThread = 'before-hand-over';
    await derivation.derive(PASSWORD, Buffer.alloc(16, 5));
    control.refuseThread = null;
    await derivation.derive(PASSWORD, Buffer.alloc(16, 5));
    expect(control.spawned).toHaveLength(1);
    expect(control.inProcessCalls).toHaveLength(1);
  });

  it('meldet einen gescheiterten Rückfall als internen Fehler', async () => {
    control.refuseThread = 'before-hand-over';
    control.failInProcess = true;
    const failure = await testDerivation()
      .derive(PASSWORD, Buffer.alloc(16, 5))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(VaultaError);
    expect(failure).toMatchObject({
      code: 'INTERNAL',
      message: 'Die Schlüsselableitung konnte nicht ausgeführt werden.',
    });
  });

  it('rät zur Neuinstallation, wenn auch hash-wasm im Hauptprozess fehlt', async () => {
    control.refuseThread = 'before-hand-over';
    control.failImport = true;
    await expect(testDerivation().derive(PASSWORD, Buffer.alloc(16, 5))).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'Eine Programmkomponente von Kryptris konnte nicht geladen werden.',
      action: 'Installiere Kryptris neu; die Installation ist unvollständig oder wurde verändert.',
    });
  });

  it('läuft weiter, wenn der Hinweis selbst scheitert', async () => {
    setDerivationFallbackListener(() => {
      throw new Error('Fenster geschlossen');
    });
    control.refuseThread = 'before-hand-over';
    await expect(testDerivation().derive(PASSWORD, Buffer.alloc(16, 5))).resolves.toHaveLength(32);
  });

  it('entfernt nur den eigenen Hinweisempfänger', () => {
    const first = vi.fn();
    const second = vi.fn();
    const removeFirst = setDerivationFallbackListener(first);
    setDerivationFallbackListener(second);
    removeFirst();
    control.refuseThread = 'before-hand-over';
    return testDerivation()
      .derive(PASSWORD, Buffer.alloc(16, 5))
      .then(() => {
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
      });
  });
});

describe('Kein Rückfall, wenn der Worker lief', () => {
  it('behält die Zeitüberschreitung bei', async () => {
    setDerivationFallbackListener((notice) => notices.push(notice));
    control.script = 'setInterval(() => {}, 1000);';
    await expect(testDerivation(300).derive(PASSWORD, Buffer.alloc(16, 5))).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
    });
    expect(notices).toHaveLength(0);
    expect(control.inProcessCalls).toHaveLength(0);
  });

  it('behält den Absturz mitten in der Ableitung bei', async () => {
    setDerivationFallbackListener((notice) => notices.push(notice));
    control.script =
      "setTimeout(() => { throw new RangeError('WebAssembly.Memory(): could not allocate memory'); }, 20);";
    await expect(testDerivation().derive(PASSWORD, Buffer.alloc(16, 5))).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'Die Schlüsselableitung konnte nicht ausgeführt werden.',
    });
    expect(notices).toHaveLength(0);
    expect(control.inProcessCalls).toHaveLength(0);
  });

  it('rechnet auf dem normalen Weg im Worker', async () => {
    setDerivationFallbackListener((notice) => notices.push(notice));
    const salt = Buffer.alloc(16, 5);
    const expected = await reference(PASSWORD, salt);
    const derived = await testDerivation().derive(PASSWORD, salt);
    expect(derived.equals(expected)).toBe(true);
    expect(control.spawned).toHaveLength(1);
    expect(control.inProcessCalls).toHaveLength(0);
    expect(notices).toHaveLength(0);
  });
});

describe('Fehlerprotokoll der Schlüsselableitung', () => {
  function recordAreas(): string[] {
    const areas: string[] = [];
    const record = (area: string, error?: unknown) => {
      const code = (error as { code?: unknown } | undefined)?.code;
      areas.push(typeof code === 'string' ? `${area}:${code}` : area);
    };
    installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: record });
    return areas;
  }

  afterEach(() => {
    installDiagnosticSink(null);
  });

  it('schreibt einen Rückfall, eine Zeitüberschreitung und einen Absturz je einmal auf', async () => {
    const areas = recordAreas();
    control.refuseThread = 'before-hand-over';
    await testDerivation().derive(PASSWORD, Buffer.alloc(16, 5));
    control.refuseThread = null;
    control.script = 'setInterval(() => {}, 1000);';
    await expect(testDerivation(300).derive(PASSWORD, Buffer.alloc(16, 5))).rejects.toThrow();
    control.script =
      "setTimeout(() => { throw new RangeError('WebAssembly.Memory(): could not allocate memory'); }, 20);";
    await expect(testDerivation().derive(PASSWORD, Buffer.alloc(16, 5))).rejects.toThrow();
    expect(areas).toEqual([
      'derivation.worker-start:ERR_WORKER_INIT_FAILED',
      'derivation.timeout',
      'derivation.failed',
    ]);
  });
});
