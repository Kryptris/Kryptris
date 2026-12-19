// The two functions the extension runs in the page with chrome.scripting.executeScript, only in
// the top frame (frameIds [0]) and in the isolated world (ADR 0012). Chrome sends each function as
// source text, so both are self-contained: no imports, no outer variables, no helpers, and no
// network code (the bundle scan of scripts/check-extension.mjs checks the whole extension).

/** What the popup needs to know about the page before it asks Kryptris. */
export interface PageProbe {
  /** `location.origin` of the top frame. */
  origin: string;
  /** `location.protocol` of the top frame; a blob: document has an https origin. */
  protocol: string;
  /** The document's own origin differs, as in a sandboxed document (CSP or iframe `sandbox`). */
  opaque: boolean;
  /** Exactly one visible, editable password field. */
  fillable: boolean;
}

export type FillOutcome = 'filled' | 'origin-changed' | 'opaque' | 'no-field';

/** Looks at the top frame without changing it. */
export function probePage(): PageProbe {
  const editable = (input: HTMLInputElement): boolean => {
    if (input.disabled || input.readOnly) return false;
    const style = getComputedStyle(input);
    return input.getClientRects().length > 0 && style.visibility !== 'hidden';
  };
  const passwords = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="password" i]'),
  ).filter(editable);
  return {
    origin: location.origin,
    protocol: location.protocol,
    // self.origin is "null" in a sandboxed document while location.origin still names the URL.
    opaque: self.origin !== location.origin || window.top !== window,
    fillable: passwords.length === 1,
  };
}

/**
 * Fills the one visible password field and the text or e-mail field before it, then sends input
 * and change events. Checks the origin again first and refuses an opaque or sandboxed document.
 * Never submits the form and never presses a key.
 */
export function fillLogin(expectedOrigin: string, username: string, password: string): FillOutcome {
  if (location.origin !== expectedOrigin) return 'origin-changed';
  // A blob: (or other) document of the same origin is not the page the user opened.
  if (location.protocol !== 'https:') return 'origin-changed';
  if (self.origin !== location.origin || window.top !== window) return 'opaque';
  const editable = (input: HTMLInputElement): boolean => {
    if (input.disabled || input.readOnly) return false;
    const style = getComputedStyle(input);
    return input.getClientRects().length > 0 && style.visibility !== 'hidden';
  };
  const passwords = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="password" i]'),
  ).filter(editable);
  const passwordField = passwords[0];
  if (passwords.length !== 1 || passwordField === undefined) return 'no-field';
  // The last visible text or e-mail field before the password field, in its form if it has one.
  const scope: ParentNode = passwordField.form ?? document;
  let usernameField: HTMLInputElement | null = null;
  for (const input of Array.from(scope.querySelectorAll<HTMLInputElement>('input'))) {
    if (input === passwordField) break;
    const type = input.type.toLowerCase();
    if ((type === 'text' || type === 'email') && editable(input)) usernameField = input;
  }
  const set = (input: HTMLInputElement, value: string): void => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (usernameField !== null && username !== '') set(usernameField, username);
  set(passwordField, password);
  return 'filled';
}
