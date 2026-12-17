import type { EntryType, EntryView, SecuritySeverity } from '../shared/models';
import type { ErrorDetail } from './utils';

export type WorkspaceSection =
  | EntryView
  | 'security'
  | 'quality'
  | 'backup'
  | 'import'
  | 'export'
  | 'package'
  | 'audit'
  | 'help'
  | 'about'
  | 'settings'
  | 'templates'
  | 'reports'
  | 'tools';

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
  /** One follow-up the toast offers as a button, e.g. "Rückgängig". */
  actionButton?: ToastAction;
  /** Stays until the user closes it, whatever its kind, e.g. a hint from main at start. */
  persistent?: true;
}

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

export type Notify = (
  kind: ToastMessage['kind'],
  title: string,
  detail?: string | ErrorDetail,
  options?: { action?: ToastAction; persistent?: boolean },
) => void;
