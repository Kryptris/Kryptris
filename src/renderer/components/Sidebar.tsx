import {
  ChevronRight,
  LayoutGrid,
  LockKeyhole,
  Plus,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { useEffect, useId, useState } from 'react';

import type { Messages } from '../../shared/i18n';
import type { AppState, Folder } from '../../shared/models';
import { useMessages } from '../i18n';
import type { WorkspaceSection } from '../types';
import { IconButton } from './ui';

/** The sections reached through the Werkzeuge page; Werkzeuge is marked while one is open. */
const TOOL_SECTIONS: readonly WorkspaceSection[] = [
  'tools',
  'import',
  'backup',
  'export',
  'package',
  'audit',
  'templates',
  'help',
  'about',
];
/** The tabs of the Sicherheit page. */
const SECURITY_SECTIONS: readonly WorkspaceSection[] = ['security', 'quality', 'reports'];

/** What of the sidebar's own data could not be loaded. */
export type LoadFailure = keyof Messages['loadFailures'];

interface SidebarProps {
  state: AppState;
  section: WorkspaceSection;
  folders: Folder[];
  /** The folder the list is filtered by, null without one. */
  activeFolderId: string | null;
  /** What could not be loaded; empty while everything is there. */
  loadFailures: LoadFailure[];
  onRetryLoad: () => void;
  /** Entries with critical or warning findings; null shows no badge. */
  securityBadge?: { count: number; critical: boolean } | null;
  onSectionChange: (section: WorkspaceSection) => void;
  onFolderSelect: (folder: Folder) => void;
  /** Opens the folder manager, with the form for a new folder when `create` is set. */
  onManageFolders: (create: boolean) => void;
  onLock: () => void;
  offCanvas?: boolean;
  sidebarRef?: Ref<HTMLElement>;
  onDismiss?: () => void;
}

export function Sidebar({
  state,
  section,
  folders,
  activeFolderId,
  loadFailures,
  onRetryLoad,
  securityBadge = null,
  onSectionChange,
  onFolderSelect,
  onManageFolders,
  onLock,
  offCanvas = false,
  sidebarRef,
  onDismiss,
}: SidebarProps) {
  const m = useMessages();
  const [foldersOpen, setFoldersOpen] = useState(false);
  const folderListId = useId();
  const folderActive = (folder: Folder) => section === 'all' && activeFolderId === folder.id;
  const anyFolderActive = folders.some(folderActive);

  return (
    <aside
      ref={sidebarRef}
      className="sidebar"
      aria-label="Hauptnavigation"
      aria-hidden={offCanvas || undefined}
      inert={offCanvas || undefined}
      onKeyDown={(event) => {
        if (offCanvas && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDismiss?.();
        }
      }}
    >
      <nav className="sidebar__nav">
        <div className="nav-group">
          <NavItem
            label="Alle Einträge"
            icon={<LayoutGrid />}
            active={(section === 'all' || section === 'recent') && !anyFolderActive}
            onClick={() => onSectionChange('all')}
          />
          <NavItem
            label="Favoriten"
            icon={<Star />}
            active={section === 'favorites'}
            onClick={() => onSectionChange('favorites')}
          />
          <NavItem
            label="Sicherheit"
            icon={<ShieldCheck />}
            active={SECURITY_SECTIONS.includes(section)}
            badge={securityBadge}
            onClick={() => onSectionChange('security')}
          />
          <NavItem
            label="Papierkorb"
            icon={<Trash2 />}
            active={section === 'trash'}
            onClick={() => onSectionChange('trash')}
          />
        </div>

        <section className="nav-folders" aria-label="Ordner">
          <div className="nav-folders__header">
            <button
              type="button"
              className="nav-folders__toggle"
              aria-expanded={foldersOpen}
              aria-controls={folderListId}
              onClick={() => setFoldersOpen((open) => !open)}
            >
              <ChevronRight aria-hidden="true" />
              <span>Ordner</span>
            </button>
            <IconButton label="Ordner anlegen" onClick={() => onManageFolders(true)}>
              <Plus />
            </IconButton>
            <IconButton label="Ordner verwalten" onClick={() => onManageFolders(false)}>
              <SlidersHorizontal />
            </IconButton>
          </div>
          {loadFailures.length > 0 && (
            <p className="sidebar__load-error" role="alert">
              {joinNames(loadFailures.map((failure) => m.loadFailures[failure]))} konnten nicht
              geladen werden.{' '}
              <button type="button" onClick={onRetryLoad}>
                Erneut versuchen
              </button>
            </p>
          )}
          <div id={folderListId} className="nav-folders__list" hidden={!foldersOpen}>
            {folders.length === 0 && !loadFailures.includes('folders') ? (
              <p className="nav-folders__empty">Noch keine Ordner</p>
            ) : (
              folders.map((folder) => (
                <button
                  type="button"
                  key={folder.id}
                  className={`nav-folder ${folderActive(folder) ? 'is-active' : ''}`}
                  aria-current={folderActive(folder) ? 'page' : undefined}
                  onClick={() => onFolderSelect(folder)}
                >
                  <span
                    className="nav-folder__dot"
                    style={{ background: folder.color }}
                    aria-hidden="true"
                  />
                  <span>{folder.name}</span>
                </button>
              ))
            )}
          </div>
        </section>

        <div className="nav-group sidebar__footer">
          <NavItem
            label="Werkzeuge"
            icon={<Wrench />}
            active={TOOL_SECTIONS.includes(section)}
            onClick={() => onSectionChange('tools')}
          />
          <NavItem
            label="Einstellungen"
            icon={<Settings />}
            active={section === 'settings'}
            onClick={() => onSectionChange('settings')}
          />
          <AutoLockCountdown
            autoLockAt={state.autoLockAt}
            autoLockSeconds={state.settings?.autoLockSeconds ?? 300}
            onLock={onLock}
          />
        </div>
      </nav>
    </aside>
  );
}

function NavItem({
  label,
  icon,
  active,
  badge = null,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  /** A count of entries that need attention, named in the accessible name. */
  badge?: { count: number; critical: boolean } | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`nav-item ${active ? 'is-active' : ''}`}
      aria-current={active ? 'page' : undefined}
      aria-label={
        badge === null
          ? undefined
          : `${label}, ${String(badge.count)} ${badge.count === 1 ? 'Eintrag' : 'Einträge'} mit Handlungsbedarf`
      }
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
      {badge !== null && (
        <span
          className={`nav-item__badge ${badge.critical ? 'nav-item__badge--critical' : ''}`}
          aria-hidden="true"
        >
          {badge.count}
        </span>
      )}
    </button>
  );
}

