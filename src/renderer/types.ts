import type { EntryType, EntryView, SecuritySeverity } from '../shared/models';
import type { ErrorDetail } from './utils';

export type WorkspaceSection =
  | EntryView
  | 'security'
  | 'quality'
  | 'backup'
  | 'import'
  | 'export'
  | 'audit'
  | 'help'
  | 'settings'
  | 'templates'
  | 'reports';

export interface EntryFilters {
  types: EntryType[];
  tags: string[];
  folderId: string | null;
  security: SecuritySeverity[];
}

export interface ToastMessage {
  id: number;
  kind: 'success' | 'info' | 'warning' | 'error';
  title: string;
  message?: string;
  /** What the user can do, as main says it. */
  action?: string;
}

export type Notify = (
  kind: ToastMessage['kind'],
  title: string,
  detail?: string | ErrorDetail,
) => void;
