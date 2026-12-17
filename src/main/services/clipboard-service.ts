import { timingSafeEqual } from 'node:crypto';

import type { Clipboard } from 'electron';

import { reportDiagnostic } from '../diagnostics/diagnostics';

/**
 * Since Electron 44 the main-process clipboard follows the W3C Clipboard API: writeText and
 * readText return Promises, clear stays synchronous. Typed from Electron itself so that the next
 * change of these signatures fails the type check instead of the running app.
 */
export type ClipboardAdapter = Pick<Clipboard, 'writeText' | 'readText' | 'clear'>;

export interface ClipboardServiceOptions {
  clipboard: ClipboardAdapter;
  onCleared?: () => void;
  setTimer?: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  clearTimer?: (timer: NodeJS.Timeout) => void;
}

function equalText(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  try {
    if (leftBuffer.length !== rightBuffer.length) return false;
    return timingSafeEqual(leftBuffer, rightBuffer);
  } finally {
    leftBuffer.fill(0);
    rightBuffer.fill(0);
  }
}

/**
 * A clipboard read that has not answered by then counts as failed, so the clear happens anyway:
 * lock and quit (QUIT_CLIPBOARD_TIMEOUT_MS = 1 s) never wait on a stalled read with a secret left.
 */
export const CLIPBOARD_READ_TIMEOUT_MS = 500;

function readTimeoutError(): Error {
  return Object.assign(new Error('Die Zwischenablage antwortete nicht rechtzeitig.'), {
    code: 'ETIMEDOUT',
  });
}

function reportClearFailure(error: unknown): void {
  reportDiagnostic('main.rejection', error, { reason: 'clipboard-clear' });
}

export class ClipboardService {
  private readonly clipboard: ClipboardAdapter;
  private readonly onCleared: () => void;
  private readonly setTimer: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  private readonly clearTimer: (timer: NodeJS.Timeout) => void;
  private readonly pending = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;
  private ownedValue: string | null = null;
  private generation = 0;

  public constructor(options: ClipboardServiceOptions) {
    this.clipboard = options.clipboard;
    this.onCleared = options.onCleared ?? (() => undefined);
    this.setTimer = options.setTimer ?? setTimeout;
    this.clearTimer = options.clearTimer ?? clearTimeout;
  }

  /** True while a value Kryptris wrote may still be in the clipboard. */
  public ownsValue(): boolean {
    return this.ownedValue !== null;
  }

  public copySecret(value: string, clearAfterSeconds: number): Promise<void> {
    this.cancelTimer();
    this.generation += 1;
    const generation = this.generation;
    this.ownedValue = value;
    // The timer runs from the copy request on, so a slow write cannot outlive it.
    this.timer = this.setTimer(
      () => {
        this.timer = null;
        if (generation !== this.generation) return;
        this.track(this.clearOwnedValue()).catch(reportClearFailure);
      },
      Math.max(5, Math.min(120, clearAfterSeconds)) * 1_000,
    );
    return this.track(this.write(value, generation));
  }

  /**
   * Clears the clipboard only if it still holds the value Kryptris wrote. Ownership and the timer
   * end before the first await, so a caller can start it inside an atomic cleanup block and await
   * it afterwards. Fails closed: if the content cannot be read, the clipboard is cleared anyway
   * and the read error is passed on.
   */
  public clearOwnedValue(): Promise<boolean> {
    this.cancelTimer();
    const ownedValue = this.ownedValue;
    this.ownedValue = null;
    this.generation += 1;
    if (ownedValue === null) return Promise.resolve(false);
    return this.track(this.clearIfStill(ownedValue));
  }

  public clearManually(): Promise<boolean> {
    this.cancelTimer();
    this.ownedValue = null;
    this.generation += 1;
    return this.track(this.clearAnyContent());
  }

  /** Clears an owned value and waits for every clipboard call still running, e.g. before quit. */
  public async settle(): Promise<void> {
    const cleared = this.clearOwnedValue();
    await Promise.allSettled([...this.pending]);
    await cleared;
  }

  public dispose(): void {
    this.clearOwnedValue().catch(reportClearFailure);
  }

  private async write(value: string, generation: number): Promise<void> {
    await this.clipboard.writeText(value);
    if (generation !== this.generation && this.ownedValue === null) {
      // A lock or a clear ran while the write was pending: the value must not stay.
      await this.clearIfStill(value);
    }
  }

  private async clearIfStill(value: string): Promise<boolean> {
    let current: unknown;
    try {
      current = await this.readText();
    } catch (error) {
      this.clearNow();
      throw error;
    }
    if (typeof current === 'string' && !equalText(current, value)) return false;
    this.clearNow();
    return true;
  }

  private async clearAnyContent(): Promise<boolean> {
    try {
      const current: unknown = await this.readText();
      return typeof current !== 'string' || current.length > 0;
    } finally {
      // A failed read must not keep a secret in the clipboard.
      this.clearNow();
    }
  }

  private readText(): Promise<unknown> {
    // Start the read first: if it throws synchronously, no deadline timer is left to reject unhandled.
    const read = this.clipboard.readText();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_resolve, reject) => {
      timer = this.setTimer(() => reject(readTimeoutError()), CLIPBOARD_READ_TIMEOUT_MS);
    });
    return Promise.race([read, timedOut]).finally(() => {
      if (timer !== undefined) this.clearTimer(timer);
    });
  }

  private clearNow(): void {
    this.clipboard.clear();
    this.onCleared();
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.pending.add(promise);
    const forget = (): void => {
      this.pending.delete(promise);
    };
    promise.then(forget, forget);
    return promise;
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    this.clearTimer(this.timer);
    this.timer = null;
  }
}
