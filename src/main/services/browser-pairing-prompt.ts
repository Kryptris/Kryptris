import { randomUUID } from 'node:crypto';

import { BROWSER_PAIRING_CONNECT_DELAY_MS } from '../../shared/models';
import type { ConfirmPairing } from './browser-bridge-service';

/**
 * The dialog „Browser-Erweiterung verbinden?“ of ADR 0012 on the main side: BrowserBridgeService
 * asks through `confirm`, the renderer shows the request and answers it.
 *
 * - The window is not brought to the front; the taskbar flashes until the request ends.
 * - One request at a time (the service holds at most one pending pairing); a newer one replaces
 *   it and the older resolves as declined.
 * - "Verbinden" counts only from `minimumMs` (1.5 s) after the request was sent to the renderer,
 *   also if a renderer were to send it earlier; "Ablehnen" counts at once.
 * - The request ends with the answer, with the service's signal (timeout, lock, disconnect) and
 *   with `cancel` (lock, quit); the renderer then learns that no request is open.
 */

export interface BrowserPairingRequest {
  requestId: string;
  /** The six digits the user types into the extension; no secret (ADR 0012). */
  code: string;
}

export interface BrowserPairingPromptOptions {
  /** The open request, or null once none is open. */
  show: (request: BrowserPairingRequest | null) => void;
  /** Flashes the taskbar button while a request is open; never takes the focus. */
  flash: (on: boolean) => void;
  now?: () => number;
  minimumMs?: number;
}

/** "Verbinden" before the dialog could be read, or an answer to a request that is not open. */
export class BrowserPairingAnswerError extends Error {
  public constructor(public readonly code: 'too-early' | 'not-open') {
    super(code);
    this.name = 'BrowserPairingAnswerError';
  }
}

const MAX_BROWSER_NAME_LENGTH = 60;

interface OpenRequest extends BrowserPairingRequest {
  shownAt: number;
  resolve: (decision: { browserName: string } | null) => void;
}

export class BrowserPairingPrompt {
  private open: OpenRequest | null = null;
  private readonly now: () => number;
  private readonly minimumMs: number;

  public constructor(private readonly options: BrowserPairingPromptOptions) {
    this.now = options.now ?? Date.now;
    this.minimumMs = options.minimumMs ?? BROWSER_PAIRING_CONNECT_DELAY_MS;
  }

  /** The request the renderer should show, for a page that loaded while it was open. */
  public current(): BrowserPairingRequest | null {
    return this.open === null ? null : { requestId: this.open.requestId, code: this.open.code };
  }

  public readonly confirm: ConfirmPairing = ({ code, signal }) =>
    new Promise((resolve) => {
      this.end(null);
      if (signal.aborted) {
        resolve(null);
        return;
      }
      const request: OpenRequest = { requestId: randomUUID(), code, shownAt: 0, resolve };
      signal.addEventListener('abort', () => this.finish(request, null), { once: true });
      this.open = request;
      request.shownAt = this.now();
      this.options.show({ requestId: request.requestId, code });
      this.options.flash(true);
    });

  /** "Verbinden" with the browser name, or "Ablehnen" (`accept` false). */
  public answer(input: { requestId: string; accept: boolean; browserName?: string }): void {
    const request = this.open;
    if (request === null || request.requestId !== input.requestId) {
      throw new BrowserPairingAnswerError('not-open');
    }
    if (!input.accept) {
      this.finish(request, null);
      return;
    }
    if (this.now() - request.shownAt < this.minimumMs) {
      throw new BrowserPairingAnswerError('too-early');
    }
    const browserName = (input.browserName ?? '').trim().slice(0, MAX_BROWSER_NAME_LENGTH);
    this.finish(request, { browserName });
  }

  /** Lock and quit: an open request ends as declined. */
  public cancel(): void {
    this.end(null);
  }

  private end(decision: { browserName: string } | null): void {
    if (this.open !== null) this.finish(this.open, decision);
  }

  private finish(request: OpenRequest, decision: { browserName: string } | null): void {
    if (this.open !== request) return;
    this.open = null;
    request.resolve(decision);
    this.options.flash(false);
    this.options.show(null);
  }
}
