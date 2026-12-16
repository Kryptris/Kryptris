/**
 * Navigation through the workspace for UI tests. Tests say where they go, these helpers know how
 * to get there, so that moving a navigation item changes one place here and no assertion.
 *
 * Every helper clicks at once when its target is already on screen (it works under fake timers)
 * and waits for it otherwise.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

type Name = string | RegExp;

async function button(name: Name, container?: HTMLElement): Promise<HTMLElement> {
  const scope = container === undefined ? screen : within(container);
  return scope.queryByRole('button', { name }) ?? (await scope.findByRole('button', { name }));
}

async function click(name: Name, container?: HTMLElement): Promise<void> {
  fireEvent.click(await button(name, container));
}

/** The main navigation, opened first when it is off-canvas. */
async function sidebar(): Promise<HTMLElement> {
  const aside =
    document.querySelector<HTMLElement>('aside.sidebar') ??
    (await waitFor(() => {
      const found = document.querySelector<HTMLElement>('aside.sidebar');
      if (!found) throw new Error('Hauptnavigation fehlt');
      return found;
    }));
  if (aside.hasAttribute('inert')) {
    fireEvent.click(screen.getByRole('button', { name: 'Navigation öffnen' }));
    await waitFor(() => expect(aside).not.toHaveAttribute('inert'));
  }
  return aside;
}

/** A section of the sidebar, e.g. 'Alle Einträge', 'Favoriten', 'Papierkorb'. */
export async function goTo(label: Name): Promise<void> {
  await click(label, await sidebar());
}

/**
 * A tool of the Werkzeuge page, or one of its direct sub-links ('Sichern & Exportieren', 'Export'),
 * reached through Werkzeuge in the main navigation.
 */
export async function openTool(card: string, subLink?: string): Promise<void> {
  await goTo('Werkzeuge');
  const page = await screen.findByRole('region', { name: 'Werkzeuge' });
  await click(subLink === undefined ? card : `${card}: ${subLink}`, page);
}

/**
 * Opens a manager over the entry list without leaving it: 'Ordner verwalten' from the Ordner
 * group of the main navigation, 'Tags verwalten' from the filter popover.
 */
export async function manageInList(manager: 'Ordner verwalten' | 'Tags verwalten'): Promise<void> {
  if (manager === 'Tags verwalten') {
    await click('Tags verwalten', await openFilters());
    return;
  }
  await click('Ordner verwalten', await sidebar());
}

/** The Sicherheit page, optionally on one tab: 'Übersicht', 'Dubletten', 'Datenqualität', 'Bericht'. */
export async function openSecurity(
  tab: 'Übersicht' | 'Dubletten' | 'Datenqualität' | 'Bericht' = 'Übersicht',
): Promise<void> {
  if (screen.queryByRole('tablist', { name: 'Sicherheit' }) === null) {
    await click(/^Sicherheit(,|$)/u, await sidebar());
  }
  const tablist = await screen.findByRole('tablist', { name: 'Sicherheit' });
  fireEvent.click(within(tablist).getByRole('tab', { name: new RegExp(`^${tab}(,|$)`, 'u') }));
}

/** Einstellungen, optionally on one tab (its visible name, e.g. 'Zwischenablage'). */
export async function openSettings(tab?: Name): Promise<void> {
  await goTo('Einstellungen');
  if (tab !== undefined) fireEvent.click(await screen.findByRole('tab', { name: tab }));
}

/**
 * A view of the list through the Ansicht menu at the list title: 'Alle Einträge', 'Zuletzt
 * verwendet', an intelligent view, a saved view, or one of the view actions ('Aktuelle Ansicht
 * speichern', 'Gespeicherte Ansichten verwalten'). Items match by the start of their name, which
 * may go on with "…" or a count. In Favoriten and Papierkorb, which have no Ansicht menu, the
 * main navigation is used.
 */
export async function chooseView(name: string): Promise<void> {
  if (screen.queryByRole('button', { name: /^Ansicht:/u }) === null) {
    await goTo('Alle Einträge');
  }
  // A saved view may still be loading: the menu is opened again until it lists the item.
  const item = await waitFor(async () => {
    const menu = await openMenu(/^Ansicht:/u);
    const found = [
      ...within(menu).queryAllByRole('menuitemradio'),
      ...within(menu).queryAllByRole('menuitem'),
    ].find((candidate) => {
      const text = candidate.textContent ?? '';
      return text === name || text.startsWith(`${name} `);
    });
    if (found === undefined) {
      fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
      throw new Error(`Ansicht nicht im Menü: ${name}`);
    }
    return found;
  });
  fireEvent.click(item);
}

