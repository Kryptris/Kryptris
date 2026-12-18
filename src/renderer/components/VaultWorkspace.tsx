import {
  ArchiveRestore,
  Check,
  ChevronDown,
  Clock,
  EyeOff,
  Import,
  LayoutGrid,
  Lock,
  LockKeyhole,
  Menu,
  Plus,
  Search,
  Settings,
  Shapes,
  ShieldCheck,
  Star,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  AppState,
  BatchEntryAction,
  EntryDetail,
  EntryInput,
  EntryListQuery,
  EntrySummary,
  EntryType,
  EntryView,
  Folder,
  LocalJobProgressEvent,
  LocalReport,
  SavedView,
  SavedViewFilters,
  SmartViewKind,
  TagSummary,
  VaultaSettings,
} from '../../shared/models';
import { ENTRY_TYPES, SMART_VIEW_KINDS } from '../../shared/models';
import { UNAVAILABLE_VAULT_ACTION } from '../../shared/errors';
import { useVaultData } from '../hooks/useVaultData';
import { useMessages } from '../i18n';
import { OFF_CANVAS_QUERY } from '../layout';
import {
  SETTINGS_TAB_ORDER,
  resolveSettingsLink,
  type SettingsLink,
  type SettingsTab,
} from '../settings-tabs';
import type { EntryFilters, Notify, WorkspaceSection } from '../types';
import {
  createEntryFromTemplate,
  describeError,
  lockNow,
  refreshAfterWrite,
  toEntryInput,
} from '../utils';
import {
  activeConstraints,
  entryQueryKey,
  type FilterSubjectChange,
  followFilterSubject,
  hiddenSaveOutcome,
  isolateConstraint,
  type ListView,
  reconcileSelection,
  revealedChecks,
  sortEntries,
  type SortMode,
  toListQuery,
  type ViewConstraint,
  withoutConstraints,
} from '../view-policy';
import { AuditView, type BackupRequest, BackupView } from './BackupAuditViews';
import { DataQualityViews, type QualityCounts, type QualityTab } from './DataQualityViews';
import { EntryDetailPanel } from './EntryDetailPanel';
import { EntryEditor } from './EntryEditor';
import { EntryList } from './EntryList';
import { ListViewMenu } from './ListViewMenu';
import { ErrorBoundary } from './ErrorBoundary';
import { BatchToolbar, SavedViewManager, ShortcutHelp, TagManager } from './ProductivityViews';
import { QuickSwitcher, type SwitcherCommand } from './QuickSwitcher';
import { ReportsView, TemplatesView } from './ReportsTemplatesViews';
import { SecurityView } from './SecurityView';
import { type SettingsRequest, SettingsView } from './SettingsView';
import { Sidebar } from './Sidebar';
import { ToolsView, type ToolTarget } from './ToolsView';
import { ExportView, ImportView, VaultPackageExportPanel } from './TransferViews';
import {
  Brand,
  Button,
  EmptyState,
  Field,
  FramelessShell,
  IconButton,
  Modal,
  TabbedPage,
  WindowControls,
} from './ui';
import { VaultManager } from './VaultManager';
import { FolderManager } from './FolderManager';
import { HelpView } from './HelpView';
import { AboutView } from './AboutView';

interface VaultWorkspaceProps {
  state: AppState;
  onStateChange: (state: AppState) => void;
  onRefreshState: () => Promise<void>;
  onSettingsSaved: (settings: VaultaSettings) => void;
  notify: Notify;
}

interface EditorState {
  entryId?: string;
  input?: EntryInput;
  type: EntryType;
  /** Counts the openings; each one mounts a fresh editor (no state of an earlier entry survives). */
  session: number;
}

/**
 * Entries the workspace has to show (saved, opened, imported). The next accepted list answer of
 * their vault resolves it. `cleared`: what hid them has been cleared once. `probe`: the view whose
 * constraints main is being asked about one by one. `edit`: an existing entry was saved, and
 * `order` is the order displayed at that moment (an edit can leave a work-queue view).
 */
interface RevealIntent {
  vaultId: string;
  entryIds: string[];
  cleared: boolean;
  probe: ListView | null;
  edit: boolean;
  /** Move the keyboard focus to the shown row (the action that asked for it is gone). */
  focus: boolean;
  order: string[];
}

/** A favourite main confirmed, shown on top of the rows and the open entry it was confirmed against. */
interface ConfirmedStar {
  vaultId: string;
  entryId: string;
  favorite: boolean;
  /** The rows it was confirmed against; null once a list asked for after the change arrived. */
  entries: EntrySummary[] | null;
  /** Weak: a decrypted entry is not kept for a star once the workspace dropped it. */
  detail: WeakRef<EntryDetail> | null;
}

const EMPTY_FILTERS: EntryFilters = { types: [], tags: [], folderId: null, security: [] };
const ENTRY_SECTIONS: WorkspaceSection[] = ['all', 'favorites', 'recent', 'trash'];

/** The tabs of the Sicherheit page; Dubletten and Datenqualität are both section 'quality'. */
type SecurityTab = 'overview' | QualityTab | 'report';
const NO_QUALITY_COUNTS: QualityCounts = { duplicates: null, findings: null };

/** The page a section belongs to: the tabs of one page share it, so a tab switch keeps it. */
const pageOf = (section: WorkspaceSection): string =>
  section === 'security' || section === 'quality' || section === 'reports'
    ? 'security-page'
    : section === 'backup' || section === 'export' || section === 'package'
      ? 'transfer-page'
      : section;

const countBadge = (count: number | null, one: string, many: string) =>
  count === null
    ? null
    : { text: String(count), label: `${String(count)} ${count === 1 ? one : many}` };
const ENTRY_SEARCH_DEBOUNCE_MS = 200;

function sameEntryIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entryId, index) => entryId === right[index]);
}

