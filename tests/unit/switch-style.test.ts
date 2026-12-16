import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const css = readFileSync('src/renderer/styles.css', 'utf8');

function ruleBody(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('Schalter', () => {
  it('ist 40 × 20 px groß, aus umrandet und an in der Akzentfarbe', () => {
    const size = ruleBody('.switch');
    expect(size).toMatch(/width: 40px;/u);
    expect(size).toMatch(/height: 20px;/u);
    expect(ruleBody('.switch > span,\n.switch > i')).toMatch(
      /border: 1px solid var\(--color-border-control\);/u,
    );
    expect(
      ruleBody('.switch input:checked + span::after,\n.switch input:checked + i::after'),
    ).toMatch(/background: var\(--color-on-accent\);/u);
  });

  it('zeigt den Tastaturfokus an der sichtbaren Spur, nicht am unsichtbaren Feld', () => {
    expect(
      ruleBody('.switch input:focus-visible + span,\n.switch input:focus-visible + i'),
    ).toMatch(/outline: 2px solid var\(--color-focus\);/u);
  });
});