/** The names of the saved views in the Ansicht menu; the menu is closed again. */
export async function savedViewNames(): Promise<string[]> {
  const menu = await openMenu(/^Ansicht:/u);
  const items = within(menu).queryAllByRole('menuitemradio');
  const label = within(menu).getByText('Gespeicherte Ansichten');
  const names = items
    .filter((item) => label.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)
    .map((item) => item.textContent ?? '');
  fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  return names;
}

/** The menu of a list header button, opened when it is closed. */
async function openMenu(name: Name): Promise<HTMLElement> {
  const trigger = await button(name);
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return screen.findByRole('menu', { name: trigger.getAttribute('aria-label') ?? name });
}

/**
 * Restricts the list to exactly these entry types (their labels, e.g. 'Zugangsdaten') through the
 * Typ menu of the list header; no type shows all of them. The menu is closed again.
 */
export async function setTypes(...types: string[]): Promise<void> {
  const menu = await openMenu(/^Typ:/u);
  if (types.length === 0) {
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Alle Typen' }));
    return;
  }
  for (const item of within(menu).getAllByRole('menuitemcheckbox')) {
    const wanted = types.includes(item.textContent ?? '');
    if ((item.getAttribute('aria-checked') === 'true') !== wanted) fireEvent.click(item);
  }
  fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}

/** Opens the filter popover of the list and returns it. */
export async function openFilters(): Promise<HTMLElement> {
  await click('Einträge filtern');
  return screen.findByRole('dialog', { name: 'Filter' });
}

/** Runs a command of Strg+K (Schnellzugriff) by its visible name. */
export async function runCommand(text: string): Promise<void> {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const switcher = await screen.findByRole('dialog', { name: 'Schnellzugriff' });
  const input = within(switcher).getByRole('combobox');
  fireEvent.change(input, { target: { value: text } });
  // A click, not Enter: entries found for the same text are listed above the commands.
  fireEvent.click(await within(switcher).findByRole('option', { name: text }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull());
}

/** Chooses an item of the detail panel's "Weitere Aktionen" menu. */
export async function chooseDetailAction(panel: HTMLElement, item: Name): Promise<void> {
  await click('Weitere Aktionen', panel);
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

/** Moves the entry open in this detail panel to the trash. */
export async function trashFromDetail(panel: HTMLElement): Promise<void> {
  await chooseDetailAction(panel, 'In Papierkorb verschieben');
}

/** The text after an intelligent view's name in the Ansicht menu (its count), or null. */
function readViewCount(view: string): string | null {
  const trigger = screen.getByRole('button', { name: /^Ansicht:/u });
  fireEvent.click(trigger);
  try {
    const menu = screen.getByRole('menu', { name: trigger.getAttribute('aria-label') ?? '' });
    const item = within(menu)
      .getAllByRole('menuitemradio')
      .find((candidate) => (candidate.textContent ?? '').startsWith(view));
    if (item === undefined) throw new Error(`Ansicht nicht im Menü: ${view}`);
    const count = (item.textContent ?? '').slice(view.length).trim();
    return count === '' ? null : count;
  } finally {
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
  }
}

/**
 * Waits until the Ansicht menu shows this count at an intelligent view ('Rotation fällig',
 * 'Ohne Zwei-Faktor-Schutz'); null: the view shows no count (no check answer, or a failed one).
 */
export async function expectViewCount(view: string, count: number | null): Promise<void> {
  await waitFor(() => expect(readViewCount(view)).toBe(count === null ? null : String(count)));
}

/** Waits until the Sicherheit item of the main navigation shows this badge; 0: no badge. */
export async function expectSecurityBadge(count: number): Promise<void> {
  await waitFor(() => {
    const aside = document.querySelector<HTMLElement>('aside.sidebar');
    if (!aside) throw new Error('Hauptnavigation fehlt');
    const item = within(aside).getByRole('button', { name: /^Sicherheit(,|$)/u });
    const badge = item.querySelector('.nav-item__badge');
    if (count === 0) {
      expect(item).toHaveAccessibleName('Sicherheit');
      expect(badge).toBeNull();
    } else {
      expect(item).toHaveAccessibleName(
        `Sicherheit, ${String(count)} ${count === 1 ? 'Eintrag' : 'Einträge'} mit Handlungsbedarf`,
      );
      expect(badge).toHaveTextContent(String(count));
    }
  });
}

/** Opens a section of the entry editor ('Notiz', 'Lebenszyklus & Rotation', …) unless it is. */
export function openEditorSection(editor: HTMLElement, section: Name): void {
  const toggle = within(editor).getByRole('button', { name: section });
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}
