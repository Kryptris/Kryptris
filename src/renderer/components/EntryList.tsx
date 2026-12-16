import {
  ArrowUpDown,
  ChevronDown,
  Info,
  ListFilter,
  OctagonX,
  Plus,
  Shapes,
  Star,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';

import {
  ENTRY_TYPE_LABELS,
  ENTRY_TYPES,
  type EntrySummary,
  type EntryType,
  type Folder,
  type SecuritySeverity,
} from '../../shared/models';
import type { EntryFilters, WorkspaceSection } from '../types';
import { type ErrorDetail, SECURITY_STATE_LABELS } from '../utils';
import type { SortMode } from '../view-policy';
import { EntryAvatar, EntryTypeGlyph } from './EntryIcon';
import { MenuButton, MenuItemCheckbox, MenuItemRadio, MenuSeparator, Popover } from './Menu';
import { Button, EmptyState, IconButton, InlineNotice, LoadingState } from './ui';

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
  /** No rows for this list (yet). */
  loading: boolean;
  /** The rows on screen are being asked for again. They stay, and so does the scroll position. */
  refreshing: boolean;
  /** The last request for this list failed. Rows that were loaded before stay on screen. */
  error: ErrorDetail | null;
  /** Scrolls this row into view once per token, as soon as it is listed. */
  reveal: { entryId: string; token: number } | null;
  /** The row of this token has been scrolled into view. */
  onRevealed: (token: number) => void;
  knownFolders: Folder[];
  focusMode: boolean;
  toolbar?: ReactNode;
  onFiltersChange: (filters: EntryFilters) => void;
  /** Opens the dialog that saves the current view. */
  onSaveView: () => void;
  onManageTags: () => void;
  onSortChange: (sort: SortMode) => void;
  onSelectionChange: (entryIds: string[], primaryEntryId: string | null) => void;
  onNew: () => void;
  onRetry: () => void;
  onToggleFavorite: (entry: EntrySummary) => void;
}

