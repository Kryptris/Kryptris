import {
  AlertTriangle,
  Check,
  ChevronLeft,
  CircleAlert,
  Copy,
  Eye,
  EyeOff,
  Info,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Minus,
  SearchX,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ButtonHTMLAttributes, FormEvent, PropsWithChildren, ReactNode } from 'react';
import { forwardRef, useId, useLayoutEffect, useRef, useState } from 'react';

import { restoreFocus, trapTab, useLayer } from '../layer-stack';
import type { Notify, ToastMessage } from '../types';
import { describeError, type ErrorDetail, runDetached } from '../utils';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  busy?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = 'secondary',
  busy = false,
  icon,
  children,
  disabled,
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      className={`button button--${variant} ${className}`}
      disabled={disabled === true || busy}
      {...props}
    >
      {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, active = false, className = '', children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={`icon-button ${active ? 'is-active' : ''} ${className}`}
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
});

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`} aria-label="Kryptris">
      <span className="brand__mark" aria-hidden="true">
        <ShieldCheck />
        <LockKeyhole />
      </span>
      {!compact && <span className="brand__word">Kryptris</span>}
    </div>
  );
}

export function WindowControls({ notify }: { notify: Notify }) {
  return (
    <div className="window-controls no-drag" aria-label="Fenstersteuerung">
      <IconButton
        label="Minimieren"
        onClick={() =>
          runDetached(
            () => window.vaulta.window.minimize(),
            notify,
            'Fenster konnte nicht minimiert werden',
          )
        }
      >
        <Minus />
      </IconButton>
      <IconButton
        label="Maximieren oder wiederherstellen"
        onClick={() =>
          runDetached(
            () => window.vaulta.window.toggleMaximize(),
            notify,
            'Fenstergröße konnte nicht geändert werden',
          )
        }
      >
        <Maximize2 />
      </IconButton>
      <IconButton
        label="Kryptris schließen"
        className="window-controls__close"
        onClick={() =>
          runDetached(
            () => window.vaulta.window.close(),
            notify,
            'Kryptris konnte nicht geschlossen werden',
          )
        }
      >
        <X />
      </IconButton>
    </div>
  );
}

/** Why a dialog asks to close: Escape, a click on the dimmed background or its close button. */
export type CloseReason = 'escape' | 'backdrop' | 'button';

interface ModalProps extends PropsWithChildren {
  open: boolean;
  title: string;
  description?: string;
  size?: 'small' | 'medium' | 'large' | 'wide';
  onClose: () => void;
  /** Decides about Escape, the background and the close button instead of onClose (dirty guard). */
  onRequestClose?: (reason: CloseReason) => void;
  /** A click on the dimmed background closes the dialog; only for dialogs that show, never edit. */
  dismissOnBackdrop?: boolean;
  /** Takes the focus on close when the element that opened the dialog is gone or disabled. */
  focusFallback?: () => HTMLElement | null | undefined;
  footer?: ReactNode;
  closeLabel?: string;
}

/** Text fields only: a checkbox in a confirmation must not take the first keystroke. */
const FIRST_FIELD =
  'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select:not([disabled]), textarea:not([disabled])';

export function Modal(props: ModalProps) {
  if (!props.open) return null;
  return <ModalLayer {...props} />;
}

function ModalLayer({
  title,
  description,
  size = 'medium',
  onClose,
  onRequestClose,
  dismissOnBackdrop = false,
  focusFallback,
  footer,
  closeLabel = 'Dialog schließen',
  children,
}: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Read while rendering, before an autoFocus child takes the focus in the commit.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const requestClose = (reason: CloseReason) => {
    if (onRequestClose) onRequestClose(reason);
    else onClose();
  };
  const fallbackRef = useRef(focusFallback);
  useLayoutEffect(() => {
    fallbackRef.current = focusFallback;
  }, [focusFallback]);

  useLayer((event) => {
    const panel = panelRef.current;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      requestClose('escape');
    } else if (event.key === 'Tab' && panel) {
      trapTab(event, panel);
    }
  });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    // An autoFocus field already has the focus; never pull it back to the panel.
    if (!panel.contains(document.activeElement)) {
      const target =
        panel.querySelector<HTMLElement>('[data-autofocus]') ??
        panel.querySelector<HTMLElement>(FIRST_FIELD) ??
        panel;
      target.focus();
    }
    return () => restoreFocus(panel, opener, fallbackRef.current);
  }, [opener]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) requestClose('backdrop');
      }}
    >
      <div
        className={`modal modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        ref={panelRef}
        tabIndex={-1}
      >
        <header className="modal__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
          <IconButton label={closeLabel} onClick={() => requestClose('button')}>
            <X />
          </IconButton>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </div>
    </div>
  );
}

