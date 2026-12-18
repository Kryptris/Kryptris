import { createHash } from 'node:crypto';

import { BROWSER_BRIDGE_AVAILABLE, PIPE_PREFIX } from '../../shared/features.generated';
import { reportDiagnostic } from '../diagnostics/diagnostics';
import { loadNativeModule, type NativeDlopen } from './native-module';

/**
 * The pipe of the browser bridge (ADR 0012): the pipe server of the native module behind the
 * PipeTransport interface. BrowserBridgeService speaks the protocol over it; tests and the e2e
 * build use the unix-socket fake in src/e2e-support instead. main loads the module only when
 * BROWSER_BRIDGE_AVAILABLE is on, Kryptris runs on Windows and the bridge is about to listen.
 */

/** The largest frame payload, as in the relay and the native server. */
export const MAX_PIPE_FRAME_BYTES = 65_536;

/** The codes the native server throws with; anything else becomes 'unknown-error'. */
const ERROR_CODES = [
  'invalid-argument',
  'already-running',
  'squatted',
  'not-running',
  'not-connected',
  'out-of-turn',
  'thread-failed',
  'unknown-error',
] as const;

const WINDOWS_CODE = /^windows-error:0x[0-9a-f]{8}$/u;

export type PipeErrorCode = (typeof ERROR_CODES)[number] | `windows-error:0x${string}`;

/** A failed pipe call. The message is the code only, never data. */
export class PipeError extends Error {
  public constructor(public readonly code: PipeErrorCode) {
    super(code);
    this.name = 'PipeError';
  }
}

export function toPipeError(error: unknown): PipeError {
  if (error instanceof PipeError) return error;
  const message = error instanceof Error ? error.message : '';
  const known = (ERROR_CODES as readonly string[]).includes(message) || WINDOWS_CODE.test(message);
  return new PipeError(known ? (message as PipeErrorCode) : 'unknown-error');
}

/** What a transport reports; every call happens on the main thread, after `start` resolved. */
export interface PipeHandler {
  onOpen(connId: number): void;
  /** One frame payload (1 to 64 KiB); the next one arrives only after `send` answered it. */
  onFrame(connId: number, payload: Buffer): void;
  /** `local`, `remote`, `stopped`, `invalid-frame`, `out-of-turn` or a Windows error code. */
  onClose(connId: number, reason: string): void;
  /** The server accepts no more connections (for example `squatted`); open ones go on. */
  onError(reason: string): void;
}

export interface PipeTransport {
  /** Listens on `name`; rejects with a PipeError, 'squatted' if another process holds it. */
  start(name: string, handler: PipeHandler): Promise<void>;
  /** The one answer to the last frame of `connId`; throws a PipeError. */
  send(connId: number, payload: Buffer): void;
  /** Ends `connId` once its answer is written; unknown connections are ignored. */
  close(connId: number): void;
  /** Closes everything; afterwards the handler is never called again. */
  stop(): Promise<void>;
}

/**
 * `\\.\pipe\<prefix><hex(sha256(lowercase(appData)))[0..32]>`, exactly as the relay derives it
 * (native/kryptris-browser-host): only A-Z are lowercased, the hash is over UTF-8.
 */
export function browserPipeName(appData: string, prefix: string = PIPE_PREFIX): string {
  const lower = appData.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  const digest = createHash('sha256').update(lower, 'utf8').digest('hex').slice(0, 32);
  return `\\\\.\\pipe\\${prefix}${digest}`;
}

/** An event of the native server (pipe.rs of the native crate, ADR-0010). */
interface NativePipeEvent {
  kind: string;
  connId: number;
  data: Buffer;
  reason: string;
}

/** The exports of the native module for the pipe. */
interface NativePipeModule {
  pipeStart(name: string, onEvent: (event: NativePipeEvent) => void): void;
  pipeSend(connId: number, data: Buffer): void;
  pipeClose(connId: number): void;
  pipeStop(): void;
}

