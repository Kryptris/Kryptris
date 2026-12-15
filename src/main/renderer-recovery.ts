/** Crashes within this window count together; more than MAX_QUICK_CRASHES ask the user. */
const CRASH_WINDOW_MS = 60_000;
const MAX_QUICK_CRASHES = 2;
/** How long a window that stopped responding may take to come back before it is restarted. */
const UNRESPONSIVE_GRACE_MS = 5_000;
/** How long the renderer may take to answer the check after a lock. */
const LIVENESS_TIMEOUT_MS = 3_000;

export interface RendererRecoveryOptions {
  /** Locks the session; never rejects. */
  lock: () => Promise<void>;
  /** Loads the renderer's own page again; with the session locked it shows the lock screen. */
  reload: () => void;
  /** Ends the renderer process; its render-process-gone event follows. */
  crashRenderer: () => void;
  /** A round trip that only a live renderer answers. */
  probe: () => Promise<unknown>;
  /** Asked after repeated crashes: load the page again, or quit. */
  askAfterRepeatedCrashes: () => Promise<'reload' | 'quit'>;
  quit: () => void;
  now?: () => number;
}

/**
 * Keeps a crashed, hung or frozen renderer from showing data of a session that main has locked,
 * or from leaving the session unlocked behind a dead window. Main owns the lock: on a crash or
 * hang it locks first and then starts the page again, which then shows the lock screen.
 */
export class RendererRecovery {
  private readonly crashes: number[] = [];
  private unresponsiveTimer: ReturnType<typeof setTimeout> | null = null;
  private probing = false;
  private recovering = false;
  private disposed = false;
  private readonly now: () => number;

  public constructor(private readonly options: RendererRecoveryOptions) {
    this.now = options.now ?? Date.now;
  }

  /** webContents 'render-process-gone'. */
  public async onRenderProcessGone(reason: string): Promise<void> {
    if (this.disposed) return;
    // A regular end is no crash to count or restart, but no session may stay open behind it.
    if (reason === 'clean-exit') return this.options.lock();
    this.clearUnresponsiveTimer();
    const now = this.now();
    this.crashes.push(now);
    while ((this.crashes[0] ?? now) <= now - CRASH_WINDOW_MS) this.crashes.shift();
    this.recovering = true;
    try {
      await this.options.lock();
      if (this.crashes.length > MAX_QUICK_CRASHES) {
        const choice = await this.options.askAfterRepeatedCrashes();
        if (choice === 'quit') {
          this.options.quit();
          return;
        }
      }
      if (!this.disposed) this.options.reload();
    } finally {
      this.recovering = false;
    }
  }

  /** webContents or BrowserWindow 'unresponsive': lock now, restart if it does not come back. */
  public onUnresponsive(): void {
    if (this.disposed || this.unresponsiveTimer !== null) return;
    void this.options.lock();
    this.unresponsiveTimer = setTimeout(() => {
      this.unresponsiveTimer = null;
      if (!this.disposed) this.options.crashRenderer();
    }, UNRESPONSIVE_GRACE_MS);
  }

  /** webContents or BrowserWindow 'responsive'. */
  public onResponsive(): void {
    this.clearUnresponsiveTimer();
  }

  /**
   * After every lock: a renderer that does not answer may still show the unlocked workspace, so
   * it is restarted. One that answers clears its data itself on the locked event.
   */
  public afterLock(): void {
    // An unresponsive renderer is already on its way to a restart.
    if (this.disposed || this.recovering || this.probing || this.unresponsiveTimer !== null) return;
    this.probing = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), LIVENESS_TIMEOUT_MS);
    });
    // A rejected probe (a page that is loading or already gone) is not a frozen page.
    const answered = this.options.probe().then(
      () => false,
      () => false,
    );
    void Promise.race([answered, timedOut]).then((frozen) => {
      if (timer !== null) clearTimeout(timer);
      this.probing = false;
      if (frozen && !this.disposed && !this.recovering) this.options.crashRenderer();
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.clearUnresponsiveTimer();
  }

  private clearUnresponsiveTimer(): void {
    if (this.unresponsiveTimer !== null) clearTimeout(this.unresponsiveTimer);
    this.unresponsiveTimer = null;
  }
}
