import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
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
import type {
  ButtonHTMLAttributes,
  FormEvent,
  KeyboardEvent,
  PropsWithChildren,
  ReactNode,
  Ref,
} from 'react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { BUILD_VARIANT, PRODUCT_NAME } from '../../shared/features.generated';
import { useMessages } from '../i18n';
import { restoreFocus, trapTab, useLayer } from '../layer-stack';
import type { Notify, ToastMessage } from '../types';
import { describeError, type ErrorDetail, runDetached } from '../utils';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';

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
  const m = useMessages();
  return (
    <div className="window-controls no-drag" aria-label={m.window.controls}>
      <WindowButton
        label={m.window.minimize}
        onClick={() =>
          runDetached(() => window.vaulta.window.minimize(), notify, m.window.minimizeFailed)
        }
      >
        <Minus />
      </WindowButton>
      <WindowButton
        label={m.window.maximize}
        onClick={() =>
          runDetached(() => window.vaulta.window.toggleMaximize(), notify, m.window.maximizeFailed)
        }
      >
        <Maximize2 />
      </WindowButton>
      <WindowButton
        label={m.window.close}
        className="window-control--close"
        onClick={() =>
          runDetached(() => window.vaulta.window.close(), notify, m.window.closeFailed)
        }
      >
        <X />
      </WindowButton>
    </div>
  );
}

