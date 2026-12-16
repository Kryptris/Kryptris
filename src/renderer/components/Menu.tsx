import { Check } from 'lucide-react';
import type { PropsWithChildren, ReactNode, RefObject } from 'react';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { focusableIn, useLayer } from '../layer-stack';

/** Space kept between a menu or popover and the window edge, and between it and its anchor. */
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
const ITEM_SELECTOR =
  '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';

/**
 * Places a floating panel at the anchor: below and left-aligned, above when there is more room
 * there, shifted to stay inside the window. Reads layout only on open, resize and scroll.
 */
function useAnchoredPlacement(
  panelRef: RefObject<HTMLElement | null>,
  anchorRef: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (!panel || !anchor) return;
    // Over a dialog the panel has to rise above the dialog's layer.
    panel.classList.toggle('is-over-modal', anchor.closest('.modal-backdrop') !== null);
    const place = () => {
      panel.style.maxHeight = '';
      const rect = anchor.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const below = window.innerHeight - rect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
      const above = rect.top - ANCHOR_GAP - VIEWPORT_MARGIN;
      const downwards = height <= below || below >= above;
      const room = Math.max(0, downwards ? below : above);
      const top = downwards
        ? rect.bottom + ANCHOR_GAP
        : rect.top - ANCHOR_GAP - Math.min(height, room);
      const left = Math.min(
        Math.max(VIEWPORT_MARGIN, rect.left),
        Math.max(VIEWPORT_MARGIN, window.innerWidth - VIEWPORT_MARGIN - width),
      );
      panel.style.top = `${String(Math.round(top))}px`;
      panel.style.left = `${String(Math.round(left))}px`;
      panel.style.maxHeight = `${String(Math.floor(room))}px`;
      panel.dataset.placement = downwards ? 'bottom' : 'top';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef, panelRef]);
}

/** Closes on a press outside the panel and its anchor; the press keeps its own target's focus. */
function useOutsidePress(
  panelRef: RefObject<HTMLElement | null>,
  anchorRef: RefObject<HTMLElement | null>,
  onOutside: () => void,
): void {
  const handler = useRef(onOutside);
  useLayoutEffect(() => {
    handler.current = onOutside;
  });
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      handler.current();
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, [anchorRef, panelRef]);
}

interface MenuContextValue {
  /** Closes the menu and gives the focus back to its button. */
  close: () => void;
}

const MenuContext = createContext<MenuContextValue | null>(null);

interface MenuButtonProps {
  /** Accessible name of the button and of its menu. */
  label: string;
  /** What the button shows: an icon, a text or both. */
  trigger: ReactNode;
  /** The button shows only an icon: its label becomes the tooltip. */
  iconOnly?: boolean;
  className?: string;
  disabled?: boolean;
  /** The menu items. */
  children: ReactNode;
}

/**
 * A button that opens a menu (role=menu). Enter, Space and ArrowDown open it on the checked or
 * first item, ArrowUp on the last; arrows, Home and End move; Escape closes it and focuses the
 * button again; Tab and a press outside close it.
 */
export function MenuButton({
  label,
  trigger,
  iconOnly = false,
  className = '',
  disabled,
  children,
}: MenuButtonProps) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [openAt, setOpenAt] = useState<'first' | 'last' | null>(null);

  const close = (returnFocus: boolean) => {
    setOpenAt(null);
    if (returnFocus) buttonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={label}
        title={iconOnly ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={openAt !== null}
        aria-controls={openAt === null ? undefined : menuId}
        disabled={disabled}
        // Enter and Space reach this as a click.
        onClick={() => setOpenAt((current) => (current === null ? 'first' : null))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            // The opened menu listens on the document; this press must not move it on.
            event.stopPropagation();
            setOpenAt(event.key === 'ArrowDown' ? 'first' : 'last');
          }
        }}
      >
        {trigger}
      </button>
      {openAt !== null && (
        <MenuPanel id={menuId} label={label} anchorRef={buttonRef} initial={openAt} onClose={close}>
          {children}
        </MenuPanel>
      )}
    </>
  );
}

function MenuPanel({
  id,
  label,
  anchorRef,
  initial,
  onClose,
  children,
}: PropsWithChildren<{
  id: string;
  label: string;
  anchorRef: RefObject<HTMLElement | null>;
  initial: 'first' | 'last';
  onClose: (returnFocus: boolean) => void;
}>) {
  const panelRef = useRef<HTMLDivElement>(null);
  useAnchoredPlacement(panelRef, anchorRef);
  useOutsidePress(panelRef, anchorRef, () => onClose(false));

  const items = () =>
    panelRef.current
      ? Array.from(panelRef.current.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
      : [];

  useLayoutEffect(() => {
    const all = items();
    const checked = all.find((item) => item.getAttribute('aria-checked') === 'true');
    const target = initial === 'last' ? all.at(-1) : (checked ?? all[0]);
    (target ?? panelRef.current)?.focus();
    // Only the opening chooses the first focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayer((event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === 'Tab') {
      // The focus goes back to the button first, so Tab moves on from there.
      onClose(true);
      return;
    }
    const all = items();
    if (all.length === 0) return;
    const current = all.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'ArrowDown'
        ? (current + 1) % all.length
        : event.key === 'ArrowUp'
          ? (current - 1 + all.length) % all.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? all.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    all[next]?.focus();
  });

  return createPortal(
    <div ref={panelRef} id={id} className="menu" role="menu" aria-label={label} tabIndex={-1}>
      <MenuContext.Provider value={{ close: () => onClose(true) }}>{children}</MenuContext.Provider>
    </div>,
    document.body,
  );
}

