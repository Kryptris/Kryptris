// @vitest-environment jsdom
// @vitest-environment-options { "url": "blob:https://kryptris.test/0f1e2d3c-aaaa-bbbb-cccc-000000000000" }
import { afterEach, describe, expect, it } from 'vitest';

import { fillLogin, probePage } from '../../extension/src/page';

/**
 * A blob: document has the origin of the page that created it (ADR 0012, "Origin-Regel"). It may
 * hold any HTML, so the page functions refuse it although `location.origin` matches.
 */
describe('Seitenfunktionen der Erweiterung in einem blob:-Dokument', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('meldet das Schema und füllt nichts', () => {
    document.body.innerHTML = '<form><input id="user"><input id="pass" type="password"></form>';
    expect(location.origin).toBe('https://kryptris.test');
    expect(probePage().protocol).toBe('blob:');
    expect(fillLogin('https://kryptris.test', 'alice', 'geheim')).toBe('origin-changed');
    for (const input of Array.from(document.querySelectorAll('input'))) {
      expect(input.value).toBe('');
    }
  });
});
