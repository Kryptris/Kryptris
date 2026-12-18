import {
  ArrowUpDown,
  ChevronDown,
  History,
  KeyRound,
  ListFilter,
  OctagonX,
  Plus,
  Shapes,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';

import {
  ENTRY_TYPES,
  type EntrySummary,
  type EntryType,
  type Folder,
  type SecuritySeverity,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { EntryFilters, WorkspaceSection } from '../types';
import { type ErrorDetail } from '../utils';
import type { SortMode } from '../view-policy';
import { EntryAvatar, EntryTypeGlyph } from './EntryIcon';
import { MenuButton, MenuItemCheckbox, MenuItemRadio, MenuSeparator, Popover } from './Menu';
import { Button, EmptyState, IconButton, InlineNotice, SkeletonRows } from './ui';

interface EntryListProps {
  section: WorkspaceSection;
  /** What the list shows: a saved view, an intelligent view, a folder or the section. */
  title: string;
  /** The items of the "Ansicht" menu at the title; without them the title is plain text. */
  viewMenu: ReactNode | null;
  /** Rows in displayed order: the workspace sorts them. */
  entries: EntrySummary[];
  sort: SortMode;
  primaryEntryId: string | null;
  selectedEntryIds: string[];
  filters: EntryFilters;
  /** The search the rows answer (not the one being typed). */
  search: string;
  /** A saved or an intelligent view is shown. */
  viewActive: boolean;
  /** No rows for this list (yet). */
  loading: boolean;
  /** The rows on screen are being asked for again. They stay, and so does the scroll position. */
  refreshing: boolean;
  /** The last request for this list failed. Rows that were loaded before stay on screen. */
  error: ErrorDetail | null;
  /** Scrolls this row into view once per token, as soon as it is listed. */
  reveal: { entryId: string; token: number; focus?: boolean } | null;
  /** The row of this token has been scrolled into view. */
  onRevealed: (token: number) => void;
  knownFolders: Folder[];
  focusMode: boolean;
  /** The batch bar: pinned over the bottom of the list while rows are checked. */
  toolbar?: ReactNode;
  onFiltersChange: (filters: EntryFilters) => void;
  /** Opens the dialog that saves the current view. */
  onSaveView: () => void;
  onManageTags: () => void;
  onSortChange: (sort: SortMode) => void;
  onSelectionChange: (entryIds: string[], primaryEntryId: string | null) => void;
  onNew: () => void;
  onImport: () => void;
  onClearSearch: () => void;
  onRetry: () => void;
  onToggleFavorite: (entry: EntrySummary) => void;
}

/** The pitch of a list row: the virtual window, the scroll maths and the CSS use this one value. */
export const ENTRY_ROW_HEIGHT = 60;
/** Room below the last row for the batch bar (48 px and its 8 px margin) while it is shown. */
export const BATCH_BAR_INSET = 56;
const VIRTUAL_OVERSCAN = 8;
const FALLBACK_VIEWPORT_HEIGHT = 540;

export function EntryList({
  section,
  title,
  viewMenu,
  entries,
  sort,
  primaryEntryId,
  selectedEntryIds,
  filters,
  search,
  viewActive,
  loading,
  refreshing,
  error,
  reveal,
  knownFolders,
  focusMode,
  toolbar,
  onFiltersChange,
  onSaveView,
  onManageTags,
  onSortChange,
  onSelectionChange,
  onNew,
  onImport,
  onClearSearch,
  onRetry,
  onRevealed,
  onToggleFavorite,
}: EntryListProps) {
  const m = useMessages();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const filterPopoverId = useId();
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [focusedEntryId, setFocusedEntryId] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_VIEWPORT_HEIGHT);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const pendingFocusEntryId = useRef<string | null>(null);
  const revealedToken = useRef<number | null>(null);

  const sortedIndexById = useMemo(
    () => new Map(entries.map((entry, index) => [entry.id, index])),
    [entries],
  );

  const knownTags = useMemo(
    () =>
      focusMode
        ? []
        : [...new Set(entries.flatMap((entry) => entry.tags))].sort((a, b) =>
            a.localeCompare(b, 'de'),
          ),
    [entries, focusMode],
  );
  // The popover holds every constraint but the types, which have their own menu.
  const popoverFilterCount =
    filters.tags.length + filters.security.length + (filters.folderId ? 1 : 0);
  const filterCount = filters.types.length + popoverFilterCount;
  const typeLabel =
    filters.types.length === 0
      ? m.entryList.allTypes
      : filters.types.length === 1
        ? m.entryTypes[filters.types[0] as EntryType]
        : m.entryList.typeCount(filters.types.length);
  const toggleType = (type: EntryType) =>
    onFiltersChange({
      ...filters,
      types: filters.types.includes(type)
        ? filters.types.filter((value) => value !== type)
        : [...filters.types, type],
    });
  const selectedSet = useMemo(() => new Set(selectedEntryIds), [selectedEntryIds]);
  const preferredFocusEntryId =
    focusedEntryId !== null && sortedIndexById.has(focusedEntryId)
      ? focusedEntryId
      : primaryEntryId !== null && sortedIndexById.has(primaryEntryId)
        ? primaryEntryId
        : (entries[0]?.id ?? null);
  // A list that could not be loaded has no count, and it is not an empty list.
  const countKnown = !loading && (error === null || entries.length > 0);
  // The batch bar lies over the list without moving it; the list grows below its last row
  // instead, so that every row can be scrolled above the bar.
  const bottomInset = toolbar !== undefined && selectedEntryIds.length > 0 ? BATCH_BAR_INSET : 0;
  const contentHeight = entries.length * ENTRY_ROW_HEIGHT + bottomInset;
  const maxScrollTop = Math.max(0, contentHeight - viewportHeight);
  const effectiveScrollTop = Math.min(scrollTop, maxScrollTop);

  const virtualRange = useMemo(() => {
    const firstVisibleIndex = Math.min(
      Math.max(0, entries.length - 1),
      Math.floor(effectiveScrollTop / ENTRY_ROW_HEIGHT),
    );
    const visibleRows = Math.ceil(viewportHeight / ENTRY_ROW_HEIGHT);
    const start = Math.max(0, firstVisibleIndex - VIRTUAL_OVERSCAN);
    const end = Math.min(entries.length, firstVisibleIndex + visibleRows + VIRTUAL_OVERSCAN);
    return { start, end };
  }, [effectiveScrollTop, entries.length, viewportHeight]);
  const preferredFocusIndex =
    preferredFocusEntryId === null ? undefined : sortedIndexById.get(preferredFocusEntryId);
  const rovingFocusEntryId =
    preferredFocusIndex !== undefined &&
    preferredFocusIndex >= virtualRange.start &&
    preferredFocusIndex < virtualRange.end
      ? preferredFocusEntryId
      : (entries[virtualRange.start]?.id ?? null);

  const scrollEntryIntoView = useCallback(
    (index: number) => {
      const list = listRef.current;
      if (!list) return;
      const currentScrollTop = list.scrollTop;
      const currentViewportHeight = (list.clientHeight || viewportHeight) - bottomInset;
      const rowTop = index * ENTRY_ROW_HEIGHT;
      const rowBottom = rowTop + ENTRY_ROW_HEIGHT;
      const nextScrollTop =
        rowTop < currentScrollTop
          ? rowTop
          : rowBottom > currentScrollTop + currentViewportHeight
            ? rowBottom - currentViewportHeight
            : currentScrollTop;
      if (nextScrollTop === currentScrollTop) return;
      list.scrollTop = nextScrollTop;
      window.requestAnimationFrame(() => setScrollTop(nextScrollTop));
    },
    [bottomInset, viewportHeight],
  );

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const updateViewportHeight = () => {
      setViewportHeight(list.clientHeight || FALLBACK_VIEWPORT_HEIGHT);
    };
    updateViewportHeight();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateViewportHeight);
      return () => window.removeEventListener('resize', updateViewportHeight);
    }
    const observer = new ResizeObserver(updateViewportHeight);
    observer.observe(list);
    return () => observer.disconnect();
  }, [entries.length]);

  useEffect(() => {
    // Compare the element's own position. When another list replaced the element, the state
    // still holds the position of the old one for this render, and a shorter list would be
    // moved to its end.
    const list = listRef.current;
    if (!list || list.scrollTop <= maxScrollTop) return;
    list.scrollTop = maxScrollTop;
  }, [maxScrollTop, scrollTop]);

  const listMounted = !loading && entries.length > 0;
  useLayoutEffect(() => {
    // Another list replaces the list element with the loading state. The new element starts at
    // the top without a scroll event, so the virtual window has to follow it; otherwise it keeps
    // rendering the rows of the old scroll position and the visible part of the list is empty.
    if (listMounted && listRef.current !== null) setScrollTop(listRef.current.scrollTop);
  }, [listMounted]);

  // A list mounted again (back from a tool view) starts at the top: it shows the selected row
  // once, as far as needed, and then leaves the position to the user.
  const mountScrolled = useRef(false);
  useLayoutEffect(() => {
    if (mountScrolled.current || !listMounted) return;
    mountScrolled.current = true;
    const index = primaryEntryId === null ? undefined : sortedIndexById.get(primaryEntryId);
    if (index !== undefined) scrollEntryIntoView(index);
  }, [listMounted, primaryEntryId, scrollEntryIntoView, sortedIndexById]);

  // The list scrolls to a row when the user picks one (showEntry) and for a reveal, never
  // because a list answer moved the selection.
  useLayoutEffect(() => {
    if (reveal === null || reveal.token === revealedToken.current) return;
    const index = sortedIndexById.get(reveal.entryId);
    if (index === undefined || listRef.current === null) return;
    revealedToken.current = reveal.token;
    scrollEntryIntoView(index);
    // The row's own focus handler then makes it the roving Tab stop.
    if (reveal.focus === true) pendingFocusEntryId.current = reveal.entryId;
    onRevealed(reveal.token);
  }, [onRevealed, reveal, scrollEntryIntoView, sortedIndexById]);

  useLayoutEffect(() => {
    const entryId = pendingFocusEntryId.current;
    if (entryId === null) return;
    const row = rowRefs.current.get(entryId);
    if (!row) return;
    row.focus();
    pendingFocusEntryId.current = null;
  });

  // The active entry (aria-current, the detail) and the checked set (aria-selected, the batch
  // bar) are separate: opening a row never checks it, checking a row never opens it.
  const showEntry = (entry: EntrySummary) => {
    setFocusedEntryId(entry.id);
    const index = sortedIndexById.get(entry.id);
    if (index !== undefined) scrollEntryIntoView(index);
  };

  /** Click and Enter: opens the row. The checked rows stay checked. */
  const activateEntry = (entry: EntrySummary) => {
    showEntry(entry);
    setSelectionAnchorId(entry.id);
    onSelectionChange(selectedEntryIds, entry.id);
  };

  /**
   * Checkbox, Space and Strg+click: checks or unchecks the row. Strg+click on a list without
   * checks also checks the open row, so that it extends the selection the user sees.
   */
  const toggleCheck = (entry: EntrySummary, seedWithActive: boolean) => {
    showEntry(entry);
    setSelectionAnchorId(entry.id);
    const base =
      seedWithActive &&
      selectedEntryIds.length === 0 &&
      primaryEntryId !== null &&
      sortedIndexById.has(primaryEntryId)
        ? [primaryEntryId]
        : selectedEntryIds;
    const next = base.includes(entry.id)
      ? base.filter((id) => id !== entry.id)
      : [...base, entry.id];
    onSelectionChange(next, primaryEntryId);
  };

  /** Umschalt+click and Umschalt+arrow: checks the rows from the anchor to this one. */
  const checkRange = (entry: EntrySummary, extend: boolean, fallbackAnchorId: string | null) => {
    showEntry(entry);
    const anchorId = selectionAnchorId ?? primaryEntryId ?? fallbackAnchorId;
    const anchorIndex = anchorId === null ? undefined : sortedIndexById.get(anchorId);
    const currentIndex = sortedIndexById.get(entry.id);
    if (anchorIndex === undefined || currentIndex === undefined) {
      toggleCheck(entry, false);
      return;
    }
    if (selectionAnchorId === null) setSelectionAnchorId(anchorId);
    const [start, end] =
      anchorIndex <= currentIndex ? [anchorIndex, currentIndex] : [currentIndex, anchorIndex];
    const rangeIds = entries.slice(start, end + 1).map((item) => item.id);
    const next = extend ? [...new Set([...selectedEntryIds, ...rangeIds])] : rangeIds;
    onSelectionChange(next, primaryEntryId);
  };

  const focusEntryAt = (index: number, checkFrom: string | null) => {
    const target = entries[index];
    if (target === undefined) return;
    setFocusedEntryId(target.id);
    pendingFocusEntryId.current = target.id;
    scrollEntryIntoView(index);
    if (checkFrom !== null) checkRange(target, false, checkFrom);
  };

  return (
    <section className="entry-list-panel" aria-label={m.entryList.label}>
      <header className="entry-list-panel__header">
        <div className="entry-list-panel__heading">
          {viewMenu === null ? (
            <h2 className="list-title">
              <span className="list-title__text">{title}</span>
            </h2>
          ) : (
            <MenuButton
              label={m.entryList.view(title)}
              className="list-title"
              trigger={
                <>
                  <span className="list-title__text">{title}</span>
                  <ChevronDown aria-hidden="true" />
                </>
              }
            >
              {viewMenu}
            </MenuButton>
          )}
          {countKnown && <span className="entry-count">{String(entries.length)}</span>}
        </div>
        <div className="entry-list-panel__tools">
          <MenuButton
            label={m.entryList.type(typeLabel)}
            iconOnly={filters.types.length === 0}
            className={`list-type-button${filters.types.length === 0 ? ' list-type-button--all' : ''}`}
            trigger={
              <>
                <Shapes aria-hidden="true" />
                <span>{typeLabel}</span>
              </>
            }
          >
            <MenuItemRadio
              checked={filters.types.length === 0}
              onSelect={() => onFiltersChange({ ...filters, types: [] })}
            >
              {m.entryList.allTypes}
            </MenuItemRadio>
            <MenuSeparator />
            {ENTRY_TYPES.map((type) => (
              <MenuItemCheckbox
                key={type}
                checked={filters.types.includes(type)}
                icon={<EntryTypeGlyph type={type} />}
                onSelect={() => toggleType(type)}
              >
                {m.entryTypes[type]}
              </MenuItemCheckbox>
            ))}
          </MenuButton>
          <IconButton
            ref={filterButtonRef}
            label={m.entryList.filter}
            active={popoverFilterCount > 0 || filtersOpen}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? filterPopoverId : undefined}
            onClick={() => setFiltersOpen((current) => !current)}
          >
            <ListFilter aria-hidden="true" />
            {popoverFilterCount > 0 && (
              <span className="icon-button__badge">{popoverFilterCount}</span>
            )}
          </IconButton>
          <FilterPopover
            open={filtersOpen}
            id={filterPopoverId}
            anchorRef={filterButtonRef}
            filters={filters}
            knownTags={knownTags}
            knownFolders={knownFolders}
            onChange={onFiltersChange}
            onClose={() => setFiltersOpen(false)}
            onSaveView={() => {
              setFiltersOpen(false);
              onSaveView();
            }}
            onManageTags={() => {
              setFiltersOpen(false);
              onManageTags();
            }}
          />
          <MenuButton
            iconOnly
            label={m.entryList.sort}
            className="icon-button"
            trigger={<ArrowUpDown aria-hidden="true" />}
          >
            {(
              [
                ...(section === 'recent' ? ['used' as const] : []),
                'updated',
                'title',
                'security',
              ] as SortMode[]
            ).map((value) => (
              <MenuItemRadio
                key={value}
                checked={sort === value}
                onSelect={() => onSortChange(value)}
              >
                {m.entryList.sortModes[value]}
              </MenuItemRadio>
            ))}
          </MenuButton>
        </div>
      </header>

      {filterCount > 0 && (
        <FilterChips filters={filters} knownFolders={knownFolders} onChange={onFiltersChange} />
      )}

      {error !== null && (
        <InlineNotice kind="error" title={m.entryList.loadFailed} detail={error}>
          {' '}
          <Button variant="ghost" onClick={onRetry}>
            {m.common.retry}
          </Button>
        </InlineNotice>
      )}
      {!countKnown ? (
        error === null && <SkeletonRows label={m.entryList.decrypting} />
      ) : entries.length === 0 ? (
        <ListEmptyState
          section={section}
          search={search}
          filterCount={filterCount}
          viewActive={viewActive}
          onClearSearch={onClearSearch}
          onClearFilters={() => onFiltersChange(NO_FILTERS)}
          onNew={onNew}
          onImport={onImport}
        />
      ) : (
        <div
          ref={listRef}
          className={`entry-list entry-list--virtual${selectedEntryIds.length > 0 ? ' entry-list--checking' : ''}`}
          role="listbox"
          aria-label={m.entryList.rows}
          aria-multiselectable="true"
          aria-busy={refreshing}
          style={{ '--list-row-height': `${String(ENTRY_ROW_HEIGHT)}px` } as CSSProperties}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        >
          <div className="entry-list__spacer" style={{ height: `${String(contentHeight)}px` }}>
            {entries.slice(virtualRange.start, virtualRange.end).map((entry, visibleIndex) => {
              const index = virtualRange.start + visibleIndex;
              return (
                <div
                  className={`entry-row ${primaryEntryId === entry.id ? 'is-primary' : ''} ${selectedSet.has(entry.id) ? 'is-selected' : ''}`}
                  role="option"
                  aria-selected={selectedSet.has(entry.id)}
                  aria-current={primaryEntryId === entry.id ? 'true' : undefined}
                  aria-posinset={index + 1}
                  aria-setsize={entries.length}
                  tabIndex={rovingFocusEntryId === entry.id ? 0 : -1}
                  key={entry.id}
                  style={{ transform: `translateY(${String(index * ENTRY_ROW_HEIGHT)}px)` }}
                  ref={(element) => {
                    if (element === null) rowRefs.current.delete(entry.id);
                    else rowRefs.current.set(entry.id, element);
                  }}
                  onFocus={() => setFocusedEntryId(entry.id)}
                  onClick={(event) => {
                    if (event.shiftKey) checkRange(entry, event.ctrlKey || event.metaKey, null);
                    else if (event.ctrlKey || event.metaKey) toggleCheck(entry, true);
                    else activateEntry(entry);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (
                      (event.ctrlKey || event.metaKey) &&
                      !event.altKey &&
                      event.key.toLowerCase() === 'a'
                    ) {
                      // Strg+A checks every row of the list; the open entry stays open.
                      event.preventDefault();
                      const all = entries.map((item) => item.id);
                      onSelectionChange(all, primaryEntryId);
                      setSelectionAnchorId(all[0] ?? null);
                      return;
                    }
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      activateEntry(entry);
                      return;
                    }
                    if (event.key === ' ') {
                      event.preventDefault();
                      if (event.shiftKey) checkRange(entry, true, null);
                      else toggleCheck(entry, false);
                      return;
                    }
                    const targetIndex =
                      event.key === 'ArrowDown'
                        ? Math.min(entries.length - 1, index + 1)
                        : event.key === 'ArrowUp'
                          ? Math.max(0, index - 1)
                          : event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? entries.length - 1
                              : null;
                    if (targetIndex === null) return;
                    event.preventDefault();
                    focusEntryAt(targetIndex, event.shiftKey ? entry.id : null);
                  }}
                >
                  {/* An option may not hold controls: check box and star are pointer
                      shortcuts only. The option itself carries the checked state
                      (aria-selected, Space), the detail its accessible star. */}
                  <span
                    className="entry-row__select"
                    aria-hidden="true"
                    title={m.entryList.select(entry.title)}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleCheck(entry, false);
                    }}
                  />
                  <EntryAvatar title={entry.title} />
                  <span className="entry-row__text">
                    <strong>{entry.title}</strong>
                    {!focusMode && <small>{entry.subtitle || m.entryTypes[entry.type]}</small>}
                  </span>
                  <SecurityStatus state={entry.securityState} />
                  <span
                    className={`icon-button favorite-toggle${entry.favorite ? ' is-on' : ''}`}
                    aria-hidden="true"
                    title={entry.favorite ? m.entryList.removeFavorite : m.entryList.addFavorite}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleFavorite(entry);
                    }}
                  >
                    <Star fill={entry.favorite ? 'currentColor' : 'none'} />
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {toolbar}
    </section>
  );
}

