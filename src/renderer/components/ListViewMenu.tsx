import {
  SMART_VIEW_KINDS,
  type SavedView,
  type SecurityReport,
  type SmartViewKind,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { WorkspaceSection } from '../types';
import type { ErrorDetail } from '../utils';
import { MenuGroupLabel, MenuItem, MenuItemRadio, MenuSeparator } from './Menu';

/** The intelligent views whose size the lifecycle check knows, by the finding kind they count. */
const COUNTED_VIEWS: Partial<Record<SmartViewKind, SecurityReport['findings'][number]['kind']>> = {
  'rotation-due': 'rotation-due',
  'without-two-factor': 'two-factor-missing',
};

interface ListViewMenuProps {
  section: WorkspaceSection;
  smartView: SmartViewKind | null;
  activeSavedViewId: string | null;
  savedViews: SavedView[];
  /** The lifecycle check of the vault: counts only from a current, successful answer. */
  overview: SecurityReport | null;
  overviewError: ErrorDetail | null;
  onRetryOverview: () => void;
  onShowAll: () => void;
  onShowRecent: () => void;
  onSmartView: (view: SmartViewKind) => void;
  onSavedView: (view: SavedView) => void;
  onSaveView: () => void;
  onManageViews: () => void;
}

/** The items of the "Ansicht" menu at the title of the list (inside a MenuButton). */
export function ListViewMenu({
  section,
  smartView,
  activeSavedViewId,
  savedViews,
  overview,
  overviewError,
  onRetryOverview,
  onShowAll,
  onShowRecent,
  onSmartView,
  onSavedView,
  onSaveView,
  onManageViews,
}: ListViewMenuProps) {
  const m = useMessages();
  // A failed check counts nothing: no number reads as zero.
  const report = overviewError === null ? overview : null;
  const countOf = (view: SmartViewKind): string | undefined => {
    const kind = COUNTED_VIEWS[view];
    if (kind === undefined || report === null) return undefined;
    return String(report.findings.filter((finding) => finding.kind === kind).length);
  };
  const noSavedView = activeSavedViewId === null;

  return (
    <>
      <MenuItemRadio
        checked={noSavedView && section === 'all' && smartView === null}
        onSelect={onShowAll}
      >
        {m.nav.allEntries}
      </MenuItemRadio>
      <MenuItemRadio checked={noSavedView && section === 'recent'} onSelect={onShowRecent}>
        {m.nav.recent}
      </MenuItemRadio>
      <MenuSeparator />
      <MenuGroupLabel>{m.listViews.smart}</MenuGroupLabel>
      {SMART_VIEW_KINDS.map((view) => (
        <MenuItemRadio
          key={view}
          checked={noSavedView && section === 'all' && smartView === view}
          shortcut={countOf(view)}
          onSelect={() => onSmartView(view)}
        >
          {m.smartViews[view]}
        </MenuItemRadio>
      ))}
      {overviewError !== null && (
        <>
          <div role="none" className="menu__note">
            {m.listViews.dueCheckFailed}
          </div>
          <MenuItem onSelect={onRetryOverview}>{m.common.retry}</MenuItem>
        </>
      )}
      <MenuSeparator />
      <MenuGroupLabel>{m.listViews.saved}</MenuGroupLabel>
      {savedViews.map((view) => (
        <MenuItemRadio
          key={view.id}
          checked={activeSavedViewId === view.id}
          onSelect={() => onSavedView(view)}
        >
          {view.name}
        </MenuItemRadio>
      ))}
      <MenuItem onSelect={onSaveView}>{m.listViews.saveCurrent}</MenuItem>
      <MenuItem onSelect={onManageViews}>{m.listViews.manage}</MenuItem>
    </>
  );
}
