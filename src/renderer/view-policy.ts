import type {
  EntryListQuery,
  EntrySummary,
  EntryView,
  SecuritySeverity,
  SmartViewKind,
} from '../shared/models';
import { normalizeTagKey, normalizeTagName } from '../shared/tags';
import type { EntryFilters } from './types';

/**
 * View rules of the entry list: pure functions, no React, no module state (nothing here outlives
 * a lock). The workspace owns the state; this file decides what a list response, a saved entry
 * or a changed tag or folder does to the displayed order, the selection and the filters.
 */

/** 'used' orders "Zuletzt verwendet": the most recent use first, ties by title. */
export type SortMode = 'title' | 'updated' | 'security' | 'used';

const SEVERITY_ORDER: Record<SecuritySeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
  good: 3,
};

/** The order the list shows. Everything that says "first" or "neighbour" means this order. */
export function sortEntries(entries: readonly EntrySummary[], sort: SortMode): EntrySummary[] {
  const values = [...entries];
  values.sort((left, right) => {
    if (sort === 'title') return left.title.localeCompare(right.title, 'de');
    if (sort === 'used') {
      return usedTime(right) - usedTime(left) || left.title.localeCompare(right.title, 'de');
    }
    if (sort === 'security') {
      return SEVERITY_ORDER[left.securityState] - SEVERITY_ORDER[right.securityState];
    }
    return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  });
  return values;
}

/** Never used sorts last. */
function usedTime(entry: EntrySummary): number {
  return entry.lastUsedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(entry.lastUsedAt);
}