export function VaultWorkspace({
  state,
  onStateChange,
  onRefreshState,
  onSettingsSaved,
  notify: notifyApp,
}: VaultWorkspaceProps) {
  const m = useMessages();
  const notify = useSessionNotify(notifyApp);
  const [section, setSection] = useState<WorkspaceSection>('all');
  // Every tool page shares one scroller; a page opens at its top, not at the offset of the
  // page before (Werkzeuge scrolled to a lower card, a long Sicherheit page).
  const toolHostRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (toolHostRef.current !== null) toolHostRef.current.scrollTop = 0;
  }, [section]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<EntryFilters>(EMPTY_FILTERS);
  const [listSort, setListSort] = useState<SortMode>('updated');
  // "Zuletzt verwendet" has a sort of its own: a choice there leaves every other list's sort.
  const [recentSort, setRecentSort] = useState<SortMode>('used');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  // The entry that was open when a search found nothing. Clearing or changing the search opens it
  // again if the new list shows it; any selection by the user forgets it.
  const [parkedEntryId, setParkedEntryId] = useState<string | null>(null);
  // What the selection was last reconciled with: the accepted list answer, its query and rows.
  const [reconciled, setReconciled] = useState<{
    version: object | null;
    queryKey: string | null;
    rows: EntrySummary[];
  }>({ version: null, queryKey: null, rows: [] });
  const [reveal, setReveal] = useState<RevealIntent | null>(null);
  // The row the list scrolls into view, once per token. It is dropped once shown, so that a list
  // mounted again (back from a tool view) does not scroll to it a second time.
  const [revealedRow, setRevealedRow] = useState<{
    entryId: string;
    token: number;
    focus: boolean;
  } | null>(null);
  const [shownRevealToken, setShownRevealToken] = useState<number | null>(null);
  // Stars main confirmed, one per entry, each shown until the rows (or the open entry) it was
  // confirmed against are replaced by a list asked for after the change: the answer the change
  // event asks for comes one round trip later and carries the same value. Rows that arrive
  // before it were read before the write. A failed refresh keeps the rows, and so the star.
  const [confirmedStars, setConfirmedStars] = useState<ConfirmedStar[]>([]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const editorSessions = useRef(0);
  const openEditor = useCallback((next: Omit<EditorState, 'session'>) => {
    editorSessions.current += 1;
    setEditor({ ...next, session: editorSessions.current });
  }, []);
  const [vaultManagerOpen, setVaultManagerOpen] = useState(false);
  const [folderManagerOpen, setFolderManagerOpen] = useState(false);
  // The folder manager opens with the form for a new folder ('+' in the navigation).
  const [folderManagerCreate, setFolderManagerCreate] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [localReport, setLocalReport] = useState<LocalReport | null>(null);
  const [localReportLoading, setLocalReportLoading] = useState(false);
  const [activeSavedViewId, setActiveSavedViewId] = useState<string | null>(null);
  const [smartView, setSmartView] = useState<SmartViewKind | null>(null);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState('');
  const [savedViewManagerOpen, setSavedViewManagerOpen] = useState(false);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  // Main answers a reorder with the views in their new order. They are shown until the views
  // they were reordered from are replaced, so that a second move starts from the first one.
  const [reorderedViews, setReorderedViews] = useState<{
    vaultId: string;
    base: SavedView[];
    views: SavedView[];
  } | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Places Strg+K asks a page to show (a settings tab, a backup dialog); cleared on navigation.
  const [settingsRequest, setSettingsRequest] = useState<SettingsRequest | null>(null);
  const [backupRequest, setBackupRequest] = useState<BackupRequest | null>(null);
  const closeSwitcher = useCallback(() => setSwitcherOpen(false), []);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('security');
  const [qualityTab, setQualityTab] = useState<QualityTab>('duplicates');
  const [qualityCounts, setQualityCounts] = useState<QualityCounts>(NO_QUALITY_COUNTS);
  const [qualityProgress, setQualityProgress] = useState<LocalJobProgressEvent | null>(null);
  const [securityProgressEvents, setSecurityProgressEvents] = useState<
    Record<string, LocalJobProgressEvent>
  >({});
  const searchRef = useRef<HTMLInputElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const vaultPickerRef = useRef<HTMLDivElement>(null);
  const vaultPickerTriggerRef = useRef<HTMLButtonElement>(null);
  const vaultOptionRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingVaultPickerFocusId = useRef<string | null>(null);
  const localReportRequest = useRef(false);
  const importedEntryIdsRef = useRef<string[]>([]);

  const activeVault =
    state.vaults.find((vault) => vault.id === state.activeVaultId) ?? state.vaults[0] ?? null;
  const activeVaultId = activeVault?.id ?? null;
  // Folders, tags and entries belong to one vault. They are reset where the active vault is seen
  // to change (picker, deleted vault, restored backup, imported package), during render, so that
  // no request ever combines one vault with the folder, tags or entry of another. Entries that
  // are being revealed in the new vault stay selected.
  const [viewVaultId, setViewVaultId] = useState(activeVaultId);
  if (viewVaultId !== activeVaultId) {
    setViewVaultId(activeVaultId);
    setFilters((current) => followFilterSubject(current, { kind: 'vault-changed' }));
    setSmartView(null);
    setActiveSavedViewId(null);
    const revealed = reveal !== null && reveal.vaultId === activeVaultId ? reveal.entryIds : [];
    if (revealed.length === 0) setReveal(null);
    setSelectedEntryIds(revealedChecks(revealed));
    setSelectedEntryId(revealed[0] ?? null);
    setParkedEntryId(null);
    // The next list answer of this vault is another list, even when it is one that was kept from
    // before (switched away and back before the other vault answered, or from a tool view).
    setReconciled({ version: null, queryKey: null, rows: [] });
  }
  const isEntrySection = ENTRY_SECTIONS.includes(section);
  const transferTab =
    section === 'backup' || section === 'export' || section === 'package' ? section : null;
  const securityTab: SecurityTab | null =
    section === 'security'
      ? 'overview'
      : section === 'quality'
        ? qualityTab
        : section === 'reports'
          ? 'report'
          : null;
  const sort = section === 'recent' ? recentSort : listSort;
  // A reveal shows the entry list once its vault is the active one. Leaving for another section
  // cancels the reveal, so this never overrides what the user chose meanwhile.
  if (reveal !== null && reveal.vaultId === activeVaultId && !isEntrySection) setSection('all');
  const listView: EntryView = isEntrySection ? (section as EntryView) : 'all';
  const isOffCanvasSidebar = useOffCanvasSidebar();
  const focusMode = state.settings?.focusMode === true;

  const updateSearch = useCallback((value: string, immediate = false) => {
    setSearch(value);
    if (immediate) setDebouncedSearch(value);
  }, []);

  const setEntrySelection = useCallback((entryIds: string[], primaryEntryId: string | null) => {
    setSelectedEntryIds([...entryIds]);
    setSelectedEntryId(primaryEntryId);
    setParkedEntryId(null);
  }, []);

  useEffect(() => {
    if (search === debouncedSearch) return;
    const timer = window.setTimeout(() => setDebouncedSearch(search), ENTRY_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, search]);

  useEffect(() => {
    if (section !== 'import') importedEntryIdsRef.current = [];
  }, [section]);

  const closeSidebar = useCallback((returnFocus = false) => {
    setSidebarOpen(false);
    if (returnFocus) window.setTimeout(() => menuButtonRef.current?.focus(), 0);
  }, []);

  const closeVaultPicker = useCallback((returnFocus = false) => {
    setVaultPickerOpen(false);
    if (returnFocus) window.setTimeout(() => vaultPickerTriggerRef.current?.focus(), 0);
  }, []);

  const focusVaultPickerOption = useCallback(
    (index: number) => {
      const vault = state.vaults[index];
      if (vault) vaultOptionRefs.current.get(vault.id)?.focus();
    },
    [state.vaults],
  );

  const openVaultPicker = useCallback(
    (focusVaultId?: string) => {
      pendingVaultPickerFocusId.current = focusVaultId ?? activeVaultId;
      setVaultPickerOpen(true);
    },
    [activeVaultId],
  );

  // Without the off-canvas layout the sidebar is never "open"; closed while rendering.
  if (!isOffCanvasSidebar && sidebarOpen) setSidebarOpen(false);

  useEffect(() => {
    if (!isOffCanvasSidebar || !sidebarOpen) return;
    const timer = window.setTimeout(() => {
      sidebarRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOffCanvasSidebar, sidebarOpen]);

  useEffect(() => {
    if (!vaultPickerOpen) return;
    const focusId = pendingVaultPickerFocusId.current ?? activeVaultId;
    pendingVaultPickerFocusId.current = null;
    const timer = window.setTimeout(() => {
      if (focusId) vaultOptionRefs.current.get(focusId)?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeVaultId, vaultPickerOpen]);

  const loadLocalReport = useCallback(
    async (refresh = false) => {
      if (!refresh && localReport !== null) return;
      if (localReportRequest.current) return;
      localReportRequest.current = true;
      setLocalReportLoading(true);
      try {
        setLocalReport(await window.vaulta.reports.generate());
      } catch (error: unknown) {
        notify('error', 'Bericht konnte nicht erzeugt werden', describeError(error));
      } finally {
        localReportRequest.current = false;
        setLocalReportLoading(false);
      }
    },
    [localReport, notify],
  );

  const query = useMemo<EntryListQuery | null>(
    () =>
      // Outside the entry sections no list is on screen and none is asked for.
      activeVaultId && isEntrySection
        ? {
            vaultId: activeVaultId,
            search: debouncedSearch,
            view: listView,
            types: filters.types,
            tags: filters.tags,
            folderId: filters.folderId,
            security: filters.security,
            smartView,
          }
        : null,
    [activeVaultId, debouncedSearch, filters, isEntrySection, listView, smartView],
  );

  const data = useVaultData({
    vaultId: activeVaultId,
    query,
    searchPending: search !== debouncedSearch,
    detailEntryId: isEntrySection ? selectedEntryId : null,
    // The overview feeds the Sicherheit badge and the counts of the Ansicht menu.
    overviewVisible: activeVaultId !== null && !state.locked,
    notify,
  });
  const { entries, folders, tags, overview } = data;
  const savedViews =
    reorderedViews !== null &&
    reorderedViews.vaultId === activeVaultId &&
    reorderedViews.base === data.savedViews
      ? reorderedViews.views
      : data.savedViews;
  // What the list on screen answers, as the reveal rules see it.
  const shownView: ListView = { section: listView, search: debouncedSearch, filters, smartView };
  // What a star confirmed now is shown on top of; read after the await in toggleFavorite.
  const shownForStars = useRef<{ entries: EntrySummary[]; detail: EntryDetail | null }>({
    entries,
    detail: data.detail,
  });
  useLayoutEffect(() => {
    shownForStars.current = { entries, detail: data.detail };
  });
  const entriesFresh = data.entriesFresh;
  const displayedEntries = useMemo(() => {
    const stars = new Map(
      confirmedStars
        .filter(
          (star) =>
            star.vaultId === activeVaultId &&
            star.entries !== null &&
            (star.entries === entries || !entriesFresh),
        )
        .map((star) => [star.entryId, star.favorite]),
    );
    return sortEntries(
      stars.size === 0
        ? entries
        : entries.map((entry) => {
            const favorite = stars.get(entry.id);
            return favorite === undefined || favorite === entry.favorite
              ? entry
              : { ...entry, favorite };
          }),
      sort,
    );
  }, [activeVaultId, confirmedStars, entries, entriesFresh, sort]);
  // Main announces a change before it answers, so once the list is current again it was asked
  // for after every star confirmed so far: it carries them, and they are done.
  const supersededStar = (star: ConfirmedStar) =>
    star.vaultId === activeVaultId && star.entries !== null && star.entries !== entries;
  if (entriesFresh && confirmedStars.some(supersededStar)) {
    setConfirmedStars((current) =>
      current.map((star) => (supersededStar(star) ? { ...star, entries: null } : star)),
    );
  }
  // The rows on screen are being asked for again.
  const listRefreshing =
    query !== null && !data.entriesLoading && !data.entriesFresh && search === debouncedSearch;

  /** Clears what `withoutConstraints` removed from the view, and nothing else. */
  const showView = (from: ListView, to: ListView) => {
    if (to.section !== from.section) setSection(to.section);
    if (to.search !== from.search) updateSearch(to.search, true);
    if (to.filters !== from.filters) setFilters(to.filters);
    if (to.smartView !== from.smartView) setSmartView(to.smartView);
    setActiveSavedViewId(null);
  };

  // The selection follows the list here and nowhere else: once per accepted answer that is
  // current and not a failure, in the render that first sees it, so that no commit shows the new
  // rows with the old selection.
  if (
    query !== null &&
    data.entriesFresh &&
    data.entriesError === null &&
    reconciled.version !== data.entriesVersion
  ) {
    const queryKey = entryQueryKey(query);
    const pending = reveal !== null && reveal.vaultId === query.vaultId ? reveal : null;
    const current = {
      entryIds: selectedEntryIds,
      primaryEntryId: selectedEntryId ?? parkedEntryId,
    };
    const orders = {
      previousOrder: sortEntries(reconciled.rows, sort).map((entry) => entry.id),
      nextOrder: displayedEntries.map((entry) => entry.id),
    };
    let outcome = reconcileSelection({
      ...orders,
      selection: current,
      reveal: pending?.entryIds ?? null,
      sameList: reconciled.queryKey === queryKey,
    });
    setReconciled({ version: data.entriesVersion, queryKey, rows: entries });
    if (outcome.missing && pending !== null) {
      // Clear exactly what hides them. One constraint is the hider; with several, main is asked
      // about each alone (its filter is a conjunction). Once cleared, or with nothing to clear,
      // they are not active entries of this vault (any more) and the reveal ends.
      const constraints = pending.cleared ? [] : activeConstraints(shownView);
      const decided =
        constraints.length === 1
          ? hiddenSaveOutcome({
              view: shownView,
              hiders: constraints,
              edit: pending.edit,
              entryId: pending.entryIds[0] ?? '',
              orderAtSave: pending.order,
              listed: new Set(orders.nextOrder),
            })
          : null;
      if (decided !== null && 'leftQueue' in decided) {
        setReveal(null);
        outcome = {
          selection: { entryIds: [], primaryEntryId: decided.leftQueue },
          reveal: false,
          missing: false,
        };
      } else if (decided !== null) {
        showView(shownView, withoutConstraints(shownView, decided.clear));
        setReveal({ ...pending, cleared: true });
      } else if (constraints.length > 1) {
        if (pending.probe === null) setReveal({ ...pending, probe: shownView });
      } else {
        setReveal(null);
        outcome = reconcileSelection({
          ...orders,
          selection: current,
          reveal: null,
          sameList: false,
        });
      }
    } else if (outcome.reveal && outcome.selection.primaryEntryId !== null) {
      const entryId = outcome.selection.primaryEntryId;
      const focus = pending?.focus ?? false;
      setReveal(null);
      setRevealedRow((previous) => ({ entryId, token: (previous?.token ?? 0) + 1, focus }));
    }
    const { selection } = outcome;
    // A search that finds nothing parks the open entry instead of forgetting it.
    const parked =
      selection.primaryEntryId === null &&
      orders.nextOrder.length === 0 &&
      query.search.trim() !== ''
        ? current.primaryEntryId
        : null;
    if (parked !== parkedEntryId) setParkedEntryId(parked);
    if (
      selection.primaryEntryId !== selectedEntryId ||
      !sameEntryIds(selection.entryIds, selectedEntryIds)
    ) {
      setSelectedEntryIds(selection.entryIds);
      setSelectedEntryId(selection.primaryEntryId);
    }
  }

  // The answers of the probes clear what hides the entry, unless the user changed the view
  // meanwhile: that ends the reveal (and this effect) or shows another list.
  const clearHiders = useEffectEvent(
    (intent: RevealIntent, view: ListView, hiders: readonly ViewConstraint[]) => {
      if (data.current().queryKey !== entryQueryKey(toListQuery(intent.vaultId, view))) return;
      if (hiders.length === 0) {
        setReveal(null);
        // Nothing hides it: the list on screen is reconciled again as another list (rule 3).
        setReconciled((current) => ({ ...current, version: null, queryKey: null }));
        return;
      }
      const decided = hiddenSaveOutcome({
        view,
        hiders,
        edit: intent.edit,
        entryId: intent.entryIds[0] ?? '',
        orderAtSave: intent.order,
        listed: new Set(displayedEntries.map((entry) => entry.id)),
      });
      if ('leftQueue' in decided) {
        setReveal(null);
        setEntrySelection([], decided.leftQueue);
        return;
      }
      showView(view, withoutConstraints(view, decided.clear));
      setReveal({ ...intent, cleared: true, probe: null });
    },
  );
  // A probe failed: it is unknown what hides the entry. The view and the selection stay.
  const endUncheckedReveal = useEffectEvent((intent: RevealIntent, view: ListView) => {
    if (data.current().queryKey !== entryQueryKey(toListQuery(intent.vaultId, view))) return;
    setReveal(null);
    notify(
      'info',
      'Eintrag ist in dieser Ansicht ausgeblendet',
      'Kryptris konnte nicht prüfen, welcher Filter ihn ausblendet. Setze Suche und Filter zurück, um ihn in der Liste zu sehen.',
    );
  });
  useEffect(() => {
    if (reveal === null || reveal.probe === null) return;
    const intent = reveal;
    const view = reveal.probe;
    const constraints = activeConstraints(view);
    let cancelled = false;
    void Promise.all(
      constraints.map((constraint) =>
        window.vaulta.entries.list(isolateConstraint(intent.vaultId, view, constraint)),
      ),
    ).then(
      (lists) => {
        if (cancelled) return;
        clearHiders(
          intent,
          view,
          constraints.filter(
            (_constraint, index) => !lists[index]?.some((entry) => entry.id === intent.entryIds[0]),
          ),
        );
      },
      () => {
        if (!cancelled) endUncheckedReveal(intent, view);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reveal]);

  useEffect(
    () =>
      window.vaulta.events.onLocalJobProgress((event) => {
        if (event.job === 'duplicates' || event.job === 'data-quality') {
          setQualityProgress(event);
          return;
        }
        if (
          event.job === 'security-center' ||
          event.job === 'integrity' ||
          event.job === 'breach-import' ||
          event.job === 'breach-scan'
        ) {
          setSecurityProgressEvents((current) => {
            const next = {
              ...current,
              [`${event.job}:${event.requestId}`]: event,
            };
            const keys = Object.keys(next);
            for (const key of keys.slice(0, Math.max(0, keys.length - 24))) delete next[key];
            return next;
          });
        }
      }),
    [],
  );

  // Global shortcuts must be active with the visible workspace.
  // useEffect leaves a short post-render interval without a listener.
  useLayoutEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const dialogOpen =
        editor !== null ||
        vaultManagerOpen ||
        folderManagerOpen ||
        savedViewManagerOpen ||
        tagManagerOpen ||
        saveViewOpen ||
        shortcutHelpOpen;
      const renderedDialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
      );
      const editorForm = document.querySelector<HTMLFormElement>('form.entry-editor');
      const editorIsOnlyDialog =
        editorForm !== null &&
        renderedDialogs.length === 1 &&
        renderedDialogs[0]?.contains(editorForm) === true;
      const blockingDialogOpen = dialogOpen || renderedDialogs.length > 0;

      if (modifier && key === 'l') {
        event.preventDefault();
        lockNow(notify);
        return;
      }
      if (modifier && key === 'k') {
        event.preventDefault();
        // Strg+K toggles the switcher; over any other dialog it does nothing.
        if (switcherOpen) setSwitcherOpen(false);
        else if (!blockingDialogOpen) setSwitcherOpen(true);
        return;
      }
      if (modifier && key === 's' && editor !== null) {
        event.preventDefault();
        if (editorIsOnlyDialog) editorForm.requestSubmit();
        return;
      }
      if (modifier && key === 'f' && !blockingDialogOpen && !switcherOpen) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (modifier && key === 'n' && !blockingDialogOpen && !switcherOpen) {
        event.preventDefault();
        if (activeVaultId) openEditor({ type: filters.types[0] ?? 'credential' });
        return;
      }
      if (
        event.key === '/' &&
        !blockingDialogOpen &&
        !switcherOpen &&
        !isFormControl(event.target)
      ) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === 'Escape' && !blockingDialogOpen && !switcherOpen) {
        if (vaultPickerOpen) {
          closeVaultPicker(true);
        } else if (isOffCanvasSidebar && sidebarOpen) {
          closeSidebar(true);
        } else if (isEntrySection && selectedEntryIds.length > 0) {
          // Escape unchecks first; the open entry stays open.
          setEntrySelection([], selectedEntryId);
        } else if (isEntrySection && selectedEntryId !== null) {
          setReveal(null);
          setEntrySelection([], null);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    activeVaultId,
    closeSidebar,
    closeVaultPicker,
    switcherOpen,
    editor,
    filters.types,
    openEditor,
    folderManagerOpen,
    isEntrySection,
    isOffCanvasSidebar,
    notify,
    saveViewOpen,
    savedViewManagerOpen,
    selectedEntryId,
    selectedEntryIds,
    sidebarOpen,
    shortcutHelpOpen,
    setEntrySelection,
    tagManagerOpen,
    vaultManagerOpen,
    vaultPickerOpen,
  ]);

  useEffect(() => {
    if (!vaultPickerOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !vaultPickerRef.current?.contains(event.target)) {
        closeVaultPicker(true);
      }
    };
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
    };
  }, [closeVaultPicker, vaultPickerOpen]);

  const chooseVault = async (vaultId: string) => {
    try {
      await window.vaulta.vaults.select(vaultId);
    } catch (error: unknown) {
      notify('error', 'Tresor konnte nicht gewechselt werden', describeError(error));
      return;
    }
    await refreshAfterWrite(onRefreshState, notify);
    closeVaultPicker(true);
  };

  const handleVaultPickerOptionKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const targetIndex =
      event.key === 'ArrowDown'
        ? Math.min(state.vaults.length - 1, index + 1)
        : event.key === 'ArrowUp'
          ? Math.max(0, index - 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? state.vaults.length - 1
              : null;
    if (targetIndex !== null) {
      event.preventDefault();
      focusVaultPickerOption(targetIndex);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeVaultPicker(true);
    }
  };

  /**
   * Shows entries that were saved, opened or imported: selects them and makes sure the list shows
   * them, switching the vault first if they belong to another one.
   */
  const revealEntries = async (
    vaultId: string,
    entryIds: string[],
    edit = false,
    focus = false,
  ): Promise<void> => {
    const primaryEntryId = entryIds[0];
    if (primaryEntryId === undefined) return;
    const intent: RevealIntent = {
      vaultId,
      entryIds: [...entryIds],
      cleared: false,
      probe: null,
      edit,
      focus,
      order: displayedEntries.map((entry) => entry.id),
    };
    setReveal(intent);
    if (vaultId === activeVaultId) {
      setEntrySelection(revealedChecks(entryIds), primaryEntryId);
      // The list answer that resolves the reveal is asked for after the write.
      data.refresh();
      return;
    }
    // The vault change selects the entries and asks for the list of the new vault, unless the
    // user cancelled the reveal meanwhile. Nothing here continues after the switch.
    try {
      await window.vaulta.vaults.select(vaultId);
      await onRefreshState();
    } catch (error: unknown) {
      setReveal((current) => (current === intent ? null : current));
      throw error;
    }
  };

  // An undo can run seconds after its toast appeared; it reveals with the list on screen then.
  const revealEntriesRef = useRef(revealEntries);
  useLayoutEffect(() => {
    revealEntriesRef.current = revealEntries;
  });

  /**
   * Takes entries that were just moved to the trash back out (`restore` asks main for exactly
   * those) and shows them again. A failure is reported and rethrown, so the toast stays.
   */
  const undoTrash = async (
    vaultId: string,
    entryIds: string[],
    restore: () => Promise<unknown>,
  ): Promise<void> => {
    try {
      await restore();
    } catch (error: unknown) {
      notify('error', 'Wiederherstellung fehlgeschlagen', describeError(error));
      throw error;
    }
    try {
      // The toast and its button are gone: the keyboard focus goes to the restored row.
      await revealEntriesRef.current(vaultId, entryIds, false, true);
    } catch (error: unknown) {
      notify('error', 'Eintrag konnte nicht geöffnet werden', describeError(error));
    }
  };

  const changeSection = (next: WorkspaceSection) => {
    const importedEntryIds =
      next === 'all' && section === 'import' && importedEntryIdsRef.current.length > 0
        ? [...importedEntryIdsRef.current]
        : null;
    setReveal(null);
    setSection(next);
    setSettingsRequest(null);
    setBackupRequest(null);
    if (next === 'settings') setSettingsInitialTab('security');
    setActiveSavedViewId(null);
    setSmartView(null);
    setSidebarOpen(false);
    if (next === 'all') {
      setFilters(EMPTY_FILTERS);
    } else {
      setFilters((current) => ({ ...current, types: [] }));
    }
    if (importedEntryIds !== null && activeVaultId !== null) {
      void revealEntries(activeVaultId, importedEntryIds);
    }
  };

  /** A card or sub-link of the Werkzeuge page: a section, or a dialog over the page. */
  const openToolTarget = (target: ToolTarget) => {
    switch (target) {
      case 'vaults':
        setVaultManagerOpen(true);
        break;
      case 'folders':
        openFolderManager(false);
        break;
      case 'tags':
        setTagManagerOpen(true);
        break;
      case 'saved-views':
        setSavedViewManagerOpen(true);
        break;
      case 'shortcuts':
        setShortcutHelpOpen(true);
        break;
      default:
        changeSection(target);
    }
  };

  /** A tab of the Sicherheit page. */
  const openSecurityTab = (tab: SecurityTab) => {
    if (tab === 'duplicates' || tab === 'data-quality') {
      setQualityTab(tab);
      changeSection('quality');
    } else {
      changeSection(tab === 'overview' ? 'security' : 'reports');
    }
  };

  /** Empties the search; the focus stays in the field. */
  const clearSearch = () => {
    setReveal(null);
    updateSearch('', true);
    setActiveSavedViewId(null);
    searchRef.current?.focus();
  };

  /** Leaves the search for the open entry's row, else the first row of the list. */
  const focusActiveRow = () => {
    const list = document.querySelector<HTMLElement>('.entry-list[role="listbox"]');
    const row =
      list?.querySelector<HTMLElement>('[role="option"][aria-current="true"]') ??
      list?.querySelector<HTMLElement>('[role="option"][tabindex="0"]') ??
      list?.querySelector<HTMLElement>('[role="option"]');
    row?.focus();
  };

  /** "Alle Einträge" of the Ansicht menu: leaves a view, keeps the search and the filters. */
  const showAllEntries = () => {
    setReveal(null);
    setSection('all');
    setActiveSavedViewId(null);
    setSmartView(null);
  };

  /** A folder of the navigation: all entries of that folder, no other filter. */
  const selectFolder = (folder: Folder) => {
    changeSection('all');
    setFilters({ ...EMPTY_FILTERS, folderId: folder.id });
  };

  const openFolderManager = (create: boolean) => {
    setFolderManagerCreate(create);
    setFolderManagerOpen(true);
  };

  // While another list is loading, the open entry keeps the summary of the list it was picked
  // from.
  const selectedSummary =
    (data.entriesLoading ? reconciled.rows : entries).find(
      (entry) => entry.id === selectedEntryId,
    ) ?? null;
  // Never render actions for anything but the currently selected entry of the active vault:
  // destructive operations must only be available for it.
  const currentDetail =
    data.detail !== null &&
    data.detail.id === selectedEntryId &&
    data.detail.vaultId === activeVaultId
      ? data.detail
      : null;
  const detailStar =
    currentDetail === null
      ? undefined
      : confirmedStars.find(
          (star) =>
            star.vaultId === currentDetail.vaultId &&
            star.entryId === currentDetail.id &&
            star.detail?.deref() === currentDetail,
        )?.favorite;

  const toggleFavorite = async (entry: Pick<EntrySummary, 'id'> | null = selectedSummary) => {
    if (!entry || !activeVaultId) return;
    const vaultId = activeVaultId;
    const entryId = entry.id;
    try {
      const favorite = await window.vaulta.entries.toggleFavorite({ vaultId, entryId });
      // Main announced the change before it answered, so what is on screen now is either from
      // before this write (and is asked for again) or already carries it.
      const shown = shownForStars.current;
      setConfirmedStars((current) => [
        ...current.filter(
          (star) =>
            (star.vaultId !== vaultId || star.entryId !== entryId) &&
            (star.entries === shown.entries ||
              (shown.detail !== null && star.detail?.deref() === shown.detail)),
        ),
        {
          vaultId,
          entryId,
          favorite,
          entries: shown.entries,
          detail: shown.detail === null ? null : new WeakRef(shown.detail),
        },
      ]);
      notify('success', favorite ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt');
    } catch (error: unknown) {
      notify('error', 'Favorit konnte nicht geändert werden', describeError(error));
    }
  };

  const editSelected = async (entryId: string) => {
    if (activeVaultId === null) return;
    const vaultId = activeVaultId;
    try {
      const model = await window.vaulta.entries.getEditModel({
        vaultId,
        entryId,
      });
      const now = data.current();
      if (now.vaultId !== vaultId || now.detailEntryId !== entryId) return;
      openEditor({ entryId, input: toEntryInput(model), type: model.data.type });
    } catch (error: unknown) {
      notify('error', 'Bearbeitungsansicht konnte nicht geöffnet werden', describeError(error));
    }
  };

  const moveToTrash = async (entryId: string, title: string) => {
    if (activeVaultId === null) return;
    const vaultId = activeVaultId;
    try {
      await window.vaulta.entries.moveToTrash({ vaultId, entryId });
      notify('success', `„${title}“ in den Papierkorb verschoben`, undefined, {
        action: {
          label: 'Rückgängig',
          run: () =>
            undoTrash(vaultId, [entryId], () =>
              window.vaulta.entries.restore({ vaultId, entryId }),
            ),
        },
      });
    } catch (error: unknown) {
      notify('error', 'Eintrag konnte nicht gelöscht werden', describeError(error));
    }
  };

  const restore = async (entryId: string) => {
    if (activeVaultId === null) return;
    try {
      await window.vaulta.entries.restore({ vaultId: activeVaultId, entryId });
      notify('success', 'Eintrag wiederhergestellt');
    } catch (error: unknown) {
      notify('error', 'Wiederherstellung fehlgeschlagen', describeError(error));
    }
  };

  const purge = async (entryId: string, password: string) => {
    if (activeVaultId === null) return;
    await window.vaulta.entries.purge({
      vaultId: activeVaultId,
      entryId,
      masterPassword: password,
    });
    notify('success', 'Eintrag endgültig gelöscht');
  };

  const openEntryInVault = async (vaultId: string, entryId: string) => {
    setSidebarOpen(false);
    try {
      // Opened from a switcher, finding or report that is gone now: the focus follows the entry.
      await revealEntries(vaultId, [entryId], false, true);
    } catch (error: unknown) {
      notify('error', 'Eintrag konnte nicht geöffnet werden', describeError(error));
    }
  };

  const changeSelection = (entryIds: string[], primaryEntryId: string | null) => {
    setReveal(null);
    setEntrySelection(entryIds, primaryEntryId);
  };

  /** Runs a batch action for exactly these entries of the open vault. */
  const runBatchFor = async (
    entryIds: readonly string[],
    action: BatchEntryAction,
  ): Promise<boolean> => {
    if (!activeVaultId || entryIds.length === 0 || batchBusy) return false;
    const vaultId = activeVaultId;
    setBatchBusy(true);
    try {
      const result = await window.vaulta.productivity.batch({
        vaultId,
        entryIds: [...entryIds],
        action,
      });
      const count = `${String(result.affected)} ${result.affected === 1 ? 'Eintrag' : 'Einträge'}`;
      if (action.type === 'trash') {
        // The undo restores exactly the entries main moved, nothing checked since.
        const trashedIds = [...result.entryIds];
        notify('success', `${count} in den Papierkorb verschoben`, undefined, {
          action: {
            label: 'Rückgängig',
            run: () =>
              undoTrash(vaultId, trashedIds, () =>
                window.vaulta.productivity.batch({
                  vaultId,
                  entryIds: trashedIds,
                  action: { type: 'restore' },
                }),
              ),
          },
        });
      } else {
        notify('success', `${count} aktualisiert`);
      }
      return true;
    } catch (error: unknown) {
      notify('error', 'Batch-Aktion fehlgeschlagen', describeError(error));
      return false;
    } finally {
      setBatchBusy(false);
    }
  };

  const runBatch = (action: BatchEntryAction) => runBatchFor(selectedEntryIds, action);

  const currentViewFilters = useMemo<SavedViewFilters>(
    () => ({
      search,
      view: listView,
      types: [...filters.types],
      tags: [...filters.tags],
      folderId: filters.folderId,
      security: [...filters.security],
      smartView,
    }),
    [filters, listView, search, smartView],
  );

  const closeSaveView = () => {
    setSaveViewOpen(false);
    setSaveViewName('');
  };

  const saveCurrentView = async () => {
    if (!activeVaultId || saveViewName.trim().length === 0) return;
    try {
      const saved = await window.vaulta.productivity.saveSavedView({
        vaultId: activeVaultId,
        name: saveViewName,
        filters: currentViewFilters,
      });
      setActiveSavedViewId(saved.id);
      closeSaveView();
      notify('success', 'Ansicht gespeichert');
    } catch (error: unknown) {
      notify('error', 'Ansicht konnte nicht gespeichert werden', describeError(error));
    }
  };

  const applySavedView = (view: SavedView) => {
    const invalidTags = new Set(view.invalidReferences.tags);
    setReveal(null);
    setSection(view.filters.view);
    updateSearch(view.filters.search, true);
    setFilters({
      types: [...view.filters.types],
      tags: view.filters.tags.filter((tag) => !invalidTags.has(tag)),
      folderId: view.invalidReferences.folder ? null : view.filters.folderId,
      security: [...view.filters.security],
    });
    setSmartView(view.filters.smartView);
    setActiveSavedViewId(view.id);
    setSidebarOpen(false);
    if (view.invalidReferences.folder || view.invalidReferences.tags.length > 0) {
      notify(
        'warning',
        'Ansicht enthält nicht mehr verfügbare Filter',
        'Fehlende Ordner und Tags wurden für diese Anwendung übersprungen.',
      );
    }
  };

  const applySmartView = (view: SmartViewKind) => {
    setReveal(null);
    setSection('all');
    updateSearch('', true);
    setFilters(EMPTY_FILTERS);
    setSmartView(view);
    setActiveSavedViewId(null);
    setSidebarOpen(false);
  };

  // The list title: a saved view, an intelligent view, a folder, else the section.
  const listTitle =
    savedViews.find((view) => view.id === activeSavedViewId)?.name ??
    (smartView === null ? undefined : m.smartViews[smartView]) ??
    folders.find((folder) => folder.id === filters.folderId)?.name ??
    LIST_TITLES[section] ??
    'Einträge';

  // Entries with something to do (critical or warning findings). Without a current, successful
  // check there is no number: no badge rather than a stale or a zero one.
  const securityBadge = useMemo(() => {
    if (overview === null || data.overviewError !== null) return null;
    const urgent = overview.findings.filter(
      (finding) => finding.severity === 'critical' || finding.severity === 'warning',
    );
    const count = new Set(urgent.map((finding) => finding.entryId)).size;
    return count === 0
      ? null
      : { count, critical: urgent.some((finding) => finding.severity === 'critical') };
  }, [data.overviewError, overview]);

  const renameSavedView = async (view: SavedView, name: string) => {
    try {
      await window.vaulta.productivity.saveSavedView({
        id: view.id,
        vaultId: view.vaultId,
        name,
        filters: view.filters,
      });
      notify('success', 'Ansicht umbenannt');
    } catch (error: unknown) {
      notify('error', 'Ansicht konnte nicht umbenannt werden', describeError(error));
    }
  };

  const reorderSavedViews = async (orderedIds: string[]) => {
    if (!activeVaultId) return;
    const vaultId = activeVaultId;
    const base = data.savedViews;
    try {
      const views = await window.vaulta.productivity.reorderSavedViews({ vaultId, orderedIds });
      setReorderedViews({ vaultId, base, views });
    } catch (error: unknown) {
      notify('error', 'Ansichten konnten nicht sortiert werden', describeError(error));
    }
  };

  const deleteSavedView = async (view: SavedView) => {
    try {
      await window.vaulta.productivity.deleteSavedView({ vaultId: view.vaultId, id: view.id });
      if (activeSavedViewId === view.id) setActiveSavedViewId(null);
      notify('success', 'Ansicht gelöscht');
    } catch (error: unknown) {
      notify('error', 'Ansicht konnte nicht gelöscht werden', describeError(error));
    }
  };

  /** The active filter follows what it filters on: a renamed or merged tag, a deleted one. */
  const followFilter = (change: FilterSubjectChange) =>
    setFilters((current) => followFilterSubject(current, change));

  const renameTag = async (tag: TagSummary, name: string) => {
    if (!activeVaultId) return;
    const release = data.holdRefresh();
    try {
      const affected = await window.vaulta.productivity.renameTag({
        vaultId: activeVaultId,
        tag: tag.name,
        name,
      });
      followFilter({ kind: 'tag-renamed', from: tag.name, to: name });
      notify('success', `${String(affected)} Einträge aktualisiert`);
    } catch (error: unknown) {
      notify('error', 'Tag konnte nicht umbenannt werden', describeError(error));
    } finally {
      release();
    }
  };

  const mergeTags = async (source: TagSummary, target: TagSummary) => {
    if (!activeVaultId) return;
    const release = data.holdRefresh();
    try {
      const affected = await window.vaulta.productivity.mergeTags({
        vaultId: activeVaultId,
        sourceTags: [source.name],
        targetName: target.name,
      });
      followFilter({ kind: 'tags-merged', from: [source.name], to: target.name });
      notify('success', `${String(affected)} Einträge aktualisiert`);
    } catch (error: unknown) {
      notify('error', 'Tags konnten nicht zusammengeführt werden', describeError(error));
    } finally {
      release();
    }
  };

  const deleteTag = async (tag: TagSummary) => {
    if (!activeVaultId) return;
    const release = data.holdRefresh();
    try {
      const affected = await window.vaulta.productivity.deleteTag({
        vaultId: activeVaultId,
        tag: tag.name,
      });
      followFilter({ kind: 'tag-deleted', tag: tag.name });
      notify('success', `Tag aus ${String(affected)} Einträgen entfernt`);
    } catch (error: unknown) {
      notify('error', 'Tag konnte nicht gelöscht werden', describeError(error));
    } finally {
      release();
    }
  };

  /** Einstellungen at a tab or section, optionally with the master password change open. */
  const openSettingsAt = (link: SettingsLink, changePassword = false) => {
    const place = resolveSettingsLink(link);
    changeSection('settings');
    setSettingsInitialTab(place.tab);
    setSettingsRequest(changePassword ? { ...place, changePassword } : place);
  };

  /** Sichern & Exportieren › Backup with one of its actions started. */
  const openBackupAction = (action: BackupRequest['action']) => {
    changeSection('backup');
    setBackupRequest({ action });
  };

  const clearClipboardNow = async () => {
    try {
      await window.vaulta.system.clearClipboard();
      notify('success', 'Zwischenablage geleert');
    } catch (error: unknown) {
      notify('error', 'Zwischenablage konnte nicht geleert werden', describeError(error));
    }
  };

  const openErrorLog = async () => {
    try {
      const { empty } = await window.vaulta.system.openErrorLog();
      if (empty) notify('info', 'Das Protokoll ist leer.');
      else notify('success', 'Ordner geöffnet');
    } catch (error: unknown) {
      notify('error', 'Protokoll konnte nicht geöffnet werden', describeError(error));
    }
  };

  const newEntry = () => openEditor({ type: filters.types[0] ?? 'credential' });

  // Every place of the workspace, for Strg+K. Keywords also hold the old names of a place.
  const commands: SwitcherCommand[] = [
    {
      id: 'new-entry',
      label: 'Neuer Eintrag',
      keywords: 'neu anlegen erstellen hinzufügen',
      group: 'command',
      shortcut: 'Strg+N',
      icon: <Plus />,
      frequent: true,
      run: newEntry,
    },
    {
      id: 'search',
      label: 'Tresor durchsuchen',
      keywords: 'suche suchen finden',
      group: 'command',
      shortcut: 'Strg+F',
      icon: <Search />,
      frequent: true,
      run: () => searchRef.current?.focus(),
    },
    {
      id: 'all',
      label: 'Alle Einträge',
      keywords: 'liste navigation',
      group: 'command',
      icon: <LayoutGrid />,
      run: () => changeSection('all'),
    },
    {
      id: 'favorites',
      label: 'Favoriten',
      keywords: 'stern favorisiert navigation',
      group: 'command',
      icon: <Star />,
      run: () => changeSection('favorites'),
    },
    {
      id: 'recent',
      label: 'Zuletzt verwendet',
      keywords: 'kürzlich benutzt verlauf ansicht',
      group: 'command',
      icon: <Clock />,
      run: () => changeSection('recent'),
    },
    {
      id: 'trash',
      label: 'Papierkorb',
      keywords: 'gelöscht wiederherstellen navigation',
      group: 'command',
      icon: <Trash2 />,
      run: () => changeSection('trash'),
    },
    ...SMART_VIEW_KINDS.map((view): SwitcherCommand => ({
      id: `smart-${view}`,
      label: m.smartViews[view],
      keywords: 'ansicht intelligente ansichten',
      group: 'command',
      run: () => applySmartView(view),
    })),
    ...ENTRY_TYPES.map((type): SwitcherCommand => ({
      id: `type-${type}`,
      label: `Typ: ${m.entryTypes[type]}`,
      keywords: 'typen filter kategorie',
      group: 'command',
      icon: <Shapes />,
      run: () => {
        changeSection('all');
        setFilters({ ...EMPTY_FILTERS, types: [type] });
      },
    })),
    {
      id: 'security',
      label: 'Sicherheit',
      keywords: 'übersicht risiken handlungsbedarf sicherheitszentrale',
      group: 'command',
      icon: <ShieldCheck />,
      frequent: true,
      run: () => openSecurityTab('overview'),
    },
    {
      id: 'duplicates',
      label: 'Dubletten prüfen',
      keywords: 'doppelt duplikate sicherheit datenpflege',
      group: 'command',
      run: () => openSecurityTab('duplicates'),
    },
    {
      id: 'data-quality',
      label: 'Datenqualität prüfen',
      keywords: 'unvollständig sicherheit datenpflege',
      group: 'command',
      run: () => openSecurityTab('data-quality'),
    },
    {
      id: 'report',
      label: 'Bericht',
      keywords: 'kennzahlen statistik sicherheit',
      group: 'command',
      run: () => openSecurityTab('report'),
    },
    {
      id: 'integrity',
      label: 'Integrität prüfen',
      keywords: 'integritätsprüfung sicherheit beschädigt',
      group: 'command',
      run: () => openSecurityTab('overview'),
    },
    {
      id: 'tools',
      label: 'Werkzeuge',
      keywords: 'tools',
      group: 'command',
      icon: <Wrench />,
      frequent: true,
      run: () => changeSection('tools'),
    },
    {
      id: 'import',
      label: 'Importieren',
      keywords: 'import csv datei übernehmen werkzeuge',
      group: 'command',
      icon: <Import />,
      run: () => changeSection('import'),
    },
    {
      id: 'transfer',
      label: 'Sichern & Exportieren',
      keywords: 'backup export werkzeuge',
      group: 'command',
      icon: <ArchiveRestore />,
      run: () => changeSection('backup'),
    },
    {
      id: 'backup-create',
      label: 'Backup erstellen',
      keywords: 'jetzt sichern',
      group: 'command',
      run: () => openBackupAction('create'),
    },
    {
      id: 'backup-restore',
      label: 'Backup wiederherstellen',
      keywords: 'zurückspielen wiederherstellung',
      group: 'command',
      run: () => openBackupAction('restore'),
    },
    {
      id: 'backup-dry-run',
      label: 'Probelauf',
      keywords: 'backup probeweise prüfen testen',
      group: 'command',
      run: () => openBackupAction('dry-run'),
    },
    {
      id: 'export',
      label: 'Exportieren',
      keywords: 'export csv json klartext',
      group: 'command',
      run: () => changeSection('export'),
    },
    {
      id: 'package',
      label: 'Tresor-Paket exportieren',
      keywords: 'paket weitergeben export',
      group: 'command',
      run: () => changeSection('package'),
    },
    {
      id: 'audit',
      label: 'Aktivitätsprotokoll',
      keywords: 'ereignisse protokoll verlauf',
      group: 'command',
      run: () => changeSection('audit'),
    },
    {
      id: 'templates',
      label: 'Eigene Vorlagen',
      keywords: 'vorlage felder',
      group: 'command',
      run: () => changeSection('templates'),
    },
    {
      id: 'help',
      label: 'Hilfe & Datenschutz',
      keywords: 'hilfe datenschutz offline',
      group: 'command',
      run: () => changeSection('help'),
    },
    {
      id: 'about',
      label: 'Über Kryptris',
      keywords: 'über version lizenz gpl drittanbieter quellcode copyright',
      group: 'command',
      run: () => changeSection('about'),
    },
    {
      id: 'shortcuts',
      label: 'Tastenkürzel',
      keywords: 'tastatur kürzel',
      group: 'command',
      run: () => setShortcutHelpOpen(true),
    },
    {
      id: 'settings',
      label: 'Einstellungen',
      keywords: 'optionen',
      group: 'command',
      icon: <Settings />,
      frequent: true,
      run: () => changeSection('settings'),
    },
    ...SETTINGS_TAB_ORDER.map((tab): SwitcherCommand => ({
      id: `settings-${tab}`,
      label: `Einstellungen: ${m.settingsTabs[tab]}`,
      keywords: 'optionen',
      group: 'command',
      icon: <Settings />,
      run: () => openSettingsAt(tab),
    })),
    {
      id: 'change-master-password',
      label: 'Master-Passwort ändern',
      keywords: 'kennwort einstellungen sicherheit',
      group: 'command',
      run: () => openSettingsAt('security', true),
    },
    {
      id: 'error-log',
      label: 'Fehlerprotokoll öffnen',
      keywords: 'fehler log diagnose einstellungen',
      group: 'command',
      run: () => void openErrorLog(),
    },
    {
      id: 'clear-clipboard',
      label: 'Zwischenablage jetzt leeren',
      keywords: 'kopiert löschen',
      group: 'command',
      run: () => void clearClipboardNow(),
    },
    {
      id: 'lock',
      label: 'Kryptris sperren',
      keywords: 'sperren schützen',
      group: 'command',
      shortcut: 'Strg+L',
      icon: <Lock />,
      frequent: true,
      run: () => lockNow(notify),
    },
    ...state.vaults
      .filter((vault) => vault.id !== activeVaultId && vault.unavailable === undefined)
      .map((vault): SwitcherCommand => ({
        id: `vault-${vault.id}`,
        label: `Tresor wechseln: ${vault.name}`,
        keywords: 'tresor wechseln',
        group: 'command',
        icon: <LockKeyhole />,
        run: () => void chooseVault(vault.id),
      })),
    {
      id: 'vaults',
      label: 'Tresore verwalten',
      keywords: 'tresor anlegen umbenennen löschen',
      group: 'command',
      run: () => setVaultManagerOpen(true),
    },
    {
      id: 'folders',
      label: 'Ordner verwalten',
      keywords: 'ordner anlegen umbenennen',
      group: 'command',
      run: () => openFolderManager(false),
    },
    {
      id: 'new-folder',
      label: 'Ordner anlegen',
      keywords: 'neuer ordner erstellen',
      group: 'command',
      run: () => openFolderManager(true),
    },
    {
      id: 'tags',
      label: 'Tags verwalten',
      keywords: 'umbenennen zusammenführen löschen',
      group: 'command',
      run: () => setTagManagerOpen(true),
    },
    {
      id: 'save-view',
      label: 'Aktuelle Ansicht speichern',
      keywords: 'filter gespeicherte ansicht',
      group: 'command',
      run: () => setSaveViewOpen(true),
    },
    {
      id: 'manage-views',
      label: 'Gespeicherte Ansichten verwalten',
      keywords: 'umbenennen sortieren löschen',
      group: 'command',
      run: () => setSavedViewManagerOpen(true),
    },
    ...folders.map((folder): SwitcherCommand => ({
      id: `folder-${folder.id}`,
      label: `Ordner: ${folder.name}`,
      keywords: '',
      group: 'folder',
      run: () => selectFolder(folder),
    })),
    ...tags.map((tag): SwitcherCommand => ({
      id: `tag-${tag.normalizedName}`,
      label: `Tag: ${tag.name}`,
      keywords: '',
      group: 'tag',
      run: () => {
        changeSection('all');
        setFilters({ ...EMPTY_FILTERS, tags: [tag.name] });
      },
    })),
    ...savedViews.map((view): SwitcherCommand => ({
      id: `view-${view.id}`,
      label: `Ansicht: ${view.name}`,
      keywords: 'gespeicherte ansicht',
      group: 'saved-view',
      run: () => applySavedView(view),
    })),
  ];

  if (!activeVault) {
    return (
      <FramelessShell
        notify={notify}
        actions={
          <Button variant="ghost" icon={<LockKeyhole />} onClick={() => lockNow(notify)}>
            Sperren
          </Button>
        }
      >
        <main className="empty-workspace">
          <EmptyState
            title="Noch kein Tresor"
            description="Erstelle einen lokalen Tresor, um sichere Einträge anzulegen."
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setVaultManagerOpen(true)}>
                Tresor erstellen
              </Button>
            }
          />
          <VaultManager
            open={vaultManagerOpen}
            state={state}
            notify={notify}
            onClose={() => setVaultManagerOpen(false)}
            onRefreshState={onRefreshState}
          />
        </main>
      </FramelessShell>
    );
  }

  return (
    <main
      className={`workspace ${sidebarOpen ? 'sidebar-is-open' : ''} ${selectedEntryId ? 'has-detail' : ''} ${focusMode ? 'workspace--focus-mode' : ''}`}
    >
      <header className="topbar drag-region">
        <IconButton
          ref={menuButtonRef}
          label={sidebarOpen ? 'Navigation schließen' : 'Navigation öffnen'}
          className="topbar__menu no-drag"
          onClick={() => {
            closeVaultPicker(false);
            if (sidebarOpen) closeSidebar(false);
            else setSidebarOpen(true);
          }}
        >
          {sidebarOpen ? <X /> : <Menu />}
        </IconButton>
        <Brand />
        {state.vaults.length > 1 && (
          <div className="vault-picker no-drag" ref={vaultPickerRef}>
            <button
              ref={vaultPickerTriggerRef}
              type="button"
              className="vault-picker__trigger"
              aria-label="Aktiven Tresor wählen"
              aria-expanded={vaultPickerOpen}
              aria-haspopup="listbox"
              aria-controls="vault-picker-options"
              onClick={() => {
                if (vaultPickerOpen) closeVaultPicker(false);
                else openVaultPicker();
              }}
              onKeyDown={(event) => {
                const activeIndex = state.vaults.findIndex((vault) => vault.id === activeVault.id);
                const focusIndex =
                  event.key === 'ArrowDown'
                    ? Math.min(state.vaults.length - 1, activeIndex + 1)
                    : event.key === 'ArrowUp'
                      ? Math.max(0, activeIndex - 1)
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? state.vaults.length - 1
                          : null;
                if (focusIndex === null) return;
                event.preventDefault();
                openVaultPicker(state.vaults[focusIndex]?.id);
              }}
            >
              <span className="vault-picker__icon" style={{ background: activeVault.color }}>
                <LockKeyhole />
              </span>
              <span className="vault-picker__current">
                <strong>{activeVault.name}</strong>
              </span>
              <ChevronDown className={vaultPickerOpen ? 'is-open' : ''} />
            </button>
            {vaultPickerOpen && (
              <div className="vault-picker__menu" role="dialog" aria-label="Tresor wechseln">
                <header>
                  <span>Tresor wechseln</span>
                  <small>
                    {String(state.vaults.filter((vault) => vault.unavailable === undefined).length)}{' '}
                    verfügbar
                  </small>
                </header>
                <div
                  id="vault-picker-options"
                  className="vault-picker__options"
                  role="listbox"
                  aria-label="Verfügbare Tresore"
                >
                  {state.vaults.map((vault, index) => {
                    const selected = vault.id === activeVault.id;
                    return (
                      <button
                        ref={(element) => {
                          if (element) vaultOptionRefs.current.set(vault.id, element);
                          else vaultOptionRefs.current.delete(vault.id);
                        }}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        className={selected ? 'is-active' : ''}
                        key={vault.id}
                        disabled={vault.unavailable !== undefined}
                        onClick={() => void chooseVault(vault.id)}
                        onKeyDown={(event) => handleVaultPickerOptionKeyDown(event, index)}
                      >
                        <span
                          className="vault-picker__option-icon"
                          style={{ background: vault.color }}
                        >
                          <LockKeyhole />
                        </span>
                        <span>
                          <strong>{vault.name}</strong>
                          <small>
                            {vault.unavailable === undefined ? (
                              <>
                                {String(vault.entryCount)} Einträge · {String(vault.deletedCount)}{' '}
                                im Papierkorb
                              </>
                            ) : (
                              <>
                                {vault.unavailable === 'missing'
                                  ? 'Die Datei dieses Tresors fehlt.'
                                  : 'Dieser Tresor ist beschädigt.'}{' '}
                                {UNAVAILABLE_VAULT_ACTION}
                              </>
                            )}
                          </small>
                        </span>
                        {selected && <Check aria-label="Aktiver Tresor" />}
                      </button>
                    );
                  })}
                </div>
                <footer>
                  <button
                    type="button"
                    onClick={() => {
                      closeVaultPicker(false);
                      setVaultManagerOpen(true);
                    }}
                  >
                    Tresore verwalten
                  </button>
                </footer>
              </div>
            )}
          </div>
        )}
        <label className="global-search no-drag">
          <Search />
          <input
            ref={searchRef}
            value={search}
            placeholder="Suchen"
            aria-label="Tresor durchsuchen"
            onChange={(event) => {
              setReveal(null);
              updateSearch(event.currentTarget.value);
              setActiveSavedViewId(null);
              if (!isEntrySection) setSection('all');
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              // Escape here is about the search: it clears it, then leaves for the list. It never
              // closes the open entry.
              event.preventDefault();
              event.stopPropagation();
              if (search !== '') clearSearch();
              else focusActiveRow();
            }}
          />
          {search && (
            <IconButton label="Suche leeren" onClick={clearSearch}>
              <X />
            </IconButton>
          )}
          <kbd aria-hidden="true">Strg F</kbd>
        </label>
        <Button
          className="topbar__new no-drag"
          variant="primary"
          icon={<Plus />}
          onClick={() => openEditor({ type: filters.types[0] ?? 'credential' })}
        >
          Neuer Eintrag
        </Button>
        <IconButton label="Kryptris sperren" className="no-drag" onClick={() => lockNow(notify)}>
          <LockKeyhole />
        </IconButton>
        <WindowControls notify={notify} />
      </header>

      {focusMode && (
        <div className="focus-mode-boundary" role="status">
          <EyeOff aria-hidden="true" />
          <span>
            <strong>Fokusmodus aktiv</strong>
            <small>
              Listensubtitel, Tags und Vorschau-Aktionen sind ausgeblendet. Sperre Kryptris für
              kryptografischen Schutz.
            </small>
          </span>
        </div>
      )}

      <div className={`workspace-grid ${isEntrySection ? '' : 'workspace-grid--tool'}`}>
        <Sidebar
          sidebarRef={sidebarRef}
          offCanvas={isOffCanvasSidebar && !sidebarOpen}
          onDismiss={() => closeSidebar(true)}
          state={state}
          section={section}
          folders={folders}
          activeFolderId={filters.folderId}
          loadFailures={[
            ...(data.foldersError === null ? [] : (['folders'] as const)),
            ...(data.tagsError === null ? [] : (['tags'] as const)),
            ...(data.savedViewsError === null ? [] : (['savedViews'] as const)),
          ]}
          onRetryLoad={data.retryLookups}
          securityBadge={securityBadge}
          onSectionChange={changeSection}
          onFolderSelect={selectFolder}
          onManageFolders={openFolderManager}
          onLock={() => lockNow(notify)}
        />
        {isOffCanvasSidebar && sidebarOpen && (
          <button
            className="sidebar-scrim"
            aria-label="Navigation schließen"
            onClick={() => closeSidebar(true)}
          />
        )}
        {isEntrySection ? (
          <>
            <EntryList
              section={section}
              title={listTitle}
              viewMenu={
                section === 'all' || section === 'recent' ? (
                  <ListViewMenu
                    section={section}
                    smartView={smartView}
                    activeSavedViewId={activeSavedViewId}
                    savedViews={savedViews}
                    overview={overview}
                    overviewError={data.overviewError}
                    onRetryOverview={data.retryOverview}
                    onShowAll={showAllEntries}
                    onShowRecent={() => changeSection('recent')}
                    onSmartView={applySmartView}
                    onSavedView={applySavedView}
                    onSaveView={() => setSaveViewOpen(true)}
                    onManageViews={() => setSavedViewManagerOpen(true)}
                  />
                ) : null
              }
              entries={displayedEntries}
              sort={sort}
              primaryEntryId={selectedEntryId}
              selectedEntryIds={selectedEntryIds}
              filters={filters}
              search={debouncedSearch}
              viewActive={activeSavedViewId !== null || smartView !== null}
              loading={data.entriesLoading}
              refreshing={listRefreshing}
              error={data.entriesError}
              reveal={revealedRow?.token === shownRevealToken ? null : revealedRow}
              onRevealed={setShownRevealToken}
              onRetry={data.refresh}
              knownFolders={folders}
              focusMode={focusMode}
              toolbar={
                <>
                  <BatchToolbar
                    selectedCount={selectedEntryIds.length}
                    trashView={section === 'trash'}
                    folders={folders}
                    vaults={state.vaults}
                    activeVaultId={activeVault.id}
                    busy={batchBusy}
                    visibleCount={displayedEntries.length}
                    onRun={runBatch}
                    onSelectAll={() =>
                      changeSelection(
                        displayedEntries.map((entry) => entry.id),
                        selectedEntryId,
                      )
                    }
                    onClear={() => changeSelection([], selectedEntryId)}
                  />
                </>
              }
              onFiltersChange={(next) => {
                setReveal(null);
                setFilters(next);
                setActiveSavedViewId(null);
              }}
              onSaveView={() => setSaveViewOpen(true)}
              onManageTags={() => setTagManagerOpen(true)}
              onSortChange={section === 'recent' ? setRecentSort : setListSort}
              onSelectionChange={changeSelection}
              onNew={() => openEditor({ type: filters.types[0] ?? 'credential' })}
              onImport={() => changeSection('import')}
              onClearSearch={() => updateSearch('', true)}
              onToggleFavorite={(entry) => void toggleFavorite(entry)}
            />
            <ErrorBoundary variant="panel" notify={notify} resetKey={currentDetail?.id}>
              <EntryDetailPanel
                detail={currentDetail}
                favorite={detailStar}
                summary={currentDetail === null ? null : selectedSummary}
                state={state}
                loading={data.detailLoading}
                error={data.detailError}
                canChoose={!data.entriesLoading && displayedEntries.length > 0}
                focusMode={focusMode}
                notify={notify}
                onEdit={() => {
                  if (currentDetail) void editSelected(currentDetail.id);
                }}
                onToggleFavorite={() => {
                  if (currentDetail) void toggleFavorite({ id: currentDetail.id });
                }}
                onMoveToTrash={() => {
                  if (currentDetail) void moveToTrash(currentDetail.id, currentDetail.title);
                }}
                onRestore={() => {
                  if (currentDetail) void restore(currentDetail.id);
                }}
                onPurge={(password) =>
                  currentDetail ? purge(currentDetail.id, password) : Promise.resolve()
                }
                folders={folders}
                actionBusy={batchBusy}
                onRunAction={(action) =>
                  currentDetail ? runBatchFor([currentDetail.id], action) : Promise.resolve(false)
                }
                onRefresh={data.refresh}
                onBack={() => changeSelection([], null)}
                onOpenSecurity={() => changeSection('security')}
              />
            </ErrorBoundary>
          </>
        ) : (
          <div className="tool-host" ref={toolHostRef}>
            <ErrorBoundary variant="panel" notify={notify} resetKey={pageOf(section)}>
              {securityTab !== null && (
                <TabbedPage
                  title="Sicherheit"
                  description="Vorsorge, Einträge mit Handlungsbedarf, Dubletten, Datenqualität und Bericht."
                  tabs={[
                    { id: 'overview', label: 'Übersicht' },
                    {
                      id: 'duplicates',
                      label: 'Dubletten',
                      badge: countBadge(qualityCounts.duplicates, 'Treffer', 'Treffer'),
                    },
                    {
                      id: 'data-quality',
                      label: 'Datenqualität',
                      badge: countBadge(qualityCounts.findings, 'Befund', 'Befunde'),
                    },
                    { id: 'report', label: 'Bericht' },
                  ]}
                  active={securityTab}
                  onSelect={openSecurityTab}
                  panels={[
                    {
                      id: 'overview',
                      tabs: ['overview'],
                      content: (
                        <SecurityView
                          progressEvents={Object.values(securityProgressEvents)}
                          notify={notify}
                          onScanCenter={(input) => window.vaulta.security.scanCenter(input)}
                          onGetRecoveryReadiness={() =>
                            window.vaulta.security.getRecoveryReadiness()
                          }
                          onTestRecoveryReadiness={(input) =>
                            window.vaulta.security.testRecoveryReadiness(input)
                          }
                          onScanIntegrity={(input) => window.vaulta.security.scanIntegrity(input)}
                          onSaveIntegrityReport={(input) =>
                            window.vaulta.security.saveIntegrityReport(input)
                          }
                          onGetBreachListStatus={() => window.vaulta.security.getBreachListStatus()}
                          onImportBreachList={(input) =>
                            window.vaulta.security.importBreachList(input)
                          }
                          onScanBreachList={(input) => window.vaulta.security.scanBreachList(input)}
                          onRemoveBreachList={() => window.vaulta.security.removeBreachList()}
                          onCancel={(requestId) => window.vaulta.quality.cancelJob({ requestId })}
                          onNavigate={(next) =>
                            next === 'quality'
                              ? openSecurityTab('data-quality')
                              : changeSection(next)
                          }
                          onOpenSettings={(link) => openSettingsAt(link)}
                          onOpenEntry={(vaultId, entryId) =>
                            void openEntryInVault(vaultId, entryId)
                          }
                        />
                      ),
                    },
                    {
                      id: 'quality',
                      tabs: ['duplicates', 'data-quality'],
                      content: (
                        <DataQualityViews
                          tab={qualityTab}
                          onCountsChange={setQualityCounts}
                          progress={qualityProgress}
                          onScanDuplicates={(request) =>
                            window.vaulta.quality.scanDuplicates({ ...request, vaultId: null })
                          }
                          onDescribeMerge={(request) =>
                            window.vaulta.quality.describeDuplicateMerge(request)
                          }
                          onMerge={async (request) => {
                            const result = await window.vaulta.quality.mergeDuplicates(request);
                            notify(
                              'success',
                              'Dubletten zusammengeführt',
                              'Der doppelte Eintrag liegt im Papierkorb.',
                            );
                            return result;
                          }}
                          onTrashCandidate={async (reference) => {
                            await window.vaulta.entries.moveToTrash({
                              vaultId: reference.vaultId,
                              entryId: reference.entryId,
                              updatedAt: reference.updatedAt,
                            });
                            notify('success', 'Eintrag in den Papierkorb verschoben');
                          }}
                          onScanDataQuality={(request) =>
                            window.vaulta.quality.scanDataQuality({
                              ...request,
                              vaultId: activeVault.id,
                            })
                          }
                          onPreviewFix={(findingId) =>
                            window.vaulta.quality.previewDataQualityFix({
                              vaultId: activeVault.id,
                              findingId,
                            })
                          }
                          onApplyFix={async (token) => {
                            const result = await window.vaulta.quality.applyDataQualityFix({
                              token,
                            });
                            notify('success', 'Datenqualitätskorrektur angewendet');
                            return result;
                          }}
                          onOpenFinding={(reference) => {
                            const entryId =
                              reference.kind === 'entry'
                                ? reference.entryId
                                : reference.kind === 'attachment'
                                  ? reference.entryId
                                  : null;
                            if (entryId !== null) void openEntryInVault(reference.vaultId, entryId);
                          }}
                          onCancel={(requestId) => window.vaulta.quality.cancelJob({ requestId })}
                        />
                      ),
                    },
                    {
                      id: 'report',
                      tabs: ['report'],
                      content: (
                        <ReportsView
                          report={localReport}
                          loading={localReportLoading}
                          onEnsureReport={() => void loadLocalReport()}
                          onRefresh={() => void loadLocalReport(true)}
                          onOpenEntry={(vaultId, entryId) =>
                            void openEntryInVault(vaultId, entryId)
                          }
                        />
                      ),
                    },
                  ]}
                />
              )}
              {transferTab !== null && (
                <TabbedPage
                  title="Sichern & Exportieren"
                  description="Backups anlegen und wiederherstellen, Daten exportieren, Tresore als Paket weitergeben."
                  tabs={[
                    { id: 'backup', label: 'Backup' },
                    { id: 'export', label: 'Export' },
                    { id: 'package', label: 'Tresor-Paket' },
                  ]}
                  active={transferTab}
                  onSelect={changeSection}
                  panels={[
                    {
                      id: 'backup',
                      tabs: ['backup'],
                      content: (
                        <BackupView
                          request={backupRequest}
                          state={state}
                          notify={notify}
                          onStateChange={onStateChange}
                          onOpenSettings={() => openSettingsAt('backup')}
                        />
                      ),
                    },
                    {
                      id: 'export',
                      tabs: ['export'],
                      content: <ExportView state={state} notify={notify} />,
                    },
                    {
                      id: 'package',
                      tabs: ['package'],
                      content: <VaultPackageExportPanel state={state} notify={notify} />,
                    },
                  ]}
                />
              )}
              {section === 'import' && (
                <ImportView
                  vaultId={activeVault.id}
                  notify={notify}
                  onImported={(entryIds) => {
                    importedEntryIdsRef.current = [...entryIds];
                  }}
                  onOpenDuplicates={() => openSecurityTab('duplicates')}
                  onPackageImported={(vaultId) => {
                    changeSection('all');
                    void chooseVault(vaultId);
                  }}
                />
              )}
              {section === 'tools' && <ToolsView onOpen={openToolTarget} />}
              {section === 'audit' && <AuditView notify={notify} />}
              {section === 'help' && (
                <HelpView
                  onOpenSettings={() => openSettingsAt('privacy')}
                  onOpenRecovery={() => openSettingsAt('factors')}
                  onOpenBackups={() => changeSection('backup')}
                  onOpenAbout={() => changeSection('about')}
                />
              )}
              {section === 'about' && <AboutView version={state.version} />}
              {section === 'settings' && (
                <SettingsView
                  state={state}
                  notify={notify}
                  onRefreshState={onRefreshState}
                  onSettingsSaved={onSettingsSaved}
                  onStateChange={onStateChange}
                  initialTab={settingsInitialTab}
                  request={settingsRequest}
                />
              )}
              {section === 'templates' && (
                <TemplatesView
                  notify={notify}
                  onUseTemplate={(template) =>
                    openEditor({
                      type: template.entryType,
                      input: createEntryFromTemplate(template),
                    })
                  }
                />
              )}
            </ErrorBoundary>
          </div>
        )}
      </div>

      <ErrorBoundary
        variant="modal"
        notify={notify}
        resetKey={editor}
        onClose={() => setEditor(null)}
      >
        {editor && (
          <EntryEditor
            key={editor.session}
            vaultId={activeVault.id}
            {...(editor.entryId ? { entryId: editor.entryId } : {})}
            {...(editor.input ? { initial: editor.input } : {})}
            initialType={editor.type}
            knownFolders={folders}
            notify={notify}
            holdRefresh={data.holdRefresh}
            onClose={() => setEditor(null)}
            onSaved={(saved) => {
              setEditor(null);
              void revealEntries(saved.vaultId, [saved.id], editor.entryId !== undefined);
            }}
          />
        )}
      </ErrorBoundary>
      <VaultManager
        open={vaultManagerOpen}
        state={state}
        notify={notify}
        onClose={() => setVaultManagerOpen(false)}
        onRefreshState={onRefreshState}
      />
      <FolderManager
        open={folderManagerOpen}
        createOnOpen={folderManagerCreate}
        vaultId={activeVault.id}
        folders={folders}
        notify={notify}
        holdRefresh={data.holdRefresh}
        onDeleted={(folderId) => followFilter({ kind: 'folder-deleted', folderId })}
        onClose={() => setFolderManagerOpen(false)}
      />
      <Modal
        open={saveViewOpen}
        title="Aktuelle Ansicht speichern"
        description="Gespeichert wird ausschließlich die Filterdefinition, nicht die Ergebnisliste."
        size="small"
        onClose={closeSaveView}
        footer={
          <>
            <Button variant="ghost" onClick={closeSaveView}>
              Abbrechen
            </Button>
            <Button
              variant="primary"
              disabled={saveViewName.trim().length === 0}
              onClick={() => void saveCurrentView()}
            >
              Ansicht speichern
            </Button>
          </>
        }
      >
        <Field label="Name der Ansicht">
          <input
            autoFocus
            value={saveViewName}
            onChange={(event) => setSaveViewName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void saveCurrentView();
              }
            }}
          />
        </Field>
      </Modal>
      <SavedViewManager
        open={savedViewManagerOpen}
        views={savedViews}
        onClose={() => setSavedViewManagerOpen(false)}
        onRename={renameSavedView}
        onReorder={reorderSavedViews}
        onDelete={deleteSavedView}
      />
      <TagManager
        open={tagManagerOpen}
        tags={tags}
        onClose={() => setTagManagerOpen(false)}
        onRename={renameTag}
        onMerge={mergeTags}
        onDelete={deleteTag}
      />
      <QuickSwitcher
        open={switcherOpen}
        vaultId={activeVault.id}
        focusMode={focusMode}
        commands={commands}
        notify={notify}
        onOpenEntry={(vaultId, entryId) => void openEntryInVault(vaultId, entryId)}
        onClose={closeSwitcher}
      />
      <ShortcutHelp open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />
    </main>
  );
}

const LIST_TITLES: Partial<Record<WorkspaceSection, string>> = {
  all: 'Alle Einträge',
  favorites: 'Favoriten',
  recent: 'Zuletzt verwendet',
  trash: 'Papierkorb',
};

/**
 * The workspace's notify: a reply that arrives after the lock, or after the workspace is gone,
 * belongs to the session that ended and is not shown (an attachment or vault name, ADR-0004).
 */
function useSessionNotify(notify: Notify): Notify {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    const removeLocked = window.vaulta.events.onLocked(() => {
      active.current = false;
    });
    return () => {
      active.current = false;
      removeLocked();
    };
  }, []);
  return useCallback<Notify>(
    (...message) => {
      if (active.current) notify(...message);
    },
    [notify],
  );
}

function useOffCanvasSidebar(): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.(OFF_CANVAS_QUERY).matches === true,
  );

  useEffect(() => {
    const media = window.matchMedia?.(OFF_CANVAS_QUERY);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return matches;
}

function isFormControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
