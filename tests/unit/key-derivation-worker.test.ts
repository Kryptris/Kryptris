import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import type * as WorkerThreads from 'node:worker_threads';

import { argon2id } from 'hash-wasm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VaultaError } from '../../src/shared/errors';

interface SpawnRecord {
  file: string;
  workerData: {
    password: Uint8Array;
    salt: Uint8Array;
    parallelism: number;
    iterations: number;
    memorySize: number;
    hashLength: number;
  };
  transferred: number;
  passwordBytesAtSpawn: string;
  aliveAtSpawn: number;
  /** Everything the worker posted, as received by the main thread. */
  replies: unknown[];
  spawnedAt: number;
  exitedAt: number;
}

const control = vi.hoisted(() => ({
  spawned: [] as SpawnRecord[],
  alive: 0,
  /** Replaces the worker script for the next spawns (failure and timing injection). */
  script: null as string | null,
  /** Makes the Worker constructor throw, before or after it took over the transfer list. */
  refuseThread: null as 'before-hand-over' | 'after-hand-over' | null,
  /** The password views of the refused spawns, as the main thread still holds them. */
  refused: [] as Uint8Array[],
  /** Emitted as the worker's 'error' right after the spawn, before it can go online. */
  errorBeforeOnline: null as Error | null,
}));

vi.mock('node:worker_threads', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerThreads>();
  class ObservedWorker extends original.Worker {
    public constructor(file: string | URL, options: WorkerThreads.WorkerOptions = {}) {
      const data = options.workerData as SpawnRecord['workerData'];
      if (control.refuseThread !== null) {
        control.refused.push(data.password);
        if (control.refuseThread === 'after-hand-over') {
          // Node moves the transfer list into the worker's port before it starts the thread.
          for (const buffer of options.transferList ?? []) {
            structuredClone(buffer, { transfer: [buffer as ArrayBuffer] });
          }
        }
        throw Object.assign(new Error('EAGAIN'), { code: 'ERR_WORKER_INIT_FAILED' });
      }
      const record: SpawnRecord = {
        file: String(file),
        workerData: data,
        transferred: options.transferList?.length ?? 0,
        passwordBytesAtSpawn: Buffer.from(data.password).toString('hex'),
        aliveAtSpawn: control.alive,
        replies: [],
        spawnedAt: performance.now(),
        exitedAt: Number.NaN,
      };
      if (control.script === null) super(file, options);
      else super(control.script, { ...options, eval: true });
      control.spawned.push(record);
      control.alive += 1;
      const early = control.errorBeforeOnline;
      // After the caller attached its listeners, before the thread can report 'online'.
      if (early !== null) queueMicrotask(() => this.emit('error', early));
      this.on('message', (message: unknown) => {
        record.replies.push(message);
      });
      this.once('exit', () => {
        record.exitedAt = performance.now();
        control.alive -= 1;
      });
    }
  }
  return { ...original, default: { ...original, Worker: ObservedWorker }, Worker: ObservedWorker };
});

const { DERIVATION_TIMEOUT_MS, KeyDerivationService, PRODUCT_ARGON2ID_PARAMETERS } =
  await import('../../src/main/security/key-derivation');

const TEST_PARAMETERS = {
  algorithm: 'argon2id' as const,
  memorySizeKiB: 64,
  iterations: 1,
  parallelism: 1,
  hashLength: 32 as const,
};

const WORKER_FILE = fileURLToPath(
  new URL('../../src/main/security/argon2-worker.cjs', import.meta.url),
);
const HASH_WASM_FILE = createRequire(import.meta.url).resolve('hash-wasm');

function testDerivation() {
  return new KeyDerivationService({
    parameters: TEST_PARAMETERS,
    allowUnsafeParametersForTests: true,
  });
}

function direct(password: string, salt: Buffer, parameters = TEST_PARAMETERS): Promise<Uint8Array> {
  return argon2id({
    password,
    salt,
    parallelism: parameters.parallelism,
    iterations: parameters.iterations,
    memorySize: parameters.memorySizeKiB,
    hashLength: parameters.hashLength,
    outputType: 'binary',
  });
}

