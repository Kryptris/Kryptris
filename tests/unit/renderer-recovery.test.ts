import { describe, expect, it, vi } from 'vitest';

import { RendererRecovery, type RendererRecoveryOptions } from '../../src/main/renderer-recovery';

function setup(overrides: Partial<RendererRecoveryOptions> = {}) {
  const steps: string[] = [];
  let now = 1_000_000;
  const options: RendererRecoveryOptions = {
    lock: vi.fn(() => {
      steps.push('lock');
      return Promise.resolve();
    }),
    reload: vi.fn(() => steps.push('reload')),
    crashRenderer: vi.fn(() => steps.push('crash')),
    askAfterRepeatedCrashes: vi.fn(() => {
      steps.push('ask');
      return Promise.resolve('reload' as const);
    }),
    quit: vi.fn(() => steps.push('quit')),
    now: () => now,
    ...overrides,
  };
  return {
    recovery: new RendererRecovery(options),
    options,
    steps,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('RendererRecovery nach einem Absturz der Anzeige', () => {
  it('sperrt zuerst und lädt dann die eigene Seite neu, die den Sperrbildschirm zeigt', async () => {
    let releaseLock!: () => void;
    const { recovery, options, steps } = setup({
      lock: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            releaseLock = () => {
              steps.push('lock');
              resolve();
            };
          }),
      ),
    });
    const handled = recovery.onRenderProcessGone('crashed');
    await Promise.resolve();
    // Nothing is loaded while the session may still be unlocked.
    expect(options.reload).not.toHaveBeenCalled();
    releaseLock();
    await handled;
    expect(steps).toEqual(['lock', 'reload']);
  });

  it('übergeht ein reguläres Ende des Prozesses', async () => {
    const { recovery, options } = setup();
    await recovery.onRenderProcessGone('clean-exit');
    expect(options.lock).not.toHaveBeenCalled();
    expect(options.reload).not.toHaveBeenCalled();
  });

  it('fragt beim dritten Absturz innerhalb einer Minute, ob neu geladen oder beendet wird', async () => {
    const { recovery, options, steps, advance } = setup({
      askAfterRepeatedCrashes: vi.fn(() => {
        steps.push('ask');
        return Promise.resolve('quit' as const);
      }),
    });
    await recovery.onRenderProcessGone('crashed');
    advance(20_000);
    await recovery.onRenderProcessGone('killed');
    expect(options.askAfterRepeatedCrashes).not.toHaveBeenCalled();
    advance(20_000);
    await recovery.onRenderProcessGone('oom');
    expect(steps).toEqual(['lock', 'reload', 'lock', 'reload', 'lock', 'ask', 'quit']);
  });

  it('lädt nach der Frage neu, wenn der Nutzer das wählt, und zählt nur die letzte Minute', async () => {
    const { recovery, options, advance } = setup();
    await recovery.onRenderProcessGone('crashed');
    advance(30_000);
    await recovery.onRenderProcessGone('crashed');
    advance(30_001);
    // The first crash is more than a minute old: two in the window, no question.
    await recovery.onRenderProcessGone('crashed');
    expect(options.askAfterRepeatedCrashes).not.toHaveBeenCalled();
    advance(1_000);
    await recovery.onRenderProcessGone('crashed');
    expect(options.askAfterRepeatedCrashes).toHaveBeenCalledTimes(1);
    expect(options.reload).toHaveBeenCalledTimes(4);
    expect(options.quit).not.toHaveBeenCalled();
  });

  it('lädt ein geschlossenes Fenster nicht mehr', async () => {
    const { recovery, options } = setup();
    const handled = recovery.onRenderProcessGone('crashed');
    recovery.dispose();
    await handled;
    expect(options.reload).not.toHaveBeenCalled();
  });
});

describe('RendererRecovery bei einer Anzeige, die nicht mehr reagiert', () => {
  it('sperrt sofort und startet die Anzeige neu, wenn sie nach 5 Sekunden nicht reagiert', () => {
    vi.useFakeTimers();
    try {
      const crashRenderer = vi.fn();
      const { recovery, options } = setup({ crashRenderer });
      recovery.onUnresponsive();
      // The window event of the same hang does not start a second timer.
      recovery.onUnresponsive();
      expect(options.lock).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(4_999);
      expect(crashRenderer).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      // The crash leads to render-process-gone, which reloads and counts it.
      expect(crashRenderer).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lässt eine Anzeige laufen, die rechtzeitig wieder reagiert; gesperrt bleibt es', () => {
    vi.useFakeTimers();
    try {
      const crashRenderer = vi.fn();
      const { recovery, options } = setup({ crashRenderer });
      recovery.onUnresponsive();
      vi.advanceTimersByTime(3_000);
      recovery.onResponsive();
      vi.advanceTimersByTime(10_000);
      expect(crashRenderer).not.toHaveBeenCalled();
      expect(options.lock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
