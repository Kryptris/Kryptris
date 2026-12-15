// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Modal } from '../../src/renderer/components/ui';

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

function opener(label = 'Öffnen'): HTMLButtonElement {
  const button = document.createElement('button');
  button.textContent = label;
  document.body.append(button);
  button.focus();
  return button;
}

describe('Dialog: Fokus', () => {
  it('setzt den Fokus beim Öffnen auf das autofokussierte Feld und gibt ihn dem Auslöser zurück', () => {
    const trigger = opener();
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open title="Test" onClose={onClose}>
        <input aria-label="Name" />
        <input aria-label="Erstes Feld" autoFocus />
      </Modal>,
    );
    expect(screen.getByLabelText('Erstes Feld')).toHaveFocus();
    act(() => {
      rerender(
        <Modal open={false} title="Test" onClose={onClose}>
          <input aria-label="Erstes Feld" autoFocus />
        </Modal>,
      );
    });
    expect(trigger).toHaveFocus();
  });

  it('fokussiert ohne Autofokus das erste Textfeld, nicht ein Kontrollkästchen', () => {
    opener();
    render(
      <Modal open title="Test" onClose={vi.fn()}>
        <label>
          <input type="checkbox" /> Verstanden
        </label>
        <input aria-label="Name" />
      </Modal>,
    );
    expect(screen.getByLabelText('Name')).toHaveFocus();
  });

  it('fokussiert ein mit data-autofocus markiertes Element vor dem ersten Feld', () => {
    opener();
    render(
      <Modal open title="Test" onClose={vi.fn()}>
        <input aria-label="Name" />
        <button type="button" data-autofocus>
          Abbrechen
        </button>
      </Modal>,
    );
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toHaveFocus();
  });

  it('fokussiert ohne Feld den Dialog selbst', () => {
    opener();
    render(
      <Modal open title="Hinweis" onClose={vi.fn()}>
        <p>Nur Text.</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Hinweis' })).toHaveFocus();
  });

  it('gibt den Fokus der Ersatzstelle, wenn der Auslöser nicht mehr da oder gesperrt ist', () => {
    const fallback = opener('Ersatz');
    for (const gone of ['removed', 'disabled'] as const) {
      const trigger = opener(`Auslöser ${gone}`);
      const { rerender } = render(
        <Modal open title="Test" onClose={vi.fn()} focusFallback={() => fallback}>
          <input aria-label="Name" />
        </Modal>,
      );
      if (gone === 'removed') trigger.remove();
      else trigger.disabled = true;
      act(() => {
        rerender(
          <Modal open={false} title="Test" onClose={vi.fn()} focusFallback={() => fallback}>
            <input aria-label="Name" />
          </Modal>,
        );
      });
      expect(fallback).toHaveFocus();
      cleanup();
    }
  });

  it('nimmt den Fokus beim Schließen nicht zurück, wenn er bewusst woanders hin ging', () => {
    const trigger = opener();
    const elsewhere = document.createElement('input');
    elsewhere.setAttribute('aria-label', 'Suche');
    document.body.append(elsewhere);
    const { rerender } = render(
      <Modal open title="Test" onClose={vi.fn()}>
        <input aria-label="Name" />
      </Modal>,
    );
    elsewhere.focus();
    act(() => {
      rerender(
        <Modal open={false} title="Test" onClose={vi.fn()}>
          <input aria-label="Name" />
        </Modal>,
      );
    });
    expect(elsewhere).toHaveFocus();
    expect(trigger).not.toHaveFocus();
  });
});

describe('Dialog: Schließen', () => {
  it('meldet Escape, Hintergrund und Schließen-Knopf als Schließwunsch mit Grund', () => {
    const onClose = vi.fn();
    const onRequestClose = vi.fn();
    render(
      <Modal open title="Test" onClose={onClose} onRequestClose={onRequestClose} dismissOnBackdrop>
        <input aria-label="Name" />
      </Modal>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
    expect(onRequestClose.mock.calls).toEqual([['escape'], ['button'], ['backdrop']]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('schließt über den Hintergrund nur, wenn der Dialog es erlaubt', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open title="Test" onClose={onClose}>
        <input aria-label="Name" />
      </Modal>,
    );
    fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
    expect(onClose).not.toHaveBeenCalled();
    rerender(
      <Modal open title="Test" onClose={onClose} dismissOnBackdrop>
        <input aria-label="Name" />
      </Modal>,
    );
    // A press inside the dialog is no click on the background.
    fireEvent.mouseDown(screen.getByLabelText('Name'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('schließt mit einem Escape nur die oberste von zwei Ebenen', () => {
    function Nested() {
      const [inner, setInner] = useState(true);
      const [outer, setOuter] = useState(true);
      return (
        <>
          <Modal open={outer} title="Außen" onClose={() => setOuter(false)}>
            <input aria-label="Außenfeld" />
          </Modal>
          <Modal open={inner} title="Innen" onClose={() => setInner(false)}>
            <input aria-label="Innenfeld" />
          </Modal>
        </>
      );
    }
    render(<Nested />);
    expect(screen.getByLabelText('Innenfeld')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Innen' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Außen' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Außen' })).toBeNull();
  });

  it('hält Tab in der obersten Ebene', () => {
    render(
      <>
        <Modal open title="Außen" onClose={vi.fn()}>
          <input aria-label="Außenfeld" />
        </Modal>
        <Modal open title="Innen" onClose={vi.fn()}>
          <input aria-label="Innenfeld" />
        </Modal>
      </>,
    );
    const innerClose = screen.getAllByRole('button', { name: 'Dialog schließen' })[1]!;
    screen.getByLabelText('Innenfeld').focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    // From the last control of the top dialog Tab wraps to its first control.
    expect(innerClose).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByLabelText('Innenfeld')).toHaveFocus();
  });
});
