// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { ENTRY_ROW_HEIGHT } from '../../src/renderer/components/EntryList';

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe('Listenzeilen', () => {
  it('füllen ihren ganzen Zeilenabstand, wie die Ladezeilen', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/renderer/styles.css', 'utf8');
    document.head.append(style);
    document.body.innerHTML = `
      <div class="entry-list entry-list--virtual">
        <div class="entry-list__spacer"><div class="entry-row"></div></div>
      </div>
      <div class="skeleton-row"></div>`;

    // The list sets --list-row-height to ENTRY_ROW_HEIGHT; jsdom does not resolve it.
    const row = document.querySelector('.entry-row')!;
    expect(getComputedStyle(row).height).toBe('var(--list-row-height)');
    expect(getComputedStyle(row).top).toBe('0px');
    expect(getComputedStyle(document.querySelector('.skeleton-row')!).height).toBe(
      `${String(ENTRY_ROW_HEIGHT)}px`,
    );
  });
});
