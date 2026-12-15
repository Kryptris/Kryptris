/**
 * Injected file-system failures for storage tests. A test file mocks node:fs/promises with
 * `wrapFsPromises` and then pushes entries to `faults`: the next matching call throws an errno
 * error exactly like Windows does for a file held by a virus scanner (EBUSY/EPERM), or like a
 * full or read-only disk (ENOSPC/EROFS).
 *
 *   vi.mock('node:fs/promises', async (importOriginal) =>
 *     (await import('./fs-faults')).wrapFsPromises(await importOriginal()));
 */
export interface FsFault {
  /** fs/promises function name, `rename:dest` for a rename's destination, or `handle.<method>`. */
  readonly op: string;
  /** Matched against the path argument (for handle methods: the path the handle was opened on). */
  readonly match: RegExp;
  readonly code: string;
  /** How many matching calls fail; unlimited when omitted. */
  readonly times?: number;
  /** Matching calls let through before the first failure. */
  readonly skip?: number;
  hits?: number;
}

export const faults: FsFault[] = [];

function fail(op: string, target: unknown): void {
  const text = String(target);
  for (const fault of faults) {
    if (fault.op !== op || !fault.match.test(text)) continue;
    fault.hits = (fault.hits ?? 0) + 1;
    const skip = fault.skip ?? 0;
    if (fault.hits <= skip) continue;
    if (fault.times !== undefined && fault.hits - skip > fault.times) continue;
    const error = new Error(`${fault.code}: injected, ${op}`) as NodeJS.ErrnoException;
    error.code = fault.code;
    error.syscall = op;
    throw error;
  }
}

type AsyncFunction = (...args: unknown[]) => Promise<unknown>;

export function wrapFsPromises<T extends object>(original: T): T {
  const source = original as Record<string, unknown>;
  const wrapped: Record<string, unknown> = { ...source };
  for (const name of ['rename', 'rm', 'rmdir', 'copyFile', 'readFile', 'writeFile', 'access']) {
    const call = source[name] as AsyncFunction;
    wrapped[name] = async (...args: unknown[]) => {
      fail(name, args[0]);
      if (name === 'rename') fail('rename:dest', args[1]);
      return call(...args);
    };
  }
  const open = source.open as AsyncFunction;
  wrapped.open = async (...args: unknown[]) => {
    fail('open', args[0]);
    const handle = (await open(...args)) as Record<string, unknown>;
    for (const method of ['write', 'writeFile', 'sync']) {
      const inner = (handle[method] as AsyncFunction).bind(handle);
      handle[method] = async (...innerArgs: unknown[]) => {
        fail(`handle.${method}`, args[0]);
        return inner(...innerArgs);
      };
    }
    return handle;
  };
  wrapped.default = wrapped;
  return wrapped as T;
}
