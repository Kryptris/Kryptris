import { Check, FolderClosed, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';

import type { Folder } from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { describeError } from '../utils';
import { Button, EmptyState, Field, IconButton, InlineNotice, Modal } from './ui';

const COLORS = ['#25d2c8', '#6f5cf4', '#4f8df7', '#73d86c', '#f2b92f', '#eb7fa7'];

export function FolderManager({
  open,
  createOnOpen = false,
  vaultId,
  folders,
  notify,
  holdRefresh,
  onDeleted,
  onClose,
}: {
  open: boolean;
  /** Opens with the form for a new folder. */
  createOnOpen?: boolean;
  vaultId: string;
  folders: Folder[];
  notify: Notify;
  /** Holds announced changes back until the filter has followed the deleted folder. */
  holdRefresh: () => () => void;
  onDeleted: (folderId: string) => void;
  onClose: () => void;
}) {
  const m = useMessages();
  const [editing, setEditing] = useState<Folder | 'new' | null>(
    open && createOnOpen ? 'new' : null,
  );
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0] ?? '#25d2c8');
  const [busy, setBusy] = useState(false);

  // Closing drops an open edit, opening for "Neuer Ordner" starts one; while rendering, not in
  // an effect. The initial state above covers a dialog that is already open when it mounts.
  const [shown, setShown] = useState({ open, createOnOpen });
  if (shown.open !== open || shown.createOnOpen !== createOnOpen) {
    setShown({ open, createOnOpen });
    if (!open) {
      setEditing(null);
    } else if (createOnOpen) {
      setEditing('new');
      setName('');
      setColor(COLORS[0] ?? '#25d2c8');
    }
  }

  const begin = (folder: Folder | 'new') => {
    setEditing(folder);
    setName(folder === 'new' ? '' : folder.name);
    setColor(folder === 'new' ? (COLORS[0] ?? '#25d2c8') : folder.color);
  };

  const save = async () => {
    if (!editing || !name.trim()) return;
    setBusy(true);
    try {
      if (editing === 'new') {
        await window.vaulta.vaults.createFolder({ vaultId, name: name.trim(), color });
        notify('success', m.folderManager.created, name.trim());
      } else {
        await window.vaulta.vaults.updateFolder({
          vaultId,
          id: editing.id,
          name: name.trim(),
          color,
        });
        notify('success', m.folderManager.renamed, name.trim());
      }
      setEditing(null);
    } catch (error: unknown) {
      notify('error', m.folderManager.saveFailed, describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (folder: Folder) => {
    setBusy(true);
    const release = holdRefresh();
    try {
      await window.vaulta.vaults.deleteFolder({ vaultId, id: folder.id });
      onDeleted(folder.id);
      notify('success', m.folderManager.deleted.title, m.folderManager.deleted.message);
    } catch (error: unknown) {
      notify('error', m.folderManager.deleteFailed, describeError(error));
    } finally {
      release();
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={m.nav.manageFolders}
      description={m.folderManager.description}
      onClose={onClose}
    >
      <div className="folder-manager stack">
        <div className="folder-manager__toolbar">
          <InlineNotice kind="info">{m.folderManager.notice}</InlineNotice>
          <Button variant="primary" icon={<Plus />} onClick={() => begin('new')}>
            {m.folderManager.create}
          </Button>
        </div>
        {editing && (
          <section className="inset-form">
            <Field label={m.folderManager.name}>
              <input
                value={name}
                autoFocus
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </Field>
            <Field label={m.common.colour}>
              <div className="color-picker">
                {COLORS.map((value) => (
                  <button
                    type="button"
                    key={value}
                    style={{ background: value }}
                    className={color === value ? 'is-active' : ''}
                    aria-label={m.common.colourValue(value)}
                    aria-pressed={color === value}
                    onClick={() => setColor(value)}
                  >
                    {color === value && <Check />}
                  </button>
                ))}
              </div>
            </Field>
            <div className="modal__inline-actions">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                {m.common.cancel}
              </Button>
              <Button
                variant="primary"
                icon={<Save />}
                busy={busy}
                disabled={!name.trim()}
                onClick={() => void save()}
              >
                {m.common.save}
              </Button>
            </div>
          </section>
        )}
        {folders.length === 0 ? (
          <EmptyState title={m.nav.noFolders} description={m.folderManager.emptyHint} />
        ) : (
          <div className="folder-list">
            {folders.map((folder) => (
              <article key={folder.id}>
                <span style={{ background: folder.color }}>
                  <FolderClosed />
                </span>
                <strong>{folder.name}</strong>
                <IconButton label={m.common.renameItem(folder.name)} onClick={() => begin(folder)}>
                  <Pencil />
                </IconButton>
                <IconButton
                  label={m.common.deleteItem(folder.name)}
                  disabled={busy}
                  onClick={() => void remove(folder)}
                >
                  <Trash2 />
                </IconButton>
              </article>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
