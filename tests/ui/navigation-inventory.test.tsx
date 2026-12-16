// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/unbound-method -- vi.mocked(api.group.method) reads mocks, not methods. */
/**
 * Inventory of the navigation (navigationMap §I): every place the old shell offered, where it
 * lives now, and that its target is reached in at most two clicks from the entry list.
 * A row fails when its path changes or grows; the new path then belongs in the table.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import type { VaultaApi } from '../../src/shared/ipc';
import type { AppState, Folder, ImportPreview, SavedView } from '../../src/shared/models';
import { createApi, unlockedState } from './helpers/api';
import { openTool, runCommand } from './helpers/navigation';

type Name = string | RegExp;
type Role = 'button' | 'tab' | 'menuitem' | 'menuitemradio' | 'menuitemcheckbox' | 'option';
/** Where a step finds its control. */
type Scope = 'topbar' | 'sidebar' | 'list' | 'tools' | 'menu' | 'picker' | 'filter' | 'security';

type Step =
  | { readonly click: Name; readonly in: Scope; readonly role?: Role }
  | { readonly key: string; readonly ctrl?: boolean };

interface Row {
  /** The old place, as navigationMap §I names it. */
  readonly item: string;
  /** Where it lives now. */
  readonly path: string;
  readonly steps: readonly Step[];
  /** Asserts that the target is on screen: a heading, a dialog or a state of the list. */
  readonly reached: (api: VaultaApi) => Promise<void>;
  /** A window at most 1079 px wide, where the navigation is off-canvas. */
  readonly offCanvas?: boolean;
  /** Prepares main's answers before the app starts. */
  readonly arrange?: (api: VaultaApi) => void;
  readonly state?: AppState;
  /** Brings the app to the page the path starts from; these clicks are not counted. */
  readonly start?: () => Promise<void>;
}

const bank: Folder = {
  id: 'folder-bank',
  name: 'Bank',
  color: '#25d2c8',
  createdAt: '2026-07-14T02:00:00.000Z',
};

const bankView: SavedView = {
  id: 'saved-view-bank',
  vaultId: 'vault-1',
  name: 'Bankansicht',
  filters: {
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
    smartView: null,
  },
  order: 0,
  createdAt: '2026-07-14T02:00:00.000Z',
  updatedAt: '2026-07-14T02:00:00.000Z',
  invalidReferences: { folder: false, tags: [] },
};

const importPreview: ImportPreview = {
  token: '00000000-0000-4000-8000-000000000716',
  format: 'chrome-csv',
  sourceName: 'synthetischer-chrome-export.csv',
  candidates: [
    {
      sourceIndex: 0,
      title: 'GitHub',
      username: 'octo',
      website: 'https://github.com',
      type: 'credential',
      duplicateOf: 'entry-1',
      warnings: [],
      selected: true,
    },
  ],
  errors: [],
  detectedColumns: [],
  mapping: null,
};

const twoVaults: AppState = {
  ...unlockedState,
  vaults: [
    unlockedState.vaults[0]!,
    { ...unlockedState.vaults[0]!, id: 'vault-2', name: 'Arbeit', entryCount: 0 },
  ],
};

async function scope(name: Scope): Promise<HTMLElement> {
  switch (name) {
    case 'topbar':
      return document.querySelector<HTMLElement>('header.topbar')!;
    case 'sidebar':
      return document.querySelector<HTMLElement>('aside.sidebar')!;
    case 'list':
      return screen.findByRole('region', { name: 'Eintragsliste' });
    case 'tools':
      return screen.findByRole('region', { name: 'Werkzeuge' });
    case 'menu':
      return screen.findByRole('menu');
    case 'picker':
      return screen.findByRole('dialog', { name: 'Tresor wechseln' });
    case 'filter':
      return screen.findByRole('dialog', { name: 'Filter' });
    case 'security':
      return screen.findByRole('tablist', { name: 'Sicherheit' });
  }
}