/**
 * The countdown owns its one-second tick, so only this button renders every
 * second, not the whole sidebar.
 */
function AutoLockCountdown({
  autoLockAt,
  autoLockSeconds,
  onLock,
}: {
  autoLockAt: string | null;
  autoLockSeconds: number;
  onLock: () => void;
}) {
  const seconds = useAutoLockSeconds(autoLockAt, autoLockSeconds);
  return (
    <button
      type="button"
      className={`auto-lock ${seconds < 60 ? 'auto-lock--soon' : ''}`}
      onClick={onLock}
      aria-label={`Jetzt sperren. Automatische Sperre in ${formatCountdown(seconds)}`}
    >
      <LockKeyhole aria-hidden="true" />
      <span aria-hidden="true">Sperrt in {formatShortCountdown(seconds)}</span>
    </button>
  );
}

/**
 * Seconds until the automatic lock. The deadline arrives with the application
 * state and, while the user is active, on its own event; the one received last
 * counts.
 */
function useAutoLockSeconds(autoLockAt: string | null, timeoutSeconds: number): number {
  const [stateDeadline, setStateDeadline] = useState(autoLockAt);
  const [deadline, setDeadline] = useState(autoLockAt);
  const [now, setNow] = useState(() => Date.now());
  if (stateDeadline !== autoLockAt) {
    setStateDeadline(autoLockAt);
    setDeadline(autoLockAt);
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () =>
      window.vaulta.events.onAutoLockDeadlineChanged(
        (event: { autoLockAt: unknown } | undefined) => {
          const reported = event?.autoLockAt;
          if (
            reported !== null &&
            (typeof reported !== 'string' || Number.isNaN(Date.parse(reported)))
          )
            return;
          setDeadline(reported);
          setNow(Date.now());
        },
      ),
    [],
  );

  const remaining = deadline === null ? 0 : Math.ceil((Date.parse(deadline) - now) / 1000);
  // A deadline that came with the application state meets a clock up to one tick
  // old; the countdown still never starts above the configured duration.
  return Math.max(0, Math.min(timeoutSeconds, remaining));
}

/** 'M:SS' for the compact row, e.g. '4:31'. */
function formatShortCountdown(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
}

/** 'Ordner', 'Tags' und 'Ansichten' as one German list. */
function joinNames(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1] ?? ''}`;
}