const NO_FILTERS: EntryFilters = { types: [], tags: [], folderId: null, security: [] };

/** Why the list is empty, and the way out: a search, filters, a view, a section or the vault. */
function ListEmptyState({
  section,
  search,
  filterCount,
  viewActive,
  onClearSearch,
  onClearFilters,
  onNew,
  onImport,
}: {
  section: WorkspaceSection;
  search: string;
  filterCount: number;
  viewActive: boolean;
  onClearSearch: () => void;
  onClearFilters: () => void;
  onNew: () => void;
  onImport: () => void;
}) {
  const m = useMessages();
  const clearFilters = (
    <Button variant={search.trim() === '' ? 'primary' : 'ghost'} onClick={onClearFilters}>
      {m.entryList.empty.clearFilters}
    </Button>
  );
  if (search.trim() !== '')
    return (
      <EmptyState
        title={m.entryList.empty.noMatches(search.trim())}
        description={m.entryList.empty.noMatchesHint}
        action={
          <Button variant="primary" onClick={onClearSearch}>
            {m.entryList.empty.clearSearch}
          </Button>
        }
        secondaryAction={filterCount > 0 && !viewActive ? clearFilters : undefined}
      />
    );
  if (viewActive)
    return (
      <EmptyState
        icon={<Shapes />}
        title={m.entryList.empty.viewTitle}
        description={m.entryList.empty.viewHint}
      />
    );
  if (filterCount > 0)
    return (
      <EmptyState
        icon={<ListFilter />}
        title={m.entryList.empty.filtersTitle}
        description={m.entryList.empty.filtersHint}
        action={clearFilters}
      />
    );
  if (section === 'favorites')
    return (
      <EmptyState
        icon={<Star />}
        title={m.entryList.empty.favoritesTitle}
        description={m.entryList.empty.favoritesHint}
      />
    );
  if (section === 'recent')
    return (
      <EmptyState
        icon={<History />}
        title={m.entryList.empty.recentTitle}
        description={m.entryList.empty.recentHint}
      />
    );
  if (section === 'trash')
    return (
      <EmptyState
        icon={<Trash2 />}
        title={m.entryList.empty.trashTitle}
        description={m.entryList.empty.trashHint}
      />
    );
  return (
    <EmptyState
      icon={<KeyRound />}
      title={m.entryList.empty.vaultTitle}
      description={m.entryList.empty.vaultHint}
      action={
        <Button variant="primary" icon={<Plus />} onClick={onNew}>
          {m.entryList.empty.create}
        </Button>
      }
      secondaryAction={
        <Button variant="ghost" icon={<Upload />} onClick={onImport}>
          {m.common.import}
        </Button>
      }
    />
  );
}