const heading = (name: string, level?: number) => async () => {
  expect(
    await screen.findByRole('heading', level === undefined ? { name } : { name, level }),
  ).toBeVisible();
};
const dialog = (name: string) => async () => {
  expect(await screen.findByRole('dialog', { name })).toBeInTheDocument();
};
const listView = (name: string) => async () => {
  const list = await screen.findByRole('region', { name: 'Eintragsliste' });
  expect(await within(list).findByRole('button', { name: `Ansicht: ${name}` })).toBeVisible();
};
const listTitle = (name: string) => async () => {
  const list = await screen.findByRole('region', { name: 'Eintragsliste' });
  expect(await within(list).findByRole('heading', { level: 2, name })).toBeVisible();
};
const pageTab = (page: string, tab: string) => async () => {
  expect(await screen.findByRole('heading', { level: 1, name: page })).toBeVisible();
  const tablist = await screen.findByRole('tablist', { name: page });
  expect(
    within(tablist).getByRole('tab', { name: new RegExp(`^${tab}(,|$)`, 'u') }),
  ).toHaveAttribute('aria-selected', 'true');
};
const locked = async (api: VaultaApi) => {
  await waitFor(() => expect(api.system.lock).toHaveBeenCalledTimes(1));
};
const searchFocused = async () => {
  await waitFor(() => expect(screen.getByLabelText('Tresor durchsuchen')).toHaveFocus());
};

const sidebar = (name: Name): Step => ({ click: name, in: 'sidebar' });
const tools = (name: string): Step => ({ click: name, in: 'tools' });
const viewMenu: Step = { click: /^Ansicht:/u, in: 'list' };
const securityTab = (name: string): Step => ({
  click: new RegExp(`^${name}(,|$)`, 'u'),
  in: 'security',
  role: 'tab',
});
const SECURITY = /^Sicherheit(,|$)/u;

const TOPBAR: Row[] = [
  {
    item: 'Navigation öffnen',
    path: 'Titelleiste, nur bis 1079 px',
    offCanvas: true,
    steps: [{ click: 'Navigation öffnen', in: 'topbar' }],
    reached: async () => {
      const aside = document.querySelector<HTMLElement>('aside.sidebar')!;
      await waitFor(() => expect(aside).not.toHaveAttribute('inert'));
    },
  },
  {
    item: 'Tresor-Auswahl',
    path: 'Titelleiste, ab zwei Tresoren',
    state: twoVaults,
    steps: [{ click: 'Aktiven Tresor wählen', in: 'topbar' }],
    reached: async () => {
      const options = await screen.findByRole('listbox', { name: 'Verfügbare Tresore' });
      expect(within(options).getAllByRole('option')).toHaveLength(2);
    },
  },
  {
    item: 'Tresore verwalten',
    path: 'Tresor-Auswahl › Tresore verwalten',
    state: twoVaults,
    steps: [
      { click: 'Aktiven Tresor wählen', in: 'topbar' },
      { click: 'Tresore verwalten', in: 'picker' },
    ],
    reached: dialog('Tresore verwalten'),
  },
  {
    item: 'Suche',
    path: 'Strg+F',
    steps: [{ key: 'f', ctrl: true }],
    reached: searchFocused,
  },
  {
    item: 'Suche',
    path: '/',
    steps: [{ key: '/' }],
    reached: searchFocused,
  },
  {
    item: 'Neuer Eintrag',
    path: 'Titelleiste',
    steps: [{ click: 'Neuer Eintrag', in: 'topbar' }],
    reached: dialog('Neuen Eintrag anlegen'),
  },
  {
    item: 'Neuer Eintrag',
    path: 'Strg+N',
    steps: [{ key: 'n', ctrl: true }],
    reached: dialog('Neuen Eintrag anlegen'),
  },
  {
    item: 'Sperren',
    path: 'Titelleiste',
    steps: [{ click: 'Kryptris sperren', in: 'topbar' }],
    reached: locked,
  },
  {
    item: 'Sperren',
    path: 'Strg+L',
    steps: [{ key: 'l', ctrl: true }],
    reached: locked,
  },
  {
    item: 'Zahnrad',
    path: 'Seitenleiste › Einstellungen',
    steps: [sidebar('Einstellungen')],
    reached: heading('Einstellungen'),
  },
];

