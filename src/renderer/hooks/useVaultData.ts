import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import type {
  EntryDetail,
  EntryListQuery,
  EntrySummary,
  Folder,
  SavedView,
  SecurityReport,
  TagSummary,
  VaultChangedEvent,
  VaultChangeKind,
} from '../../shared/models';
import {
  createLatestResource,
  type LatestResource,
  type ResourceTarget,
  type SettledResource,
} from '../data/latest-resource';
import { useLanguage } from '../i18n';
import type { Notify } from '../types';
import { describeError, type ErrorDetail } from '../utils';
import { entryQueryKey } from '../view-policy';

/** What is on screen right now. Derived from view state during render, never stored twice. */
export interface VaultDataInput {
  vaultId: string | null;
  /** null while no entry list is on screen (tool views): no list is requested then. */
  query: EntryListQuery | null;
  /**
   * The search box differs from `query.search` (the debounce is running). Nothing is requested,
   * and an answer that arrives now is for a search the user has already left.
   */
  searchPending: boolean;
  /** The open entry; null outside the entry sections and while nothing is selected. */
  detailEntryId: string | null;
  /** The lifecycle overview is on screen. */
  overviewVisible: boolean;
  notify: Notify;
}

export interface VaultData {
  /** The rows that answer the current query, however fresh; none for another query. */
  entries: EntrySummary[];
  /** No rows for the current query (yet). A refresh of the same query is NOT loading. */
  entriesLoading: boolean;
  /** The last answer for the list is for the current query at the current revision. */
  entriesFresh: boolean;
  /** Set while that current answer is a failure. The view shows it in place; nothing is toasted. */
  entriesError: ErrorDetail | null;
  /** Identity of the last accepted answer for the list. */
  entriesVersion: object | null;
  detail: EntryDetail | null;
  /** No detail for the open entry (yet). A refresh of the same entry is NOT loading. */
  detailLoading: boolean;
  /** Set while the current answer for the open entry is a failure, as `entriesError`. */
  detailError: ErrorDetail | null;
  folders: Folder[];
  tags: TagSummary[];
  savedViews: SavedView[];
  /** Set while the current answer for folders, tags or saved views is a failure. */
  foldersError: ErrorDetail | null;
  tagsError: ErrorDetail | null;
  savedViewsError: ErrorDetail | null;
  /** Asks again for folders, tags and saved views. */
  retryLookups: () => void;
  overview: SecurityReport | null;
  /** No report for the current vault yet. A refresh of the same vault is NOT loading. */
  overviewLoading: boolean;
  /** Set while the current answer for the overview is a failure; `overview` may be an older one. */
  overviewError: ErrorDetail | null;
  /** Asks again for the overview (its "Erneut versuchen"). */
  retryOverview: () => void;
  /** Asks again for the list and the open entry (the user's own "Aktualisieren"). */
  refresh: () => void;
  /** The view as of the last commit, for a handler that continues after an await. */
  current: () => { vaultId: string | null; detailEntryId: string | null; queryKey: string | null };
  /**
   * For a handler that changes the view after its own write (show the saved entry, follow a
   * renamed tag): until the returned function is called, announced changes wait, so that the
   * refresh they cause is built from the view the handler leaves behind and never from the one
   * before. Requests caused by the view itself are not held back. Releasing twice is harmless.
   */
  holdRefresh: () => () => void;
}

/** The revision of the last event of each kind main announced for one vault. */
type Revisions = Record<VaultChangeKind, number>;

interface Targets {
  vaultId: string | null;
  detailEntryId: string | null;
  list: ResourceTarget<EntryListQuery> | null;
  detail: ResourceTarget<{ vaultId: string; entryId: string }> | null;
  folders: ResourceTarget<string> | null;
  tags: ResourceTarget<string> | null;
  savedViews: ResourceTarget<string> | null;
  overview: ResourceTarget<string> | null;
}

type Slot<Value> = SettledResource<Value> | null;