/** A worker that answers like argon2-worker.cjs, with a fixed key and the given duration. */
function replyingWorker(elapsedMs: string, delayMs = 0): string {
  return `
    const { parentPort } = require('node:worker_threads');
    setTimeout(() => {
      const derived = new Uint8Array(32).fill(1);
      parentPort.postMessage({ derived, elapsedMs: ${elapsedMs} }, [derived.buffer]);
    }, ${String(delayMs)});
  `;
}

/**
 * Runs the real argon2-worker.cjs inside a wrapper that reports, after the worker's own cleanup,
 * what is left in the buffers it was handed, in the array hash-wasm returned and of the key it sent.
 */
function inspectedWorker(options: { failing: boolean }): string {
  return `
    const worker = require('node:worker_threads');
    const hashWasm = require(${JSON.stringify(HASH_WASM_FILE)});
    const { password, salt } = worker.workerData;
    const post = worker.parentPort.postMessage.bind(worker.parentPort);
    const hex = (bytes) => Buffer.from(bytes).toString('hex');
    const original = hashWasm.argon2id;
    let hash = null;
    hashWasm.argon2id = async (input) => {
      if (${String(options.failing)}) throw new Error('boom');
      hash = await original(input);
      return hash;
    };
    const report = (reply, transfer) => {
      // Applies the worker's transfer list as postMessage would, to see what it keeps of the key.
      const sent = structuredClone(reply, { transfer });
      setImmediate(() => {
        post({
          ...sent,
          passwordAfter: hex(password),
          saltAfter: hex(salt),
          hashAfter: hash === null ? null : hex(hash),
          keyBytesLeftInWorker: reply.derived === undefined ? null : reply.derived.byteLength,
        });
      });
    };
    worker.parentPort.postMessage = report;
    process.once('unhandledRejection', () => report({}));
    require(${JSON.stringify(WORKER_FILE)});
  `;
}

/** What the main thread can still read through a view; a moved (detached) view holds nothing. */
function remainingHex(view: Uint8Array): string {
  return view.byteLength === 0 ? '' : Buffer.from(view).toString('hex');
}

/** The real argon2-worker.cjs, except that loading hash-wasm takes `delayMs` longer. */
function slowLoadingWorker(delayMs: number): string {
  return `
    const Module = require('node:module');
    const load = Module._load;
    Module._load = function (request, ...rest) {
      if (request === 'hash-wasm') {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${String(delayMs)});
      }
      return load.call(this, request, ...rest);
    };
    require(${JSON.stringify(WORKER_FILE)});
  `;
}

/** A worker that starts and then never answers, like one stuck in Argon2id. */
const NEVER_ANSWERING_WORKER = 'setInterval(() => undefined, 1_000);';

/** Waits on the real event loop; vi.waitFor would advance a fake clock. */
async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setImmediate(resolve));
}

afterEach(() => {
  vi.useRealTimers();
  control.spawned.length = 0;
  control.script = null;
  control.refuseThread = null;
  control.refused.length = 0;
  control.errorBeforeOnline = null;
});