const SIDEBAR: Row[] = [
  {
    item: 'Alle Einträge',
    path: 'Seitenleiste',
    start: async () => {
      fireEvent.click(
        await within(await scope('sidebar')).findByRole('button', { name: 'Favoriten' }),
      );
      await listTitle('Favoriten')();
    },
    steps: [sidebar('Alle Einträge')],
    reached: listView('Alle Einträge'),
  },
  {
    item: 'Favoriten',
    path: 'Seitenleiste',
    steps: [sidebar('Favoriten')],
    reached: listTitle('Favoriten'),
  },
  {
    item: 'Papierkorb',
    path: 'Seitenleiste',
    steps: [sidebar('Papierkorb')],
    reached: listTitle('Papierkorb'),
  },
  {
    item: 'Zuletzt verwendet',
    path: 'Ansicht-Menü',
    steps: [viewMenu, { click: 'Zuletzt verwendet', in: 'menu', role: 'menuitemradio' }],
    reached: listView('Zuletzt verwendet'),
  },
  {
    item: 'Ordner',
    path: 'Seitenleiste › Ordner › Ordnerzeile',
    arrange: (api) => vi.mocked(api.vaults.listFolders).mockResolvedValue([bank]),
    steps: [sidebar('Ordner'), sidebar('Bank')],
    reached: async (api) => {
      await listView('Bank')();
      await waitFor(() =>
        expect(api.entries.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ folderId: bank.id }),
        ),
      );
    },
  },
  {
    item: 'Ordner verwalten',
    path: 'Seitenleiste › Ordner › Verwalten',
    steps: [sidebar('Ordner verwalten')],
    reached: dialog('Ordner verwalten'),
  },
  {
    item: 'Ordner anlegen',
    path: 'Seitenleiste › Ordner › +',
    steps: [sidebar('Ordner anlegen')],
    reached: async () => {
      const manager = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
      expect(within(manager).getByLabelText('Ordnername')).toBeInTheDocument();
    },
  },
  {
    item: 'Ordner verwalten',
    path: 'Werkzeuge › Ordner verwalten',
    steps: [sidebar('Werkzeuge'), tools('Ordner verwalten')],
    reached: dialog('Ordner verwalten'),
  },
  {
    item: 'Sicherheitszentrale',
    path: 'Sicherheit › Übersicht',
    steps: [sidebar(SECURITY)],
    reached: pageTab('Sicherheit', 'Übersicht'),
  },
  {
    item: 'Datenpflege',
    path: 'Sicherheit › Dubletten',
    steps: [sidebar(SECURITY), securityTab('Dubletten')],
    reached: async () => {
      await pageTab('Sicherheit', 'Dubletten')();
      expect(screen.getByRole('region', { name: 'Dubletten' })).toBeVisible();
    },
  },
  {
    item: 'Datenpflege',
    path: 'Sicherheit › Datenqualität',
    steps: [sidebar(SECURITY), securityTab('Datenqualität')],
    reached: async () => {
      await pageTab('Sicherheit', 'Datenqualität')();
      expect(screen.getByRole('region', { name: 'Datenqualität' })).toBeVisible();
    },
  },
  {
    item: 'Lokale Berichte',
    path: 'Sicherheit › Bericht',
    steps: [sidebar(SECURITY), securityTab('Bericht')],
    reached: pageTab('Sicherheit', 'Bericht'),
  },
  {
    item: 'Intelligente Ansichten',
    path: 'Ansicht-Menü',
    steps: [viewMenu, { click: /^Ohne Ordner/u, in: 'menu', role: 'menuitemradio' }],
    reached: listView('Ohne Ordner'),
  },
  {
    item: 'Ansicht speichern',
    path: 'Ansicht-Menü',
    steps: [viewMenu, { click: 'Aktuelle Ansicht speichern …', in: 'menu', role: 'menuitem' }],
    reached: dialog('Aktuelle Ansicht speichern'),
  },
  {
    item: 'Gespeicherte Ansichten verwalten',
    path: 'Ansicht-Menü',
    steps: [
      viewMenu,
      { click: 'Gespeicherte Ansichten verwalten …', in: 'menu', role: 'menuitem' },
    ],
    reached: dialog('Gespeicherte Ansichten verwalten'),
  },
  {
    item: 'Gespeicherte Ansichten verwalten',
    path: 'Werkzeuge › Gespeicherte Ansichten',
    steps: [sidebar('Werkzeuge'), tools('Gespeicherte Ansichten')],
    reached: dialog('Gespeicherte Ansichten verwalten'),
  },
  {
    item: 'Gespeicherte Ansicht',
    path: 'Ansicht-Menü',
    arrange: (api) => vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]),
    steps: [viewMenu, { click: 'Bankansicht', in: 'menu', role: 'menuitemradio' }],
    reached: listView('Bankansicht'),
  },
  {
    item: 'Kategorien',
    path: 'Typ-Menü',
    steps: [
      { click: /^Typ:/u, in: 'list' },
      { click: 'Zugangsdaten', in: 'menu', role: 'menuitemcheckbox' },
    ],
    reached: async (api) => {
      const list = await screen.findByRole('region', { name: 'Eintragsliste' });
      expect(
        await within(list).findByRole('button', { name: 'Typ: Zugangsdaten' }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(api.entries.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ types: ['credential'] }),
        ),
      );
    },
  },
  {
    item: 'Backups',
    path: 'Werkzeuge › Sichern & Exportieren (Backup)',
    steps: [sidebar('Werkzeuge'), tools('Sichern & Exportieren')],
    reached: pageTab('Sichern & Exportieren', 'Backup'),
  },
  {
    item: 'Import',
    path: 'Werkzeuge › Importieren',
    steps: [sidebar('Werkzeuge'), tools('Importieren')],
    reached: heading('Daten importieren'),
  },
  {
    item: 'Export',
    path: 'Werkzeuge › Sichern & Exportieren › Export',
    steps: [sidebar('Werkzeuge'), tools('Sichern & Exportieren: Export')],
    reached: pageTab('Sichern & Exportieren', 'Export'),
  },
  {
    item: 'Tresor-Paket',
    path: 'Werkzeuge › Sichern & Exportieren › Tresor-Paket',
    steps: [sidebar('Werkzeuge'), tools('Sichern & Exportieren: Tresor-Paket')],
    reached: pageTab('Sichern & Exportieren', 'Tresor-Paket'),
  },
  {
    item: 'Aktivitätsprotokoll',
    path: 'Werkzeuge',
    steps: [sidebar('Werkzeuge'), tools('Aktivitätsprotokoll')],
    reached: heading('Aktivitätsprotokoll', 1),
  },
  {
    item: 'Eigene Vorlagen',
    path: 'Werkzeuge',
    steps: [sidebar('Werkzeuge'), tools('Eigene Vorlagen')],
    reached: heading('Eigene Vorlagen', 1),
  },
  {
    item: 'Tresore verwalten',
    path: 'Werkzeuge',
    steps: [sidebar('Werkzeuge'), tools('Tresore verwalten')],
    reached: dialog('Tresore verwalten'),
  },
  {
    item: 'Tags verwalten',
    path: 'Werkzeuge',
    steps: [sidebar('Werkzeuge'), tools('Tags verwalten')],
    reached: dialog('Tags verwalten'),
  },
  {
    item: 'Tags verwalten',
    path: 'Filter › Tags verwalten',
    steps: [
      { click: 'Einträge filtern', in: 'list' },
      { click: 'Tags verwalten', in: 'filter' },
    ],
    reached: dialog('Tags verwalten'),
  },
  {
    item: 'Tastaturhilfe',
    path: 'Werkzeuge › Hilfe & Datenschutz › Tastenkürzel',
    steps: [sidebar('Werkzeuge'), tools('Hilfe & Datenschutz: Tastenkürzel')],
    reached: dialog('Tastenkürzel'),
  },
  {
    item: 'Hilfe & Datenschutz',
    path: 'Werkzeuge',
    steps: [sidebar('Werkzeuge'), tools('Hilfe & Datenschutz')],
    reached: heading('Hilfe & Datenschutz', 1),
  },
  {
    item: 'Automatische Sperre',
    path: 'Seitenleiste › Sperrzeile',
    state: { ...unlockedState, autoLockAt: new Date(Date.now() + 300_000).toISOString() },
    steps: [sidebar(/^Jetzt sperren\. Automatische Sperre in /u)],
    reached: locked,
  },
  {
    item: 'Einstellungen',
    path: 'Seitenleiste',
    steps: [sidebar('Einstellungen')],
    reached: heading('Einstellungen'),
  },
];

