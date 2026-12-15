import type { BackgroundWarningKind } from './services/background-warnings';

interface FailureTarget {
  /** Never rejects. */
  lock(): Promise<void>;
  reportBackgroundWarning(
    kind: BackgroundWarningKind,
    warning: { message: string; action: string | null },
    cause?: unknown,
  ): void;
}

/**
 * The log line names the error and where it came from, but leaves out its message: a message
 * can quote what was being parsed or written, such as file contents.
 */
export function describeForLog(error: unknown): string {
  if (!(error instanceof Error)) return `non-error value (${typeof error})`;
  const code = (error as { code?: unknown }).code;
  const name = typeof code === 'string' ? `${error.name} ${code}` : error.name;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '));
  return [name, ...frames].join('\n');
}

/**
 * process 'uncaughtException': main keeps running, but in a state nobody planned for, so the
 * session is locked first. The warning follows the lock, so the lock screen shows it. Before the
 * controller exists there is no window to tell, so the start ends with a visible error instead
 * (this listener replaces Electron's own error box).
 */
export function handleUncaughtException(
  target: FailureTarget | null,
  error: unknown,
  exitBeforeStart: () => void,
): void {
  console.error(`Kryptris: uncaught exception in the main process: ${describeForLog(error)}`);
  if (target === null) {
    exitBeforeStart();
    return;
  }
  void target.lock().then(() =>
    target.reportBackgroundWarning(
      'internal-lock',
      {
        message: 'Ein interner Fehler ist aufgetreten; Kryptris wurde gesperrt.',
        action: 'Entsperre Kryptris erneut. Falls das wiederholt passiert, starte Kryptris neu.',
      },
      error,
    ),
  );
}

/** process 'unhandledRejection': reported once per session; a lock or cancel is not reported. */
export function handleUnhandledRejection(target: FailureTarget | null, reason: unknown): void {
  console.error(`Kryptris: unhandled rejection in the main process: ${describeForLog(reason)}`);
  target?.reportBackgroundWarning(
    'internal',
    {
      message: 'Ein interner Fehler ist aufgetreten.',
      action: 'Falls sich Kryptris ungewöhnlich verhält, sperre es und starte es neu.',
    },
    reason,
  );
}
