import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

function token(css: string, name: string): string {
  const match = new RegExp(`--${name}: (#[0-9a-f]{6});`, 'u').exec(ruleBody(css, ':root'));
  expect(match).not.toBeNull();
  return match![1]!;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

describe('Hinweise', () => {
  it('lassen den Text eines Erfolgshinweises auf seiner Fläche lesbar', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    // The success notice once sat on the grey control-border colour (#7a8594): its secondary
    // text had a contrast of about 2:1 ("Backup-Ziel erreichbar", "Immer vollständig").
    const background = /background: var\(--([a-z0-9-]+)\);/u.exec(
      ruleBody(css, '.notice--success'),
    );
    expect(background?.[1]).toMatch(/^color-surface-/u);
    const surface = token(css, background![1]!);
    expect(contrast(token(css, 'color-text-secondary'), surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(css, 'color-text-primary'), surface)).toBeGreaterThanOrEqual(4.5);
  });
});