const STATUS_ICONS = { critical: OctagonX, warning: TriangleAlert } as const;

/**
 * The row's security state as an icon with its glossary label, only when it needs action
 * (Warnung, Kritisch). "Hinweis" (e.g. no second factor) applies to most entries; an icon on
 * nearly every row would say nothing. The filter, the detail and Sicherheit still show it.
 */
function SecurityStatus({ state }: { state: SecuritySeverity }) {
  const m = useMessages();
  if (state === 'good' || state === 'info') return <span className="entry-row__status" />;
  const Icon = STATUS_ICONS[state];
  const label = m.entryList.securityState(m.securityStates[state]);
  return (
    <span
      className={`entry-row__status entry-row__status--${state}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <Icon aria-hidden="true" />
    </span>
  );
}

function FilterPopover({
  open,
  id,
  anchorRef,
  filters,
  knownTags,
  knownFolders,
  onChange,
  onClose,
  onSaveView,
  onManageTags,
}: {
  open: boolean;
  id: string;
  anchorRef: RefObject<HTMLButtonElement | null>;
  filters: EntryFilters;
  knownTags: string[];
  knownFolders: Folder[];
  onChange: (filters: EntryFilters) => void;
  onClose: () => void;
  onSaveView: () => void;
  onManageTags: () => void;
}) {
  const m = useMessages();
  const toggleSecurity = (security: SecuritySeverity) => {
    onChange({
      ...filters,
      security: filters.security.includes(security)
        ? filters.security.filter((value) => value !== security)
        : [...filters.security, security],
    });
  };
  const toggleTag = (tag: string) => {
    onChange({
      ...filters,
      tags: filters.tags.includes(tag)
        ? filters.tags.filter((value) => value !== tag)
        : [...filters.tags, tag],
    });
  };

  return (
    <Popover
      open={open}
      id={id}
      anchorRef={anchorRef}
      onClose={onClose}
      label={m.entryList.filters.label}
      className="filter-popover"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => onChange({ ...filters, tags: [], folderId: null, security: [] })}
          >
            {m.entryList.filters.reset}
          </Button>
          <Button variant="ghost" onClick={onSaveView}>
            {m.entryList.filters.saveView}
          </Button>
        </>
      }
    >
      <fieldset>
        <legend>{m.entryList.filters.security}</legend>
        <div className="filter-chip-grid">
          {(['critical', 'warning', 'info', 'good'] as SecuritySeverity[]).map((value) => (
            <button
              type="button"
              aria-pressed={filters.security.includes(value)}
              className={filters.security.includes(value) ? 'is-active' : ''}
              key={value}
              onClick={() => toggleSecurity(value)}
            >
              {m.securityStates[value]}
            </button>
          ))}
        </div>
      </fieldset>
      {knownFolders.length > 0 && (
        <fieldset>
          <legend>{m.nav.folders}</legend>
          <select
            aria-label={m.nav.folders}
            value={filters.folderId ?? ''}
            onChange={(event) =>
              onChange({ ...filters, folderId: event.currentTarget.value || null })
            }
          >
            <option value="">{m.entryList.filters.allFolders}</option>
            {knownFolders.map((folder) => (
              <option value={folder.id} key={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </fieldset>
      )}
      <fieldset>
        <legend>{m.entryList.filters.tags}</legend>
        {knownTags.length > 0 && (
          <div className="filter-chip-grid">
            {knownTags.map((tag) => (
              <button
                type="button"
                aria-pressed={filters.tags.includes(tag)}
                className={filters.tags.includes(tag) ? 'is-active' : ''}
                key={tag}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="link-button" onClick={onManageTags}>
          {m.entryList.filters.manageTags}
        </button>
      </fieldset>
    </Popover>
  );
}

/** One removable chip per active constraint of the list, then "Alle zurücksetzen". */
function FilterChips({
  filters,
  knownFolders,
  onChange,
}: {
  filters: EntryFilters;
  knownFolders: Folder[];
  onChange: (filters: EntryFilters) => void;
}) {
  const m = useMessages();
  const chips: Array<{ key: string; label: string; remove: () => EntryFilters }> = [
    ...filters.types.map((type) => ({
      key: `type:${type}`,
      label: m.entryTypes[type],
      remove: () => ({ ...filters, types: filters.types.filter((value) => value !== type) }),
    })),
    ...filters.security.map((security) => ({
      key: `security:${security}`,
      label: m.securityStates[security],
      remove: () => ({
        ...filters,
        security: filters.security.filter((value) => value !== security),
      }),
    })),
    ...(filters.folderId === null
      ? []
      : [
          {
            key: 'folder',
            label:
              knownFolders.find((folder) => folder.id === filters.folderId)?.name ?? m.nav.folders,
            remove: () => ({ ...filters, folderId: null }),
          },
        ]),
    ...filters.tags.map((tag) => ({
      key: `tag:${tag}`,
      label: `#${tag}`,
      remove: () => ({ ...filters, tags: filters.tags.filter((value) => value !== tag) }),
    })),
  ];
  return (
    <div className="filter-chips" role="group" aria-label={m.entryList.filters.active}>
      {chips.map((chip) => (
        <button
          type="button"
          className="filter-chips__chip"
          key={chip.key}
          aria-label={m.entryList.filters.remove(chip.label)}
          title={m.entryList.filters.remove(chip.label)}
          onClick={() => onChange(chip.remove())}
        >
          <span>{chip.label}</span>
          <X aria-hidden="true" />
        </button>
      ))}
      <button
        type="button"
        className="link-button"
        onClick={() => onChange({ types: [], tags: [], folderId: null, security: [] })}
      >
        {m.entryList.filters.resetAll}
      </button>
    </div>
  );
}