const TOOL_PAGES: Row[] = [
  {
    item: 'Import › Dubletten-Zentrale öffnen',
    path: 'Import › Dubletten prüfen › Sicherheit › Dubletten',
    arrange: (api) => {
      vi.mocked(api.transfer.previewImport).mockResolvedValue(importPreview);
      vi.mocked(api.transfer.executeImport).mockResolvedValue({
        imported: 1,
        skipped: 0,
        summary: { newEntries: 1, skippedEntries: 0, duplicates: 1, warnings: 0, invalidRows: 0 },
        entryIds: ['entry-imported'],
      });
    },
    start: async () => {
      await openTool('Importieren');
      fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
      await screen.findByRole('heading', { name: importPreview.sourceName });
      fireEvent.click(screen.getByRole('button', { name: 'Auswahl verschlüsselt importieren' }));
    },
    steps: [{ click: 'Dubletten prüfen', in: 'tools' }],
    reached: pageTab('Sicherheit', 'Dubletten'),
  },
];

const ROWS = [
  ...TOPBAR.map((row) => ({ area: 'Titelleiste', ...row })),
  ...SIDEBAR.map((row) => ({ area: 'Seitenleiste', ...row })),
  ...TOOL_PAGES.map((row) => ({ area: 'Werkzeugseiten', ...row })),
];

