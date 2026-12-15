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

/** Where each tool of the Werkzeuge page is reached today. */
const TOOL_TARGETS: Record<string, string> = {
  Importieren: 'Import',
  'Sichern & Exportieren': 'Backups & Wiederherstellung',
  'Tresore verwalten': 'Tresore verwalten',
  'Ordner verwalten': 'Ordner',
  'Tags verwalten': 'Tags verwalten',
  'Gespeicherte Ansichten': 'Gespeicherte Ansichten verwalten',
  'Eigene Vorlagen': 'Eigene Vorlagen',
  Aktivitätsprotokoll: 'Aktivitätsprotokoll',
  'Hilfe & Datenschutz': 'Hilfe & Datenschutz',
};
const TOOL_SUB_TARGETS: Record<string, string> = {
  'Sichern & Exportieren/Backup': 'Backups & Wiederherstellung',
  'Sichern & Exportieren/Export': 'Export',
  'Hilfe & Datenschutz/Tastenkürzel': 'Tastaturhilfe',
};

/** A tool of the Werkzeuge page, or one of its direct sub-links ('Sichern & Exportieren', 'Export'). */
export async function openTool(card: string, subLink?: string): Promise<void> {
  const target =
    subLink === undefined ? TOOL_TARGETS[card] : TOOL_SUB_TARGETS[`${card}/${subLink}`];
  if (target === undefined) throw new Error(`Unbekanntes Werkzeug: ${card} ${subLink ?? ''}`);
  await click(target, await sidebar());
}

/** The Sicherheit page, optionally on one tab: 'Übersicht', 'Dubletten', 'Datenqualität', 'Bericht'. */
export async function openSecurity(
  tab: 'Übersicht' | 'Dubletten' | 'Datenqualität' | 'Bericht' = 'Übersicht',
): Promise<void> {
  const navigation = await sidebar();
  if (tab === 'Bericht') return click('Lokale Berichte', navigation);
  if (tab === 'Übersicht') return click(/^Sicherheitszentrale/u, navigation);
  await click('Datenpflege', navigation);
  if (tab === 'Datenqualität') {
    fireEvent.click(await screen.findByRole('tab', { name: /Datenqualität/u }));
  }
}

/** Einstellungen, optionally on one tab (its visible name, e.g. 'Zwischenablage'). */
export async function openSettings(tab?: Name): Promise<void> {
  await click('Einstellungen öffnen');
  if (tab !== undefined) fireEvent.click(await screen.findByRole('tab', { name: tab }));
}

/**
 * A view of the list: 'Zuletzt verwendet', an intelligent view, a saved view, or one of the view
 * actions ('Aktuelle Ansicht speichern', 'Gespeicherte Ansichten verwalten').
 */
export async function chooseView(name: string): Promise<void> {
  await click(name, await sidebar());
}

/** Restricts the list to these entry types (their labels, e.g. 'Zugangsdaten'). */
export async function setTypes(...types: string[]): Promise<void> {
  if (types.length !== 1) throw new Error('Die Seitenleiste wählt genau einen Typ.');
  await click(types[0]!, await sidebar());
}

/** Opens the filter popover of the list and returns it. */
export async function openFilters(): Promise<HTMLElement> {
  await click('Einträge filtern');
  return screen.findByRole('dialog', { name: 'Filter' });
}

/** Runs a command of Strg+K by its visible name. */
export async function runCommand(text: string): Promise<void> {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const palette = await screen.findByRole('dialog', { name: 'Befehlspalette' });
  const input = within(palette).getByRole('combobox');
  fireEvent.change(input, { target: { value: text } });
  await within(palette).findByRole('option', { name: text });
  fireEvent.keyDown(input, { key: 'Enter' });
}

/** Moves the entry open in this detail panel to the trash. */
export async function trashFromDetail(panel: HTMLElement): Promise<void> {
  await click('In Papierkorb verschieben', panel);
}
