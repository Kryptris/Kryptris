import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('Dialoge', () => {
  it('blenden den Hintergrund ohne Unschärfe ab, damit Tippen nicht stockt', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    // Without GPU compositing a backdrop blur is redrawn for every caret move behind
    // the dialog and costs 100-250 ms per keystroke.
    for (const selector of ['.modal-backdrop', '.entry-editor__actions']) {
      expect(ruleBody(css, selector)).not.toMatch(/backdrop-filter/u);
    }
    expect(ruleBody(css, '.modal-backdrop')).toMatch(/background: var\(--color-scrim\);/u);
    expect(ruleBody(css, ':root')).toMatch(/--color-scrim: rgb\(0 0 0 \/ 55%\);/u);
  });

  it('zeigt keinen Fokusring um das ganze Fenster, wenn es den Fokus nur ersatzweise hält', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(ruleBody(css, '.modal:focus-visible')).toMatch(/outline: none;/u);
  });

  it('nimmt Dialoge und Meldungen aus dem Ziehbereich der Titelleiste', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    const start = css.indexOf('\n.no-drag,');
    expect(start).toBeGreaterThanOrEqual(0);
    const rule = css.slice(start, css.indexOf('}', start));
    expect(rule).toMatch(/\n\.modal,\n/u);
    expect(rule).toMatch(/\n\.toast-region > \* \{/u);
    expect(rule).toMatch(/-webkit-app-region: no-drag;/u);
  });
});
