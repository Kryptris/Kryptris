// One Native Messaging port to the relay kryptris-browser-host per user action (ADR 0012). The
// relay works in turns: every message gets exactly one answer, and Kryptris ends a connection by
// closing it. Disconnecting ends the relay (stdin EOF).
import { type AppMessage, parseAppMessage } from '../../src/shared/browser-protocol';

/** Why a port ended without an answer. */
export type PortFailure = 'host-missing' | 'app-unavailable' | 'protocol';

export class PortError extends Error {
  public constructor(public readonly failure: PortFailure) {
    super(failure);
    this.name = 'PortError';
  }
}

/**
 * Chrome's and Edge's texts when the host cannot start: not registered ("Specified native
 * messaging host not found.") or not allowed for this extension ("Access to the specified native
 * messaging host is forbidden."). Every other end before an answer ("Native host has exited.")
 * means the relay found no pipe: Kryptris is locked, not running or has the bridge switched off.
 */
function failureOf(message: string | undefined): PortFailure {
  const text = (message ?? '').toLowerCase();
  return text.includes('not found') || text.includes('forbidden')
    ? 'host-missing'
    : 'app-unavailable';
}

export class NativeConnection {
  private waiting: {
    resolve: (message: AppMessage) => void;
    reject: (error: PortError) => void;
  } | null = null;
  private ended: PortFailure | null = null;

  private constructor(private readonly port: chrome.runtime.Port) {
    port.onMessage.addListener((message) => {
      const waiting = this.waiting;
      this.waiting = null;
      if (waiting === null) {
        // Kryptris never speaks out of turn; anything else ends the connection.
        this.fail('protocol');
        return;
      }
      try {
        waiting.resolve(parseAppMessage(message));
      } catch {
        this.fail('protocol');
        waiting.reject(new PortError('protocol'));
      }
    });
    port.onDisconnect.addListener(() => {
      this.fail(failureOf(chrome.runtime.lastError?.message));
    });
  }

  public static open(): NativeConnection {
    return new NativeConnection(chrome.runtime.connectNative(__KRYPTRIS_BROWSER_HOST__));
  }

  /** Sends one message and waits for its one answer. */
  public request(message: unknown): Promise<AppMessage> {
    if (this.ended !== null) return Promise.reject(new PortError(this.ended));
    if (this.waiting !== null) return Promise.reject(new PortError('protocol'));
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      try {
        this.port.postMessage(message);
      } catch {
        this.fail('app-unavailable');
      }
    });
  }

  /** Ends the port; the relay sees stdin close and exits. */
  public close(): void {
    if (this.ended === null) this.ended = 'app-unavailable';
    this.reject(this.ended);
    try {
      this.port.disconnect();
    } catch {
      // Already gone.
    }
  }

  private fail(failure: PortFailure): void {
    if (this.ended === null) this.ended = failure;
    this.reject(this.ended);
    try {
      this.port.disconnect();
    } catch {
      // Already gone.
    }
  }

  private reject(failure: PortFailure): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.reject(new PortError(failure));
  }
}
