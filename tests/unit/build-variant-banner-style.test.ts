import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('Banner experimenteller Testbuilds', () => {
  it('liegt über Dialogen und Meldungen, ohne Klicks abzufangen', () => {
    const rule = ruleBody(readFileSync('src/renderer/styles.css', 'utf8'), '.build-variant-banner');
    // The banner sits over the title bar centre (global search) in every test build.
    expect(rule).toContain('pointer-events: none;');
    expect(rule).toContain('z-index: calc(var(--z-toast) + 1);');
  });
});
