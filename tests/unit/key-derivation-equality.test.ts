import type * as WorkerThreads from 'node:worker_threads';

import { afterEach, describe, expect, it, vi } from 'vitest';

const control = vi.hoisted(() => ({
  /** While set, no worker thread starts: the derivation falls back to this thread. */
  refuseThread: false,
  spawned: 0,
}));

vi.mock('node:worker_threads', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerThreads>();
  class RefusableWorker extends original.Worker {
    public constructor(file: string | URL, options: WorkerThreads.WorkerOptions = {}) {
      if (control.refuseThread) {
        throw Object.assign(new Error('EAGAIN'), { code: 'ERR_WORKER_INIT_FAILED' });
      }
      super(file, options);
      control.spawned += 1;
    }
  }
  return {
    ...original,
    default: { ...original, Worker: RefusableWorker },
    Worker: RefusableWorker,
  };
});

const { KeyDerivationService, PRODUCT_ARGON2ID_PARAMETERS, setDerivationFallbackListener } =
  await import('../../src/main/security/key-derivation');

afterEach(() => {
  control.refuseThread = false;
  control.spawned = 0;
  setDerivationFallbackListener(null);
});

const PASSWORD = 'Pässwörter mit ẞ, € und 🔑';

async function bothWays(
  parameters: typeof PRODUCT_ARGON2ID_PARAMETERS,
  allowUnsafeParametersForTests: boolean,
): Promise<{ worker: string; inProcess: string; fallbacks: number }> {
  const derivation = new KeyDerivationService({ parameters, allowUnsafeParametersForTests });
  const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  let fallbacks = 0;
  setDerivationFallbackListener(() => {
    fallbacks += 1;
  });
  const worker = (await derivation.derive(PASSWORD, salt)).toString('hex');
  expect(control.spawned).toBe(1);
  expect(fallbacks).toBe(0);
  control.refuseThread = true;
  const inProcess = (await derivation.derive(PASSWORD, salt)).toString('hex');
  return { worker, inProcess, fallbacks };
}

describe('Rückfall in den Hauptprozess: derselbe Schlüssel wie im Worker', () => {
  it.each([
    { label: '64 KiB, t=1, p=1', memorySizeKiB: 64, iterations: 1, parallelism: 1 },
    { label: '8 MiB, t=3, p=2', memorySizeKiB: 8 * 1024, iterations: 3, parallelism: 2 },
  ])(
    'ist bytegleich für $label',
    async ({ memorySizeKiB, iterations, parallelism }) => {
      const result = await bothWays(
        { ...PRODUCT_ARGON2ID_PARAMETERS, memorySizeKiB, iterations, parallelism },
        true,
      );
      expect(result.inProcess).toBe(result.worker);
      expect(result.inProcess).toHaveLength(64);
      expect(result.fallbacks).toBe(1);
    },
    30_000,
  );

  it('ist bytegleich mit den Produktparametern und schwächt sie nicht ab', async () => {
    const result = await bothWays({ ...PRODUCT_ARGON2ID_PARAMETERS, iterations: 1 }, false);
    expect(result.inProcess).toBe(result.worker);
    expect(result.fallbacks).toBe(1);
    // Below 256 MiB the product service refuses to derive at all, also in this thread.
    control.refuseThread = true;
    await expect(
      new KeyDerivationService().derive(PASSWORD, Buffer.alloc(16), {
        ...PRODUCT_ARGON2ID_PARAMETERS,
        memorySizeKiB: 64,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  }, 30_000);
});