/** A command of Strg+K that reaches an inventory item's target. */
interface CommandRow {
  readonly item: string;
  /** The command's visible name. */
  readonly command: string;
  readonly reached: (api: VaultaApi) => Promise<void>;
  readonly arrange?: (api: VaultaApi) => void;
  readonly state?: AppState;
  readonly start?: () => Promise<void>;
}

/** Items no command stands for: window controls and interactions inside a list row. */
const WITHOUT_COMMAND: Record<string, string> = {
  'Navigation öffnen': 'Fensterelement: blendet nur die Seitenleiste ein',
};

const settingsTab = (tab: string) => async () => {
  expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeVisible();
  const tablist = await screen.findByRole('tablist', { name: 'Einstellungsbereiche' });
  await waitFor(() =>
    expect(within(tablist).getByRole('tab', { name: tab })).toHaveAttribute(
      'aria-selected',
      'true',
    ),
  );
};

const COMMANDS: CommandRow[] = [
  {
    item: 'Tresor-Auswahl',
    command: 'Tresor wechseln: Arbeit',
    state: twoVaults,
    reached: async (api) => {
      await waitFor(() => expect(api.vaults.select).toHaveBeenCalledWith('vault-2'));
    },
  },
  { item: 'Tresore verwalten', command: 'Tresore verwalten', reached: dialog('Tresore verwalten') },
  { item: 'Suche', command: 'Tresor durchsuchen', reached: searchFocused },
  { item: 'Neuer Eintrag', command: 'Neuer Eintrag', reached: dialog('Neuen Eintrag anlegen') },
  { item: 'Sperren', command: 'Kryptris sperren', reached: locked },
  { item: 'Zahnrad', command: 'Einstellungen', reached: heading('Einstellungen') },
  {
    item: 'Alle Einträge',
    command: 'Alle Einträge',
    start: () => runCommand('Favoriten').then(listTitle('Favoriten')),
    reached: listView('Alle Einträge'),
  },
  { item: 'Favoriten', command: 'Favoriten', reached: listTitle('Favoriten') },
  { item: 'Papierkorb', command: 'Papierkorb', reached: listTitle('Papierkorb') },
  {
    item: 'Zuletzt verwendet',
    command: 'Zuletzt verwendet',
    reached: listView('Zuletzt verwendet'),
  },
  {
    item: 'Ordner',
    command: 'Ordner: Bank',
    arrange: (api) => vi.mocked(api.vaults.listFolders).mockResolvedValue([bank]),
    reached: async (api) => {
      await listView('Bank')();
      await waitFor(() =>
        expect(api.entries.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ folderId: bank.id }),
        ),
      );
    },
  },
  { item: 'Ordner verwalten', command: 'Ordner verwalten', reached: dialog('Ordner verwalten') },
  {
    item: 'Ordner anlegen',
    command: 'Ordner anlegen',
    reached: async () => {
      const manager = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
      expect(within(manager).getByLabelText('Ordnername')).toBeInTheDocument();
    },
  },
  {
    item: 'Sicherheitszentrale',
    command: 'Sicherheit',
    reached: pageTab('Sicherheit', 'Übersicht'),
  },
  {
    item: 'Sicherheitszentrale',
    command: 'Integrität prüfen',
    reached: pageTab('Sicherheit', 'Übersicht'),
  },
  {
    item: 'Datenpflege',
    command: 'Dubletten prüfen',
    reached: pageTab('Sicherheit', 'Dubletten'),
  },
  {
    item: 'Datenpflege',
    command: 'Datenqualität prüfen',
    reached: pageTab('Sicherheit', 'Datenqualität'),
  },
  { item: 'Lokale Berichte', command: 'Bericht', reached: pageTab('Sicherheit', 'Bericht') },
  { item: 'Intelligente Ansichten', command: 'Ohne Ordner', reached: listView('Ohne Ordner') },
  {
    item: 'Intelligente Ansichten',
    command: 'Mit Anhängen',
    reached: listView('Mit Anhängen'),
  },
  {
    item: 'Ansicht speichern',
    command: 'Aktuelle Ansicht speichern',
    reached: dialog('Aktuelle Ansicht speichern'),
  },
  {
    item: 'Gespeicherte Ansichten verwalten',
    command: 'Gespeicherte Ansichten verwalten',
    reached: dialog('Gespeicherte Ansichten verwalten'),
  },
  {
    item: 'Gespeicherte Ansicht',
    command: 'Ansicht: Bankansicht',
    arrange: (api) => vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]),
    reached: listView('Bankansicht'),
  },
  {
    item: 'Kategorien',
    command: 'Typ: Zugangsdaten',
    reached: async (api) => {
      const list = await screen.findByRole('region', { name: 'Eintragsliste' });
      expect(
        await within(list).findByRole('button', { name: 'Typ: Zugangsdaten' }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(api.entries.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ types: ['credential'] }),
        ),
      );
    },
  },
  {
    item: 'Backups',
    command: 'Sichern & Exportieren',
    reached: pageTab('Sichern & Exportieren', 'Backup'),
  },
  {
    item: 'Backups',
    command: 'Backup erstellen',
    reached: async (api) => {
      await pageTab('Sichern & Exportieren', 'Backup')();
      await waitFor(() => expect(api.backup.create).toHaveBeenCalledWith({ automatic: false }));
    },
  },
  {
    item: 'Backups',
    command: 'Backup wiederherstellen',
    reached: dialog('Verschlüsseltes Backup wiederherstellen'),
  },
  {
    item: 'Backups',
    command: 'Probelauf',
    reached: dialog('Verschlüsseltes Backup probeweise prüfen'),
  },
  { item: 'Import', command: 'Importieren', reached: heading('Daten importieren') },
  { item: 'Export', command: 'Exportieren', reached: pageTab('Sichern & Exportieren', 'Export') },
  {
    item: 'Tresor-Paket',
    command: 'Tresor-Paket exportieren',
    reached: pageTab('Sichern & Exportieren', 'Tresor-Paket'),
  },
  {
    item: 'Aktivitätsprotokoll',
    command: 'Aktivitätsprotokoll',
    reached: heading('Aktivitätsprotokoll', 1),
  },
  { item: 'Eigene Vorlagen', command: 'Eigene Vorlagen', reached: heading('Eigene Vorlagen', 1) },
  { item: 'Tags verwalten', command: 'Tags verwalten', reached: dialog('Tags verwalten') },
  { item: 'Tastaturhilfe', command: 'Tastenkürzel', reached: dialog('Tastenkürzel') },
  {
    item: 'Hilfe & Datenschutz',
    command: 'Hilfe & Datenschutz',
    reached: heading('Hilfe & Datenschutz', 1),
  },
  { item: 'Automatische Sperre', command: 'Kryptris sperren', reached: locked },
  { item: 'Einstellungen', command: 'Einstellungen', reached: heading('Einstellungen') },
  {
    item: 'Einstellungen',
    command: 'Einstellungen: Zwischenablage & Sichtschutz',
    reached: settingsTab('Zwischenablage & Sichtschutz'),
  },
  {
    item: 'Einstellungen',
    command: 'Master-Passwort ändern',
    reached: async () => {
      await settingsTab('Sicherheit')();
      expect(await screen.findByRole('dialog', { name: 'Master-Passwort ändern' })).toBeVisible();
    },
  },
  {
    item: 'Import › Dubletten-Zentrale öffnen',
    command: 'Dubletten prüfen',
    reached: pageTab('Sicherheit', 'Dubletten'),
  },
];

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Navigationsinventar: jedes Ziel in höchstens zwei Klicks', () => {
  it.each(ROWS)('$area: $item → $path', async (row) => {
    if (row.offCanvas === true) {
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
    }
    const api = createApi(row.state ?? unlockedState);
    row.arrange?.(api);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');
    await row.start?.();

    let clicks = 0;
    for (const step of row.steps) {
      if ('key' in step) {
        fireEvent.keyDown(window, { key: step.key, ctrlKey: step.ctrl === true });
        continue;
      }
      // The import result is a tool page, not the Werkzeuge page: its scope is the document.
      const container = row.area === 'Werkzeugseiten' ? document.body : await scope(step.in);
      const control = await within(container).findByRole(step.role ?? 'button', {
        name: step.click,
      });
      fireEvent.click(control);
      clicks += 1;
    }

    expect(clicks).toBeLessThanOrEqual(2);
    await row.reached(api);
  });

  it('führt jeden Eintrag aus navigationMap §I', () => {
    expect(new Set(ROWS.map((row) => row.item))).toEqual(
      new Set([
        'Navigation öffnen',
        'Tresor-Auswahl',
        'Tresore verwalten',
        'Suche',
        'Neuer Eintrag',
        'Sperren',
        'Zahnrad',
        'Alle Einträge',
        'Favoriten',
        'Papierkorb',
        'Zuletzt verwendet',
        'Ordner',
        'Ordner verwalten',
        'Ordner anlegen',
        'Sicherheitszentrale',
        'Datenpflege',
        'Intelligente Ansichten',
        'Ansicht speichern',
        'Gespeicherte Ansichten verwalten',
        'Gespeicherte Ansicht',
        'Kategorien',
        'Backups',
        'Import',
        'Export',
        'Tresor-Paket',
        'Aktivitätsprotokoll',
        'Eigene Vorlagen',
        'Lokale Berichte',
        'Tags verwalten',
        'Tastaturhilfe',
        'Hilfe & Datenschutz',
        'Automatische Sperre',
        'Einstellungen',
        'Import › Dubletten-Zentrale öffnen',
      ]),
    );
  });
});