const NATIVE_FUNCTIONS = ['pipeStart', 'pipeSend', 'pipeClose', 'pipeStop'] as const;

function isNativePipeModule(value: unknown): value is NativePipeModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    NATIVE_FUNCTIONS.every((name) => typeof (value as Record<string, unknown>)[name] === 'function')
  );
}

function isConnId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Hands one native event to the handler; malformed events are dropped. */
function dispatch(event: unknown, handler: PipeHandler): void {
  if (typeof event !== 'object' || event === null) return;
  const { kind, connId, data, reason } = event as Partial<NativePipeEvent>;
  const why = typeof reason === 'string' && reason !== '' ? reason : 'unknown';
  if (kind === 'error') {
    handler.onError(why);
    return;
  }
  if (!isConnId(connId)) return;
  if (kind === 'open') handler.onOpen(connId);
  else if (kind === 'close') handler.onClose(connId, why);
  else if (
    kind === 'frame' &&
    Buffer.isBuffer(data) &&
    data.length > 0 &&
    data.length <= MAX_PIPE_FRAME_BYTES
  ) {
    handler.onFrame(connId, data);
  }
}

/**
 * Wraps the loaded module. Events of an earlier start, still queued after `stop`, are dropped,
 * and an exception of the handler never reaches the native side (it would end the process).
 */
export function adaptNativePipe(native: NativePipeModule): PipeTransport {
  let current = 0;
  let generation = 0;
  return {
    start: (name, handler) => {
      if (current !== 0) return Promise.reject(new PipeError('already-running'));
      generation += 1;
      const mine = generation;
      current = mine;
      try {
        native.pipeStart(name, (event) => {
          if (current !== mine) return;
          try {
            dispatch(event, handler);
          } catch {
            reportDiagnostic('browser-bridge.failed', undefined, { reason: 'handler' });
          }
        });
      } catch (error) {
        current = 0;
        return Promise.reject(toPipeError(error));
      }
      return Promise.resolve();
    },
    send: (connId, payload) => {
      if (payload.length === 0 || payload.length > MAX_PIPE_FRAME_BYTES) {
        throw new PipeError('invalid-argument');
      }
      try {
        native.pipeSend(connId, payload);
      } catch (error) {
        throw toPipeError(error);
      }
    },
    close: (connId) => {
      try {
        native.pipeClose(connId);
      } catch {
        // Already closed or stopped: nothing left to end.
      }
    },
    stop: () => {
      current = 0;
      try {
        native.pipeStop();
      } catch {
        // Best effort: the server is gone for JavaScript either way.
      }
      return Promise.resolve();
    },
  };
}

export interface BrowserPipeLoaderOptions {
  available?: boolean;
  platform?: NodeJS.Platform;
  /** Electron's process.resourcesPath. */
  resourcesPath?: string;
  /** process.dlopen; a test passes its own. */
  dlopen?: NativeDlopen;
}

/**
 * The transport of the native module, loaded on the first call and cached, failure included.
 * Null when the feature is off, outside Windows, or when the module cannot be loaded; then only
 * the browser bridge is missing.
 */
export function createBrowserPipeLoader(
  options: BrowserPipeLoaderOptions = {},
): () => PipeTransport | null {
  let loaded: { transport: PipeTransport | null } | null = null;
  return () => {
    if (loaded !== null) return loaded.transport;
    if (!(options.available ?? BROWSER_BRIDGE_AVAILABLE)) return null;
    if ((options.platform ?? process.platform) !== 'win32') return null;
    loaded = { transport: null };
    try {
      const exports = loadNativeModule(
        options.resourcesPath ?? process.resourcesPath,
        options.dlopen,
      );
      if (!isNativePipeModule(exports)) {
        reportDiagnostic('browser-pipe.load', undefined, { reason: 'missing-exports' });
        return null;
      }
      loaded.transport = adaptNativePipe(exports);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      reportDiagnostic('browser-pipe.load', undefined, {
        reason: typeof code === 'string' ? code : 'load-failed',
      });
    }
    return loaded.transport;
  };
}
