import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import type {
  Folder,
  SavedView,
  SecurityReport,
  TagSummary,
  VaultChangeKind,
} from '../../shared/models';
import {
  createLatestResource,
  type LatestResource,
  type ResourceTarget,
  type SettledResource,
} from '../data/latest-resource';
import type { Notify } from '../types';
import { getErrorMessage } from '../utils';

/** What is on screen right now. Derived from view state during render, never stored twice. */
export interface VaultDataInput {
  vaultId: string | null;
  /** The lifecycle overview is on screen. */
  overviewVisible: boolean;
  notify: Notify;
}

export interface VaultData {
  folders: Folder[];
  tags: TagSummary[];
  savedViews: SavedView[];
  overview: SecurityReport | null;
  /** No report for the current vault yet. A refresh of the same vault is NOT loading. */
  overviewLoading: boolean;
}

/** The revision of the last event of each kind main announced for one vault. */
type Revisions = Record<VaultChangeKind, number>;

interface Targets {
  folders: ResourceTarget<string> | null;
  tags: ResourceTarget<string> | null;
  savedViews: ResourceTarget<string> | null;
  overview: ResourceTarget<string> | null;
}

type Slot<Value> = SettledResource<Value> | null;

const NO_REVISIONS: Revisions = { content: 0, usage: 0, views: 0 };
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

/**
 * The one refresh path for what the workspace reads from a vault. Every resource follows a target
 * that is derived from the current view state and from the revisions main announced; no handler
 * asks for a reload. A request is built from the target read at the moment it starts, and an
 * answer is used only if it still fits the target read at the moment it arrives.
 */
export function useVaultData(input: VaultDataInput): VaultData {
  const { vaultId, overviewVisible, notify } = input;
  // Every event is recorded, for every vault: without the one for a vault that is not on screen,
  // an answer requested before that change would pass as current after switching back to it.
  const [revisions, setRevisions] = useState<ReadonlyMap<string, Revisions>>(() => new Map());
  const [folders, setFolders] = useState<Slot<Folder[]>>(null);
  const [tags, setTags] = useState<Slot<TagSummary[]>>(null);
  const [savedViews, setSavedViews] = useState<Slot<SavedView[]>>(null);
  const [overview, setOverview] = useState<Slot<SecurityReport>>(null);

  const revision = (vaultId === null ? undefined : revisions.get(vaultId)) ?? NO_REVISIONS;
  const vaultScoped = (token: string): ResourceTarget<string> | null =>
    vaultId === null ? null : { key: vaultId, token, args: vaultId };
  const targets: Targets = {
    folders: vaultScoped(String(revision.content)),
    tags: vaultScoped(String(revision.content)),
    // Saved views are profile data: their own writes are announced as `views`, and a content
    // change can invalidate the folder or the tags a view refers to.
    savedViews: vaultScoped(`${String(revision.content)}|${String(revision.views)}`),
    overview: overviewVisible ? vaultScoped(String(revision.content)) : null,
  };

  const targetsRef = useRef(targets);
  const notifyRef = useRef(notify);
  const resourcesRef = useRef<LatestResource[]>([]);

  // After every commit the current targets are published and every resource makes sure that a
  // request for its target is settled or on the way. Nothing else starts a request.
  useLayoutEffect(() => {
    targetsRef.current = targets;
    notifyRef.current = notify;
    for (const resource of resourcesRef.current) resource.ensure();
  });

  useEffect(() => {
    const settle =
      <Value>(set: Dispatch<SetStateAction<Slot<Value>>>, failureTitle: string) =>
      (next: SettledResource<Value>): void => {
        if (next.error !== null) {
          notifyRef.current('error', failureTitle, getErrorMessage(next.error));
        }
        // A failed refresh keeps the value it could not replace.
        set((previous) =>
          next.error !== null && previous !== null && previous.key === next.key
            ? { ...next, value: previous.value }
            : next,
        );
      };
    const resources: LatestResource[] = [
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
        commit: settle(setOverview, 'Sicherheitscheck fehlgeschlagen'),
      }),
    ];
    resourcesRef.current = resources;
    for (const resource of resources) resource.ensure();
    const stop = (): void => {
      for (const resource of resources) resource.dispose();
      resourcesRef.current = [];
    };
    const removeChanged = window.vaulta.events.onVaultChanged((event) => {
      setRevisions((current) =>
        new Map(current).set(event.vaultId, {
          ...(current.get(event.vaultId) ?? NO_REVISIONS),
          [event.kind]: event.revision,
        }),
      );
    });
    // Main sends the lock event before it rejects the requests the lock interrupted: from here on
    // nothing is delivered, nothing is asked, and nothing of the ended session is kept (ADR-0004).
    const removeLocked = window.vaulta.events.onLocked(() => {
      stop();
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

  const overviewValue = valueFor(overview, targets.overview);
  return {
    folders: valueFor(folders, targets.folders) ?? EMPTY_FOLDERS,
    tags: valueFor(tags, targets.tags) ?? EMPTY_TAGS,
    savedViews: valueFor(savedViews, targets.savedViews) ?? EMPTY_VIEWS,
    overview: overviewValue ?? null,
    overviewLoading: targets.overview !== null && overview?.key !== targets.overview.key,
  };
}