/** A square Windows caption button: full title-bar height, no radius, no border. */
function WindowButton({
  label,
  className = '',
  onClick,
  children,
}: {
  label: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`window-control ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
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
  closeLabel,
  children,
}: ModalProps) {
  const m = useMessages();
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
          <IconButton label={closeLabel ?? m.ui.closeDialog} onClick={() => requestClose('button')}>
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
  confirmationLabel,
  danger = false,
  busy = false,
  onClose,
  onConfirm,
}: PasswordConfirmProps) {
  const m = useMessages();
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
        <Field label={m.common.masterPassword}>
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
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant={danger ? 'danger' : 'primary'}
            disabled={!password}
            busy={busy || pending}
          >
            {confirmationLabel ?? m.common.confirm}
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
  /** A problem with the value: danger border, the message with an icon below the control. */
  error?: string | undefined;
  /** The message's id, for the control's aria-describedby. */
  errorId?: string;
  className?: string;
}

export function Field({
  label,
  hint,
  hintId,
  htmlFor,
  error,
  errorId,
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
      {error && (
        <span className="field__error" id={errorId} role="alert">
          <CircleAlert aria-hidden="true" />
          {error}
        </span>
      )}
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
  ariaDescribedBy?: string | undefined;
  /** Marks a refused value (aria-invalid). */
  invalid?: boolean;
  inputRef?: Ref<HTMLInputElement>;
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
  invalid = false,
  inputRef,
}: PasswordInputProps) {
  const m = useMessages();
  const [visible, setVisible] = useState(false);
  return (
    <span className="input-with-action">
      <input
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        className={visible ? 'secret-value' : undefined}
        value={value}
        name={name}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <IconButton
        type="button"
        label={visible ? m.ui.hideValue : m.ui.showValue}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </IconButton>
    </span>
  );
}

/** A section that shows its content only on request; closed, it renders nothing of it. */
export function Disclosure({
  title,
  expanded,
  onToggle,
  children,
}: PropsWithChildren<{ title: string; expanded: boolean; onToggle: () => void }>) {
  const panelId = useId();
  return (
    <section className="disclosure">
      <h3>
        <button
          type="button"
          className="disclosure__toggle"
          aria-expanded={expanded}
          {...(expanded ? { 'aria-controls': panelId } : {})}
          onClick={onToggle}
        >
          <ChevronRight aria-hidden="true" />
          {title}
        </button>
      </h3>
      {expanded && (
        <div className="disclosure__panel" id={panelId}>
          {children}
        </div>
      )}
    </section>
  );
}

const METER_STEPS = 4;

/** A rough strength in four steps, from the length and the mix of character classes. */
export function PasswordMeter({ password }: { password: string }) {
  const m = useMessages();
  let score = 0;
  if (password.length >= 12) score++;
  if (password.length >= 18) score++;
  if (/[a-z]/u.test(password) && /[A-Z]/u.test(password)) score++;
  if (/\d/u.test(password) || /[^\p{L}\p{N}]/u.test(password)) score++;
  return (
    <div
      className="password-meter"
      role="meter"
      aria-label={m.ui.passwordStrength(score, METER_STEPS)}
      aria-valuemin={0}
      aria-valuemax={METER_STEPS}
      aria-valuenow={score}
    >
      {[1, 2, 3, 4].map((part) => (
        <span className={part <= score ? 'is-filled' : ''} key={part} />
      ))}
    </div>
  );
}

/** The one place that words what the user can do about a failure, as main gives it. */
export function ActionHint({ action }: { action: string | null | undefined }) {
  const m = useMessages();
  if (!action) return null;
  return <p className="action-hint">{m.ui.actionHint(action)}</p>;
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

/**
 * A screen without the workspace's top bar (start, failure, no vault). The window is frameless,
 * so it still needs a bar to drag and the window controls.
 */
export function FramelessShell({
  notify,
  actions,
  children,
}: PropsWithChildren<{ notify: Notify; actions?: ReactNode }>) {
  return (
    <div className="frameless-shell">
      <header className="frameless-shell__bar drag-region">
        <Brand />
        {actions && <div className="frameless-shell__actions">{actions}</div>}
        <WindowControls notify={notify} />
      </header>
      {children}
    </div>
  );
}

/** Every screen of a test build says so; a release build shows nothing. */
export function BuildVariantBanner() {
  const m = useMessages();
  useEffect(() => {
    // Electron takes the window title (taskbar, Alt+Tab) from index.html, which says Kryptris.
    if (BUILD_VARIANT !== 'release') document.title = PRODUCT_NAME;
  }, []);
  if (BUILD_VARIANT === 'release') return null;
  return (
    <div className="build-variant-banner" role="note">
      {m.app.experimentalBanner}
    </div>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const m = useMessages();
  return (
    <div className="loading-state" role="status">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>{label ?? m.app.loading}</span>
    </div>
  );
}

export function EmptyState({
  icon = <SearchX />,
  title,
  description,
  action,
  secondaryAction,
}: {
  /** A 32 px line icon; the default stands for "nothing found". */
  icon?: ReactNode;
  title: string;
  /** One sentence. */
  description: string;
  /** The one primary button. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon" aria-hidden="true">
        {icon}
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {(action || secondaryAction) && (
        <div className="empty-state__actions">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}

/**
 * Rows in the list geometry while a list loads. The status and its label are there at once (for
 * assistive technology); the rows appear after 150 ms, so that a fast answer does not flash.
 */
export function SkeletonRows({
  rows = 8,
  label: ownLabel,
  pulse = false,
}: {
  rows?: number;
  label?: string;
  pulse?: boolean;
}) {
  const m = useMessages();
  const label = ownLabel ?? m.common.loading;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), 150);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className={`skeleton-rows ${pulse ? 'skeleton-rows--pulse' : ''}`}
      role="status"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: shown ? rows : 0 }, (_row, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <span className="skeleton skeleton--square" />
          <span className="skeleton-row__lines">
            <span className="skeleton skeleton--line" />
            <span className="skeleton skeleton--line skeleton--short" />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * A tool page (security, backups, reports …): a header with the title, one sentence and the
 * primary action, then the content at a readable width.
 */
export function ToolPage({
  title,
  description,
  actions,
  className = '',
  children,
}: PropsWithChildren<{
  title: string;
  /** One sentence. */
  description?: string;
  /** The primary action, in the header row. */
  actions?: ReactNode;
  className?: string;
}>) {
  const titleId = useId();
  return (
    <section className={`tool-page ${className}`} aria-labelledby={titleId}>
      <header className="tool-page__header">
        <div className="tool-page__heading">
          <h1 id={titleId}>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="tool-page__actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export interface PageTab<T extends string> {
  id: T;
  label: string;
  /** A short count after the label, e.g. the hits of the last check, with its spoken form. */
  badge?: { text: string; label: string } | null;
}

export interface PagePanel<T extends string> {
  id: string;
  /** The tabs that show this panel; several tabs may share one (each sets the panel's mode). */
  tabs: readonly T[];
  content: ReactNode;
}

/**
 * A tool page with tabs. A panel is mounted on its first visit and then kept while the page is
 * open, hidden when another tab is chosen, so that what it found or typed survives a tab switch.
 */
export function TabbedPage<T extends string>({
  title,
  description,
  tabs,
  active,
  onSelect,
  panels,
  className = '',
}: {
  title: string;
  /** One sentence. */
  description?: string;
  tabs: readonly PageTab<T>[];
  active: T;
  onSelect: (tab: T) => void;
  panels: readonly PagePanel<T>[];
  className?: string;
}) {
  const baseId = useId();
  const tabId = (tab: T) => `${baseId}-tab-${tab}`;
  const panelId = (panel: string) => `${baseId}-panel-${panel}`;
  const panelOf = (tab: T) => panels.find((panel) => panel.tabs.includes(tab));
  const activePanel = panelOf(active);
  const [visited, setVisited] = useState<readonly string[]>(() =>
    activePanel === undefined ? [] : [activePanel.id],
  );
  // Derived from the props during render (React's pattern for state that follows a prop).
  if (activePanel !== undefined && !visited.includes(activePanel.id)) {
    setVisited([...visited, activePanel.id]);
  }

  const select = (tab: T, focus: boolean) => {
    onSelect(tab);
    if (focus) document.getElementById(tabId(tab))?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index <= 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    const tab = next === null ? undefined : tabs[next];
    if (tab === undefined) return;
    event.preventDefault();
    select(tab.id, true);
  };

  return (
    <ToolPage
      title={title}
      {...(description === undefined ? {} : { description })}
      className={`tool-page--tabbed ${className}`}
    >
      <div className="page-tabs" role="tablist" aria-label={title}>
        {tabs.map((tab) => {
          const selected = tab.id === active;
          const panel = panelOf(tab.id);
          return (
            <button
              key={tab.id}
              id={tabId(tab.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              {...(panel === undefined ? {} : { 'aria-controls': panelId(panel.id) })}
              {...(tab.badge ? { 'aria-label': `${tab.label}, ${tab.badge.label}` } : {})}
              tabIndex={selected ? 0 : -1}
              className={selected ? 'is-active' : ''}
              onClick={() => select(tab.id, false)}
              onKeyDown={onKeyDown}
            >
              <span>{tab.label}</span>
              {tab.badge && (
                <span className="page-tabs__badge" aria-hidden="true">
                  {tab.badge.text}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {panels
        .filter((panel) => visited.includes(panel.id))
        .map((panel) => {
          const shown = panel === activePanel;
          return (
            <div
              key={panel.id}
              id={panelId(panel.id)}
              className="page-tabs__panel"
              role="tabpanel"
              aria-labelledby={tabId(shown ? active : (panel.tabs[0] ?? active))}
              hidden={!shown}
            >
              {panel.content}
            </div>
          );
        })}
    </ToolPage>
  );
}

export function ToolSection({
  title,
  actions,
  className = '',
  children,
}: PropsWithChildren<{ title: string; actions?: ReactNode; className?: string }>) {
  const titleId = useId();
  return (
    <section className={`tool-section ${className}`} aria-labelledby={titleId}>
      <header className="tool-section__header">
        <h2 id={titleId}>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

const TOAST_ICONS = {
  success: <Check aria-hidden="true" />,
  info: <Info aria-hidden="true" />,
  warning: <AlertTriangle aria-hidden="true" />,
  error: <CircleAlert aria-hidden="true" />,
};

function Toast({
  message,
  onDismiss,
  onFocusGone,
}: {
  message: ToastMessage;
  onDismiss: (id: number) => void;
  onFocusGone: () => void;
}) {
  const m = useMessages();
  const node = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);
  const button = message.actionButton;

  // A toast that leaves with the focus in it (closed, run, pushed out) gives the focus up, so
  // its region does not hold the other toasts' timers for ever. The region then re-reads where
  // the focus is: Chromium drops the focus of a button that becomes disabled (the running
  // action) without a blur event, so the region cannot rely on one.
  useLayoutEffect(() => {
    const element = node.current;
    return () => {
      const active = document.activeElement;
      if (element && active instanceof HTMLElement && element.contains(active)) active.blur();
      onFocusGone();
    };
  }, [onFocusGone]);

  const runAction = () => {
    if (!button || running) return;
    setRunning(true);
    // The action reports its own failure; the toast then stays so it can be tried again.
    void new Promise<void>((resolve) => resolve(button.run())).then(
      () => onDismiss(message.id),
      () => setRunning(false),
    );
  };
  return (
    <div
      ref={node}
      className={`toast toast--${message.kind}`}
      role={message.kind === 'error' || message.kind === 'warning' ? 'alert' : 'status'}
    >
      <span className="toast__icon">{TOAST_ICONS[message.kind]}</span>
      <div className="toast__text">
        <strong>{message.title}</strong>
        {message.message && <p>{message.message}</p>}
        <ActionHint action={message.action} />
      </div>
      {button && (
        <Button
          variant="ghost"
          className="toast__action"
          disabled={running}
          aria-busy={running || undefined}
          onClick={runAction}
        >
          {button.label}
        </Button>
      )}
      <IconButton
        className="toast__close"
        label={m.ui.closeMessage}
        onClick={() => onDismiss(message.id)}
      >
        <X />
      </IconButton>
    </div>
  );
}

/** Is the point on a toast? Toasts take no pointer events, so hover is found by position. */
function pointOnToast(region: HTMLElement, x: number, y: number): boolean {
  for (const toast of region.querySelectorAll('.toast')) {
    const rect = toast.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
  }
  return false;
}

export function ToastRegion({
  messages,
  onDismiss,
  onHoldChange,
}: {
  messages: ToastMessage[];
  onDismiss: (id: number) => void;
  /** True while the pointer rests on a toast or focus is inside one: timers pause. */
  onHoldChange?: ((held: boolean) => void) | undefined;
}) {
  const region = useRef<HTMLDivElement>(null);
  const hovered = useRef(false);
  const focused = useRef(false);
  const holdChange = useRef(onHoldChange);
  useLayoutEffect(() => {
    holdChange.current = onHoldChange;
  });
  const sync = useCallback(() => holdChange.current?.(hovered.current || focused.current), []);
  const onFocusGone = useCallback(() => {
    const active = document.activeElement;
    focused.current = active !== null && (region.current?.contains(active) ?? false);
    sync();
  }, [sync]);
  const anyShown = messages.length > 0;

  useEffect(() => {
    const element = region.current;
    if (!anyShown || !element) return;
    let frame = 0;
    let point: { x: number; y: number } | null = null;
    const check = () => {
      frame = 0;
      const next = point !== null && pointOnToast(element, point.x, point.y);
      if (next === hovered.current) return;
      hovered.current = next;
      sync();
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(check);
    };
    const onMove = (event: PointerEvent) => {
      point = { x: event.clientX, y: event.clientY };
      schedule();
    };
    const onLeave = () => {
      point = null;
      schedule();
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      if (hovered.current) {
        hovered.current = false;
        sync();
      }
    };
  }, [anyShown, sync]);

  return (
    <div
      ref={region}
      className="toast-region"
      aria-live="polite"
      aria-atomic="false"
      onFocus={() => {
        focused.current = true;
        sync();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        focused.current = false;
        sync();
      }}
    >
      {messages.map((message) => (
        <Toast key={message.id} message={message} onDismiss={onDismiss} onFocusGone={onFocusGone} />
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

export function BackButton({ onClick, label }: { onClick: () => void; label?: string }) {
  const m = useMessages();
  return (
    <Button variant="ghost" icon={<ChevronLeft />} onClick={onClick}>
      {label ?? m.common.back}
    </Button>
  );
}
