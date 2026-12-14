/** Shortest time between two deadline reports caused by user activity. */
export const AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS = 1_000;

export interface AutoLockServiceOptions {
  onLock: (reason: string) => void | Promise<void>;
  /**
   * Receives the deadline after user activity moved it: at once if the last
   * report is older than the interval, otherwise once when the interval ends,
   * with the deadline as it is then. Never called per input event.
   */
  onDeadlineChanged?: (deadline: string | null) => void;
  now?: () => number;
  setTimer?: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  clearTimer?: (timer: NodeJS.Timeout) => void;
}

export class AutoLockService {
  private readonly onLock: (reason: string) => void | Promise<void>;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  private readonly clearTimer: (timer: NodeJS.Timeout) => void;
  private readonly onDeadlineChanged: ((deadline: string | null) => void) | null;
  private timer: NodeJS.Timeout | null = null;
  private reportTimer: NodeJS.Timeout | null = null;
  private lastReportAt: number | null = null;
  private reportedDeadlineMs: number | null = null;
  private timeoutSeconds = 300;
  private deadlineMs: number | null = null;
  private enabled = false;

  public constructor(options: AutoLockServiceOptions) {
    this.onLock = options.onLock;
    this.onDeadlineChanged = options.onDeadlineChanged ?? null;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? setTimeout;
    this.clearTimer = options.clearTimer ?? clearTimeout;
  }

  public start(timeoutSeconds: number): void {
    this.enabled = true;
    this.timeoutSeconds = Math.max(0, timeoutSeconds);
    this.rearm();
    this.deadlineReportedByCaller();
  }

  public stop(): void {
    this.enabled = false;
    this.deadlineMs = null;
    this.cancelTimer();
    this.cancelReport();
    this.lastReportAt = null;
  }

  public updateTimeout(timeoutSeconds: number): void {
    this.timeoutSeconds = Math.max(0, timeoutSeconds);
    if (!this.enabled) return;
    this.rearm();
    this.deadlineReportedByCaller();
  }

  /** User activity: moves the deadline and reports it, at most once per interval. */
  public activity(): void {
    if (!this.enabled) return;
    this.rearm();
    this.reportDeadline();
  }

  private rearm(): void {
    this.cancelTimer();
    if (this.timeoutSeconds === 0) {
      this.deadlineMs = null;
      return;
    }
    const delayMs = this.timeoutSeconds * 1_000;
    this.deadlineMs = this.now() + delayMs;
    this.timer = this.setTimer(() => {
      this.timer = null;
      this.deadlineMs = null;
      void Promise.resolve(this.onLock('inactivity')).catch(() => undefined);
    }, delayMs);
  }

  public lockImmediately(reason: string): void {
    if (!this.enabled) return;
    this.stop();
    void Promise.resolve(this.onLock(reason)).catch(() => undefined);
  }

  public lockWhenLeavingIfImmediate(): void {
    if (this.enabled && this.timeoutSeconds === 0) this.lockImmediately('immediate');
  }

  public getDeadline(): string | null {
    return this.deadlineMs === null ? null : new Date(this.deadlineMs).toISOString();
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    this.clearTimer(this.timer);
    this.timer = null;
  }

  private reportDeadline(): void {
    if (this.onDeadlineChanged === null || this.reportTimer !== null) return;
    const now = this.now();
    const sinceLastReport = this.lastReportAt === null ? null : now - this.lastReportAt;
    // A system clock that was set back must not postpone the report.
    if (
      sinceLastReport === null ||
      sinceLastReport < 0 ||
      sinceLastReport >= AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS
    ) {
      this.sendDeadline(now);
      return;
    }
    this.reportTimer = this.setTimer(() => {
      this.reportTimer = null;
      // Without activity since the last report there is nothing new, and the
      // next activity is reported at once.
      if (this.deadlineMs !== this.reportedDeadlineMs) this.sendDeadline(this.now());
    }, AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS - sinceLastReport);
  }

  private sendDeadline(now: number): void {
    this.lastReportAt = now;
    this.reportedDeadlineMs = this.deadlineMs;
    this.onDeadlineChanged?.(this.getDeadline());
  }

  /** start() and updateTimeout(): the caller pushes the application state, which carries the deadline. */
  private deadlineReportedByCaller(): void {
    this.cancelReport();
    this.lastReportAt = this.now();
    this.reportedDeadlineMs = this.deadlineMs;
  }

  private cancelReport(): void {
    if (this.reportTimer === null) return;
    this.clearTimer(this.reportTimer);
    this.reportTimer = null;
  }
}
