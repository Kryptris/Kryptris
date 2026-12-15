import { afterEach, describe, expect, it, vi } from 'vitest';

import { BackgroundWarnings } from '../../src/main/services/background-warnings';
import {
  describeForLog,
  handleUncaughtException,
  handleUnhandledRejection,
} from '../../src/main/process-failures';
import { VaultaError } from '../../src/shared/errors';

function setup() {
  const steps: string[] = [];
  const warnings = new BackgroundWarnings((warning) => steps.push(`warn:${warning.message}`));
  const target = {
    lock: vi.fn(() => {
      steps.push('lock');
      return Promise.resolve();
    }),
    reportBackgroundWarning: vi.fn(
      (
        kind: Parameters<BackgroundWarnings['report']>[0],
        warning: { message: string; action: string | null },
        cause?: unknown,
      ) => {
        warnings.report(kind, warning, cause);
      },
    ),
  };
  return { steps, target };
}

describe('Fehler, die im Hauptprozess niemand abgefangen hat', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sperrt bei einer nicht abgefangenen Ausnahme und meldet es danach', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { steps, target } = setup();
    handleUncaughtException(target, new Error('kaputt'), () => undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(steps).toEqual([
      'lock',
      'warn:Ein interner Fehler ist aufgetreten; Kryptris wurde gesperrt.',
    ]);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('meldet eine nicht behandelte Ablehnung einmal je Sitzung, eine Sperre gar nicht', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { steps, target } = setup();
    handleUnhandledRejection(target, new VaultaError('LOCKED', 'Gesperrt'));
    handleUnhandledRejection(target, new Error('eins'));
    handleUnhandledRejection(target, new Error('zwei'));
    expect(target.lock).not.toHaveBeenCalled();
    expect(steps).toEqual(['warn:Ein interner Fehler ist aufgetreten.']);
  });

  it('erklärt eine Sperre nach einer Ausnahme auch nach einer gemeldeten Ablehnung', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { steps, target } = setup();
    handleUnhandledRejection(target, new Error('harmlos'));
    handleUncaughtException(target, new Error('kaputt'), () => undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(steps).toEqual([
      'warn:Ein interner Fehler ist aufgetreten.',
      'lock',
      'warn:Ein interner Fehler ist aufgetreten; Kryptris wurde gesperrt.',
    ]);
  });

  it('beendet vor dem Start sichtbar und schreibt keine Fehlermeldung ins Protokoll', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(
      new SyntaxError('Unexpected token, "geheim-123" is not valid JSON'),
      {
        code: 'E_TEST',
      },
    );
    const exitBeforeStart = vi.fn();
    handleUncaughtException(null, error, exitBeforeStart);
    handleUnhandledRejection(null, 'geheim-456');
    // Before the controller exists the start ends with a visible error, not only a log line.
    expect(exitBeforeStart).toHaveBeenCalledTimes(1);
    const logged = log.mock.calls.flat().join('\n');
    expect(logged).toContain('SyntaxError E_TEST');
    expect(logged).not.toContain('geheim');
    expect(describeForLog(error)).toMatch(/\n\s+at /);
  });
});
