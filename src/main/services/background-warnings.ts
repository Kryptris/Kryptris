import { VaultaError } from '../../shared/errors';
import type { BackgroundWarningEvent } from '../../shared/models';
import { reportDiagnostic } from '../diagnostics/diagnostics';

export type BackgroundWarningKind =
  | 'automatic-backup'
  | 'trash-sweep'
  | 'reminders'
  | 'tray'
  | 'vault-package'
  | 'state-push'
  | 'usage-write'
  | 'audit-write'
  | 'lock'
  | 'internal'
  /** A restored backup lacked attachment files that were left out when it was made. */
  | 'restore-missing-attachments'
  /** The Argon2id worker could not start; a derivation ran in the main process. */
  | 'derivation-in-process'
  /** An uncaught exception that locked the session; never hidden by an earlier 'internal'. */
  | 'internal-lock'
  /** ADR 0012: the bridge is switched on but does not listen (name taken, start failed). */
  | 'browser-bridge'
  /** ADR 0012: the relay's registration failed or points to another relay. */
  | 'browser-registration';

/** A lock or a cancel ends a job on purpose; that is not a failure to tell the user about. */
function isDeliberateStop(cause: unknown): boolean {
  return cause instanceof VaultaError && (cause.code === 'LOCKED' || cause.code === 'CANCELLED');
}

/** These kinds already have their own error log line (main.uncaught, derivation.worker-start). */
const LOGGED_ELSEWHERE: ReadonlySet<BackgroundWarningKind> = new Set([
  'internal',
  'internal-lock',
  'derivation-in-process',
]);

/**
 * The one place main reports work that failed without a user action waiting for it. Each kind
 * is reported at most once per session, so a failure that repeats on a timer does not flood the
 * window; the kind can report again after its next success or after the next unlock.
 */
export class BackgroundWarnings {
  private readonly reported = new Set<BackgroundWarningKind>();

  public constructor(private readonly deliver: (warning: BackgroundWarningEvent) => void) {}

  /** Returns whether the warning was delivered. */
  public report(
    kind: BackgroundWarningKind,
    warning: string | { message: string; action?: string | null },
    cause?: unknown,
  ): boolean {
    if (isDeliberateStop(cause) || this.reported.has(kind)) return false;
    this.reported.add(kind);
    if (!LOGGED_ELSEWHERE.has(kind)) reportDiagnostic(`background.${kind}`, cause);
    const event =
      typeof warning === 'string'
        ? { message: warning, action: null }
        : { message: warning.message, action: warning.action ?? null };
    try {
      this.deliver(event);
    } catch {
      // A closing window must not turn the failed background work into a second failure.
    }
    return true;
  }

  public succeeded(kind: BackgroundWarningKind): void {
    this.reported.delete(kind);
  }

  /** A new session reports every kind again. */
  public resetSession(): void {
    this.reported.clear();
  }
}

/**
 * Holds warnings until the renderer has loaded: a warning sent to a page that is still loading
 * is lost. After a reload the page has lost its toasts, so each warning is shown once more.
 */
export class BackgroundWarningDelivery {
  private loaded = false;
  private readonly queued: BackgroundWarningEvent[] = [];
  private readonly resendAfterReload: BackgroundWarningEvent[] = [];

  public constructor(private readonly send: (warning: BackgroundWarningEvent) => void) {}

  public push(warning: BackgroundWarningEvent): void {
    if (!this.loaded) {
      this.queued.push(warning);
      return;
    }
    this.send(warning);
    this.resendAfterReload.push(warning);
  }

  /**
   * The page drops every notice at a lock, so a later reload must not bring back warnings of the
   * session that ended. A warning raised by the lock itself comes after this call and is kept.
   */
  public sessionEnded(): void {
    this.queued.length = 0;
    this.resendAfterReload.length = 0;
  }

  /**
   * Only a new main-frame document drops what the page shows. A subframe, such as the PDF preview
   * of an attachment, also starts a load but never ends in did-finish-load.
   */
  public rendererLoading(mainFrame: boolean): void {
    if (mainFrame) this.loaded = false;
  }

  public rendererLoaded(): void {
    this.loaded = true;
    const resent = this.resendAfterReload.splice(0);
    const firstTime = this.queued.splice(0);
    for (const warning of [...resent, ...firstTime]) this.send(warning);
    // Only a warning shown for the first time is shown again after the next reload.
    this.resendAfterReload.push(...firstTime);
  }
}
