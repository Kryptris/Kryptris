// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

function region(markup: string): CSSStyleDeclaration {
  const style = document.createElement('style');
  style.textContent = readFileSync('src/renderer/styles.css', 'utf8');
  document.head.append(style);
  document.body.innerHTML = `${markup}<div class="toast-region"></div>`;
  return getComputedStyle(document.querySelector('.toast-region')!);
}

describe('Meldungen und Dialoge', () => {
  it('stehen unten links im Inhaltsbereich, über der Stapelleiste', () => {
    const plain = region('<div class="workspace"></div>');
    expect(plain.position).toBe('fixed');
    expect(plain.bottom).toBe('var(--space-4)');
    expect(plain.left).toBe('calc(var(--sidebar-width) + var(--space-4))');

    const batch = region('<div class="workspace"></div><div class="batch-bar"></div>');
    expect(batch.bottom).toBe('calc(var(--space-4) + 56px)');
  });

  it('weichen bei offenem Dialog nach oben links aus, weg von seinen Aktionen unten', () => {
    // A centred dialog's footer (Abbrechen, Speichern) sits at its bottom; at 1080 × 680 the
    // dialog reaches under the bottom-left stack, so the toasts leave the bottom while it is open.
    for (const extra of ['', '<div class="batch-bar"></div>']) {
      const open = region(
        `<div class="workspace"></div>${extra}<div class="modal-backdrop"><div class="modal" role="dialog"></div></div>`,
      );
      expect(open.top).toBe('var(--space-4)');
      expect(open.bottom).toBe('auto');
      expect(open.left).toBe('var(--space-4)');
    }
  });
});