describe('Argon2id-Ableitung im Worker-Thread', () => {
  it('liefert bytegenau dasselbe Ergebnis wie hash-wasm im aufrufenden Thread', async () => {
    const derivation = testDerivation();
    const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
    for (const password of [
      'ein langes Testpasswort',
      'Pässwörter mit ẞ, € und 🔑',
      // NFD and NFC spellings stay different passwords: nothing is normalised on the way.
      'é ist nicht é',
      'einzelnes Surrogat \ud800 wird zu U+FFFD',
      'Nullbyte \u0000 mittendrin',
      'x'.repeat(4096),
    ]) {
      const derived = await derivation.derive(password, salt);
      expect(derived.toString('hex')).toBe(
        Buffer.from(await direct(password, salt)).toString('hex'),
      );
    }
    expect(control.spawned).toHaveLength(6);
  });

  it.each([
    { memorySizeKiB: 8, iterations: 8, parallelism: 1, saltBytes: 16 },
    { memorySizeKiB: 256, iterations: 3, parallelism: 2, saltBytes: 16 },
    { memorySizeKiB: 1024, iterations: 2, parallelism: 4, saltBytes: 32 },
    { memorySizeKiB: 65_536, iterations: 2, parallelism: 1, saltBytes: 16 },
  ])(
    'liefert für m=$memorySizeKiB KiB, t=$iterations, p=$parallelism dasselbe wie hash-wasm',
    async ({ saltBytes, ...set }) => {
      const parameters = { ...TEST_PARAMETERS, ...set };
      const salt = Buffer.from(Array.from({ length: saltBytes }, (_, index) => index * 7));
      const derived = await testDerivation().derive('Parametersatz-Passwort', salt, parameters);
      expect(derived.toString('hex')).toBe(
        Buffer.from(await direct('Parametersatz-Passwort', salt, parameters)).toString('hex'),
      );
      expect(control.spawned[0]?.workerData).toMatchObject({
        memorySize: set.memorySizeKiB,
        iterations: set.iterations,
        parallelism: set.parallelism,
        hashLength: 32,
      });
    },
    30_000,
  );

  it('leitet mit Produktparametern den bekannten Schlüssel ab und blockiert den Hauptthread nicht', async () => {
    const derivation = new KeyDerivationService();
    const salt = Buffer.from('4b72797074726973204b4446204b4154', 'hex');
    let ticks = 0;
    let longestGapMs = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      longestGapMs = Math.max(longestGapMs, now - last);
      last = now;
      ticks += 1;
    }, 5);
    const startedAt = performance.now();
    let derived: Buffer;
    try {
      derived = await derivation.derive('Kryptris-KAT-Passwort-2026', salt, {
        ...PRODUCT_ARGON2ID_PARAMETERS,
        iterations: 1,
      });
    } finally {
      clearInterval(timer);
    }
    const elapsedMs = performance.now() - startedAt;
    // Known answer of hash-wasm 4.12.0 on the calling thread, before the worker existed.
    expect(derived.toString('hex')).toBe(
      '9576d0e0250d07bb46d094356d958d62593f4cff74823c527f5f213891c77282',
    );
    // Computed synchronously on this thread, not a single timer would fire during the derivation.
    expect(ticks).toBeGreaterThan(elapsedMs / 50);
    // Starting the worker is all this thread does: the 5 ms timer is never held up for long.
    // Measured gaps are 6 to 12 ms; the bound leaves room for a slow runner.
    expect(longestGapMs).toBeLessThan(100);
    expect(control.spawned).toHaveLength(1);
    expect(control.spawned[0]?.file.endsWith('argon2-worker.cjs')).toBe(true);
    expect(control.spawned[0]?.workerData).toMatchObject({ memorySize: 262_144, iterations: 1 });
  }, 30_000);

  it('verschiebt Passwort und Salt in den Worker, statt Kopien im Hauptthread zu behalten', async () => {
    const derivation = testDerivation();
    const salt = Buffer.alloc(16, 7);
    const derived = await derivation.derive('geheimes Passwort', salt);
    const [spawn] = control.spawned;
    expect(spawn?.passwordBytesAtSpawn).toBe(
      Buffer.from('geheimes Passwort', 'utf8').toString('hex'),
    );
    expect(spawn?.transferred).toBe(2);
    // After the hand-over both buffers are detached on the main thread (length 0) ...
    expect(spawn?.workerData.password.byteLength).toBe(0);
    expect(spawn?.workerData.salt.byteLength).toBe(0);
    // ... the caller's salt is untouched, and the result is memory only the caller holds.
    expect(salt.equals(Buffer.alloc(16, 7))).toBe(true);
    expect(derived.byteLength).toBe(32);
    expect(derived.buffer.byteLength).toBe(32);
  });

  it('löscht im Worker Passwort, Salt und die Ausgabe von hash-wasm und behält keinen Schlüssel', async () => {
    const derivation = testDerivation();
    const salt = Buffer.alloc(16, 7);
    control.script = inspectedWorker({ failing: false });
    const derived = await derivation.derive('geheimes Passwort', salt);
    expect(derived.toString('hex')).toBe(
      Buffer.from(await direct('geheimes Passwort', salt)).toString('hex'),
    );
    expect(control.spawned[0]?.replies).toEqual([
      expect.objectContaining({
        passwordAfter: '00'.repeat(Buffer.byteLength('geheimes Passwort', 'utf8')),
        saltAfter: '00'.repeat(16),
        hashAfter: '00'.repeat(32),
        // The key is moved to the main thread: the worker keeps no copy of it.
        keyBytesLeftInWorker: 0,
      }),
    ]);
  });

  it('löscht im Worker Passwort und Salt auch dann, wenn Argon2id scheitert', async () => {
    const derivation = testDerivation();
    control.script = inspectedWorker({ failing: true });
    await expect(derivation.derive('geheimes Passwort', Buffer.alloc(16, 7))).rejects.toMatchObject(
      { code: 'INTERNAL' },
    );
    expect(control.spawned[0]?.replies).toEqual([
      {
        passwordAfter: '00'.repeat(Buffer.byteLength('geheimes Passwort', 'utf8')),
        saltAfter: '00'.repeat(16),
        hashAfter: null,
        keyBytesLeftInWorker: null,
      },
    ]);
  });

  it('führt gleichzeitige Ableitungen nacheinander aus', async () => {
    const first = testDerivation();
    const second = testDerivation();
    const salt = Buffer.alloc(16, 9);
    const results = await Promise.all([
      first.derive('Passwort A', salt),
      second.derive('Passwort B', salt),
      first.derive('Passwort C', salt),
    ]);
    expect(control.spawned.map((spawn) => spawn.aliveAtSpawn)).toEqual([0, 0, 0]);
    expect(results.map((result) => result.toString('hex'))).toEqual(
      await Promise.all(
        ['Passwort A', 'Passwort B', 'Passwort C'].map(async (password) =>
          Buffer.from(await direct(password, salt)).toString('hex'),
        ),
      ),
    );
  });

  it.each([
    ['einer Ausnahme im Worker', "throw new Error('boom');"],
    ['einem Worker, der ohne Ergebnis endet', 'process.exit(0);'],
    [
      'einem zu kurzen Schlüssel',
      "require('node:worker_threads').parentPort.postMessage({ derived: new Uint8Array(31), elapsedMs: 1 });",
    ],
    [
      'einer Antwort ohne Dauer',
      "require('node:worker_threads').parentPort.postMessage({ derived: new Uint8Array(32) });",
    ],
    [
      'einer Antwort, die nur aus Bytes besteht',
      "require('node:worker_threads').parentPort.postMessage(new Uint8Array(32));",
    ],
  ])('meldet nach %s einen internen Fehler und bleibt benutzbar', async (_label, script) => {
    const derivation = testDerivation();
    const salt = Buffer.alloc(16, 5);
    control.script = script;
    const failure = await derivation
      .derive('ein langes Testpasswort', salt)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(VaultaError);
    expect((failure as VaultaError).code).toBe('INTERNAL');
    expect((failure as VaultaError).message).toBe(
      'Die Schlüsselableitung konnte nicht ausgeführt werden.',
    );
    control.script = null;
    await expect(derivation.derive('ein langes Testpasswort', salt)).resolves.toHaveLength(32);
  });

  it.each([
    ['vor', 'before-hand-over', 'geheimes Passwort'.length],
    ['nach', 'after-hand-over', 0],
  ] as const)(
    'rechnet im Hauptprozess, wenn der Thread %s der Übergabe nicht startet',
    async (_label, refuseThread, bytesLeft) => {
      const derivation = testDerivation();
      const salt = Buffer.alloc(16, 5);
      control.refuseThread = refuseThread;
      const derived = await derivation.derive('geheimes Passwort', salt);
      // The derivation ran in this thread instead (OD8) and gives the same key as the worker.
      expect(derived.toString('hex')).toBe(
        Buffer.from(await direct('geheimes Passwort', salt)).toString('hex'),
      );
      // A copy that never left the main thread is erased; a moved one is no longer reachable here.
      expect(control.refused).toHaveLength(1);
      expect(control.refused.map(remainingHex)).toEqual(['00'.repeat(bytesLeft)]);
      control.refuseThread = null;
      await expect(derivation.derive('geheimes Passwort', salt)).resolves.toHaveLength(32);
      expect(control.spawned).toHaveLength(1);
    },
  );

  it.each([
    ['falscher Länge', 'derived: new Uint8Array(31).fill(7), elapsedMs: 1', 31],
    ['ohne Dauer', 'derived: new Uint8Array(32).fill(7)', 32],
  ])(
    'löscht einen vom Worker gelieferten Schlüssel %s, statt ihn zu verwenden',
    async (_label, reply, length) => {
      control.script = `require('node:worker_threads').parentPort.postMessage({ ${reply} });`;
      await expect(
        testDerivation().derive('ein langes Testpasswort', Buffer.alloc(16, 5)),
      ).rejects.toMatchObject({ code: 'INTERNAL' });
      const [received] = (control.spawned[0]?.replies ?? []) as { derived: Uint8Array }[];
      expect(Buffer.from(received?.derived ?? []).toString('hex')).toBe('00'.repeat(length));
    },
  );

  it('stoppt einen Worker, der nach 60 Sekunden nicht geantwortet hat, und meldet das', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    control.script = NEVER_ANSWERING_WORKER;
    const derivation = testDerivation();
    let settled = false;
    const failure = derivation.derive('ein langes Testpasswort', Buffer.alloc(16, 5)).then(
      () => 'resolved',
      (error: unknown) => error,
    );
    void failure.finally(() => {
      settled = true;
    });
    await until(() => control.spawned.length === 1);
    expect(DERIVATION_TIMEOUT_MS).toBe(60_000);
    await vi.advanceTimersByTimeAsync(DERIVATION_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await failure;
    expect(error).toBeInstanceOf(VaultaError);
    expect(error).toMatchObject({
      code: 'INTERNAL',
      message: 'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
      action: 'Versuche es erneut. Falls das wiederholt passiert, starte Kryptris neu.',
    });
    // The stuck thread is stopped, not left running beside the next derivation.
    await until(() => control.alive === 0);
  });

  it('setzt die Warteschlange nach einer Zeitüberschreitung mit einem neuen Worker fort', async () => {
    control.script = NEVER_ANSWERING_WORKER;
    const derivation = new KeyDerivationService({
      parameters: TEST_PARAMETERS,
      allowUnsafeParametersForTests: true,
      derivationTimeoutMs: 300,
    });
    const salt = Buffer.alloc(16, 5);
    const stuck = derivation
      .derive('ein langes Testpasswort', salt)
      .catch((error: unknown) => error);
    await until(() => control.spawned.length === 1);
    control.script = null;
    // Queued behind the stuck derivation: it runs once that one is given up.
    const next = derivation.derive('ein langes Testpasswort', salt);
    await expect(stuck).resolves.toMatchObject({ code: 'INTERNAL' });
    await expect(next).resolves.toEqual(Buffer.from(await direct('ein langes Testpasswort', salt)));
    expect(control.spawned).toHaveLength(2);
    expect(control.spawned[1]?.file.endsWith('argon2-worker.cjs')).toBe(true);
  });

  it('löscht einen Schlüssel, der erst nach der Zeitüberschreitung ankommt', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    control.script = replyingWorker('1', 20);
    const derivation = new KeyDerivationService({
      parameters: TEST_PARAMETERS,
      allowUnsafeParametersForTests: true,
      derivationTimeoutMs: 1_000,
    });
    const outcome = derivation.derive('ein langes Testpasswort', Buffer.alloc(16, 5)).then(
      () => 'resolved',
      (error: unknown) => error,
    );
    await until(() => control.spawned.length === 1);
    const record = control.spawned[0]!;
    // The watchdog fires while the key is on its way: right before the reply is handled.
    const replies: unknown[] = [];
    record.replies = Object.assign(replies, {
      push: (message: unknown) => {
        Array.prototype.push.call(replies, message);
        vi.advanceTimersByTime(1_000);
        return replies.length;
      },
    });

    await expect(outcome).resolves.toMatchObject({
      code: 'INTERNAL',
      message: 'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
    });
    await until(() => control.alive === 0);
    const [late] = replies as { derived: Uint8Array }[];
    expect(late?.derived.byteLength).toBe(32);
    expect(Buffer.from(late?.derived ?? []).toString('hex')).toBe('00'.repeat(32));
  });

  it.each([
    [
      'die Worker-Datei fehlt',
      `require(${JSON.stringify(path.join(os.tmpdir(), 'fehlt', 'argon2-worker.cjs'))});`,
    ],
    ['hash-wasm fehlt', "require('hash-wasm-fehlt');"],
    ['die Worker-Datei beschädigt ist', 'const = ;'],
  ])(
    'rechnet im Hauptprozess, wenn %s, und nimmt danach wieder den Worker',
    async (_label, script) => {
      control.script = script;
      const derivation = testDerivation();
      const salt = Buffer.alloc(16, 5);
      const expected = Buffer.from(await direct('ein langes Testpasswort', salt)).toString('hex');
      // A damaged installation no longer stops the derivation (OD8); the hint that advises a
      // reinstall comes from the controller (unlock-derivation-count.test.ts).
      await expect(derivation.derive('ein langes Testpasswort', salt)).resolves.toEqual(
        Buffer.from(expected, 'hex'),
      );
      control.script = null;
      await expect(derivation.derive('ein langes Testpasswort', salt)).resolves.toHaveLength(32);
      expect(control.spawned).toHaveLength(2);
      expect(control.spawned[1]?.file.endsWith('argon2-worker.cjs')).toBe(true);
    },
  );

  it('rechnet im Hauptprozess bei jedem Fehler, bevor der Worker läuft', async () => {
    control.script = 'process.exit(1);';
    control.errorBeforeOnline = Object.assign(new Error('init'), {
      code: 'ERR_WORKER_INIT_FAILED',
    });
    const salt = Buffer.alloc(16, 5);
    await expect(testDerivation().derive('ein langes Testpasswort', salt)).resolves.toEqual(
      Buffer.from(await direct('ein langes Testpasswort', salt)),
    );
  });

  it('prüft Eingaben weiterhin vor dem Start eines Workers', async () => {
    const derivation = testDerivation();
    await expect(derivation.derive('', Buffer.alloc(16))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(derivation.derive('passwort', Buffer.alloc(15))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      derivation.derive('passwort', Buffer.alloc(16), { ...TEST_PARAMETERS, iterations: 9 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(control.spawned).toHaveLength(0);
  });
});

describe('Argon2id-Kalibrierung über den Worker-Thread', () => {
  it.each([
    // The worker answers late but reports a short Argon2id call: only its report counts.
    { reported: '125', delayMs: 300, iterations: 8 },
    // The worker answers at once but reports a long call.
    { reported: '2000', delayMs: 0, iterations: 1 },
    { reported: '250', delayMs: 0, iterations: 4 },
    { reported: '399', delayMs: 0, iterations: 3 },
    { reported: '401', delayMs: 0, iterations: 2 },
    { reported: '10', delayMs: 0, iterations: 8 },
  ])(
    'wählt bei $reported ms gemeldeter Argon2id-Dauer $iterations Iterationen',
    async ({ reported, delayMs, iterations }) => {
      control.script = replyingWorker(reported, delayMs);
      const calibrated = await new KeyDerivationService().calibrate();
      expect(calibrated).toMatchObject({ memorySizeKiB: 262_144, iterations });
      expect(control.spawned).toHaveLength(1);
      expect(control.spawned[0]?.workerData).toMatchObject({
        memorySize: 262_144,
        iterations: 1,
        parallelism: 1,
        hashLength: 32,
      });
    },
  );

  it.each(['0', '-5', 'Number.NaN', 'Number.POSITIVE_INFINITY'])(
    'verwirft eine gemeldete Dauer von %s',
    async (reported) => {
      control.script = replyingWorker(reported);
      await expect(new KeyDerivationService().calibrate()).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        message: 'Die Argon2id-Kalibrierung lieferte kein Ergebnis.',
      });
    },
  );

  it('meldet eine nicht ausführbare Messung als internen Fehler und misst beim nächsten Aufruf neu', async () => {
    const derivation = new KeyDerivationService();
    control.script = "throw new Error('boom');";
    const [first, concurrent] = await Promise.all([
      derivation.calibrate().catch((error: unknown) => error),
      derivation.calibrate().catch((error: unknown) => error),
    ]);
    for (const failure of [first, concurrent]) {
      expect(failure).toBeInstanceOf(VaultaError);
      expect((failure as VaultaError).code).toBe('INTERNAL');
      expect((failure as VaultaError).message).toBe(
        'Die Schlüsselableitung konnte nicht ausgeführt werden.',
      );
    }
    expect(control.spawned).toHaveLength(1);

    control.script = replyingWorker('250');
    await expect(derivation.calibrate()).resolves.toMatchObject({ iterations: 4 });
    await expect(derivation.calibrate()).resolves.toMatchObject({ iterations: 4 });
    // One failed probe, one repeated probe, and the good result is kept.
    expect(control.spawned).toHaveLength(2);
  });

  it('meldet eine unzuverlässige eigene Messung weiterhin als Kalibrierungsfehler', async () => {
    const derivation = new KeyDerivationService({
      calibrationProbe: () => Promise.reject(new Error('Messung abgebrochen')),
    });
    await expect(derivation.calibrate()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message:
        'Das Gerät konnte die sichere Argon2id-Kalibrierung mit 256 MiB nicht zuverlässig ausführen.',
    });
  });

  it('zählt das Laden von hash-wasm nicht zur gemeldeten Argon2id-Dauer', async () => {
    control.script = slowLoadingWorker(400);
    await testDerivation().derive('ein langes Testpasswort', Buffer.alloc(16, 3));
    const [spawn] = control.spawned;
    const [reply] = (spawn?.replies ?? []) as { elapsedMs: number }[];
    // The delay took effect in the worker, and none of it reached the duration it reports.
    expect((spawn?.exitedAt ?? 0) - (spawn?.spawnedAt ?? 0)).toBeGreaterThan(400);
    expect(reply?.elapsedMs).toBeGreaterThan(0);
    expect(reply?.elapsedMs).toBeLessThan(200);
  });

  it('misst mit dem echten Worker nur den Argon2id-Aufruf, nicht Start und Ende des Threads', async () => {
    const derivation = new KeyDerivationService();
    // Occupies the queue first: waiting behind it must not count as probe time either.
    const blocker = testDerivation().derive('belegt die Warteschlange', Buffer.alloc(16, 1));
    const calibrated = await derivation.calibrate();
    await blocker;

    const probe = control.spawned.find((spawn) => spawn.workerData.memorySize === 262_144);
    expect(probe?.workerData).toMatchObject({ iterations: 1, parallelism: 1, hashLength: 32 });
    const [reply] = (probe?.replies ?? []) as { elapsedMs: number }[];
    expect(reply?.elapsedMs).toBeGreaterThan(0);
    expect(reply?.elapsedMs).toBeLessThan((probe?.exitedAt ?? 0) - (probe?.spawnedAt ?? 0));
    expect(calibrated).toEqual({
      ...PRODUCT_ARGON2ID_PARAMETERS,
      iterations: Math.min(8, Math.max(1, Math.round(1_000 / (reply?.elapsedMs ?? 0)))),
    });
  }, 30_000);
});
