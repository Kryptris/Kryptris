// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ToastRegion } from '../../src/renderer/components/ui';

afterEach(() => {
  cleanup();
  document.head.replaceChildren();
});

describe('Meldungen', () => {
  it('nehmen keinen Klick an, außer auf ihre Knöpfe', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/renderer/styles.css', 'utf8');
    document.head.append(style);
    render(
      <ToastRegion
        messages={[
          { id: 1, kind: 'success', title: 'Eintrag gespeichert' },
          { id: 2, kind: 'error', title: 'Kopieren fehlgeschlagen', message: 'Belegt.' },
          {
            id: 3,
            kind: 'info',
            title: 'Eintrag archiviert',
            actionButton: { label: 'Rückgängig', run: () => undefined },
          },
        ]}
        onDismiss={() => undefined}
      />,
    );

    for (const toast of document.querySelectorAll('.toast')) {
      // The toast sits over the editor's save button: a click there must reach the button.
      expect(getComputedStyle(toast).pointerEvents).toBe('none');
      for (const text of toast.querySelectorAll('strong, p, .toast__icon')) {
        expect(getComputedStyle(text).pointerEvents).not.toBe('auto');
      }
    }
    for (const close of screen.getAllByRole('button', { name: 'Meldung schließen' })) {
      expect(getComputedStyle(close).pointerEvents).toBe('auto');
    }
    expect(getComputedStyle(screen.getByRole('button', { name: 'Rückgängig' })).pointerEvents).toBe(
      'auto',
    );
  });
});