describe('Navigationsinventar: jedes Ziel auch über Strg+K', () => {
  it.each(COMMANDS)('$item → Befehl „$command“', async (row) => {
    const api = createApi(row.state ?? unlockedState);
    row.arrange?.(api);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');
    await row.start?.();

    await runCommand(row.command);
    await row.reached(api);
  });

  it('führt für jeden Eintrag des Inventars einen Befehl oder einen Grund', () => {
    const items = new Set(ROWS.map((row) => row.item));
    const covered = new Set([...COMMANDS.map((row) => row.item), ...Object.keys(WITHOUT_COMMAND)]);
    expect(covered).toEqual(items);
    for (const item of Object.keys(WITHOUT_COMMAND)) {
      expect(COMMANDS.some((row) => row.item === item)).toBe(false);
    }
  });
});

/** Every option of Einstellungen (Windows: all rows shown), by tab and accessible name. */
const SETTINGS_OPTIONS: readonly { tab: string; role: string; name: Name }[] = [
  { tab: 'Sicherheit', role: 'combobox', name: 'Sperren nach Inaktivität' },
  { tab: 'Sicherheit', role: 'checkbox', name: 'Beim Minimieren sperren' },
  { tab: 'Sicherheit', role: 'checkbox', name: 'Bei Windows-Sitzungssperre sperren' },
  { tab: 'Sicherheit', role: 'checkbox', name: 'Bei Standby und Laptopdeckel sperren' },
  { tab: 'Sicherheit', role: 'checkbox', name: 'Master-Passwort zum Anzeigen verlangen' },
  { tab: 'Zwischenablage & Sichtschutz', role: 'slider', name: /^Zwischenablage nach/u },
  { tab: 'Zwischenablage & Sichtschutz', role: 'checkbox', name: 'Windows-Inhaltsschutz' },
  { tab: 'Zwischenablage & Sichtschutz', role: 'checkbox', name: 'Fokusmodus' },
  { tab: 'Zwischenablage & Sichtschutz', role: 'checkbox', name: 'Reduzierte Bewegung' },
  { tab: 'Backups', role: 'checkbox', name: 'Automatische Backups aktivieren' },
  { tab: 'Backups', role: 'button', name: 'Ordner wählen' },
  { tab: 'Backups', role: 'spinbutton', name: 'Tägliche Stände' },
  { tab: 'Backups', role: 'spinbutton', name: 'Wöchentliche Stände' },
  { tab: 'Backups', role: 'spinbutton', name: 'Monatliche Stände' },
  { tab: 'Backups', role: 'combobox', name: 'Papierkorb automatisch leeren' },
  { tab: 'Erweitert', role: 'checkbox', name: 'Beim Minimieren in den Infobereich ausblenden' },
  { tab: 'Erweitert', role: 'checkbox', name: 'Beim Schließen in den Infobereich ausblenden' },
  { tab: 'Erweitert', role: 'checkbox', name: 'Mit Windows starten' },
  { tab: 'Erweitert', role: 'checkbox', name: 'Beim Windows-Start minimiert öffnen' },
  { tab: 'Erweitert', role: 'checkbox', name: 'An Passwortrotation erinnern' },
  { tab: 'Erweitert', role: 'checkbox', name: 'An Ablaufdaten erinnern' },
  { tab: 'Erweitert', role: 'checkbox', name: 'An Backup-Prüfungen erinnern' },
  { tab: 'Erweitert', role: 'spinbutton', name: 'Anhangslimit (MB)' },
  { tab: 'Erweitert', role: 'spinbutton', name: 'Max. Ereignisse' },
  { tab: 'Erweitert', role: 'spinbutton', name: 'Aufbewahrung (Tage)' },
];

