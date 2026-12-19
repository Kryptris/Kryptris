// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://kryptris.test/login" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fillLogin, probePage } from '../../extension/src/page';

/**
 * The functions the extension runs in the page (ADR 0012). jsdom lays nothing out, so an element
 * counts as visible here unless it carries `hidden`; tests/e2e/extension.spec.ts fills real pages
 * in Chromium.
 */
const ORIGIN = 'https://kryptris.test';

function page(html: string): string[] {
  document.body.innerHTML = html;
  const events: string[] = [];
  for (const input of Array.from(document.querySelectorAll('input'))) {
    for (const type of ['input', 'change', 'keydown', 'keypress']) {
      input.addEventListener(type, () => events.push(`${input.id}:${type}`));
    }
  }
  for (const form of Array.from(document.querySelectorAll('form'))) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      events.push('submit');
    });
  }
  return events;
}

function value(id: string): string {
  return (document.getElementById(id) as HTMLInputElement).value;
}

describe('Seitenfunktionen der Erweiterung', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLElement,
    ) {
      const rects: DOMRect[] = this.closest('[hidden]') === null ? [new DOMRect(0, 0, 10, 10)] : [];
      const list: DOMRectList = Object.assign(rects, {
        item: (index: number) => rects[index] ?? null,
      });
      return list;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('füllt das Passwortfeld und das Textfeld davor, löst input und change aus, sendet nie ab', () => {
    const events = page(`
      <input id="search" type="search">
      <form>
        <input id="hidden-user" type="text" hidden>
        <input id="email" type="email">
        <input id="other" type="checkbox">
        <input id="pass" type="password">
        <input id="after" type="text">
      </form>`);

    expect(fillLogin(ORIGIN, 'alice@example.com', 'geheim')).toBe('filled');

    expect(value('email')).toBe('alice@example.com');
    expect(value('pass')).toBe('geheim');
    expect(value('search')).toBe('');
    expect(value('hidden-user')).toBe('');
    expect(value('after')).toBe('');
    expect(events).toEqual(['email:input', 'email:change', 'pass:input', 'pass:change']);
  });

  it('füllt nur das Passwort, wenn davor kein Textfeld steht', () => {
    page('<form><input id="pass" type="password"></form><input id="later" type="text">');
    expect(fillLogin(ORIGIN, 'alice', 'geheim')).toBe('filled');
    expect(value('pass')).toBe('geheim');
    expect(value('later')).toBe('');
  });

  it('lehnt eine andere Origin ab, ohne etwas zu füllen', () => {
    page('<form><input id="user"><input id="pass" type="password"></form>');
    for (const expected of [
      'https://kryptris.test:8443',
      'https://login.kryptris.test',
      'http://kryptris.test',
      'null',
    ]) {
      expect(fillLogin(expected, 'alice', 'geheim')).toBe('origin-changed');
    }
    expect(value('user')).toBe('');
    expect(value('pass')).toBe('');
  });

  it('lehnt ein abgeschottetes Dokument mit opaker Origin ab', () => {
    page('<form><input id="user"><input id="pass" type="password"></form>');
    vi.spyOn(window, 'origin', 'get').mockReturnValue('null');
    expect(probePage().opaque).toBe(true);
    expect(fillLogin(ORIGIN, 'alice', 'geheim')).toBe('opaque');
    expect(value('pass')).toBe('');
  });

  it('füllt nichts ohne genau ein sichtbares, beschreibbares Passwortfeld', () => {
    for (const html of [
      '<form><input id="user"></form>',
      '<form><input id="pass" type="password" hidden></form>',
      '<form><input id="pass" type="password" disabled></form>',
      '<form><input id="pass" type="password" readonly></form>',
      '<form><input id="pass" type="password"><input id="pass2" type="password"></form>',
    ]) {
      page(html);
      expect(probePage().fillable).toBe(false);
      expect(fillLogin(ORIGIN, 'alice', 'geheim')).toBe('no-field');
      for (const input of Array.from(document.querySelectorAll('input'))) {
        expect(input.value).toBe('');
      }
    }
  });

  it('meldet die Origin des obersten Frames und ob genau ein Passwortfeld da ist', () => {
    page('<form><input id="user"><input id="pass" type="PASSWORD"></form>');
    expect(probePage()).toEqual({
      origin: ORIGIN,
      protocol: 'https:',
      opaque: false,
      fillable: true,
    });
  });

  it('nutzt nur bekannte Namen: kein Netzwerk, keine Navigation, keine äußeren Bezüge', () => {
    // Chrome sends each function as source text into the website, where the extension's CSP does
    // not apply. An allowlist instead of a denylist: any new name (src, href, open, Image, import,
    // submit, click, fetch, …) fails here and must be reviewed.
    const allowed = new Set([
      ...['function', 'const', 'let', 'return', 'if', 'for', 'of', 'break', 'new'],
      ...['true', 'false', 'null', 'undefined'],
      ...['probePage', 'fillLogin', 'expectedOrigin', 'username', 'password'],
      ...['editable', 'input', 'style', 'passwords', 'passwordField', 'scope', 'usernameField'],
      ...['type', 'set', 'value'],
      ...['location', 'origin', 'protocol', 'self', 'window', 'top', 'document'],
      ...['querySelectorAll', 'Array', 'from', 'filter', 'length', 'form', 'toLowerCase'],
      ...['disabled', 'readOnly', 'getComputedStyle', 'getClientRects', 'visibility'],
      ...['opaque', 'fillable', 'focus', 'dispatchEvent', 'Event', 'bubbles'],
    ]);
    for (const fn of [probePage, fillLogin]) {
      const code = fn
        .toString()
        .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '')
        .replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/gu, '');
      const unknown = [...new Set(code.match(/[A-Za-z_$][\w$]*/gu))].filter(
        (name) => !allowed.has(name),
      );
      expect(unknown, fn.name).toEqual([]);
    }
  });
});
