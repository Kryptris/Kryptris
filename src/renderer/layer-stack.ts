import { useLayoutEffect, useRef } from 'react';

/**
 * One stack of the open layers (dialogs, menus, popovers). Only the top layer sees Escape, Tab and
 * the other keys, so one Escape closes one layer: the generator closes, its editor stays open.
 */
interface Layer {
  handle: (event: KeyboardEvent) => void;
}

const layers: Layer[] = [];

function onDocumentKeyDown(event: KeyboardEvent): void {
  layers.at(-1)?.handle(event);
}

function pushLayer(layer: Layer): () => void {
  if (layers.length === 0) document.addEventListener('keydown', onDocumentKeyDown);
  layers.push(layer);
  return () => {
    const index = layers.indexOf(layer);
    if (index !== -1) layers.splice(index, 1);
    if (layers.length === 0) document.removeEventListener('keydown', onDocumentKeyDown);
  };
}

/** Puts the calling layer on the stack while it is mounted; onKeyDown runs while it is on top. */
export function useLayer(onKeyDown: (event: KeyboardEvent) => void): void {
  const handler = useRef(onKeyDown);
  useLayoutEffect(() => {
    handler.current = onKeyDown;
  });
  // The layer keeps its place in the stack while mounted; only its handler follows each render.
  useLayoutEffect(() => pushLayer({ handle: (event) => handler.current(event) }), []);
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The controls Tab reaches inside a layer, in document order. */
export function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/** Keeps Tab and Shift+Tab inside the container (a modal dialog). */
export function trapTab(event: KeyboardEvent, container: HTMLElement): void {
  const controls = focusableIn(container);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) {
    event.preventDefault();
    container.focus();
    return;
  }
  const active = document.activeElement;
  if (!(active instanceof Node) || !container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && (active === first || active === container)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Gives the focus back when a layer closes: to the element that opened it if it is still there and
 * can take the focus, else to the fallback. Does nothing if the focus already moved elsewhere on
 * purpose (outside the closing layer and not on the page body).
 */
export function restoreFocus(
  layer: HTMLElement | null,
  opener: HTMLElement | null,
  fallback?: () => HTMLElement | null | undefined,
): void {
  const active = document.activeElement;
  if (active && active !== document.body && !layer?.contains(active)) return;
  for (const target of [opener, fallback?.()]) {
    if (!target?.isConnected) continue;
    target.focus();
    if (document.activeElement === target) return;
  }
}
