import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const css = readFileSync('src/renderer/styles.css', 'utf8');

function ruleBody(source: string, selector: string): string {
  const start = source.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf('}', start));
}

function mediaBlock(query: string): string {
  const start = css.indexOf(`@media ${query} {`);
  expect(start, query).toBeGreaterThanOrEqual(0);
  const next = css.indexOf('\n@media', start + 1);
  return css.slice(start, next < 0 ? undefined : next);
}

describe('Detailansicht', () => {
  it('begrenzt die Inhaltsspalte auf 720 px', () => {
    expect(ruleBody(css, '.detail-content')).toMatch(/max-width: 720px;/u);
  });

  it('setzt Kartenköpfe linksbündig', () => {
    const header = ruleBody(css, '.info-card > header,\n.tool-card > header');
    expect(header).not.toMatch(/justify-content: (space-between|flex-end|end|right)/u);
    expect(header).not.toMatch(/text-align: right/u);
  });

  it('zeigt angezeigte Geheimnisse in der Monospace-Schrift', () => {
    expect(ruleBody(css, '.secret-dots,\n.display-field__value > .secret-value')).toMatch(
      /font-family: var\(--font-mono\);/u,
    );
  });

  it('zeigt die Kopieraktion unter 1280 px nur als Symbol', () => {
    const compact = mediaBlock('(max-width: 1279px)');
    expect(compact).toMatch(/\.detail-header__copy > span \{\s*display: none;/u);
  });
});