const NO_REVISIONS: Revisions = { content: 0, entries: 0, usage: 0, views: 0 };

function recordChanges(
  revisions: ReadonlyMap<string, Revisions>,
  events: readonly VaultChangedEvent[],
): ReadonlyMap<string, Revisions> {
  const next = new Map(revisions);
  for (const event of events) {
    next.set(event.vaultId, {
      ...(next.get(event.vaultId) ?? NO_REVISIONS),
      [event.kind]: event.revision,
    });
  }
  return next;
}
const EMPTY_ENTRIES: EntrySummary[] = [];
const EMPTY_FOLDERS: Folder[] = [];
const EMPTY_TAGS: TagSummary[] = [];
const EMPTY_VIEWS: SavedView[] = [];

/** The value that answers the target's key, however fresh; nothing for another key. */
function valueFor<Value>(
  slot: Slot<Value>,
  target: ResourceTarget<unknown> | null,
): Value | undefined {
  return slot !== null && target !== null && slot.key === target.key ? slot.value : undefined;
}

/** The last answer for the target's key, if it was a failure: shown until an answer succeeds. */
function currentError(
  slot: Slot<unknown>,
  target: ResourceTarget<unknown> | null,
): ErrorDetail | null {
  return slot !== null && target !== null && slot.key === target.key && slot.error !== null
    ? describeError(slot.error)
    : null;
}

/**
 * The one refresh path for what the workspace reads from a vault. Every resource follows a target
 * that is derived from the current view state and from the revisions main announced; no handler
 * asks for a reload. A request is built from the target read at the moment it starts, and an
 * answer is used only if it still fits the target read at the moment it arrives.
 */
