import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('Symbolknöpfe', () => {
  it('färben nur den gesetzten Favoritenstern, aktive Knöpfe bleiben neutral', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    const active = css.match(/\n\.icon-button\.is-active \{[^}]*\}/gu) ?? [];
    expect(active.length).toBeGreaterThan(0);
    for (const body of active) expect(body).not.toMatch(/--color-warning/u);
    expect(
      ruleBody(css, '.favorite-toggle.is-on,\n.favorite-toggle.is-on:hover:not(:disabled)'),
    ).toMatch(/color: var\(--color-warning\);/u);
  });
});
