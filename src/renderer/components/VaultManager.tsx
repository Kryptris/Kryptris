import { Check, Database, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { UNAVAILABLE_VAULT_ACTION } from '../../shared/errors';
import type { AppState, VaultSummary } from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { describeError, formatDate, refreshAfterWrite } from '../utils';
import { Button, Field, IconButton, InlineNotice, Modal, PasswordConfirm } from './ui';

const COLORS = ['#25d2c8', '#6f5cf4', '#4f8df7', '#73d86c', '#f2b92f', '#eb7fa7', '#a780f2'];

export function VaultManager({
  open,
  state,
  notify,
  onClose,
  onRefreshState,
}: {
  open: boolean;
  state: AppState;
  notify: Notify;
  onClose: () => void;
  onRefreshState: () => Promise<void>;
}) {
  const m = useMessages();
  const [editing, setEditing] = useState<VaultSummary | 'new' | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0] ?? '#25d2c8');
  const [deleteVault, setDeleteVault] = useState<VaultSummary | null>(null);
  const [busy, setBusy] = useState(false);
  // Main keeps at least one vault that can be opened; damaged or missing ones do not count.
  const availableVaults = state.vaults.filter((vault) => vault.unavailable === undefined).length;

  // Closing the dialog drops an open edit or delete question, while rendering (not in an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setEditing(null);
      setDeleteVault(null);
    }
  }

  const startEdit = (vault: VaultSummary | 'new') => {
    setEditing(vault);
    setName(vault === 'new' ? '' : vault.name);
    setColor(vault === 'new' ? (COLORS[0] ?? '#25d2c8') : vault.color);
  };

  const save = async () => {
    if (!editing || !name.trim()) return;
    setBusy(true);
    try {
      if (editing === 'new') {
        await window.vaulta.vaults.create({ name: name.trim(), color });
        notify('success', m.vaultManager.created, name.trim());
      } else {
        await window.vaulta.vaults.update({ id: editing.id, name: name.trim(), color });
        notify('success', m.vaultManager.updated, name.trim());
      }
    } catch (error: unknown) {
      notify('error', m.vaultManager.saveFailed, describeError(error));
      return;
    } finally {
      setBusy(false);
    }
    setEditing(null);
    await refreshAfterWrite(onRefreshState, notify);
  };

  return (
    <>
      <Modal
        open={open}
        title={m.vaultManager.title}
        description={m.vaultManager.description}
        size="large"
        onClose={onClose}
      >
        <div className="vault-manager">
          <div className="vault-manager__toolbar">
            <InlineNotice kind="info">{m.vaultManager.notice}</InlineNotice>
            <Button variant="primary" icon={<Plus />} onClick={() => startEdit('new')}>
              {m.vaultManager.create}
            </Button>
          </div>
          {editing && (
            <section className="inset-form">
              <div className="form-grid form-grid--two">
                <Field label={m.vaultManager.name}>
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
                        aria-label={m.common.colourValue(value)}
                        aria-pressed={color === value}
                        className={color === value ? 'is-active' : ''}
                        style={{ background: value }}
                        key={value}
                        onClick={() => setColor(value)}
                      >
                        {color === value && <Check />}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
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
                  {m.vaultManager.save}
                </Button>
              </div>
            </section>
          )}
          <div className="vault-manager__list">
            {state.vaults.map((vault) => (
              <article
                className={state.activeVaultId === vault.id ? 'is-active' : ''}
                key={vault.id}
              >
                <span className="vault-dot" style={{ background: vault.color }}>
                  <Database />
                </span>
                <div>
                  <strong>{vault.name}</strong>
                  <small>
                    {vault.unavailable === undefined ? (
                      m.vaultManager.summary(
                        vault.entryCount,
                        vault.deletedCount,
                        formatDate(vault.updatedAt),
                      )
                    ) : (
                      <>
                        {vault.unavailable === 'missing'
                          ? m.vaultManager.missing
                          : m.vaultManager.damaged}{' '}
                        {UNAVAILABLE_VAULT_ACTION}
                      </>
                    )}
                  </small>
                </div>
                {state.activeVaultId === vault.id && (
                  <em className="status-pill">{m.vaultManager.open}</em>
                )}
                <IconButton
                  label={m.common.editItem(vault.name)}
                  disabled={vault.unavailable !== undefined}
                  onClick={() => startEdit(vault)}
                >
                  <Pencil />
                </IconButton>
                <IconButton
                  label={m.common.deleteItem(vault.name)}
                  disabled={availableVaults <= 1 || vault.unavailable !== undefined}
                  onClick={() => setDeleteVault(vault)}
                >
                  <Trash2 />
                </IconButton>
              </article>
            ))}
          </div>
        </div>
      </Modal>
      <PasswordConfirm
        open={Boolean(deleteVault)}
        title={m.vaultManager.deleteQuestion.title}
        description={m.vaultManager.deleteQuestion.description(deleteVault?.name ?? '')}
        danger
        confirmationLabel={m.vaultManager.deleteQuestion.confirm}
        busy={busy}
        onClose={() => setDeleteVault(null)}
        onConfirm={async (masterPassword) => {
          if (!deleteVault) return;
          setBusy(true);
          try {
            await window.vaulta.vaults.delete({ id: deleteVault.id, masterPassword });
          } catch (error: unknown) {
            notify('error', m.vaultManager.deleteFailed, describeError(error));
            return;
          } finally {
            setBusy(false);
          }
          notify('success', m.vaultManager.deleted, deleteVault.name);
          setDeleteVault(null);
          await refreshAfterWrite(onRefreshState, notify);
        }}
      />
    </>
  );
}
