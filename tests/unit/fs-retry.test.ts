import { afterEach, describe, expect, it, vi } from 'vitest';

import { retryTransient, setTransientRetryPolicy } from '../../src/main/storage/fs-retry';

afterEach(() => {
  setTransientRetryPolicy(null);
  vi.useRealTimers();
});

describe('retryTransient', () => {
  it('beginnt keinen Versuch mehr, wenn die Gesamtzeit überschritten würde', async () => {
    vi.useFakeTimers();
    // Attempts alone would allow 100 tries; the total time allows five (at 0, 100, …, 400 ms).
    setTransientRetryPolicy({ attempts: 100, initialDelayMs: 100, maxDelayMs: 100, totalMs: 450 });
    const started = Date.now();
    const busy = Object.assign(new Error('busy'), { code: 'EBUSY' });
    const operation = vi.fn(() => Promise.reject(busy));

    const outcome = retryTransient(operation).then(
      () => 'resolved',
      (error: unknown) => ({ error, after: Date.now() - started }),
    );
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(outcome).resolves.toEqual({ error: busy, after: 400 });
    expect(operation).toHaveBeenCalledTimes(5);
  });
});