/** Two queries with the same key ask main the same question. */
export function entryQueryKey(query: EntryListQuery): string {
  return JSON.stringify([
    query.vaultId,
    query.view,
    query.search,
    query.types,
    query.tags,
    query.folderId,
    query.security,
    query.smartView ?? null,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Selection

export interface EntrySelection {
  entryIds: string[];
  primaryEntryId: string | null;
}

export interface SelectionOutcome {
  selection: EntrySelection;
  /** The primary entry was asked for by `reveal` and is in the list: scroll it into view. */
  reveal: boolean;
  /** `reveal` was given and none of its entries is in the list. The selection is unchanged. */
  missing: boolean;
}

/**
 * The checked set for revealed entries: an import (several entries) stays checked for a batch
 * action; one saved or opened entry is only the open entry.
 */
export const revealedChecks = (entryIds: readonly string[]): string[] =>
  entryIds.length > 1 ? [...entryIds] : [];

/**
 * Called once per accepted list response, with the displayed order before and after.
 *  1. reveal (saved, opened or imported entries): open the first listed one and check the
 *     listed ones when several were revealed (see `revealedChecks`); if none of them is
 *     listed, report `missing` and leave the selection alone.
 *  2. the primary entry is still listed: it stays. Checked ids that left the list are dropped;
 *     if the primary entry left but checked ids remain, the first of them becomes primary.
 *  3. another list (different query, or the first rows at all) without the primary entry: the
 *     first displayed entry.
 *  4. the same list and the primary entry left it: its neighbour in the displayed order.
 *  5. the same list and no entry was open: none is opened; checked ids stay checked.
 * An entry selected by rule 3 or 4 is the open entry only (primaryEntryId); the multi-selection
 * (checkboxes, batch toolbar) is set by the user and by reveal, never by a list response.
 */
export function reconcileSelection(input: {
  previousOrder: readonly string[];
  nextOrder: readonly string[];
  selection: EntrySelection;
  reveal: readonly string[] | null;
  sameList: boolean;
}): SelectionOutcome {
  const { previousOrder, nextOrder, selection, reveal, sameList } = input;
  const listed = new Set(nextOrder);

  if (reveal !== null && reveal.length > 0) {
    const present = reveal.filter((entryId) => listed.has(entryId));
    if (present.length === 0) return { selection, reveal: false, missing: true };
    return {
      selection: {
        entryIds: reveal.length > 1 ? present : [],
        primaryEntryId: present[0] ?? null,
      },
      reveal: true,
      missing: false,
    };
  }

  const kept = selection.entryIds.filter((entryId) => listed.has(entryId));
  const primary = selection.primaryEntryId;
  if (primary !== null && listed.has(primary)) {
    return {
      selection: { entryIds: kept, primaryEntryId: primary },
      reveal: false,
      missing: false,
    };
  }
  if (kept.length > 0 && primary !== null) {
    return {
      selection: { entryIds: kept, primaryEntryId: kept[0] ?? null },
      reveal: false,
      missing: false,
    };
  }
  if (!sameList) {
    return {
      selection: { entryIds: kept, primaryEntryId: nextOrder[0] ?? null },
      reveal: false,
      missing: false,
    };
  }
  if (primary === null) {
    return { selection: { entryIds: kept, primaryEntryId: null }, reveal: false, missing: false };
  }
  return {
    selection: {
      entryIds: kept,
      primaryEntryId: neighbourAfterRemoval(previousOrder, listed, primary),
    },
    reveal: false,
    missing: false,
  };
}

/** The next listed entry after the removed one in the old displayed order, else the previous. */
export function neighbourAfterRemoval(
  previousOrder: readonly string[],
  listed: ReadonlySet<string>,
  removedEntryId: string,
): string | null {
  const index = previousOrder.indexOf(removedEntryId);
  if (index < 0) return null;
  for (let next = index + 1; next < previousOrder.length; next += 1) {
    const candidate = previousOrder[next]!;
    if (listed.has(candidate)) return candidate;
  }
  for (let previous = index - 1; previous >= 0; previous -= 1) {
    const candidate = previousOrder[previous]!;
    if (listed.has(candidate)) return candidate;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// "The saved entry must be visible": which parts of the view can hide an entry

/** The view state a list query is built from. */
export interface ListView {
  section: EntryView;
  search: string;
  filters: EntryFilters;
  smartView: SmartViewKind | null;
}

/**
 * One conjunct of main's list filter (entry-view-service.ts listAsync). An entry is listed iff
 * it passes every active constraint, so the constraints that hide an entry are exactly those it
 * fails alone.
 */
export type ViewConstraint =
  | { kind: 'section' }
  | { kind: 'search' }
  | { kind: 'types' }
  | { kind: 'tag'; tag: string }
  | { kind: 'folder' }
  | { kind: 'security' }
  | { kind: 'smartView' };

export function activeConstraints(view: ListView): ViewConstraint[] {
  const constraints: ViewConstraint[] = [];
  if (view.section !== 'all') constraints.push({ kind: 'section' });
  if (view.search.trim().length > 0) constraints.push({ kind: 'search' });
  if (view.filters.types.length > 0) constraints.push({ kind: 'types' });
  for (const tag of view.filters.tags) constraints.push({ kind: 'tag', tag });
  if (view.filters.folderId !== null) constraints.push({ kind: 'folder' });
  if (view.filters.security.length > 0) constraints.push({ kind: 'security' });
  if (view.smartView !== null) constraints.push({ kind: 'smartView' });
  return constraints;
}

const NO_FILTERS: EntryFilters = { types: [], tags: [], folderId: null, security: [] };

export function toListQuery(vaultId: string, view: ListView): EntryListQuery {
  return {
    vaultId,
    search: view.search,
    view: view.section,
    types: view.filters.types,
    tags: view.filters.tags,
    folderId: view.filters.folderId,
    security: view.filters.security,
    smartView: view.smartView,
  };
}

/** The query that applies only this constraint: the entry is in its result iff it passes it. */
export function isolateConstraint(
  vaultId: string,
  view: ListView,
  constraint: ViewConstraint,
): EntryListQuery {
  const only: ListView = { section: 'all', search: '', filters: NO_FILTERS, smartView: null };
  switch (constraint.kind) {
    case 'section':
      return toListQuery(vaultId, { ...only, section: view.section });
    case 'search':
      return toListQuery(vaultId, { ...only, search: view.search });
    case 'types':
      return toListQuery(vaultId, {
        ...only,
        filters: { ...NO_FILTERS, types: view.filters.types },
      });
    case 'tag':
      return toListQuery(vaultId, { ...only, filters: { ...NO_FILTERS, tags: [constraint.tag] } });
    case 'folder':
      return toListQuery(vaultId, {
        ...only,
        filters: { ...NO_FILTERS, folderId: view.filters.folderId },
      });
    case 'security':
      return toListQuery(vaultId, {
        ...only,
        filters: { ...NO_FILTERS, security: view.filters.security },
      });
    case 'smartView':
      return toListQuery(vaultId, { ...only, smartView: view.smartView });
  }
}

/**
 * Smart views that are worked through ("Ohne 2FA", "Rotation fällig"): an entry the user fixes
 * leaves them, and the user goes on with the next one.
 */
export const WORK_QUEUE_VIEWS: readonly SmartViewKind[] = ['without-two-factor', 'rotation-due'];

/** `clear`: the constraints to clear so the saved entry is shown. `leftQueue`: the entry to select. */
export type HiddenSaveOutcome = { clear: ViewConstraint[] } | { leftQueue: string | null };

/**
 * A saved entry is not in the list of `view`; `hiders` are the constraints it fails alone.
 * An edited entry that fails a work-queue view has left the queue: nothing is cleared (not the
 * queue, not a search, not a filter), and its neighbour in the order displayed when it was saved
 * is selected. Everything else, a new entry included, clears exactly the hiders.
 */
export function hiddenSaveOutcome(input: {
  view: ListView;
  hiders: readonly ViewConstraint[];
  edit: boolean;
  entryId: string;
  orderAtSave: readonly string[];
  listed: ReadonlySet<string>;
}): HiddenSaveOutcome {
  const { view, hiders } = input;
  const leftQueue =
    input.edit &&
    view.smartView !== null &&
    WORK_QUEUE_VIEWS.includes(view.smartView) &&
    hiders.some((hider) => hider.kind === 'smartView');
  if (!leftQueue) return { clear: [...hiders] };
  return { leftQueue: neighbourAfterRemoval(input.orderAtSave, input.listed, input.entryId) };
}

/** Clears exactly the given constraints and nothing else. */
export function withoutConstraints(view: ListView, hiders: readonly ViewConstraint[]): ListView {
  let next = view;
  for (const hider of hiders) {
    switch (hider.kind) {
      case 'section':
        next = { ...next, section: 'all' };
        break;
      case 'search':
        next = { ...next, search: '' };
        break;
      case 'types':
        next = { ...next, filters: { ...next.filters, types: [] } };
        break;
      case 'tag':
        next = {
          ...next,
          filters: {
            ...next.filters,
            tags: next.filters.tags.filter(
              (tag) => normalizeTagKey(tag) !== normalizeTagKey(hider.tag),
            ),
          },
        };
        break;
      case 'folder':
        next = { ...next, filters: { ...next.filters, folderId: null } };
        break;
      case 'security':
        next = { ...next, filters: { ...next.filters, security: [] } };
        break;
      case 'smartView':
        next = { ...next, smartView: null };
        break;
    }
  }
  return next;
}

// ---------------------------------------------------------------------------------------------
// Filters follow what they filter on

export type FilterSubjectChange =
  | { kind: 'tag-renamed'; from: string; to: string }
  | { kind: 'tags-merged'; from: readonly string[]; to: string }
  | { kind: 'tag-deleted'; tag: string }
  | { kind: 'folder-deleted'; folderId: string }
  | { kind: 'vault-changed' };

/**
 * rename -> the filter follows the new name; merge -> the target; delete -> the filter is
 * dropped; another vault -> tags and folder (they belong to a vault) are dropped, the rest stays.
 * Returns the same object when nothing changes.
 */
export function followFilterSubject(
  filters: EntryFilters,
  change: FilterSubjectChange,
): EntryFilters {
  switch (change.kind) {
    case 'tag-renamed':
      return replaceTags(filters, [change.from], change.to);
    case 'tags-merged':
      return replaceTags(filters, change.from, change.to);
    case 'tag-deleted':
      return replaceTags(filters, [change.tag], null);
    case 'folder-deleted':
      return filters.folderId === change.folderId ? { ...filters, folderId: null } : filters;
    case 'vault-changed':
      return filters.tags.length === 0 && filters.folderId === null
        ? filters
        : { ...filters, tags: [], folderId: null };
  }
}

function replaceTags(
  filters: EntryFilters,
  from: readonly string[],
  to: string | null,
): EntryFilters {
  const fromKeys = new Set(from.map(normalizeTagKey));
  if (!filters.tags.some((tag) => fromKeys.has(normalizeTagKey(tag)))) return filters;
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const tag of filters.tags) {
    const replaced = fromKeys.has(normalizeTagKey(tag)) ? to : tag;
    if (replaced === null) continue;
    const name = normalizeTagName(replaced);
    const key = normalizeTagKey(name);
    if (name.length === 0 || seen.has(key)) continue;
    seen.add(key);
    tags.push(replaced === tag ? tag : name);
  }
  return { ...filters, tags };
}