interface PasswordConfirmProps {
  open: boolean;
  title: string;
  description: string;
  confirmationLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}

export function PasswordConfirm({
  open,
  title,
  description,
  confirmationLabel = 'Bestätigen',
  danger = false,
  busy = false,
  onClose,
  onConfirm,
}: PasswordConfirmProps) {
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorDetail | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    // A rejection (a wrong password, a full disk) stays visible here; the dialog stays open.
    void onConfirm(password)
      .catch((caught: unknown) => setError(describeError(caught)))
      .finally(() => {
        setPassword('');
        setPending(false);
      });
  };

  const close = () => {
    setPassword('');
    setError(null);
    onClose();
  };

  return (
    <Modal open={open} title={title} description={description} size="small" onClose={close}>
      <form className="stack" onSubmit={submit}>
        <Field label="Master-Passwort">
          <PasswordInput
            value={password}
            onChange={setPassword}
            autoFocus
            autoComplete="current-password"
          />
        </Field>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={close}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant={danger ? 'danger' : 'primary'}
            disabled={!password}
            busy={busy || pending}
          >
            {confirmationLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface FieldProps extends PropsWithChildren {
  label: string;
  hint?: string;
  hintId?: string;
  htmlFor?: string;
  error?: string;
  className?: string;
}

export function Field({
  label,
  hint,
  hintId,
  htmlFor,
  error,
  className = '',
  children,
}: FieldProps) {
  return (
    <label className={`field ${error ? 'field--error' : ''} ${className}`} htmlFor={htmlFor}>
      <span className="field__label">{label}</span>
      {children}
      {hint && (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      )}
      {error && <span className="field__error">{error}</span>}
    </label>
  );
}

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  name?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
}

export function PasswordInput({
  value,
  onChange,
  placeholder,
  autoComplete = 'off',
  autoFocus,
  name,
  ariaLabel,
  ariaDescribedBy,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="input-with-action">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        name={name}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <IconButton
        type="button"
        label={visible ? 'Wert ausblenden' : 'Wert anzeigen'}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </IconButton>
    </span>
  );
}

/** The one place that words what the user can do about a failure, as main gives it. */
export function ActionHint({ action }: { action: string | null | undefined }) {
  if (!action) return null;
  return <p className="action-hint">Was du tun kannst: {action}</p>;
}

export function InlineNotice({
  kind,
  title,
  detail,
  children,
}: PropsWithChildren<{
  kind: ToastMessage['kind'];
  title?: string;
  /** A failure from describeError (or a plain text): its message, then children, then the action. */
  detail?: string | ErrorDetail;
}>) {
  const icons = {
    success: <Check />,
    info: <Info />,
    warning: <AlertTriangle />,
    error: <CircleAlert />,
  };
  return (
    <div className={`notice notice--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="notice__icon">{icons[kind]}</span>
      <div>
        {title && <strong>{title}</strong>}
        <div>
          {typeof detail === 'object' ? detail.message : detail}
          {children}
        </div>
        {typeof detail === 'object' && <ActionHint action={detail.action} />}
      </div>
    </div>
  );
}

export function LoadingState({ label = 'Kryptris wird geladen …' }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon" aria-hidden="true">
        <SearchX />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ToastRegion({
  messages,
  onDismiss,
}: {
  messages: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="false">
      {messages.map((message) => (
        <div
          className={`toast toast--${message.kind}`}
          key={message.id}
          role={message.kind === 'error' || message.kind === 'warning' ? 'alert' : 'status'}
        >
          <div>
            <strong>{message.title}</strong>
            {message.message && <p>{message.message}</p>}
            <ActionHint action={message.action} />
          </div>
          <IconButton label="Meldung schließen" onClick={() => onDismiss(message.id)}>
            <X />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

export function CopyButton({ label, onCopy }: { label: string; onCopy: () => void }) {
  return (
    <IconButton label={label} onClick={onCopy}>
      <Copy />
    </IconButton>
  );
}

export function BackButton({ onClick, label = 'Zurück' }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="ghost" icon={<ChevronLeft />} onClick={onClick}>
      {label}
    </Button>
  );
}