const WITH_FACTORS: AppState = {
  ...unlockedState,
  factorStatus: {
    totpEnabled: true,
    recoveryEnabled: true,
    securityKeys: [
      { id: 'key-1', name: 'YubiKey', mode: 'prf', createdAt: '2026-07-14T02:00:00.000Z' },
    ],
  },
};

/** The dialogs of Einstellungen, each opened from its tab. */
const SETTINGS_DIALOGS: readonly {
  dialog: string;
  tab: string;
  state?: AppState;
  open: () => Promise<void>;
}[] = [
  {
    dialog: 'Master-Passwort ändern',
    tab: 'Sicherheit',
    open: () => clickButton('Passwort ändern'),
  },
  {
    dialog: 'Sicherheitseinstellungen abschwächen?',
    tab: 'Sicherheit',
    open: async () => {
      fireEvent.click(
        await screen.findByRole('checkbox', { name: 'Bei Standby und Laptopdeckel sperren' }),
      );
    },
  },
  {
    dialog: 'TOTP-Zugangssperre einrichten',
    tab: 'Sicherheit',
    open: () => clickButton('Einrichten'),
  },
  {
    dialog: 'TOTP-App verbinden',
    tab: 'Sicherheit',
    open: async () => {
      await clickButton('Einrichten');
      await confirmPassword('TOTP-Zugangssperre einrichten', 'Bestätigen');
    },
  },
  {
    dialog: 'TOTP-Zugangssperre entfernen?',
    tab: 'Sicherheit',
    state: WITH_FACTORS,
    open: () => clickButton('Entfernen'),
  },
  {
    dialog: 'Sicherheitsschlüssel registrieren',
    tab: 'Sicherheit',
    open: () => clickButton('Schlüssel registrieren'),
  },
  {
    dialog: 'Sicherheitsschlüssel entfernen?',
    tab: 'Sicherheit',
    state: WITH_FACTORS,
    open: () => clickButton('YubiKey entfernen'),
  },
  {
    dialog: 'Wiederherstellungsschlüssel ersetzen',
    tab: 'Sicherheit',
    open: () => clickButton('Ersetzen'),
  },
  {
    dialog: 'Neuen Wiederherstellungsschlüssel sichern',
    tab: 'Sicherheit',
    open: async () => {
      await clickButton('Ersetzen');
      const dialog = screen.getByRole('dialog', { name: 'Wiederherstellungsschlüssel ersetzen' });
      fireEvent.change(within(dialog).getByLabelText('Zur Bestätigung ERSETZEN eingeben'), {
        target: { value: 'ERSETZEN' },
      });
      await confirmPassword('Wiederherstellungsschlüssel ersetzen', 'Neuen Schlüssel anzeigen');
    },
  },
  {
    dialog: 'Papierkorb automatisch leeren?',
    tab: 'Backups',
    open: async () => {
      fireEvent.change(await screen.findByLabelText('Papierkorb automatisch leeren'), {
        target: { value: '30' },
      });
    },
  },
];