export function useVaultData(input: VaultDataInput): VaultData {
  const { vaultId, query, searchPending, detailEntryId, overviewVisible, notify } = input;
  // Every event is recorded, for every vault: without the one for a vault that is not on screen,
  // an answer requested before that change would pass as current after switching back to it.
  const [revisions, setRevisions] = useState<ReadonlyMap<string, Revisions>>(() => new Map());
  const [manual, setManual] = useState(0);
  const [overviewRetry, setOverviewRetry] = useState(0);
  const [lookupRetry, setLookupRetry] = useState(0);
  const [list, setList] = useState<Slot<EntrySummary[]>>(null);
  const [detail, setDetail] = useState<Slot<EntryDetail>>(null);
  const [folders, setFolders] = useState<Slot<Folder[]>>(null);
  const [tags, setTags] = useState<Slot<TagSummary[]>>(null);
  const [savedViews, setSavedViews] = useState<Slot<SavedView[]>>(null);
  const [overview, setOverview] = useState<Slot<SecurityReport>>(null);

  const revision = (vaultId === null ? undefined : revisions.get(vaultId)) ?? NO_REVISIONS;
  // Main writes the subtitles, field labels and findings in the current language (ADR 0013): a
  // switch asks for them again, like a write. Folders, tags and saved views are the user's text.
  const language = useLanguage();
  // Entries, their details and the overview change with every content write; folders, tags and
  // saved views only with a `content` change, which main announces when those may have changed.
  const entryRevision = `${String(revision.content)}.${String(revision.entries)}.${language}`;
  const vaultScoped = (token: string): ResourceTarget<string> | null =>
    vaultId === null ? null : { key: vaultId, token, args: vaultId };
  const listTarget: ResourceTarget<EntryListQuery> | null =
    query === null
      ? null
      : {
          key: entryQueryKey(query),
          // Only "Zuletzt verwendet" depends on when an entry was last used.
          token: `${entryRevision}|${query.view === 'recent' ? String(revision.usage) : ''}|${String(manual)}${searchPending ? '|typing' : ''}`,
          args: query,
          deferred: searchPending,
        };
  const listSettled =
    listTarget === null ||
    (list !== null && list.key === listTarget.key && list.token === listTarget.token);
  const detailKey =
    vaultId === null || detailEntryId === null ? null : `${vaultId}\n${detailEntryId}`;
  const detailTarget: Targets['detail'] =
    vaultId === null || detailEntryId === null || detailKey === null
      ? null
      : {
          key: detailKey,
          token: `${entryRevision}|${String(manual)}`,
          args: { vaultId, entryId: detailEntryId },
          // A refresh of the open entry waits for the list of the same revision: the entry may
          // have left the list, and then the selection moves on before anything is asked for
          // it. An entry that is not shown yet is never held back.
          deferred: !listSettled && detail?.key === detailKey && detail.value !== undefined,
        };
  // A decrypted entry is kept only while it is open: not in tool views, not with nothing selected.
  if (detailTarget === null && detail !== null) setDetail(null);
  const targets: Targets = {
    vaultId,
    detailEntryId,
    list: listTarget,
    detail: detailTarget,
    folders: vaultScoped(`${String(revision.content)}|${String(lookupRetry)}`),
    tags: vaultScoped(`${String(revision.content)}|${String(lookupRetry)}`),
    // Saved views are profile data: their own writes are announced as `views`, and a content
    // change can invalidate the folder or the tags a view refers to.
    savedViews: vaultScoped(
      `${String(revision.content)}|${String(revision.views)}|${String(lookupRetry)}`,
    ),
    overview: overviewVisible ? vaultScoped(`${entryRevision}|${String(overviewRetry)}`) : null,
  };

  const targetsRef = useRef(targets);
  const notifyRef = useRef(notify);
  const resourcesRef = useRef<LatestResource[]>([]);
  const detailResourceRef = useRef<LatestResource | null>(null);
  const holdsRef = useRef(0);
  const heldChangesRef = useRef<VaultChangedEvent[]>([]);

  // After every commit the current targets are published and every resource makes sure that a
  // request for its target is settled or on the way. Nothing else starts a request.
  useLayoutEffect(() => {
    targetsRef.current = targets;
    notifyRef.current = notify;
    // The dropped detail is asked for again when an entry is opened again.
    if (targets.detail === null) detailResourceRef.current?.forget();
    for (const resource of resourcesRef.current) resource.ensure();
  });

  useEffect(() => {
    // `failureTitle` is null for what the view shows as failed in place. Otherwise a failure is
    // toasted when it starts, not again for every refresh that fails the same way after it.
    const settle = <Value>(
      set: Dispatch<SetStateAction<Slot<Value>>>,
      failureTitle: string | null,
    ): ((next: SettledResource<Value>) => void) => {
      let failing = false;
      return (next) => {
        if (next.error !== null && failureTitle !== null && !failing) {
          notifyRef.current('error', failureTitle, describeError(next.error));
        }
        failing = next.error !== null;
        // A failed refresh keeps the value it could not replace.
        set((previous) =>
          next.error !== null && previous !== null && previous.key === next.key
            ? { ...next, value: previous.value }
            : next,
        );
      };
    };
    const detailResource = createLatestResource({
      target: () => targetsRef.current.detail,
      fetch: (args: { vaultId: string; entryId: string }) => window.vaulta.entries.getDetail(args),
      commit: settle(setDetail, null),
    });
    const resources: LatestResource[] = [
      createLatestResource({
        target: () => targetsRef.current.list,
        fetch: (args: EntryListQuery) => window.vaulta.entries.list(args),
        commit: settle(setList, null),
      }),
      detailResource,
      createLatestResource({
        target: () => targetsRef.current.folders,
        fetch: (id: string) => window.vaulta.vaults.listFolders(id),
        commit: settle(setFolders, 'Ordner konnten nicht geladen werden'),
      }),
      createLatestResource({
        target: () => targetsRef.current.tags,
        fetch: (id: string) => window.vaulta.productivity.listTags(id),
        commit: settle(setTags, 'Tags konnten nicht geladen werden'),
      }),
      createLatestResource({
        target: () => targetsRef.current.savedViews,
        fetch: (id: string) => window.vaulta.productivity.listSavedViews(id),
        commit: settle(setSavedViews, 'Gespeicherte Ansichten konnten nicht geladen werden'),
      }),
      createLatestResource({
        target: () => targetsRef.current.overview,
        fetch: (id: string) => window.vaulta.security.scan(id),
        commit: settle(setOverview, 'Sicherheit konnte nicht geprüft werden'),
      }),
    ];
    resourcesRef.current = resources;
    detailResourceRef.current = detailResource;
    for (const resource of resources) resource.ensure();
    const stop = (): void => {
      for (const resource of resources) resource.dispose();
      resourcesRef.current = [];
      detailResourceRef.current = null;
    };
    const removeChanged = window.vaulta.events.onVaultChanged((event) => {
      if (holdsRef.current > 0) heldChangesRef.current.push(event);
      else setRevisions((current) => recordChanges(current, [event]));
    });
    // Main sends the lock event before it rejects the requests the lock interrupted: from here on
    // nothing is delivered, nothing is asked, and nothing of the ended session is kept (ADR-0004).
    const removeLocked = window.vaulta.events.onLocked(() => {
      stop();
      heldChangesRef.current = [];
      setList(null);
      setDetail(null);
      setFolders(null);
      setTags(null);
      setSavedViews(null);
      setOverview(null);
    });
    return () => {
      stop();
      removeChanged();
      removeLocked();
    };
  }, []);

  const refresh = useCallback(() => setManual((value) => value + 1), []);
  const retryOverview = useCallback(() => setOverviewRetry((value) => value + 1), []);
  const retryLookups = useCallback(() => setLookupRetry((value) => value + 1), []);
  const current = (): ReturnType<VaultData['current']> => ({
    vaultId: targetsRef.current.vaultId,
    detailEntryId: targetsRef.current.detailEntryId,
    queryKey: targetsRef.current.list?.key ?? null,
  });
  const holdRefresh = (): (() => void) => {
    holdsRef.current += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holdsRef.current -= 1;
      if (holdsRef.current > 0 || heldChangesRef.current.length === 0) return;
      const held = heldChangesRef.current;
      heldChangesRef.current = [];
      setRevisions((current) => recordChanges(current, held));
    };
  };

  const overviewValue = valueFor(overview, targets.overview);
  const listValue = valueFor(list, listTarget);
  const detailValue = valueFor(detail, detailTarget);
  return {
    entries: listValue ?? EMPTY_ENTRIES,
    entriesLoading: listTarget !== null && listValue === undefined,
    entriesFresh: listTarget !== null && listSettled,
    entriesError:
      listTarget !== null && listSettled && list !== null && list.error !== null
        ? describeError(list.error)
        : null,
    entriesVersion: list,
    detail: detailValue ?? null,
    detailLoading: detailTarget !== null && detailValue === undefined,
    // Not while the list is still to answer: an entry that left the vault fails here first, and
    // the list is what moves the selection away from it.
    detailError:
      detailTarget !== null &&
      listSettled &&
      detail !== null &&
      detail.key === detailTarget.key &&
      detail.token === detailTarget.token &&
      detail.error !== null
        ? describeError(detail.error)
        : null,
    folders: valueFor(folders, targets.folders) ?? EMPTY_FOLDERS,
    tags: valueFor(tags, targets.tags) ?? EMPTY_TAGS,
    savedViews: valueFor(savedViews, targets.savedViews) ?? EMPTY_VIEWS,
    foldersError: currentError(folders, targets.folders),
    tagsError: currentError(tags, targets.tags),
    savedViewsError: currentError(savedViews, targets.savedViews),
    retryLookups,
    overview: overviewValue ?? null,
    overviewLoading: targets.overview !== null && overview?.key !== targets.overview.key,
    overviewError: currentError(overview, targets.overview),
    retryOverview,
    refresh,
    current,
    holdRefresh,
  };
}
