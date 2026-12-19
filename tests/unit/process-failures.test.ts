import { afterEach, describe, expect, it, vi } from 'vitest';

import { installDiagnosticSink, type DiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import { BackgroundWarnings } from '../../src/main/services/background-warnings';
import {
  describeForLog,
  handleUncaughtException,
  handleUnhandledRejection,
} from '../../src/main/process-failures';
import { VaultaError } from '../../src/shared/errors';
import { setLanguage } from '../../src/shared/i18n';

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

  it('meldet in der Sprache, die beim Melden gilt (ADR 0013)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { target } = setup();
    setLanguage('en');
    handleUnhandledRejection(target, new Error('harmlos'));
    handleUncaughtException(target, new Error('kaputt'), () => undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(
      target.reportBackgroundWarning.mock.calls.map(([kind, warning]) => [kind, warning]),
    ).toEqual([
      [
        'internal',
        {
          message: 'An internal error occurred.',
          action: 'If Kryptris behaves unusually, lock it and restart it.',
        },
      ],
      [
        'internal-lock',
        {
          message: 'An internal error occurred; Kryptris has been locked.',
          action: 'Unlock Kryptris again. If this keeps happening, restart Kryptris.',
        },
      ],
    ]);

    setLanguage('de');
    handleUnhandledRejection(target, new Error('wieder'));
    expect(target.reportBackgroundWarning.mock.lastCall?.[1]).toEqual({
      message: 'Ein interner Fehler ist aufgetreten.',
      action: 'Falls sich Kryptris ungewöhnlich verhält, sperre es und starte es neu.',
    });
  });

  it('beendet vor dem Start sichtbar und schreibt keine Fehlermeldung ins Protokoll', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(
      new SyntaxError('Unexpected token, "geheim-123" is not valid JSON'),
      {
        code: 'EACCES',
      },
    );
    const exitBeforeStart = vi.fn();
    handleUncaughtException(null, error, exitBeforeStart);
    handleUnhandledRejection(null, 'geheim-456');
    // Before the controller exists the start ends with a visible error, not only a log line.
    expect(exitBeforeStart).toHaveBeenCalledTimes(1);
    const logged = log.mock.calls.flat().join('\n');
    expect(logged).toContain('SyntaxError EACCES');
    expect(logged).not.toContain('geheim');
    expect(describeForLog(error)).toMatch(/\n\s+at /);
  });

  it('schreibt in die Konsole nur Namen, Codes und Frames des App-Codes', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = Object.assign(new Error('open /home/max/geheim.csv'), {
      code: 'ENOENT',
      syscall: 'open',
      path: '/home/max/geheim.csv',
    });
    const error = Object.assign(new Error('Tresor „Privat“', { cause }), { code: 'geheim-code' });
    error.stack = [
      'Error: Tresor „Privat“',
      '    at fremd (/home/max/geheim.js:1:1)',
      `    at App.run (${process.cwd()}/dist/main/main/x.js:2:3)`,
    ].join('\n');
    handleUnhandledRejection(null, error);
    const logged = log.mock.calls.flat().join('\n');
    expect(logged).toContain('Error\n    at App.run (dist/main/main/x.js:2:3)');
    expect(logged).toContain('caused by Error ENOENT open');
    for (const secret of ['geheim', 'Privat', '/home/max']) expect(logged).not.toContain(secret);
  });

  it('schreibt Ausnahmen und Ablehnungen ins Fehlerprotokoll, vor dem Start nicht doppelt', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const record = vi.fn<DiagnosticSink['record']>();
    const recordSync = vi.fn<DiagnosticSink['recordSync']>();
    installDiagnosticSink({ appRoot: process.cwd(), record, recordSync });
    try {
      const { target } = setup();
      const uncaught = new Error('kaputt');
      handleUncaughtException(target, uncaught, () => undefined);
      handleUnhandledRejection(target, 'geheim');
      handleUncaughtException(null, new Error('vor dem Start'), () => undefined);
      expect(record.mock.calls).toEqual([
        ['main.uncaught', uncaught, undefined],
        ['main.rejection', 'geheim', undefined],
      ]);
      expect(recordSync).not.toHaveBeenCalled();
    } finally {
      installDiagnosticSink(null);
    }
  });
});
