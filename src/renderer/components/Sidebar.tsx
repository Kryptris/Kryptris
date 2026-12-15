import {
  Activity,
  ArchiveRestore,
  Blocks,
  Bookmark,
  BookmarkPlus,
  CircleHelp,
  Clock3,
  Download,
  FileBarChart,
  FolderClosed,
  Heart,
  Import,
  Keyboard,
  LayoutGrid,
  ListChecks,
  LockKeyhole,
  Settings,
  ShieldCheck,
  Sparkles,
  Tags,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { useEffect, useState } from 'react';

import {
  ENTRY_TYPE_LABELS,
  ENTRY_TYPES,
  SMART_VIEW_KINDS,
  SMART_VIEW_LABELS,
} from '../../shared/models';
import type { AppState, EntryType, SavedView, SmartViewKind } from '../../shared/models';
import type { WorkspaceSection } from '../types';
import { EntryIcon } from './EntryIcon';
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
];

interface SidebarProps {
  state: AppState;
  section: WorkspaceSection;
  selectedTypes: EntryType[];
  savedViews: SavedView[];
  /** What could not be loaded ('Ordner', 'Tags', 'Ansichten'); empty while everything is there. */
  loadFailures: string[];
  onRetryLoad: () => void;
  activeSavedViewId: string | null;
  activeSmartView: SmartViewKind | null;
  /** Entries with critical or warning findings; null shows no badge. */
  securityBadge?: { count: number; critical: boolean } | null;
  onSectionChange: (section: WorkspaceSection) => void;
  onTypeSelect: (type: EntryType) => void;
  onSavedViewSelect: (view: SavedView) => void;
  onSmartViewSelect: (view: SmartViewKind) => void;
  onSaveCurrentView: () => void;
  onManageSavedViews: () => void;
  onManageTags: () => void;
  onShowShortcuts: () => void;
  onManageFolders: () => void;
  onManageVaults: () => void;
  onLock: () => void;
  offCanvas?: boolean;
  sidebarRef?: Ref<HTMLElement>;
  onDismiss?: () => void;
}

