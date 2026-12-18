import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { appendFile, mkdir, open, rename, stat } from 'node:fs/promises';
import { constants } from 'node:os';
import path from 'node:path';

import type { VaultaErrorCode } from '../../shared/errors';
import type { DiagnosticArea, DiagnosticDetails, DiagnosticSink } from './diagnostics';

export const ERROR_LOG_FILE = 'kryptris-fehler.jsonl';
export const ERROR_LOG_PREVIOUS_FILE = 'kryptris-fehler.1.jsonl';
export const ERROR_LOG_MAX_BYTES = 256 * 1024;
const MAX_FRAMES = 12;
const MAX_CAUSES = 4;
const MAX_QUEUE = 64;
const MAX_LINES_PER_MINUTE = 30;
/** "Protokoll öffnen" opens at most one file manager window in this time. */
const REVEAL_INTERVAL_MS = 1500;

export interface SanitizedError {
  name: string;
  code?: string;
  syscall?: string;
  frames: string[];
}

const TOKEN = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/u;
const VERSION = /^[0-9A-Za-z.+-]{1,32}$/u;
/** The errno names of this platform (ENOENT, EACCES, …): a code shaped like one is not enough. */
const ERRNO_CODES = new Set(Object.keys(constants.errno));
/** The file, process and socket calls Node names in its errors; any other syscall is dropped. */
const SYSCALLS = new Set([
  'access',
  'bind',
  'chmod',
  'chown',
  'close',
  'connect',
  'copyfile',
  'cp',
  'fchmod',
  'fchown',
  'fdatasync',
  'fstat',
  'fsync',
  'ftruncate',
  'futime',
  'getaddrinfo',
  'kill',
  'lchown',
  'link',
  'listen',
  'lstat',
  'lutime',
  'mkdir',
  'mkdtemp',
  'open',
  'opendir',
  'read',
  'readdir',
  'readlink',
  'realpath',
  'rename',
  'rm',
  'rmdir',
  'scandir',
  'spawn',
  'stat',
  'statfs',
  'symlink',
  'unlink',
  'utime',
  'watch',
  'write',
]);
/** Names that code sets; a name taken from data is logged as 'Error'. */
const NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'EvalError',
  'URIError',
  'AggregateError',
  'VaultaError',
  'AbortError',
  'TimeoutError',
  'ZodError',
]);
const VAULTA_CODES: Record<VaultaErrorCode, true> = {
  AUTH_FAILED: true,
  AUTH_FACTOR_REQUIRED: true,
  AUTH_RATE_LIMITED: true,
  CORRUPT_DATA: true,
  INVALID_INPUT: true,
  LOCKED: true,
  NOT_FOUND: true,
  CANCELLED: true,
  CONFLICT: true,
  FILE_TOO_LARGE: true,
  UNSUPPORTED_FORMAT: true,
  UNSAFE_PATH: true,
  FEATURE_DISABLED: true,
  INTERNAL: true,
};
/** "    at fn (file:line:col)" or "    at file:line:col"; fn is limited to identifier-like text. */
const FRAME =
  /^\s*at (?:(?<fn>(?:async |new )?[\w$.<>]{1,100}(?: \[as [\w$]{1,60}\])?) \()?(?<file>(?:file:\/\/)?[^()]+?):(?<line>\d{1,7}):(?<col>\d{1,7})\)?$/u;

