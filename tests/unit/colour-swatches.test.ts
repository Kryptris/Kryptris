import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('Tresor- und Ordnerfarben', () => {
  it('erscheinen nur als kleine Farbpunkte, nicht als farbige Kachel', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    const swatch = ruleBody(
      css,
      '.vault-picker__icon,\n.vault-picker__option-icon,\n.vault-dot,\n.folder-list article > span',
    );
    expect(swatch).toMatch(/width: 12px;/u);
    expect(swatch).toMatch(/height: 12px;/u);
    expect(
      ruleBody(
        css,
        '.vault-picker__icon svg,\n.vault-picker__option-icon svg,\n.vault-dot svg,\n.folder-list article > span svg',
      ),
    ).toMatch(/display: none;/u);
  });
});
