import { describe, expect, it, vi } from 'vitest';

import {
  AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS,
  AutoLockService,
} from '../../src/main/services/auto-lock-service';

describe('AutoLockService', () => {
  it('setzt die Frist bei Aktivität zurück', () => {
    vi.useFakeTimers();
    const onLock = vi.fn();
    const service = new AutoLockService({ onLock });
    service.start(60);
    vi.advanceTimersByTime(45_000);
    service.activity();
    vi.advanceTimersByTime(45_000);
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000);
    expect(onLock).toHaveBeenCalledWith('inactivity');
    vi.useRealTimers();
  });

  it('interpretiert sofort als Sperren beim Verlassen', () => {
    const onLock = vi.fn();
    const service = new AutoLockService({ onLock });
    service.start(0);
    service.lockWhenLeavingIfImmediate();
    expect(onLock).toHaveBeenCalledWith('immediate');
  });
});

/** Injected clock and timers: time moves only through advance(). */
function createClock() {
  let now = Date.parse('2026-07-14T10:00:00.000Z');
  let nextId = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    setTimer: (callback: () => void, delayMs: number) => {
      nextId += 1;
      timers.set(nextId, { at: now + delayMs, callback });
      return nextId as unknown as NodeJS.Timeout;
    },
    clearTimer: (timer: NodeJS.Timeout) => {
      timers.delete(timer as unknown as number);
    },
    advance: (ms: number) => {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= end);
        const next = due.sort((left, right) => left[1].at - right[1].at)[0];
        if (next === undefined) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].callback();
      }
      now = end;
    },
  };
}

function createNotifyingService() {
  const clock = createClock();
  const notified: { at: number; deadline: string | null }[] = [];
  const service = new AutoLockService({
    onLock: vi.fn(),
    onDeadlineChanged: (deadline) => notified.push({ at: clock.now(), deadline }),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { clock, notified, service };
}

describe('AutoLockService: Meldung der Frist', () => {
  it('meldet viele Eingaben desselben Augenblicks einmal', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);

    for (let index = 0; index < 50; index += 1) service.activity();

    expect(notified).toEqual([{ at: clock.now(), deadline: service.getDeadline() }]);
    // The deadline did not move after it was reported, so nothing follows.
    clock.advance(10_000);
    expect(notified).toHaveLength(1);
  });

  it('meldet bei anhaltender Aktivität höchstens einmal je Intervall und zuletzt die aktuelle Frist', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);

    for (let elapsed = 0; elapsed < 5_000; elapsed += 100) {
      clock.advance(100);
      service.activity();
    }
    const deadline = service.getDeadline();
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);

    expect(notified.length).toBeGreaterThanOrEqual(5);
    expect(notified.length).toBeLessThanOrEqual(6);
    for (let index = 1; index < notified.length; index += 1) {
      const gap = (notified[index]?.at ?? 0) - (notified[index - 1]?.at ?? 0);
      expect(gap).toBeGreaterThanOrEqual(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);
    }
    expect(notified.at(-1)?.deadline).toBe(deadline);
  });

  it('meldet eine Eingabe kurz nach dem Start, sobald das Intervall endet', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);
    clock.advance(200);

    service.activity();
    const deadline = service.getDeadline();
    expect(notified).toEqual([]);
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS - 200);

    expect(notified.map((entry) => entry.deadline)).toEqual([deadline]);
  });

  it('meldet beim Start und bei einer geänderten Laufzeit nichts', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);
    clock.advance(5_000);
    service.updateTimeout(120);
    clock.advance(5_000);

    expect(notified).toEqual([]);

    // A report that was waiting for the end of its interval is replaced as well.
    service.activity();
    clock.advance(100);
    service.activity();
    service.updateTimeout(30);
    clock.advance(5_000);
    expect(notified).toHaveLength(1);
  });

  it('meldet nach dem Stoppen nichts mehr', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);
    service.activity();
    clock.advance(100);
    service.activity();

    service.stop();
    clock.advance(5_000);
    service.activity();

    expect(notified).toHaveLength(1);
  });

  it('meldet auch nach einer zurückgestellten Systemuhr sofort', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(60);
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);
    service.activity();

    clock.advance(-3_600_000);
    service.activity();

    expect(notified.map((entry) => entry.deadline)).toEqual([
      '2026-07-14T10:01:01.000Z',
      service.getDeadline(),
    ]);
  });

  it('meldet für die sofortige Sperre keine Frist', () => {
    const { clock, notified, service } = createNotifyingService();
    service.start(0);
    clock.advance(AUTO_LOCK_DEADLINE_NOTIFY_INTERVAL_MS);

    service.activity();

    expect(notified.map((entry) => entry.deadline)).toEqual([null]);
  });
});
