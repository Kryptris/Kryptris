/** Crashes within this window count together; more than MAX_QUICK_CRASHES ask the user. */
const CRASH_WINDOW_MS = 60_000;
const MAX_QUICK_CRASHES = 2;

export interface RendererRecoveryOptions {
  /** Locks the session; never rejects. */
  lock: () => Promise<void>;
  /** Loads the renderer's own page again; with the session locked it shows the lock screen. */
  reload: () => void;
  /** Asked after repeated crashes: load the page again, or quit. */
  askAfterRepeatedCrashes: () => Promise<'reload' | 'quit'>;
  quit: () => void;
  now?: () => number;
}

/**
 * Keeps a crashed renderer from leaving the session unlocked behind a dead window. Main owns the
 * lock: on a crash it locks first and then starts the page again, which shows the lock screen.
 */
export class RendererRecovery {
  private readonly crashes: number[] = [];
  private disposed = false;
  private readonly now: () => number;

  public constructor(private readonly options: RendererRecoveryOptions) {
    this.now = options.now ?? Date.now;
  }

  /** webContents 'render-process-gone'. */
  public async onRenderProcessGone(reason: string): Promise<void> {
    if (reason === 'clean-exit' || this.disposed) return;
    const now = this.now();
    this.crashes.push(now);
    while ((this.crashes[0] ?? now) <= now - CRASH_WINDOW_MS) this.crashes.shift();
    await this.options.lock();
    if (this.crashes.length > MAX_QUICK_CRASHES) {
      const choice = await this.options.askAfterRepeatedCrashes();
      if (choice === 'quit') {
        this.options.quit();
        return;
      }
    }
    if (!this.disposed) this.options.reload();
  }

  public dispose(): void {
    this.disposed = true;
  }
}
