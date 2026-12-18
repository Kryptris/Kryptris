import { AlertTriangle, LockKeyhole, RotateCcw } from 'lucide-react';
import { Component, Fragment, type ReactNode } from 'react';

import { messages, subscribeLanguage } from '../../shared/i18n';
import type { Notify, ToastMessage } from '../types';
import { type ErrorDetail, runDetached } from '../utils';
import { Button, FramelessShell, InlineNotice, Modal } from './ui';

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
  private unsubscribeLanguage: (() => void) | null = null;

  public static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  public override componentDidMount(): void {
    // A class cannot use useMessages(): the fallback follows a language switch this way.
    this.unsubscribeLanguage = subscribeLanguage(() => {
      if (this.state.failed) this.forceUpdate();
    });
  }

  public override componentWillUnmount(): void {
    this.unsubscribeLanguage?.();
    this.unsubscribeLanguage = null;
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
      messages().app.lockFailed,
    );
  };

  private renderFallback(): ReactNode {
    const { notice } = this.state;
    const m = messages();
    const content = (
      <div className="fatal-screen" role="alert">
        <span className="fatal-screen__icon" aria-hidden="true">
          <AlertTriangle />
        </span>
        <h2>{m.viewError.title}</h2>
        <p>{m.viewError.hint}</p>
        {notice && (
          <InlineNotice
            kind={notice.kind}
            title={notice.title}
            {...(notice.detail === undefined ? {} : { detail: notice.detail })}
          />
        )}
        <div className="button-row">
          <Button variant="primary" icon={<RotateCcw />} onClick={this.reload}>
            {m.viewError.reload}
          </Button>
          <Button icon={<LockKeyhole />} onClick={this.lock}>
            {m.common.lock}
          </Button>
        </div>
      </div>
    );
    if (this.props.variant === 'window') {
      return (
        <FramelessShell notify={this.notify}>
          <main className="frameless-shell__center">{content}</main>
        </FramelessShell>
      );
    }
    if (this.props.variant === 'modal') {
      const close = () => {
        this.reload();
        this.props.onClose?.();
      };
      return (
        <Modal open title={m.viewError.dialogTitle} onClose={close}>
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