/** The pitch of a list row: the virtual window, the scroll maths and the CSS use this one value. */
export const ENTRY_ROW_HEIGHT = 60;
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
  onRetry,
  onRevealed,
  onToggleFavorite,
}: EntryListProps) {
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
      ? 'Alle Typen'
      : filters.types.length === 1
        ? ENTRY_TYPE_LABELS[filters.types[0] as EntryType]
        : `${String(filters.types.length)} Typen`;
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
  const maxScrollTop = Math.max(0, entries.length * ENTRY_ROW_HEIGHT - viewportHeight);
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
      const currentViewportHeight = list.clientHeight || viewportHeight;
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
    [viewportHeight],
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

  // The list scrolls to a row when the user picks one (selectEntry) and for a reveal, never
  // because a list answer moved the selection.
  useLayoutEffect(() => {
    if (reveal === null || reveal.token === revealedToken.current) return;
    const index = sortedIndexById.get(reveal.entryId);
    if (index === undefined || listRef.current === null) return;
    revealedToken.current = reveal.token;
    scrollEntryIntoView(index);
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

  const selectEntry = (
    entry: EntrySummary,
    options: { toggle: boolean; range: boolean } = { toggle: false, range: false },
  ) => {
    setFocusedEntryId(entry.id);
    const currentIndex = sortedIndexById.get(entry.id);
    if (currentIndex !== undefined) scrollEntryIntoView(currentIndex);
    if (options.range && selectionAnchorId !== null) {
      const anchorIndex = sortedIndexById.get(selectionAnchorId);
      if (anchorIndex !== undefined && currentIndex !== undefined) {
        const [start, end] =
          anchorIndex <= currentIndex ? [anchorIndex, currentIndex] : [currentIndex, anchorIndex];
        const rangeIds = entries.slice(start, end + 1).map((item) => item.id);
        const next = options.toggle ? [...new Set([...selectedEntryIds, ...rangeIds])] : rangeIds;
        onSelectionChange(next, entry.id);
        return;
      }
    }
    setSelectionAnchorId(entry.id);
    if (options.toggle) {
      const next = selectedSet.has(entry.id)
        ? selectedEntryIds.filter((id) => id !== entry.id)
        : [...selectedEntryIds, entry.id];
      onSelectionChange(next, next.includes(entry.id) ? entry.id : (next[0] ?? null));
      return;
    }
    onSelectionChange([entry.id], entry.id);
  };

  const focusEntryAt = (index: number, selectRange: boolean) => {
    const target = entries[index];
    if (target === undefined) return;
    setFocusedEntryId(target.id);
    pendingFocusEntryId.current = target.id;
    scrollEntryIntoView(index);
    if (selectRange) selectEntry(target, { toggle: false, range: true });
  };

  return (
    <section className="entry-list-panel" aria-label="Eintragsliste">
      <header className="entry-list-panel__header">
        <div className="entry-list-panel__heading">
          {viewMenu === null ? (
            <h2 className="list-title">
              <span className="list-title__text">{title}</span>
            </h2>
          ) : (
            <MenuButton
              label={`Ansicht: ${title}`}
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
            label={`Typ: ${typeLabel}`}
            className="list-type-button"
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
              Alle Typen
            </MenuItemRadio>
            <MenuSeparator />
            {ENTRY_TYPES.map((type) => (
              <MenuItemCheckbox
                key={type}
                checked={filters.types.includes(type)}
                icon={<EntryTypeGlyph type={type} />}
                onSelect={() => toggleType(type)}
              >
                {ENTRY_TYPE_LABELS[type]}
              </MenuItemCheckbox>
            ))}
          </MenuButton>
          <IconButton
            ref={filterButtonRef}
            label="Einträge filtern"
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
            label="Sortierung ändern"
            className="icon-button"
            trigger={<ArrowUpDown aria-hidden="true" />}
          >
            {(
              [
                ...(section === 'recent' ? [['used', 'Zuletzt verwendet']] : []),
                ['updated', 'Zuletzt geändert'],
                ['title', 'Titel A–Z'],
                ['security', 'Sicherheitszustand'],
              ] as Array<[SortMode, string]>
            ).map(([value, label]) => (
              <MenuItemRadio
                key={value}
                checked={sort === value}
                onSelect={() => onSortChange(value)}
              >
                {label}
              </MenuItemRadio>
            ))}
          </MenuButton>
        </div>
      </header>

      {filterCount > 0 && (
        <FilterChips filters={filters} knownFolders={knownFolders} onChange={onFiltersChange} />
      )}

      {toolbar}

      {error !== null && (
        <InlineNotice kind="error" title="Einträge konnten nicht geladen werden" detail={error}>
          {' '}
          <Button variant="ghost" onClick={onRetry}>
            Erneut versuchen
          </Button>
        </InlineNotice>
      )}
      {!countKnown ? (
        error === null && <LoadingState label="Einträge werden entschlüsselt …" />
      ) : entries.length === 0 ? (
        <EmptyState
          title={section === 'trash' ? 'Papierkorb ist leer' : 'Keine Einträge gefunden'}
          description={
            filterCount > 0
              ? 'Passe deine Filter an oder setze sie zurück.'
              : section === 'trash'
                ? 'Gelöschte Einträge erscheinen hier und können wiederhergestellt werden.'
                : 'Lege deinen ersten sicheren Eintrag in diesem Tresor an.'
          }
          action={
            section !== 'trash' && filterCount === 0 ? (
              <Button variant="primary" icon={<Plus />} onClick={onNew}>
                Neuer Eintrag
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div
          ref={listRef}
          className="entry-list entry-list--virtual"
          role="listbox"
          aria-label="Tresoreinträge"
          aria-multiselectable="true"
          aria-busy={refreshing}
          style={{ '--list-row-height': `${String(ENTRY_ROW_HEIGHT)}px` } as CSSProperties}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        >
          <div
            className="entry-list__spacer"
            style={{ height: `${String(entries.length * ENTRY_ROW_HEIGHT)}px` }}
          >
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
                  onClick={(event) =>
                    selectEntry(entry, {
                      toggle: event.ctrlKey || event.metaKey,
                      range: event.shiftKey,
                    })
                  }
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (
                      (event.ctrlKey || event.metaKey) &&
                      !event.altKey &&
                      event.key.toLowerCase() === 'a'
                    ) {
                      // Strg+A selects every row of the list; the first one is opened.
                      event.preventDefault();
                      const all = entries.map((item) => item.id);
                      onSelectionChange(all, all[0] ?? null);
                      setSelectionAnchorId(all[0] ?? null);
                      return;
                    }
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      selectEntry(entry, {
                        toggle: event.ctrlKey || event.metaKey,
                        range: event.shiftKey,
                      });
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
                    focusEntryAt(targetIndex, event.shiftKey);
                  }}
                >
                  <input
                    type="checkbox"
                    className="entry-row__select"
                    tabIndex={-1}
                    aria-label={`${entry.title} auswählen`}
                    checked={selectedSet.has(entry.id)}
                    onChange={() => selectEntry(entry, { toggle: true, range: false })}
                    onClick={(event) => event.stopPropagation()}
                  />
                  <EntryAvatar title={entry.title} />
                  <span className="entry-row__text">
                    <strong>{entry.title}</strong>
                    {!focusMode && <small>{entry.subtitle || ENTRY_TYPE_LABELS[entry.type]}</small>}
                  </span>
                  <SecurityStatus state={entry.securityState} />
                  <IconButton
                    label={entry.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                    className={entry.favorite ? 'favorite-toggle is-on' : 'favorite-toggle'}
                    tabIndex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleFavorite(entry);
                    }}
                  >
                    <Star fill={entry.favorite ? 'currentColor' : 'none'} />
                  </IconButton>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

const STATUS_ICONS = { critical: OctagonX, warning: TriangleAlert, info: Info } as const;

/** The row's security state as an icon with its glossary label; nothing when it is "Sicher". */
function SecurityStatus({ state }: { state: SecuritySeverity }) {
  if (state === 'good') return <span className="entry-row__status" />;
  const Icon = STATUS_ICONS[state];
  const label = `Sicherheitszustand: ${SECURITY_STATE_LABELS[state]}`;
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
      label="Filter"
      className="filter-popover"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => onChange({ ...filters, tags: [], folderId: null, security: [] })}
          >
            Zurücksetzen
          </Button>
          <Button variant="ghost" onClick={onSaveView}>
            Ansicht speichern …
          </Button>
        </>
      }
    >
      <fieldset>
        <legend>Sicherheitszustand</legend>
        <div className="filter-chip-grid">
          {(['critical', 'warning', 'info', 'good'] as SecuritySeverity[]).map((value) => (
            <button
              type="button"
              aria-pressed={filters.security.includes(value)}
              className={filters.security.includes(value) ? 'is-active' : ''}
              key={value}
              onClick={() => toggleSecurity(value)}
            >
              {SECURITY_STATE_LABELS[value]}
            </button>
          ))}
        </div>
      </fieldset>
      {knownFolders.length > 0 && (
        <fieldset>
          <legend>Ordner</legend>
          <select
            aria-label="Ordner"
            value={filters.folderId ?? ''}
            onChange={(event) =>
              onChange({ ...filters, folderId: event.currentTarget.value || null })
            }
          >
            <option value="">Alle Ordner</option>
            {knownFolders.map((folder) => (
              <option value={folder.id} key={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </fieldset>
      )}
      <fieldset>
        <legend>Tags</legend>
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
          Tags verwalten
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
  const chips: Array<{ key: string; label: string; remove: () => EntryFilters }> = [
    ...filters.types.map((type) => ({
      key: `type:${type}`,
      label: ENTRY_TYPE_LABELS[type],
      remove: () => ({ ...filters, types: filters.types.filter((value) => value !== type) }),
    })),
    ...filters.security.map((security) => ({
      key: `security:${security}`,
      label: SECURITY_STATE_LABELS[security],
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
            label: knownFolders.find((folder) => folder.id === filters.folderId)?.name ?? 'Ordner',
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
    <div className="filter-chips" role="group" aria-label="Aktive Filter">
      {chips.map((chip) => (
        <button
          type="button"
          className="filter-chips__chip"
          key={chip.key}
          aria-label={`Filter ${chip.label} entfernen`}
          title={`Filter ${chip.label} entfernen`}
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
        Alle zurücksetzen
      </button>
    </div>
  );
}
