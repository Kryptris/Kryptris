/**
 * Bounded retry for file operations that another program briefly blocks. On Windows a virus
 * scanner, the search indexer or OneDrive opens a freshly written file for a few milliseconds;
 * a rename, delete or create on it then fails with EBUSY, EPERM or EACCES although nothing is
 * wrong. Elsewhere these codes mean a real permission problem, so retrying is off by default.
 */
export interface TransientRetryPolicy {
  /** Total attempts including the first one. */
  readonly attempts: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  /** No further attempt is started once this much time has passed. */
  readonly totalMs: number;
}

/** 10 attempts, 20 ms doubling up to 250 ms, at most 2 s in total. */
export const WINDOWS_TRANSIENT_RETRY: TransientRetryPolicy = {
  attempts: 10,
  initialDelayMs: 20,
  maxDelayMs: 250,
  totalMs: 2_000,
};

const TRANSIENT_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

let activePolicy: TransientRetryPolicy | null =
  process.platform === 'win32' ? WINDOWS_TRANSIENT_RETRY : null;

/** Replaces the process-wide policy; `null` turns retrying off. Tests enable it on Linux. */
export function setTransientRetryPolicy(policy: TransientRetryPolicy | null): void {
  activePolicy = policy;
}

export function isTransientFileError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' && TRANSIENT_CODES.has(code);
}

/** Runs `operation`, repeating it while it fails with a transient lock error under the policy. */
export async function retryTransient<T>(operation: () => Promise<T>): Promise<T> {
  const policy = activePolicy;
  const started = Date.now();
  let delay = policy?.initialDelayMs ?? 0;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (
        policy === null ||
        !isTransientFileError(error) ||
        attempt >= policy.attempts ||
        Date.now() - started + delay > policy.totalMs
      ) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, policy.maxDelayMs);
  }
}
