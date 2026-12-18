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
import { inEveryLanguage, useMessages } from '../i18n';
import type { Messages } from '../../shared/i18n';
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

const countBadge = (count: number | null, label: (count: number) => string) =>
  count === null ? null : { text: String(count), label: label(count) };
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
        notify('error', m.workspace.reportFailed, describeError(error));
      } finally {
        localReportRequest.current = false;
        setLocalReportLoading(false);
      }
    },
    [localReport, m, notify],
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
    notify('info', m.workspace.hiddenEntry.title, m.workspace.hiddenEntry.message);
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
      notify('error', m.workspace.vaultSwitchFailed, describeError(error));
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
      notify('error', m.workspace.restoreFailed, describeError(error));
      throw error;
    }
    try {
      // The toast and its button are gone: the keyboard focus goes to the restored row.
      await revealEntriesRef.current(vaultId, entryIds, false, true);
    } catch (error: unknown) {
      notify('error', m.workspace.openEntryFailed, describeError(error));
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
      notify('success', favorite ? m.workspace.favoriteAdded : m.workspace.favoriteRemoved);
    } catch (error: unknown) {
      notify('error', m.workspace.favoriteFailed, describeError(error));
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
      notify('error', m.workspace.editFailed, describeError(error));
    }
  };

  const moveToTrash = async (entryId: string, title: string) => {
    if (activeVaultId === null) return;
    const vaultId = activeVaultId;
    try {
      await window.vaulta.entries.moveToTrash({ vaultId, entryId });
      notify('success', m.workspace.movedToTrash(title), undefined, {
        action: {
          label: m.common.undo,
          run: () =>
            undoTrash(vaultId, [entryId], () =>
              window.vaulta.entries.restore({ vaultId, entryId }),
            ),
        },
      });
    } catch (error: unknown) {
      notify('error', m.workspace.deleteFailed, describeError(error));
    }
  };

  const restore = async (entryId: string) => {
    if (activeVaultId === null) return;
    try {
      await window.vaulta.entries.restore({ vaultId: activeVaultId, entryId });
      notify('success', m.workspace.restored);
    } catch (error: unknown) {
      notify('error', m.workspace.restoreFailed, describeError(error));
    }
  };

  const purge = async (entryId: string, password: string) => {
    if (activeVaultId === null) return;
    await window.vaulta.entries.purge({
      vaultId: activeVaultId,
      entryId,
      masterPassword: password,
    });
    notify('success', m.workspace.purged);
  };

  const openEntryInVault = async (vaultId: string, entryId: string) => {
    setSidebarOpen(false);
    try {
      // Opened from a switcher, finding or report that is gone now: the focus follows the entry.
      await revealEntries(vaultId, [entryId], false, true);
    } catch (error: unknown) {
      notify('error', m.workspace.openEntryFailed, describeError(error));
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
      if (action.type === 'trash') {
        // The undo restores exactly the entries main moved, nothing checked since.
        const trashedIds = [...result.entryIds];
        notify('success', m.workspace.batchTrashed(result.affected), undefined, {
          action: {
            label: m.common.undo,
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
        notify('success', m.workspace.batchUpdated(result.affected));
      }
      return true;
    } catch (error: unknown) {
      notify('error', m.workspace.batchFailed, describeError(error));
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
      notify('success', m.workspace.viewSaved);
    } catch (error: unknown) {
      notify('error', m.workspace.viewSaveFailed, describeError(error));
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
        m.workspace.viewFiltersMissing.title,
        m.workspace.viewFiltersMissing.message,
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
    listTitleOf(m, section) ??
    m.workspace.entries;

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
      notify('success', m.workspace.viewRenamed);
    } catch (error: unknown) {
      notify('error', m.workspace.viewRenameFailed, describeError(error));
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
      notify('error', m.workspace.viewsReorderFailed, describeError(error));
    }
  };

  const deleteSavedView = async (view: SavedView) => {
    try {
      await window.vaulta.productivity.deleteSavedView({ vaultId: view.vaultId, id: view.id });
      if (activeSavedViewId === view.id) setActiveSavedViewId(null);
      notify('success', m.workspace.viewDeleted);
    } catch (error: unknown) {
      notify('error', m.workspace.viewDeleteFailed, describeError(error));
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
      notify('success', m.workspace.tagEntriesUpdated(affected));
    } catch (error: unknown) {
      notify('error', m.workspace.tagRenameFailed, describeError(error));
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
      notify('success', m.workspace.tagEntriesUpdated(affected));
    } catch (error: unknown) {
      notify('error', m.workspace.tagsMergeFailed, describeError(error));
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
      notify('success', m.workspace.tagRemoved(affected));
    } catch (error: unknown) {
      notify('error', m.workspace.tagDeleteFailed, describeError(error));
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
      notify('success', m.workspace.clipboardCleared);
    } catch (error: unknown) {
      notify('error', m.workspace.clipboardClearFailed, describeError(error));
    }
  };

  const openErrorLog = async () => {
    try {
      const { empty } = await window.vaulta.system.openErrorLog();
      if (empty) notify('info', m.workspace.errorLogEmpty);
      else notify('success', m.workspace.errorLogOpened);
    } catch (error: unknown) {
      notify('error', m.workspace.errorLogFailed, describeError(error));
    }
  };

  const newEntry = () => openEditor({ type: filters.types[0] ?? 'credential' });

  /**
   * A command's label in the current language; it is found by its label and further words in
   * every language (ADR 0013).
   */
  const named = (label: (c: Messages) => string, keywords: (c: Messages) => string = () => '') => ({
    label: label(m),
    keywords: inEveryLanguage((c) => `${label(c)} ${keywords(c)}`),
  });
  // Every place of the workspace, for Strg+K. Keywords also hold the old names of a place.
  const commands: SwitcherCommand[] = [
    {
      id: 'new-entry',
      ...named(
        (c) => c.workspace.newEntry,
        (c) => c.commands.keywords.newEntry,
      ),
      group: 'command',
      shortcut: `${m.keys.ctrl}+N`,
      icon: <Plus />,
      frequent: true,
      run: newEntry,
    },
    {
      id: 'search',
      ...named(
        (c) => c.workspace.search.label,
        (c) => c.commands.keywords.search,
      ),
      group: 'command',
      shortcut: `${m.keys.ctrl}+F`,
      icon: <Search />,
      frequent: true,
      run: () => searchRef.current?.focus(),
    },
    {
      id: 'all',
      ...named(
        (c) => c.nav.allEntries,
        (c) => c.commands.keywords.all,
      ),
      group: 'command',
      icon: <LayoutGrid />,
      run: () => changeSection('all'),
    },
    {
      id: 'favorites',
      ...named(
        (c) => c.nav.favorites,
        (c) => c.commands.keywords.favorites,
      ),
      group: 'command',
      icon: <Star />,
      run: () => changeSection('favorites'),
    },
    {
      id: 'recent',
      ...named(
        (c) => c.nav.recent,
        (c) => c.commands.keywords.recent,
      ),
      group: 'command',
      icon: <Clock />,
      run: () => changeSection('recent'),
    },
    {
      id: 'trash',
      ...named(
        (c) => c.nav.trash,
        (c) => c.commands.keywords.trash,
      ),
      group: 'command',
      icon: <Trash2 />,
      run: () => changeSection('trash'),
    },
    ...SMART_VIEW_KINDS.map((view): SwitcherCommand => ({
      id: `smart-${view}`,
      ...named(
        (c) => c.smartViews[view],
        (c) => c.commands.keywords.smartView,
      ),
      group: 'command',
      run: () => applySmartView(view),
    })),
    ...ENTRY_TYPES.map((type): SwitcherCommand => ({
      id: `type-${type}`,
      ...named(
        (c) => c.commands.labels.type(c.entryTypes[type]),
        (c) => c.commands.keywords.type,
      ),
      group: 'command',
      icon: <Shapes />,
      run: () => {
        changeSection('all');
        setFilters({ ...EMPTY_FILTERS, types: [type] });
      },
    })),
    {
      id: 'security',
      ...named(
        (c) => c.nav.security,
        (c) => c.commands.keywords.security,
      ),
      group: 'command',
      icon: <ShieldCheck />,
      frequent: true,
      run: () => openSecurityTab('overview'),
    },
    {
      id: 'duplicates',
      ...named(
        (c) => c.commands.labels.duplicates,
        (c) => c.commands.keywords.duplicates,
      ),
      group: 'command',
      run: () => openSecurityTab('duplicates'),
    },
    {
      id: 'data-quality',
      ...named(
        (c) => c.commands.labels.dataQuality,
        (c) => c.commands.keywords.dataQuality,
      ),
      group: 'command',
      run: () => openSecurityTab('data-quality'),
    },
    {
      id: 'report',
      ...named(
        (c) => c.workspace.securityPage.report,
        (c) => c.commands.keywords.report,
      ),
      group: 'command',
      run: () => openSecurityTab('report'),
    },
    {
      id: 'integrity',
      ...named(
        (c) => c.commands.labels.integrity,
        (c) => c.commands.keywords.integrity,
      ),
      group: 'command',
      run: () => openSecurityTab('overview'),
    },
    {
      id: 'tools',
      ...named(
        (c) => c.nav.tools,
        (c) => c.commands.keywords.tools,
      ),
      group: 'command',
      icon: <Wrench />,
      frequent: true,
      run: () => changeSection('tools'),
    },
    {
      id: 'import',
      ...named(
        (c) => c.common.import,
        (c) => c.commands.keywords.import,
      ),
      group: 'command',
      icon: <Import />,
      run: () => changeSection('import'),
    },
    {
      id: 'transfer',
      ...named(
        (c) => c.workspace.transferPage.title,
        (c) => c.commands.keywords.transfer,
      ),
      group: 'command',
      icon: <ArchiveRestore />,
      run: () => changeSection('backup'),
    },
    {
      id: 'backup-create',
      ...named(
        (c) => c.commands.labels.backupCreate,
        (c) => c.commands.keywords.backupCreate,
      ),
      group: 'command',
      run: () => openBackupAction('create'),
    },
    {
      id: 'backup-restore',
      ...named(
        (c) => c.common.restoreBackup,
        (c) => c.commands.keywords.backupRestore,
      ),
      group: 'command',
      run: () => openBackupAction('restore'),
    },
    {
      id: 'backup-dry-run',
      ...named(
        (c) => c.commands.labels.backupDryRun,
        (c) => c.commands.keywords.backupDryRun,
      ),
      group: 'command',
      run: () => openBackupAction('dry-run'),
    },
    {
      id: 'export',
      ...named(
        (c) => c.commands.labels.export,
        (c) => c.commands.keywords.export,
      ),
      group: 'command',
      run: () => changeSection('export'),
    },
    {
      id: 'package',
      ...named(
        (c) => c.commands.labels.package,
        (c) => c.commands.keywords.package,
      ),
      group: 'command',
      run: () => changeSection('package'),
    },
    {
      id: 'audit',
      ...named(
        (c) => c.commands.labels.audit,
        (c) => c.commands.keywords.audit,
      ),
      group: 'command',
      run: () => changeSection('audit'),
    },
    {
      id: 'templates',
      ...named(
        (c) => c.commands.labels.templates,
        (c) => c.commands.keywords.templates,
      ),
      group: 'command',
      run: () => changeSection('templates'),
    },
    {
      id: 'help',
      ...named(
        (c) => c.nav.help,
        (c) => c.commands.keywords.help,
      ),
      group: 'command',
      run: () => changeSection('help'),
    },
    {
      id: 'about',
      ...named(
        (c) => c.about.title,
        (c) => c.commands.keywords.about,
      ),
      group: 'command',
      run: () => changeSection('about'),
    },
    {
      id: 'shortcuts',
      ...named(
        (c) => c.commands.labels.shortcuts,
        (c) => c.commands.keywords.shortcuts,
      ),
      group: 'command',
      run: () => setShortcutHelpOpen(true),
    },
    {
      id: 'settings',
      ...named(
        (c) => c.nav.settings,
        (c) => c.commands.keywords.settings,
      ),
      group: 'command',
      icon: <Settings />,
      frequent: true,
      run: () => changeSection('settings'),
    },
    ...SETTINGS_TAB_ORDER.map((tab): SwitcherCommand => ({
      id: `settings-${tab}`,
      ...named(
        (c) => c.commands.labels.settingsTab(c.settingsTabs[tab]),
        (c) => c.commands.keywords.settings,
      ),
      group: 'command',
      icon: <Settings />,
      run: () => openSettingsAt(tab),
    })),
    {
      id: 'change-master-password',
      ...named(
        (c) => c.commands.labels.changeMasterPassword,
        (c) => c.commands.keywords.changeMasterPassword,
      ),
      group: 'command',
      run: () => openSettingsAt('security', true),
    },
    {
      id: 'error-log',
      ...named(
        (c) => c.commands.labels.errorLog,
        (c) => c.commands.keywords.errorLog,
      ),
      group: 'command',
      run: () => void openErrorLog(),
    },
    {
      id: 'clear-clipboard',
      ...named(
        (c) => c.commands.labels.clearClipboard,
        (c) => c.commands.keywords.clearClipboard,
      ),
      group: 'command',
      run: () => void clearClipboardNow(),
    },
    {
      id: 'lock',
      ...named(
        (c) => c.workspace.lock,
        (c) => c.commands.keywords.lock,
      ),
      group: 'command',
      shortcut: `${m.keys.ctrl}+L`,
      icon: <Lock />,
      frequent: true,
      run: () => lockNow(notify),
    },
    ...state.vaults
      .filter((vault) => vault.id !== activeVaultId && vault.unavailable === undefined)
      .map((vault): SwitcherCommand => ({
        id: `vault-${vault.id}`,
        ...named(
          (c) => c.commands.labels.switchVault(vault.name),
          (c) => c.commands.keywords.switchVault,
        ),
        group: 'command',
        icon: <LockKeyhole />,
        run: () => void chooseVault(vault.id),
      })),
    {
      id: 'vaults',
      ...named(
        (c) => c.vaultManager.title,
        (c) => c.commands.keywords.vaults,
      ),
      group: 'command',
      run: () => setVaultManagerOpen(true),
    },
    {
      id: 'folders',
      ...named(
        (c) => c.nav.manageFolders,
        (c) => c.commands.keywords.folders,
      ),
      group: 'command',
      run: () => openFolderManager(false),
    },
    {
      id: 'new-folder',
      ...named(
        (c) => c.nav.createFolder,
        (c) => c.commands.keywords.newFolder,
      ),
      group: 'command',
      run: () => openFolderManager(true),
    },
    {
      id: 'tags',
      ...named(
        (c) => c.entryList.filters.manageTags,
        (c) => c.commands.keywords.tags,
      ),
      group: 'command',
      run: () => setTagManagerOpen(true),
    },
    {
      id: 'save-view',
      ...named(
        (c) => c.workspace.saveView.title,
        (c) => c.commands.keywords.saveView,
      ),
      group: 'command',
      run: () => setSaveViewOpen(true),
    },
    {
      id: 'manage-views',
      ...named(
        (c) => c.commands.labels.manageViews,
        (c) => c.commands.keywords.manageViews,
      ),
      group: 'command',
      run: () => setSavedViewManagerOpen(true),
    },
    ...folders.map((folder): SwitcherCommand => ({
      id: `folder-${folder.id}`,
      ...named((c) => c.commands.labels.folder(folder.name)),
      group: 'folder',
      run: () => selectFolder(folder),
    })),
    ...tags.map((tag): SwitcherCommand => ({
      id: `tag-${tag.normalizedName}`,
      ...named((c) => c.commands.labels.tag(tag.name)),
      group: 'tag',
      run: () => {
        changeSection('all');
        setFilters({ ...EMPTY_FILTERS, tags: [tag.name] });
      },
    })),
    ...savedViews.map((view): SwitcherCommand => ({
      id: `view-${view.id}`,
      ...named(
        (c) => c.commands.labels.savedView(view.name),
        (c) => c.commands.keywords.savedView,
      ),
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
            {m.common.lock}
          </Button>
        }
      >
        <main className="empty-workspace">
          <EmptyState
            title={m.workspace.noVault.title}
            description={m.workspace.noVault.description}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setVaultManagerOpen(true)}>
                {m.workspace.noVault.create}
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
          label={sidebarOpen ? m.workspace.closeNavigation : m.workspace.openNavigation}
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
              aria-label={m.workspace.vaultPicker.label}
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
              <div
                className="vault-picker__menu"
                role="dialog"
                aria-label={m.workspace.vaultPicker.title}
              >
                <header>
                  <span>{m.workspace.vaultPicker.title}</span>
                  <small>
                    {m.workspace.vaultPicker.available(
                      state.vaults.filter((vault) => vault.unavailable === undefined).length,
                    )}
                  </small>
                </header>
                <div
                  id="vault-picker-options"
                  className="vault-picker__options"
                  role="listbox"
                  aria-label={m.workspace.vaultPicker.options}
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
                              m.workspace.vaultPicker.counts(vault.entryCount, vault.deletedCount)
                            ) : (
                              <>
                                {vault.unavailable === 'missing'
                                  ? m.vaultManager.missing
                                  : m.vaultManager.damaged}{' '}
                                {UNAVAILABLE_VAULT_ACTION}
                              </>
                            )}
                          </small>
                        </span>
                        {selected && <Check aria-label={m.workspace.vaultPicker.active} />}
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
                    {m.vaultManager.title}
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
            placeholder={m.workspace.search.placeholder}
            aria-label={m.workspace.search.label}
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
            <IconButton label={m.workspace.search.clear} onClick={clearSearch}>
              <X />
            </IconButton>
          )}
          <kbd aria-hidden="true">{m.keys.ctrl} F</kbd>
        </label>
        <Button
          className="topbar__new no-drag"
          variant="primary"
          icon={<Plus />}
          onClick={() => openEditor({ type: filters.types[0] ?? 'credential' })}
        >
          {m.workspace.newEntry}
        </Button>
        <IconButton label={m.workspace.lock} className="no-drag" onClick={() => lockNow(notify)}>
          <LockKeyhole />
        </IconButton>
        <WindowControls notify={notify} />
      </header>

      {focusMode && (
        <div className="focus-mode-boundary" role="status">
          <EyeOff aria-hidden="true" />
          <span>
            <strong>{m.workspace.focusMode.title}</strong>
            <small>{m.workspace.focusMode.message}</small>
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
            aria-label={m.workspace.closeNavigation}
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
                  title={m.nav.security}
                  description={m.workspace.securityPage.description}
                  tabs={[
                    { id: 'overview', label: m.workspace.securityPage.overview },
                    {
                      id: 'duplicates',
                      label: m.workspace.securityPage.duplicates,
                      badge: countBadge(
                        qualityCounts.duplicates,
                        m.workspace.securityPage.duplicateCount,
                      ),
                    },
                    {
                      id: 'data-quality',
                      label: m.workspace.securityPage.dataQuality,
                      badge: countBadge(
                        qualityCounts.findings,
                        m.workspace.securityPage.findingCount,
                      ),
                    },
                    { id: 'report', label: m.workspace.securityPage.report },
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
                              m.workspace.duplicatesMerged.title,
                              m.workspace.duplicatesMerged.message,
                            );
                            return result;
                          }}
                          onTrashCandidate={async (reference) => {
                            await window.vaulta.entries.moveToTrash({
                              vaultId: reference.vaultId,
                              entryId: reference.entryId,
                              updatedAt: reference.updatedAt,
                            });
                            notify('success', m.workspace.candidateTrashed);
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
                            notify('success', m.workspace.fixApplied);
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
                  title={m.workspace.transferPage.title}
                  description={m.workspace.transferPage.description}
                  tabs={[
                    { id: 'backup', label: m.workspace.transferPage.backup },
                    { id: 'export', label: m.workspace.transferPage.export },
                    { id: 'package', label: m.workspace.transferPage.package },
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
        title={m.workspace.saveView.title}
        description={m.workspace.saveView.description}
        size="small"
        onClose={closeSaveView}
        footer={
          <>
            <Button variant="ghost" onClick={closeSaveView}>
              {m.common.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={saveViewName.trim().length === 0}
              onClick={() => void saveCurrentView()}
            >
              {m.workspace.saveView.submit}
            </Button>
          </>
        }
      >
        <Field label={m.workspace.saveView.name}>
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

/** The list title of an entry section; other sections have none. */
function listTitleOf(m: Messages, section: WorkspaceSection): string | undefined {
  switch (section) {
    case 'all':
      return m.nav.allEntries;
    case 'favorites':
      return m.nav.favorites;
    case 'recent':
      return m.nav.recent;
    case 'trash':
      return m.nav.trash;
    default:
      return undefined;
  }
}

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