function token(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

/** VaultaError codes, Node errno codes (ENOENT) and Node internal codes (ERR_WORKER_INIT_FAILED). */
function isKnownCode(value: string): boolean {
  return (
    Object.hasOwn(VAULTA_CODES, value) ||
    value === 'MODULE_NOT_FOUND' ||
    ERRNO_CODES.has(value) ||
    /^ERR_[A-Z0-9_]{1,60}$/u.test(value)
  );
}

/** Keeps only stack frames inside the app root, relative to it and with '/' separators. */
export function sanitizeFrames(error: Error, appRoot: string): string[] {
  let body = typeof error.stack === 'string' ? error.stack : '';
  // The stack starts with "Name: message", and the message may span lines of user data.
  const head = String(error);
  if (body.startsWith(head)) body = body.slice(head.length);
  const root = appRoot.replace(/\\/gu, '/').replace(/\/?$/u, '/');
  const rootLower = root.toLowerCase();
  const frames: string[] = [];
  for (const line of body.split('\n')) {
    const match = FRAME.exec(line);
    if (match?.groups === undefined) continue;
    let file = (match.groups.file ?? '').replace(/^file:\/\//u, '').replace(/\\/gu, '/');
    if (/^\/[A-Za-z]:\//u.test(file)) file = file.slice(1);
    if (!file.toLowerCase().startsWith(rootLower)) continue;
    const relative = file.slice(root.length);
    if (relative.includes('node_modules/') || !/^[\w./-]{1,160}$/u.test(relative)) continue;
    const location = `${relative}:${match.groups.line ?? ''}:${match.groups.col ?? ''}`;
    const fn = match.groups.fn?.trim();
    frames.push(fn === undefined ? location : `${fn} (${location})`);
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames;
}

/**
 * The cause chain as name, code, syscall and app frames only: never a message, a path or any
 * other property. Frames are kept for the first and the last entry of the chain.
 */
export function sanitizeError(error: unknown, appRoot: string): SanitizedError[] {
  const chain: SanitizedError[] = [];
  const raws: Error[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (chain.length < MAX_CAUSES && current !== undefined && current !== null) {
    if (seen.has(current)) break;
    seen.add(current);
    if (!(current instanceof Error)) {
      chain.push({ name: `non-error:${typeof current}`, frames: [] });
      break;
    }
    const raw = current as Error & { code?: unknown; syscall?: unknown };
    const entry: SanitizedError = {
      name: typeof raw.name === 'string' && NAMES.has(raw.name) ? raw.name : 'Error',
      frames: [],
    };
    if (typeof raw.code === 'string' && isKnownCode(raw.code)) entry.code = raw.code;
    if (typeof raw.syscall === 'string' && SYSCALLS.has(raw.syscall)) entry.syscall = raw.syscall;
    chain.push(entry);
    raws.push(raw);
    current = raw.cause;
  }
  const last = raws.length - 1;
  for (const [index, raw] of raws.entries()) {
    if (index === 0 || index === last) {
      (chain[index] as SanitizedError).frames = sanitizeFrames(raw, appRoot);
    }
  }
  return chain;
}

export interface ErrorLogOptions {
  readonly directory: string;
  readonly appRoot: string;
  readonly version: string;
  readonly now?: () => Date;
  readonly maxBytes?: number | undefined;
}

/**
 * The local, content-free error log (OD5): one JSON object per line with time, app version,
 * area and sanitized errors. It is size-capped with one rotated predecessor, never sent anywhere,
 * and never throws: a line that cannot be written is dropped.
 */
export class ErrorLog implements DiagnosticSink {
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private dropped = 0;
  private windowStart = 0;
  private lastReveal = Number.NEGATIVE_INFINITY;
  private windowCount = 0;
  private readonly file: string;
  private readonly previous: string;
  private readonly maxBytes: number;
  private readonly now: () => Date;

  public constructor(private readonly options: ErrorLogOptions) {
    this.file = path.join(options.directory, ERROR_LOG_FILE);
    this.previous = path.join(options.directory, ERROR_LOG_PREVIOUS_FILE);
    this.maxBytes = options.maxBytes ?? ERROR_LOG_MAX_BYTES;
    this.now = options.now ?? (() => new Date());
  }

  public get appRoot(): string {
    return this.options.appRoot;
  }

  /** Queues one line; the excess over the queue and rate limits is counted, not written. */
  public record(area: DiagnosticArea, error?: unknown, details?: DiagnosticDetails): void {
    try {
      const nowMs = this.now().getTime();
      if (nowMs - this.windowStart >= 60_000) {
        this.windowStart = nowMs;
        this.windowCount = 0;
      }
      if (this.pending >= MAX_QUEUE || this.windowCount >= MAX_LINES_PER_MINUTE) {
        this.dropped += 1;
        return;
      }
      const text = this.line(area, error, details);
      if (text === null) return;
      this.windowCount += 1;
      this.pending += 1;
      this.chain = this.chain
        .then(() => this.append(text))
        .catch(() => undefined)
        .finally(() => {
          this.pending -= 1;
        });
    } catch {
      // The log must never become a second failure.
    }
  }

  /** Only where the process ends right away, so that the line is on disk before it does. */
  public recordSync(area: DiagnosticArea, error?: unknown, details?: DiagnosticDetails): void {
    try {
      const text = this.line(area, error, details);
      if (text === null) return;
      mkdirSync(this.options.directory, { recursive: true });
      const size = statSync(this.file, { throwIfNoEntry: false })?.size ?? 0;
      if (size > 0 && size + Buffer.byteLength(text) > this.maxBytes) {
        renameSync(this.file, this.previous);
      }
      appendFileSync(this.file, text, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // There is no place left to report to.
    }
  }

  /** Resolves once every queued line was written or dropped; never rejects. */
  public flush(): Promise<void> {
    return this.chain;
  }

  /**
   * "Protokoll öffnen": writes what is queued, creates an empty file if there is none and shows
   * it in the file manager. The path never leaves main. Repeated calls within a short time do
   * not open another window, so a looping renderer cannot flood the desktop.
   */
  public async reveal(showItemInFolder: (file: string) => void): Promise<{ empty: boolean }> {
    await this.flush();
    await mkdir(this.options.directory, { recursive: true });
    const handle = await open(this.file, 'a', 0o600);
    let size: number;
    try {
      size = (await handle.stat()).size;
    } finally {
      await handle.close();
    }
    const nowMs = this.now().getTime();
    if (nowMs - this.lastReveal >= REVEAL_INTERVAL_MS) {
      this.lastReveal = nowMs;
      showItemInFolder(this.file);
    }
    return { empty: size === 0 };
  }

  private line(
    area: DiagnosticArea,
    error: unknown,
    details: DiagnosticDetails = {},
  ): string | null {
    try {
      const record: Record<string, unknown> = {
        v: 1,
        t: this.now().toISOString(),
        app: token(this.options.version, VERSION) ?? 'unknown',
        os: `${process.platform}-${process.arch}`,
        area: token(area, TOKEN) ?? 'unknown',
      };
      const reason = token(details.reason, TOKEN);
      if (reason !== undefined) record.reason = reason;
      if (Number.isSafeInteger(details.exitCode)) record.exitCode = details.exitCode;
      if (error !== undefined) record.error = sanitizeError(error, this.options.appRoot);
      if (this.dropped > 0) {
        record.dropped = this.dropped;
        this.dropped = 0;
      }
      return `${JSON.stringify(record)}\n`;
    } catch {
      return null;
    }
  }

  private async append(text: string): Promise<void> {
    await mkdir(this.options.directory, { recursive: true });
    const size = await stat(this.file).then(
      (info) => info.size,
      () => 0,
    );
    if (size > 0 && size + Buffer.byteLength(text) > this.maxBytes) {
      await rename(this.file, this.previous);
    }
    await appendFile(this.file, text, { encoding: 'utf8', mode: 0o600 });
  }
}
