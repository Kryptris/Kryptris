// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MenuButton,
  MenuItem,
  MenuItemCheckbox,
  MenuItemRadio,
  MenuSeparator,
  Popover,
} from '../../src/renderer/components/Menu';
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

describe('Menü', () => {
  function SortMenu({ onSelect }: { onSelect: (value: string) => void }) {
    const [sort, setSort] = useState('title');
    const [types, setTypes] = useState<string[]>([]);
    return (
      <>
        <MenuButton label="Sortierung" trigger="Sortieren" className="icon-button">
          {['changed', 'title', 'security'].map((value) => (
            <MenuItemRadio
              key={value}
              checked={sort === value}
              onSelect={() => {
                setSort(value);
                onSelect(value);
              }}
            >
              {value}
            </MenuItemRadio>
          ))}
          <MenuItemCheckbox
            checked={types.includes('wlan')}
            onSelect={() => setTypes((current) => (current.length ? [] : ['wlan']))}
          >
            WLAN
          </MenuItemCheckbox>
          <MenuSeparator />
          <MenuItem danger onSelect={() => onSelect('trash')}>
            In Papierkorb verschieben
          </MenuItem>
        </MenuButton>
        <button type="button">Danach</button>
      </>
    );
  }

  it('öffnet per Tastatur auf dem gewählten Eintrag und bewegt sich mit Pfeilen, Pos1 und Ende', () => {
    render(<SortMenu onSelect={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Sortierung' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const menu = screen.getByRole('menu', { name: 'Sortierung' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    expect(screen.getByRole('menuitemradio', { name: 'title' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitemradio', { name: 'security' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'In Papierkorb verschieben' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitemradio', { name: 'changed' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'In Papierkorb verschieben' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Home' });
    expect(screen.getByRole('menuitemradio', { name: 'changed' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'In Papierkorb verschieben' })).toHaveFocus();
  });

  it('wählt einen Eintrag, schließt und gibt dem Knopf den Fokus zurück; Häkchen bleiben offen', () => {
    const onSelect = vi.fn();
    render(<SortMenu onSelect={onSelect} />);
    const trigger = screen.getByRole('button', { name: 'Sortierung' });
    trigger.focus();
    // Enter and Space reach the button as a click.
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'WLAN' }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'WLAN' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'security' }));
    expect(onSelect).toHaveBeenCalledWith('security');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    expect(screen.getByRole('menuitemradio', { name: 'security' })).toHaveFocus();
    expect(screen.getByRole('menuitemradio', { name: 'security' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('schließt bei Tab und bei einem Druck außerhalb', () => {
    render(<SortMenu onSelect={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Sortierung' });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    // The browser moves on from the button, which has the focus again.
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Danach' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('schließt im Dialog mit Escape nur das Menü', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Dialog" onClose={onClose}>
        <SortMenu onSelect={vi.fn()} />
      </Modal>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sortierung' }));
    expect(screen.getByRole('menu')).toHaveClass('is-over-modal');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Dialog' })).toBeInTheDocument();
  });
});

describe('Popover', () => {
  function Filters() {
    const [open, setOpen] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button
          ref={anchor}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          Filter
        </button>
        <button type="button">Danach</button>
        <Popover
          open={open}
          anchorRef={anchor}
          label="Filter"
          onClose={() => setOpen(false)}
          footer={<button type="button">Zurücksetzen</button>}
        >
          <select aria-label="Ordner">
            <option>Alle</option>
          </select>
        </Popover>
      </>
    );
  }

  it('fokussiert das erste Element, schließt mit Escape und gibt den Fokus dem Auslöser zurück', () => {
    render(<Filters />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    trigger.focus();
    fireEvent.click(trigger);
    const popover = screen.getByRole('dialog', { name: 'Filter' });
    expect(popover.parentElement).toBe(document.body);
    expect(screen.getByLabelText('Ordner')).toHaveFocus();
    expect(within(popover).getByRole('button', { name: 'Zurücksetzen' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('schließt, wenn Tab das letzte Element verlässt oder außerhalb gedrückt wird', () => {
    render(<Filters />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    fireEvent.click(trigger);
    screen.getByRole('button', { name: 'Zurücksetzen' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByLabelText('Ordner'));
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Danach' }));
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull();
  });
});
