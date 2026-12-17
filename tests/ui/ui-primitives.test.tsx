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
import {
  EmptyState,
  Modal,
  SkeletonRows,
  TabbedPage,
  ToastRegion,
  ToolPage,
  ToolSection,
} from '../../src/renderer/components/ui';
import type { ToastMessage } from '../../src/renderer/types';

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

  it('lässt den öffnenden Pfeil nicht bis zum Dokument, wo er im offenen Menü weiterrücken würde', () => {
    render(<SortMenu onSelect={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Sortierung' });
    trigger.focus();
    // In Chromium React renders the menu while the keydown is still on its way to the document,
    // where the menu's own arrow handling listens: the same press moved on to the next item.
    const reachedDocument = vi.fn();
    document.addEventListener('keydown', reachedDocument);
    try {
      fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    } finally {
      document.removeEventListener('keydown', reachedDocument);
    }
    expect(reachedDocument).not.toHaveBeenCalled();
    expect(screen.getByRole('menuitemradio', { name: 'title' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
  });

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

describe('Meldungen', () => {
  it('unterscheidet die vier Arten durch Klasse, Rolle und eigenes Symbol', () => {
    render(
      <ToastRegion
        messages={[
          { id: 1, kind: 'success', title: 'Gespeichert' },
          { id: 2, kind: 'info', title: 'Zwischenablage geleert' },
          { id: 3, kind: 'warning', title: 'Hintergrundaktion fehlgeschlagen' },
          { id: 4, kind: 'error', title: 'Kopieren fehlgeschlagen' },
        ]}
        onDismiss={() => undefined}
      />,
    );
    const shown = Array.from(document.querySelectorAll('.toast')).map((toast) => [
      toast.className,
      toast.getAttribute('role'),
      toast.querySelector('.toast__icon svg')?.getAttribute('class'),
    ]);
    expect(shown).toEqual([
      ['toast toast--success', 'status', 'lucide lucide-check'],
      ['toast toast--info', 'status', 'lucide lucide-info'],
      [
        'toast toast--warning',
        'alert',
        'lucide lucide-triangle-exclamation-point lucide-alert-triangle lucide-triangle-alert',
      ],
      [
        'toast toast--error',
        'alert',
        'lucide lucide-circle-exclamation-point lucide-alert-circle lucide-circle-alert',
      ],
    ]);
  });

  it('führt die Aktion einmal aus, sperrt den Knopf dabei und schließt danach', async () => {
    let finish = () => undefined as void;
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const onDismiss = vi.fn();
    render(
      <ToastRegion
        messages={[
          {
            id: 7,
            kind: 'success',
            title: 'Eintrag gelöscht',
            actionButton: { label: 'Rückgängig', run },
          },
        ]}
        onDismiss={onDismiss}
      />,
    );
    const undo = screen.getByRole('button', { name: 'Rückgängig' });
    fireEvent.click(undo);
    fireEvent.click(undo);
    expect(run).toHaveBeenCalledTimes(1);
    expect(undo).toBeDisabled();
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(onDismiss).toHaveBeenCalledWith(7));
  });

  it('lässt die Meldung nach einer fehlgeschlagenen Aktion stehen und gibt den Knopf frei', async () => {
    const run = vi.fn(() => Promise.reject(new Error('belegt')));
    const onDismiss = vi.fn();
    render(
      <ToastRegion
        messages={[
          { id: 8, kind: 'info', title: 'Archiviert', actionButton: { label: 'Rückgängig', run } },
        ]}
        onDismiss={onDismiss}
      />,
    );
    const undo = screen.getByRole('button', { name: 'Rückgängig' });
    fireEvent.click(undo);
    await vi.waitFor(() => expect(undo).toBeEnabled());
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('hält die Zeit an, solange der Zeiger auf einer Meldung ruht oder der Fokus in ihr ist', async () => {
    const onHoldChange = vi.fn();
    const messages: ToastMessage[] = [{ id: 1, kind: 'success', title: 'Gespeichert' }];
    const { rerender } = render(
      <ToastRegion messages={messages} onDismiss={() => undefined} onHoldChange={onHoldChange} />,
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    toast.getBoundingClientRect = () => DOMRect.fromRect({ x: 16, y: 600, width: 360, height: 60 });

    fireEvent.pointerMove(document, { clientX: 100, clientY: 620 });
    await vi.waitFor(() => expect(onHoldChange).toHaveBeenLastCalledWith(true));
    fireEvent.pointerMove(document, { clientX: 600, clientY: 620 });
    await vi.waitFor(() => expect(onHoldChange).toHaveBeenLastCalledWith(false));

    const close = screen.getByRole('button', { name: 'Meldung schließen' });
    act(() => close.focus());
    expect(onHoldChange).toHaveBeenLastCalledWith(true);
    act(() => close.blur());
    expect(onHoldChange).toHaveBeenLastCalledWith(false);

    // A toast that leaves with the focus in it does not keep the others on hold.
    act(() => close.focus());
    expect(onHoldChange).toHaveBeenLastCalledWith(true);
    rerender(<ToastRegion messages={[]} onDismiss={() => undefined} onHoldChange={onHoldChange} />);
    expect(onHoldChange).toHaveBeenLastCalledWith(false);
  });

  it('gibt die Zeit frei, wenn eine ausgeführte Aktion den Fokus ohne blur verliert', async () => {
    const onHoldChange = vi.fn();
    const run = vi.fn(() => Promise.resolve());
    const onDismiss = vi.fn();
    const undoToast: ToastMessage = {
      id: 1,
      kind: 'success',
      title: 'Eintrag gelöscht',
      actionButton: { label: 'Rückgängig', run },
    };
    const later: ToastMessage = { id: 2, kind: 'success', title: 'Passwort kopiert' };
    const { rerender } = render(
      <ToastRegion
        messages={[undoToast, later]}
        onDismiss={onDismiss}
        onHoldChange={onHoldChange}
      />,
    );
    const undo = screen.getByRole('button', { name: 'Rückgängig' });
    act(() => undo.focus());
    expect(onHoldChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(undo);
    await vi.waitFor(() => expect(onDismiss).toHaveBeenCalledWith(1));
    // Chromium moves the focus of the now disabled button to <body> without a blur event.
    const activeElement = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    try {
      rerender(
        <ToastRegion messages={[later]} onDismiss={onDismiss} onHoldChange={onHoldChange} />,
      );
    } finally {
      activeElement.mockRestore();
    }
    expect(onHoldChange).toHaveBeenLastCalledWith(false);
  });
});

describe('Vorlagen', () => {
  it('zeigt Tabs einer Seite, wechselt per Pfeiltaste und behält besuchte Bereiche', () => {
    const Page = () => {
      const [tab, setTab] = useState<'a' | 'b' | 'c'>('a');
      return (
        <TabbedPage
          title="Sicherheit"
          tabs={[
            { id: 'a', label: 'Übersicht' },
            { id: 'b', label: 'Dubletten', badge: { text: '2', label: '2 Treffer' } },
            { id: 'c', label: 'Datenqualität' },
          ]}
          active={tab}
          onSelect={setTab}
          panels={[
            { id: 'one', tabs: ['a'], content: <input aria-label="Eingabe" /> },
            { id: 'two', tabs: ['b', 'c'], content: <p>Gemeinsam</p> },
          ]}
        />
      );
    };
    render(<Page />);

    const tablist = screen.getByRole('tablist', { name: 'Sicherheit' });
    const first = within(tablist).getByRole('tab', { name: 'Übersicht' });
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(within(tablist).getByRole('tab', { name: 'Dubletten, 2 Treffer' })).toHaveAttribute(
      'tabindex',
      '-1',
    );
    // Only the visited panel is mounted.
    expect(screen.queryByText('Gemeinsam')).toBeNull();
    fireEvent.change(screen.getByLabelText('Eingabe'), { target: { value: 'bleibt' } });

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = within(tablist).getByRole('tab', { name: /^Dubletten/u });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    const shared = screen.getByRole('tabpanel');
    expect(shared).toHaveTextContent('Gemeinsam');
    expect(second).toHaveAttribute('aria-controls', shared.id);
    expect(shared).toHaveAttribute('aria-labelledby', second.id);

    // Datenqualität shows the same panel, labelled by its own tab.
    fireEvent.keyDown(second, { key: 'End' });
    const third = within(tablist).getByRole('tab', { name: 'Datenqualität' });
    expect(third).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toBe(shared);
    expect(shared).toHaveAttribute('aria-labelledby', third.id);

    // Wrapping round to Übersicht: what was typed there is still there.
    fireEvent.keyDown(third, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    expect(screen.getByLabelText('Eingabe')).toHaveValue('bleibt');
    expect(shared).not.toBeVisible();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(third, { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('zeigt eine Werkzeugseite mit Titel, einem Satz, Hauptaktion und Abschnitten', () => {
    render(
      <ToolPage
        title="Sicherheit"
        description="Prüfe deine Zugangsdaten lokal."
        actions={<button type="button">Jetzt prüfen</button>}
      >
        <ToolSection title="Befunde">
          <p>Keine</p>
        </ToolSection>
      </ToolPage>,
    );
    const page = screen.getByRole('region', { name: 'Sicherheit' });
    const header = page.querySelector('.tool-page__header') as HTMLElement;
    expect(within(header).getByRole('heading', { level: 1 })).toHaveTextContent('Sicherheit');
    expect(within(header).getByText('Prüfe deine Zugangsdaten lokal.')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Jetzt prüfen' })).toBeInTheDocument();
    const section = within(page).getByRole('region', { name: 'Befunde' });
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('Befunde');
    expect(page.querySelector('.eyebrow')).toBeNull();
  });

  it('zeigt einen leeren Zustand mit eigenem Symbol, Haupt- und Nebenaktion', () => {
    render(
      <EmptyState
        icon={<svg data-testid="symbol" />}
        title="Noch keine Vorlagen"
        description="Lege eine wiederverwendbare Struktur an."
        action={<button type="button">Vorlage erstellen</button>}
        secondaryAction={<button type="button">Mehr erfahren</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Noch keine Vorlagen' })).toBeInTheDocument();
    expect(screen.getByTestId('symbol').closest('.empty-state__icon')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    const actions = document.querySelector('.empty-state__actions') as HTMLElement;
    expect(
      within(actions)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Vorlage erstellen', 'Mehr erfahren']);
  });

  it('zeigt Ladezeilen erst nach 150 ms, acht in der Listengeometrie', () => {
    vi.useFakeTimers();
    try {
      render(<SkeletonRows label="Einträge werden geladen …" />);
      act(() => {
        vi.advanceTimersByTime(149);
      });
      // The status is announced at once; only the rows wait.
      expect(screen.getByRole('status', { name: 'Einträge werden geladen …' })).toHaveTextContent(
        'Einträge werden geladen …',
      );
      expect(document.querySelectorAll('.skeleton-row')).toHaveLength(0);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      const status = screen.getByRole('status', { name: 'Einträge werden geladen …' });
      expect(status.querySelectorAll('.skeleton-row')).toHaveLength(8);
      expect(status.querySelectorAll('.skeleton--square')).toHaveLength(8);
      expect(status).not.toHaveClass('skeleton-rows--pulse');
    } finally {
      vi.useRealTimers();
    }
  });
});
