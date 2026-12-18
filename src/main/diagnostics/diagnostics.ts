import type { BackgroundWarningKind } from '../services/background-warnings';

/** Fixed vocabulary of the error log: an area is never free text. */
export type DiagnosticArea =
  | 'main.uncaught'
  | 'main.rejection'
  | 'startup.failed'
  /** ADR-0009: how the data folder was chosen or moved; the reason is the outcome token. */
  | 'startup.data-folder'
  /** ADR 0013: the language file could not be read or the first choice not stored (read, write). */
  | 'startup.language'
  | 'renderer.gone'
  | 'renderer.unresponsive'
  | 'child.gone'
  | 'derivation.failed'
  | 'derivation.timeout'
  | 'derivation.worker-start'
  | 'storage.damaged'
  | 'ipc.unexpected'
  /** ADR 0011: the native module did not load; the reason is a Node error code. */
  | 'windows-hello.load'
  /** ADR 0011: a Windows Hello call failed; the reason is its error code or HRESULT. */
  | 'windows-hello.failed'
  /** ADR 0012: the native pipe server did not load; the reason is a Node error code. */
  | 'browser-pipe.load'
  /** ADR 0012: the browser bridge or its pipe failed; the reason is a fixed code, never data. */
  | 'browser-bridge.failed'
  | `background.${BackgroundWarningKind}`;

export interface DiagnosticDetails {
  /** Only enum-like tokens: Electron reasons, damage kinds, IPC channel names. */
  readonly reason?: string;
  readonly exitCode?: number;
}

export interface DiagnosticSink {
  readonly appRoot: string;
  record(area: DiagnosticArea, error?: unknown, details?: DiagnosticDetails): void;
  recordSync(area: DiagnosticArea, error?: unknown, details?: DiagnosticDetails): void;
}

let sink: DiagnosticSink | null = null;

/** Main installs the error log once at startup; without it every report is dropped. */
export function installDiagnosticSink(next: DiagnosticSink | null): void {
  sink = next;
}

/** The app root that stack frames are made relative to; the working directory before install. */
export function diagnosticAppRoot(): string {
  return sink?.appRoot ?? process.cwd();
}

/** Never throws and never blocks: the line is written later or dropped. */
export function reportDiagnostic(
  area: DiagnosticArea,
  error?: unknown,
  details?: DiagnosticDetails,
): void {
  try {
    sink?.record(area, error, details);
  } catch {
    // A failing log must not turn into a second failure.
  }
}

/** Only where the process ends right away, so that the line is written before it does. */
export function reportDiagnosticSync(
  area: DiagnosticArea,
  error?: unknown,
  details?: DiagnosticDetails,
): void {
  try {
    sink?.recordSync(area, error, details);
  } catch {
    // A failing log must not turn into a second failure.
  }
}
