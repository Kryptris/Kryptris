// Keeps src/renderer/styles.css on the token set: design literals may only appear inside the
// :root token block. A per-category BUDGET ratchets down while surfaces migrate; at the end of
// stage 5 every budget is 0 except the documented exceptions in ALLOWED.
// Dependency-free (no stylelint in devDependencies; no new dependency allowed).
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const CSS = readFileSync('src/renderer/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '');

interface Rule {
  selector: string;
  body: string;
}

function rulesOf(text: string, out: Rule[] = []): Rule[] {
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf('{', index);
    if (open < 0) break;
    const head = text.slice(index, open).trim();
    let depth = 1;
    let end = open + 1;
    while (end < text.length && depth > 0) {
      if (text[end] === '{') depth += 1;
      else if (text[end] === '}') depth -= 1;
      end += 1;
    }
    const body = text.slice(open + 1, end - 1);
    if (/^@(media|supports)\b/u.test(head)) rulesOf(body, out);
    else if (!head.startsWith('@keyframes')) out.push({ selector: head, body });
    index = end;
  }
  return out;
}

function declarations(rule: Rule): [string, string][] {
  return rule.body
    .split(';')
    .map((part) => part.split(/:(.*)/su).map((piece) => piece.trim()))
    .filter(
      (pair): pair is [string, string] => pair.length >= 2 && pair[0] !== '' && pair[1] !== '',
    )
    .map(([prop, value]) => [prop, value]);
}

const RULES = rulesOf(CSS);
const TOKEN_RULES = RULES.filter((rule) => /^:root$/u.test(rule.selector));
const OTHER_RULES = RULES.filter((rule) => !/^:root$/u.test(rule.selector));

