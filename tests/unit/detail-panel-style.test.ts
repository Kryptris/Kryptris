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

  it('lässt die Kopfaktionen an der rechten Kante der Inhaltsspalte enden', () => {
    expect(ruleBody(css, '.detail-header')).toMatch(
      /padding-right: max\(var\(--space-6\), calc\(100% - 720px - var\(--space-6\)\)\);/u,
    );
    expect(ruleBody(css, '.detail-scroll')).toMatch(
      /padding: 0 var\(--space-6\) var\(--space-6\);/u,
    );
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

  it('färbt Sicherheitsmarke und Balken in der Farbe des Zustands', () => {
    for (const [state, colour, filled] of [
      ['good', 'success', ''],
      ['info', 'info', ':nth-child(-n + 4)'],
      ['warning', 'warning', ':nth-child(-n + 3)'],
      ['critical', 'danger', ':nth-child(-n + 1)'],
    ] as const) {
      expect(ruleBody(css, `.security-card--${state} .security-chip`)).toMatch(
        new RegExp(`\\scolor: var\\(--color-${colour}\\);`, 'u'),
      );
      expect(ruleBody(css, `.security-card--${state} .security-bars > span${filled}`)).toMatch(
        new RegExp(`background: var\\(--color-${colour}\\);`, 'u'),
      );
    }
  });

  it('zeigt die Kopieraktion unter 1280 px nur als Symbol', () => {
    const compact = mediaBlock('(max-width: 1279px)');
    expect(compact).toMatch(/\.detail-header__copy > span \{\s*display: none;/u);
  });

  it('lässt dem Titel im Kopf mindestens 200 px und Bearbeiten unter 1280 px nur den Text', () => {
    expect(ruleBody(css, '.detail-header__title')).toMatch(/flex: 1 1 200px;/u);
    const compact = mediaBlock('(max-width: 1279px)');
    expect(compact).toMatch(/\.detail-header__edit > svg \{\s*display: none;/u);
  });
});