export function Sidebar({
  state,
  section,
  selectedTypes,
  savedViews,
  loadFailures,
  onRetryLoad,
  activeSavedViewId,
  activeSmartView,
  securityBadge = null,
  onSectionChange,
  onTypeSelect,
  onSavedViewSelect,
  onSmartViewSelect,
  onSaveCurrentView,
  onManageSavedViews,
  onManageTags,
  onShowShortcuts,
  onManageFolders,
  onManageVaults,
  onLock,
  offCanvas = false,
  sidebarRef,
  onDismiss,
}: SidebarProps) {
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
      <nav className="sidebar__scroll">
        <div className="nav-group nav-group--primary">
          <NavItem
            label="Alle Einträge"
            icon={<LayoutGrid />}
            active={
              section === 'all' &&
              selectedTypes.length === 0 &&
              activeSavedViewId === null &&
              activeSmartView === null
            }
            onClick={() => onSectionChange('all')}
          />
          <NavItem
            label="Favoriten"
            icon={<Heart />}
            active={
              section === 'favorites' && activeSavedViewId === null && activeSmartView === null
            }
            onClick={() => onSectionChange('favorites')}
          />
          <NavItem
            label="Zuletzt verwendet"
            icon={<Clock3 />}
            active={section === 'recent' && activeSavedViewId === null && activeSmartView === null}
            onClick={() => onSectionChange('recent')}
          />
          <NavItem
            label="Ordner"
            icon={<FolderClosed />}
            active={false}
            onClick={onManageFolders}
          />
          <NavItem
            label="Sicherheitszentrale"
            icon={<ShieldCheck />}
            active={section === 'security'}
            badge={securityBadge}
            onClick={() => onSectionChange('security')}
          />
          <NavItem
            label="Datenpflege"
            icon={<ListChecks />}
            active={section === 'quality'}
            onClick={() => onSectionChange('quality')}
          />
          <NavItem
            label="Papierkorb"
            icon={<Trash2 />}
            active={section === 'trash' && activeSavedViewId === null && activeSmartView === null}
            onClick={() => onSectionChange('trash')}
          />
        </div>

        <div className="nav-heading">
          <span>Intelligente Ansichten</span>
        </div>
        <div className="nav-group nav-group--compact">
          {SMART_VIEW_KINDS.map((view) => (
            <NavItem
              key={view}
              label={SMART_VIEW_LABELS[view]}
              icon={<Sparkles />}
              active={activeSmartView === view && activeSavedViewId === null}
              onClick={() => onSmartViewSelect(view)}
            />
          ))}
        </div>

        <div className="nav-heading nav-heading--actions">
          <span>Gespeicherte Ansichten</span>
          <span className="nav-heading__actions">
            <IconButton label="Aktuelle Ansicht speichern" onClick={onSaveCurrentView}>
              <BookmarkPlus />
            </IconButton>
            <IconButton label="Gespeicherte Ansichten verwalten" onClick={onManageSavedViews}>
              <Settings />
            </IconButton>
          </span>
        </div>
        <div className="nav-group nav-group--compact saved-view-nav">
          {loadFailures.length > 0 && (
            <p className="sidebar__load-error" role="alert">
              {joinNames(loadFailures)} konnten nicht geladen werden.{' '}
              <button type="button" onClick={onRetryLoad}>
                Erneut versuchen
              </button>
            </p>
          )}
          {loadFailures.includes('Ansichten') ? null : savedViews.length === 0 ? (
            <p>Noch keine gespeicherte Ansicht</p>
          ) : (
            savedViews.map((view) => (
              <NavItem
                key={view.id}
                label={view.name}
                icon={<Bookmark />}
                active={activeSavedViewId === view.id}
                onClick={() => onSavedViewSelect(view)}
              />
            ))
          )}
        </div>

        <div className="nav-heading">
          <span>Kategorien</span>
          <button type="button" onClick={() => onSectionChange('all')}>
            Alle
          </button>
        </div>
        <div className="category-list">
          {ENTRY_TYPES.map((type) => (
            <button
              type="button"
              key={type}
              className={selectedTypes.includes(type) && section === 'all' ? 'is-active' : ''}
              onClick={() => onTypeSelect(type)}
            >
              <EntryIcon type={type} size="small" />
              <span>{ENTRY_TYPE_LABELS[type]}</span>
            </button>
          ))}
        </div>

        <div className="nav-heading">
          <span>Werkzeuge</span>
        </div>
        <div className="nav-group nav-group--tools">
          <NavItem
            label="Werkzeuge"
            icon={<Wrench />}
            active={TOOL_SECTIONS.includes(section)}
            onClick={() => onSectionChange('tools')}
          />
          <NavItem
            label="Backups & Wiederherstellung"
            icon={<ArchiveRestore />}
            active={section === 'backup'}
            onClick={() => onSectionChange('backup')}
          />
          <NavItem
            label="Import"
            icon={<Import />}
            active={section === 'import'}
            onClick={() => onSectionChange('import')}
          />
          <NavItem
            label="Export"
            icon={<Upload />}
            active={section === 'export'}
            onClick={() => onSectionChange('export')}
          />
          <NavItem
            label="Aktivitätsprotokoll"
            icon={<Activity />}
            active={section === 'audit'}
            onClick={() => onSectionChange('audit')}
          />
          <NavItem
            label="Eigene Vorlagen"
            icon={<Blocks />}
            active={section === 'templates'}
            onClick={() => onSectionChange('templates')}
          />
          <NavItem
            label="Lokale Berichte"
            icon={<FileBarChart />}
            active={section === 'reports'}
            onClick={() => onSectionChange('reports')}
          />
          <NavItem
            label="Tresore verwalten"
            icon={<Download />}
            active={false}
            onClick={onManageVaults}
          />
          <NavItem label="Tags verwalten" icon={<Tags />} active={false} onClick={onManageTags} />
          <NavItem
            label="Tastaturhilfe"
            icon={<Keyboard />}
            active={false}
            onClick={onShowShortcuts}
          />
          <NavItem
            label="Hilfe & Datenschutz"
            icon={<CircleHelp />}
            active={section === 'help'}
            onClick={() => onSectionChange('help')}
          />
        </div>
      </nav>

      <div className="sidebar__footer">
        <AutoLockCountdown
          autoLockAt={state.autoLockAt}
          autoLockSeconds={state.settings?.autoLockSeconds ?? 300}
          onLock={onLock}
        />
        <button
          type="button"
          className={`sidebar-settings ${section === 'settings' ? 'is-active' : ''}`}
          onClick={() => onSectionChange('settings')}
        >
          <Settings />
          Einstellungen
        </button>
      </div>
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
      className="auto-lock"
      onClick={onLock}
      aria-label={`Jetzt sperren. Automatische Sperre in ${formatCountdown(seconds)}`}
    >
      <span className="auto-lock__ring">
        <LockKeyhole />
      </span>
      <span>
        <small>Tresor automatisch gesperrt in</small>
        <strong>{formatCountdown(seconds)}</strong>
      </span>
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