type Check = (prop: string, value: string) => number;
const CHECKS: Record<string, Check> = {
  colour: (prop, value) =>
    /color|background|border|outline|shadow|fill|stroke|caret/u.test(prop)
      ? (value.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/giu) ?? []).length
      : 0,
  gradient: (_prop, value) => (value.match(/-gradient\(/gu) ?? []).length,
  fontSize: (prop, value) => (prop === 'font-size' && !/^(var\(|inherit$)/u.test(value) ? 1 : 0),
  fontWeight: (prop, value) =>
    prop === 'font-weight' && !/^(var\(|inherit$)/u.test(value) ? 1 : 0,
  fontFamily: (prop, value) =>
    prop === 'font-family' && !/^(var\(|inherit$)/u.test(value) ? 1 : 0,
  radius: (prop, value) =>
    /radius$/u.test(prop) && !/^(var\(|0$|50%$|inherit$)/u.test(value) ? 1 : 0,
  shadow: (prop, value) =>
    /^(box-shadow|text-shadow)$/u.test(prop) && !/^(var\(|none$)/u.test(value) ? 1 : 0,
  duration: (prop, value) =>
    /^(transition|animation)(-duration)?$/u.test(prop)
      ? (value.match(/\b\d+m?s\b/gu) ?? []).length
      : 0,
};

// Ratchet: lower a budget with every migrated surface, never raise it.
// (63ac29b: colour 263, gradient 45, fontSize 100, fontWeight 17, fontFamily 7, radius 115, shadow 16, duration 16)
// shadow: the inset focus and selection bars and the colour-picker ring take only their colour
// from a token. duration: the reduced-motion 0ms overrides and the spinner's loop period.
const BUDGET: Record<string, number> = {
  colour: 0,
  gradient: 0,
  fontSize: 0,
  fontWeight: 0,
  fontFamily: 0,
  radius: 0,
  shadow: 4,
  duration: 5,
};

describe('Design-Tokens', () => {
  it('halten Farb-, Schrift-, Radius-, Schatten- und Bewegungswerte im :root-Block', () => {
    const counts: Record<string, number> = Object.fromEntries(
      Object.keys(CHECKS).map((key) => [key, 0]),
    );
    const offenders: Record<string, string[]> = {};
    for (const rule of OTHER_RULES) {
      for (const [prop, value] of declarations(rule)) {
        for (const [name, check] of Object.entries(CHECKS)) {
          const found = check(prop, value);
          if (found === 0) continue;
          counts[name] = (counts[name] ?? 0) + found;
          (offenders[name] ??= []).push(`${rule.selector} { ${prop}: ${value} }`);
        }
      }
    }
    for (const [name, budget] of Object.entries(BUDGET)) {
      expect(
        counts[name],
        `${name}: ${(offenders[name] ?? []).slice(0, 5).join(' | ')}`,
      ).toBeLessThanOrEqual(budget);
    }
  });

  it('nutzen nur Schriftgrößen der Skala, mindestens 12 px, und nur die Gewichte 400/600', () => {
    const tokens = TOKEN_RULES.flatMap(declarations);
    const sizes = tokens
      .filter(([prop]) => prop.startsWith('--font-size-'))
      .map(([, value]) => Number.parseFloat(value));
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(12);
    const weights = tokens
      .filter(([prop]) => prop.startsWith('--font-weight-'))
      .map(([, value]) => value);
    expect(new Set(weights)).toEqual(new Set(['400', '600']));
  });

  it('laden keine Schrift über Inter und binden keine Schriftdatei ein (ODF)', () => {
    expect(CSS).not.toMatch(/\bInter\b/u);
    expect(CSS).not.toMatch(/@font-face/u);
    const stack =
      TOKEN_RULES.flatMap(declarations).find(([prop]) => prop === '--font-sans')?.[1] ?? '';
    expect(stack).toMatch(/^'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif$/u);
  });

  it('kennen nur eine Akzentfarbe (ODT)', () => {
    const tokens = Object.fromEntries(TOKEN_RULES.flatMap(declarations));
    expect(tokens['--color-focus']).toBe('var(--color-accent)');
    expect(
      Object.keys(tokens).filter((name) => /^--color-(teal|violet|blue)\b/u.test(name)),
    ).toEqual([]);
  });

  it('zeigen den Tastaturfokus in der Fokusfarbe', () => {
    const focus = RULES.find((rule) => rule.selector === ':focus-visible');
    expect(focus && Object.fromEntries(declarations(focus))['outline']).toBe(
      '2px solid var(--color-focus)',
    );
  });

  it('schalten Bewegung bei prefers-reduced-motion ab', () => {
    for (const name of ['fast', 'normal', 'slow']) {
      expect(CSS).toMatch(
        new RegExp(
          `@media \\(prefers-reduced-motion: reduce\\)\\s*\\{\\s*:root\\s*\\{[^}]*--duration-${name}:\\s*0ms`,
          'u',
        ),
      );
    }
  });

  it('malen das Fenster vor dem ersten Bild in der Hintergrundfarbe', () => {
    const tokens = Object.fromEntries(TOKEN_RULES.flatMap(declarations));
    const main = readFileSync('src/main/index.ts', 'utf8');
    expect(main).toMatch(/backgroundColor: '(#[0-9a-f]{6})'/u);
    expect(main.match(/backgroundColor: '(#[0-9a-f]{6})'/u)?.[1]).toBe(tokens['--color-bg']);
  });
});

describe('Breakpoints of the renderer layout', () => {
  it('kennen nur die zwei Breiten aus layout.ts und die Höhe 720 px', async () => {
    const { COMPACT_MAX_WIDTH, OFF_CANVAS_MAX_WIDTH } = await import('../../src/renderer/layout');
    const widths = new Set(
      [...CSS.matchAll(/@media[^{]*\((?:max|min)-width:\s*(\d+)px\)/gu)].map((match) =>
        Number(match[1]),
      ),
    );
    expect([...widths].sort()).toEqual([OFF_CANVAS_MAX_WIDTH, COMPACT_MAX_WIDTH].sort());
    const heights = new Set(
      [...CSS.matchAll(/\((?:max|min)-height:\s*(\d+)px\)/gu)].map((match) => Number(match[1])),
    );
    expect([...heights]).toEqual([720]);
    const workspace = readFileSync('src/renderer/components/VaultWorkspace.tsx', 'utf8');
    expect(workspace).toContain('OFF_CANVAS_QUERY');
    expect(workspace).not.toMatch(/max-width:\s*\d+px/u);
  });
});