async function clickButton(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

async function confirmPassword(dialogName: string, confirm: string) {
  const dialog = screen.getByRole('dialog', { name: dialogName });
  fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
    target: { value: 'Master-Passwort' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: confirm }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull());
}

async function openSettingsTab(tab: string) {
  await runCommand('Einstellungen');
  const tablist = await screen.findByRole('tablist', { name: 'Einstellungsbereiche' });
  fireEvent.click(within(tablist).getByRole('tab', { name: tab }));
}

describe('Einstellungen: jede Option und jeder Sicherheitsdialog in vier Tabs', () => {
  it('ordnet jede Option einem der vier Tabs zu', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    await screen.findByLabelText('Details für GitHub');
    await openSettingsTab('Sicherheit');
    const tablist = screen.getByRole('tablist', { name: 'Einstellungsbereiche' });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(4);

    for (const option of SETTINGS_OPTIONS) {
      fireEvent.click(within(tablist).getByRole('tab', { name: option.tab }));
      const panel = screen.getByRole('tabpanel');
      expect(
        within(panel).getByRole(option.role as 'checkbox', { name: option.name }),
      ).toBeEnabled();
    }
  });

  it.each(SETTINGS_DIALOGS)('öffnet „$dialog“ aus $tab', async (row) => {
    window.vaulta = createApi(row.state ?? unlockedState);
    render(<App />);
    await screen.findByLabelText('Details für GitHub');
    await openSettingsTab(row.tab);
    await row.open();
    expect(await screen.findByRole('dialog', { name: row.dialog })).toBeVisible();
  });
});