interface MenuItemProps {
  icon?: ReactNode | undefined;
  /** A shortcut hint shown at the right, e.g. "Strg+N". */
  shortcut?: string | undefined;
  /** A destructive item: danger text, placed last after a separator. */
  danger?: boolean;
  disabled?: boolean | undefined;
  onSelect: () => void;
  children: ReactNode;
}

function useMenu(): MenuContextValue {
  const menu = useContext(MenuContext);
  if (!menu) throw new Error('Menu items need a MenuButton.');
  return menu;
}

function ItemContent({
  icon,
  shortcut,
  children,
}: Pick<MenuItemProps, 'icon' | 'shortcut' | 'children'>) {
  return (
    <>
      <span className="menu__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="menu__label">{children}</span>
      {/* The space separates the hint in the accessible name; flex layout does not render it. */}
      {shortcut && (
        <>
          {' '}
          <span className="menu__shortcut">{shortcut}</span>
        </>
      )}
    </>
  );
}

export function MenuItem({
  icon,
  shortcut,
  danger = false,
  disabled,
  onSelect,
  children,
}: MenuItemProps) {
  const menu = useMenu();
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={`menu__item ${danger ? 'menu__item--danger' : ''}`}
      disabled={disabled}
      onClick={() => {
        menu.close();
        onSelect();
      }}
    >
      <ItemContent icon={icon} shortcut={shortcut}>
        {children}
      </ItemContent>
    </button>
  );
}

/** One choice of a group (a sort order, a view); choosing it closes the menu. */
export function MenuItemRadio({
  checked,
  shortcut,
  disabled,
  onSelect,
  children,
}: Omit<MenuItemProps, 'icon' | 'danger'> & { checked: boolean }) {
  const menu = useMenu();
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      tabIndex={-1}
      className="menu__item"
      disabled={disabled}
      onClick={() => {
        menu.close();
        onSelect();
      }}
    >
      <ItemContent icon={checked ? <Check /> : null} shortcut={shortcut}>
        {children}
      </ItemContent>
    </button>
  );
}

/** An on/off choice (several types at once); the menu stays open. */
export function MenuItemCheckbox({
  checked,
  icon,
  disabled,
  onSelect,
  children,
}: Omit<MenuItemProps, 'shortcut' | 'danger'> & { checked: boolean }) {
  useMenu();
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      tabIndex={-1}
      className="menu__item"
      disabled={disabled}
      onClick={onSelect}
    >
      <ItemContent icon={checked ? <Check /> : icon}>{children}</ItemContent>
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="menu__separator" />;
}

/** The heading of a group of items, e.g. "Intelligente Ansichten". */
export function MenuGroupLabel({ children }: { children: ReactNode }) {
  return (
    <div role="presentation" className="menu__group-label">
      {children}
    </div>
  );
}

interface PopoverProps {
  open: boolean;
  /** The button that opens it (aria-haspopup="dialog", aria-expanded, aria-controls={id}). */
  anchorRef: RefObject<HTMLElement | null>;
  /** Closes it; the popover gives the focus back to the anchor itself where that is right. */
  onClose: () => void;
  label: string;
  id?: string;
  className?: string;
  /** Stays visible below the scrolling content (e.g. "Zurücksetzen"). */
  footer?: ReactNode;
  children: ReactNode;
}

/** A non-modal panel (role=dialog) at an anchor, e.g. the filters of the list. */
export function Popover(props: PopoverProps) {
  if (!props.open) return null;
  return <PopoverLayer {...props} />;
}

function PopoverLayer({
  anchorRef,
  onClose,
  label,
  id,
  className = '',
  footer,
  children,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useAnchoredPlacement(panelRef, anchorRef);
  useOutsidePress(panelRef, anchorRef, onClose);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || panel.contains(document.activeElement)) return;
    (
      panel.querySelector<HTMLElement>('[data-autofocus]') ??
      focusableIn(panel)[0] ??
      panel
    ).focus();
  }, []);

  useLayer((event) => {
    const panel = panelRef.current;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      anchorRef.current?.focus();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panel) return;
    const controls = focusableIn(panel);
    const active = document.activeElement;
    if (event.shiftKey && (active === controls[0] || active === panel)) {
      event.preventDefault();
      anchorRef.current?.focus();
      onClose();
    } else if (!event.shiftKey && active === controls.at(-1)) {
      // The focus goes back to the anchor first, so Tab moves on to what follows it.
      anchorRef.current?.focus();
      onClose();
    }
  });

  return createPortal(
    <div
      ref={panelRef}
      id={id}
      className={`popover ${className}`}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
    >
      <div className="popover__body">{children}</div>
      {footer && <div className="popover__footer">{footer}</div>}
    </div>,
    document.body,
  );
}
