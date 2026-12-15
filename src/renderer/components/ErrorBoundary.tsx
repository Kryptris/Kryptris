import { AlertTriangle, LockKeyhole, RotateCcw } from 'lucide-react';
import { Component, Fragment, type ReactNode } from 'react';

import type { Notify, ToastMessage } from '../types';
import { type ErrorDetail, runDetached } from '../utils';
import { Brand, Button, InlineNotice, Modal, WindowControls } from './ui';

interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * window: replaces the whole window, with its own title bar (the window is frameless).
   * panel: replaces one view inside the workspace. modal: replaces a dialog.
   */
  variant: 'window' | 'panel' | 'modal';
  /** Reports a failed lock. Without it, the boundary shows the failure itself. */
  notify?: Notify;
  /** Closes the dialog that failed (variant modal). */
  onClose?: () => void;
  /** Another value (another section, entry or dialog) shows the children again. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  failed: boolean;
  /** Changes on 'Ansicht neu laden', so that the children mount afresh. */
  generation: number;
  notice: { kind: ToastMessage['kind']; title: string; detail?: string | ErrorDetail } | null;
}

/**
 * Catches a render error of its children, so that one broken view does not empty the whole
 * window. The fallback names no data of the view; it offers to load the view again or to lock.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { failed: false, generation: 0, notice: null };

  public static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  public override componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.reload();
  }

  private readonly notify: Notify = (kind, title, detail) => {
    if (this.props.notify) this.props.notify(kind, title, detail);
    else this.setState({ notice: { kind, title, ...(detail === undefined ? {} : { detail }) } });
  };

  private readonly reload = (): void => {
    this.setState((current) => ({
      failed: false,
      generation: current.generation + 1,
      notice: null,
    }));
  };

  private readonly lock = (): void => {
    runDetached(
      async () => {
        await window.vaulta.system.lock();
        // Nothing else is mounted that could follow the lock: show the lock screen afresh.
        if (this.props.variant === 'window') this.reload();
      },
      this.notify,
      'Kryptris konnte nicht gesperrt werden',
    );
  };

  private renderFallback(): ReactNode {
    const { notice } = this.state;
    const content = (
      <div className="fatal-screen" role="alert">
        <span className="fatal-screen__icon" aria-hidden="true">
          <AlertTriangle />
        </span>
        <h2>Diese Ansicht konnte nicht angezeigt werden.</h2>
        <p>Lade die Ansicht neu. Falls der Fehler bleibt, sperre Kryptris.</p>
        {notice && (
          <InlineNotice
            kind={notice.kind}
            title={notice.title}
            {...(notice.detail === undefined ? {} : { detail: notice.detail })}
          />
        )}
        <div className="button-row">
          <Button variant="primary" icon={<RotateCcw />} onClick={this.reload}>
            Ansicht neu laden
          </Button>
          <Button icon={<LockKeyhole />} onClick={this.lock}>
            Sperren
          </Button>
        </div>
      </div>
    );
    if (this.props.variant === 'window') {
      return (
        <main className="auth-shell">
          <header className="auth-titlebar drag-region">
            <Brand />
            <WindowControls notify={this.notify} />
          </header>
          {content}
        </main>
      );
    }
    if (this.props.variant === 'modal') {
      const close = () => {
        this.reload();
        this.props.onClose?.();
      };
      return (
        <Modal open title="Anzeigefehler" onClose={close}>
          {content}
        </Modal>
      );
    }
    return content;
  }

  public override render(): ReactNode {
    if (this.state.failed) return this.renderFallback();
    return <Fragment key={this.state.generation}>{this.props.children}</Fragment>;
  }
}
