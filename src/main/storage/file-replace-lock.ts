import path from 'node:path';

/**
 * Per-file reader/writer lock for the replace window of AtomicFileWriter (ADR-0003).
 *
 * The writer moves the live file aside before it installs the new generation, so for the
 * duration of those renames (on Windows including the retries while a scanner holds the new
 * file) the file does not exist under its name. Readers in this process take the lock shared and
 * the replace takes it exclusive, so a reader sees either the old or the new generation and never
 * the gap; a reader that took a missing file for an interrupted write would otherwise rename the
 * previous generation back over the one just installed.
 *
 * The locks live in this module, not in a writer instance, so every AtomicFileWriter in the
 * process excludes the others for the same file. Waiters are served in arrival order: a queued
 * replace is not starved by a stream of readers. An operation run under the lock must not ask
 * for the lock of the same file again.
 */
interface Waiter {
  readonly exclusive: boolean;
  readonly grant: () => void;
}

interface FileLock {
  readers: number;
  writer: boolean;
  readonly queue: Waiter[];
}

const locks = new Map<string, FileLock>();

function lockKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  // NTFS compares names without case: two spellings of one path must share one lock.
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function compatible(lock: FileLock, exclusive: boolean): boolean {
  return exclusive ? !lock.writer && lock.readers === 0 : !lock.writer;
}

function take(lock: FileLock, exclusive: boolean): void {
  if (exclusive) lock.writer = true;
  else lock.readers += 1;
}

function release(key: string, lock: FileLock, exclusive: boolean): void {
  if (exclusive) lock.writer = false;
  else lock.readers -= 1;
  for (let next = lock.queue[0]; next !== undefined; next = lock.queue[0]) {
    if (!compatible(lock, next.exclusive)) break;
    lock.queue.shift();
    take(lock, next.exclusive);
    next.grant();
  }
  if (!lock.writer && lock.readers === 0 && lock.queue.length === 0) locks.delete(key);
}

async function withFileLock<T>(
  filePath: string,
  exclusive: boolean,
  operation: () => Promise<T>,
): Promise<T> {
  const key = lockKey(filePath);
  let lock = locks.get(key);
  if (lock === undefined) {
    lock = { readers: 0, writer: false, queue: [] };
    locks.set(key, lock);
  }
  if (lock.queue.length === 0 && compatible(lock, exclusive)) {
    take(lock, exclusive);
  } else {
    const waiting = lock;
    await new Promise<void>((grant) => {
      waiting.queue.push({ exclusive, grant });
    });
  }
  try {
    return await operation();
  } finally {
    release(key, lock, exclusive);
  }
}

/** Runs `operation` while no replace of `filePath` in this process is in progress. */
export async function withSharedFileAccess<T>(
  filePath: string,
  operation: () => Promise<T>,
): Promise<T> {
  return withFileLock(filePath, false, operation);
}

/** Runs `operation` while no other reader or replace of `filePath` in this process runs. */
export async function withExclusiveFileAccess<T>(
  filePath: string,
  operation: () => Promise<T>,
): Promise<T> {
  return withFileLock(filePath, true, operation);
}
