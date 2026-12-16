import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Ellipsis,
  FolderInput,
  Keyboard,
  ListChecks,
  MoveRight,
  Star,
  StarOff,
  Tags,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useState } from 'react';

import type {
  BatchEntryAction,
  Folder,
  SavedView,
  TagSummary,
  VaultSummary,
} from '../../shared/models';
import { MenuButton, MenuItem, MenuSeparator } from './Menu';
import { Button, Field, IconButton, InlineNotice, Modal, PasswordInput } from './ui';

export function BatchToolbar({
  selectedCount,
  trashView,
  folders,
  vaults,
  activeVaultId,
  busy,
  visibleCount,
  onRun,
  onSelectAll,
  onClear,
}: {
  selectedCount: number;
  /** Rows in the list now; "Alle auswählen" checks them while some are not checked. */
  visibleCount: number;
  trashView: boolean;
  folders: Folder[];
  vaults: VaultSummary[];
  activeVaultId: string;
  busy: boolean;
  onRun: (action: BatchEntryAction) => Promise<boolean>;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const [tagMode, setTagMode] = useState<'tags-add' | 'tags-remove' | null>(null);
  const [tagValue, setTagValue] = useState('');
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgePassword, setPurgePassword] = useState('');
  const [purgeCount, setPurgeCount] = useState('');
  const [transferMode, setTransferMode] = useState<TransferMode | null>(null);
  const hasOtherVault = vaults.some((vault) => vault.id !== activeVaultId);
  if (selectedCount === 0) return null;

  const closeTags = () => {
    setTagMode(null);
    setTagValue('');
  };

  const closePurge = () => {
    setPurgeOpen(false);
    setPurgePassword('');
    setPurgeCount('');
  };

  const runTags = async () => {
    if (tagMode === null) return;
    const tags = tagValue
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (tags.length === 0) return;
    if (!(await onRun({ type: tagMode, tags }))) return;
    closeTags();
  };

  const purge = async () => {
    const succeeded = await onRun({
      type: 'purge',
      masterPassword: purgePassword,
      confirmationCount: Number.parseInt(purgeCount, 10),
    });
    if (!succeeded) return;
    closePurge();
  };

  return (
    <>
      {/* Pinned over the bottom of the list; the list leaves room for it (BATCH_BAR_INSET). */}
      <section className="batch-bar" aria-label="Batch-Aktionen" aria-live="polite">
        <strong className="batch-bar__count">{String(selectedCount)} ausgewählt</strong>
        {trashView ? (
          <>
            <IconButton
              label="Wiederherstellen"
              disabled={busy}
              onClick={() => void onRun({ type: 'restore' })}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              label="Endgültig löschen"
              className="batch-bar__danger"
              disabled={busy}
              onClick={() => setPurgeOpen(true)}
            >
              <Trash2 />
            </IconButton>
          </>
        ) : (
          <>
            <MenuButton
              iconOnly
              label="In Ordner …"
              className="icon-button"
              disabled={busy}
              trigger={<FolderInput aria-hidden="true" />}
            >
              <MenuItem onSelect={() => void onRun({ type: 'folder-set', folderId: null })}>
                Ohne Ordner
              </MenuItem>
              {folders.map((folder) => (
                <MenuItem
                  key={folder.id}
                  onSelect={() => void onRun({ type: 'folder-set', folderId: folder.id })}
                >
                  {folder.name}
                </MenuItem>
              ))}
            </MenuButton>
            <IconButton label="Tags …" disabled={busy} onClick={() => setTagMode('tags-add')}>
              <Tags />
            </IconButton>
            <IconButton
              label="In Papierkorb"
              disabled={busy}
              onClick={() => void onRun({ type: 'trash' })}
            >
              <Trash2 />
            </IconButton>
          </>
        )}
        <MenuButton
          iconOnly
          label="Mehr"
          className="icon-button"
          disabled={busy}
          trigger={<Ellipsis aria-hidden="true" />}
        >
          {!trashView && (
            <>
              <MenuItem
                icon={<Star />}
                onSelect={() => void onRun({ type: 'favorite', value: true })}
              >
                Favorisieren
              </MenuItem>
              <MenuItem
                icon={<StarOff />}
                onSelect={() => void onRun({ type: 'favorite', value: false })}
              >
                Favorit entfernen
              </MenuItem>
              <MenuItem icon={<Tags />} onSelect={() => setTagMode('tags-remove')}>
                Tags entfernen
              </MenuItem>
              {hasOtherVault && (
                <>
                  <MenuSeparator />
                  <MenuItem icon={<Copy />} onSelect={() => setTransferMode('copy-to-vault')}>
                    In Tresor kopieren …
                  </MenuItem>
                  <MenuItem icon={<MoveRight />} onSelect={() => setTransferMode('move-to-vault')}>
                    In Tresor verschieben …
                  </MenuItem>
                </>
              )}
              <MenuSeparator />
            </>
          )}
          <MenuItem
            icon={<ListChecks />}
            disabled={selectedCount >= visibleCount}
            onSelect={onSelectAll}
          >
            Alle auswählen
          </MenuItem>
        </MenuButton>
        <IconButton label="Auswahl aufheben" disabled={busy} onClick={onClear}>
          <X />
        </IconButton>
      </section>

      <Modal
        open={tagMode !== null}
        title={tagMode === 'tags-add' ? 'Tags hinzufügen' : 'Tags entfernen'}
        description={`Die Aktion gilt exakt für ${String(selectedCount)} ausgewählte Einträge.`}
        size="small"
        onClose={closeTags}
        footer={
          <>
            <Button variant="ghost" onClick={closeTags}>
              Abbrechen
            </Button>
            <Button variant="primary" busy={busy} onClick={() => void runTags()}>
              Anwenden
            </Button>
          </>
        }
      >
        <Field label="Tags" hint="Mehrere Tags mit Komma trennen.">
          <input
            autoFocus
            value={tagValue}
            onChange={(event) => setTagValue(event.currentTarget.value)}
          />
        </Field>
      </Modal>

      <Modal
        open={purgeOpen}
        title="Auswahl endgültig löschen"
        description="Diese Aktion kann nicht rückgängig gemacht werden. Bestätige Master-Passwort und Anzahl."
        size="small"
        onClose={closePurge}
      >
        <div className="stack">
          <InlineNotice kind="warning">
            Es werden genau {String(selectedCount)} Einträge endgültig gelöscht.
          </InlineNotice>
          <Field label={`Anzahl eingeben (${String(selectedCount)})`}>
            <input
              inputMode="numeric"
              value={purgeCount}
              onChange={(event) => setPurgeCount(event.currentTarget.value)}
            />
          </Field>
          <Field label="Master-Passwort">
            <PasswordInput
              value={purgePassword}
              onChange={setPurgePassword}
              autoComplete="current-password"
            />
          </Field>
          <div className="modal__inline-actions">
            <Button variant="ghost" onClick={closePurge}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              busy={busy}
              disabled={purgeCount !== String(selectedCount) || purgePassword.length === 0}
              onClick={() => void purge()}
            >
              Endgültig löschen
            </Button>
          </div>
        </div>
      </Modal>

      <VaultTransferDialog
        mode={transferMode}
        vaults={vaults}
        activeVaultId={activeVaultId}
        description={`Die Aktion gilt exakt für ${String(selectedCount)} ausgewählte Einträge.`}
        busy={busy}
        onClose={() => setTransferMode(null)}
        onRun={onRun}
      />
    </>
  );
}

type TransferMode = 'copy-to-vault' | 'move-to-vault';

/** Copies or moves entries into another vault of the profile; shared by the batch bar and the detail. */
export function VaultTransferDialog({
  mode,
  vaults,
  activeVaultId,
  description,
  busy,
  onClose,
  onRun,
}: {
  mode: TransferMode | null;
  vaults: VaultSummary[];
  activeVaultId: string;
  description: string;
  busy: boolean;
  onClose: () => void;
  /** Resolves true once main has done it; the dialog then closes. */
  onRun: (action: BatchEntryAction) => Promise<boolean>;
}) {
  const [chosen, setChosen] = useState('');
  const targetVaults = vaults.filter((vault) => vault.id !== activeVaultId);
  // Until the user picks one, the first other vault is the target.
  const targetVaultId = targetVaults.some((vault) => vault.id === chosen)
    ? chosen
    : (targetVaults[0]?.id ?? '');

  const close = () => {
    setChosen('');
    onClose();
  };

  const transfer = async () => {
    if (mode === null || targetVaultId.length === 0) return;
    if (!(await onRun({ type: mode, targetVaultId }))) return;
    close();
  };

  return (
    <Modal
      open={mode !== null}
      title={
        mode === 'copy-to-vault' ? 'In anderen Tresor kopieren' : 'In anderen Tresor verschieben'
      }
      description={description}
      size="small"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={targetVaultId.length === 0}
            onClick={() => void transfer()}
          >
            {mode === 'copy-to-vault' ? 'Kopieren' : 'Verschieben'}
          </Button>
        </>
      }
    >
      <Field label="Zieltresor">
        <select value={targetVaultId} onChange={(event) => setChosen(event.currentTarget.value)}>
          {targetVaults.map((vault) => (
            <option value={vault.id} key={vault.id}>
              {vault.name}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

export function SavedViewManager({
  open,
  views,
  onClose,
  onRename,
  onReorder,
  onDelete,
}: {
  open: boolean;
  views: SavedView[];
  onClose: () => void;
  onRename: (view: SavedView, name: string) => Promise<void>;
  onReorder: (ids: string[]) => Promise<void>;
  onDelete: (view: SavedView) => Promise<void>;
}) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const close = () => {
    setNames({});
    onClose();
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= views.length) return;
    const ids = views.map((view) => view.id);
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setBusy(true);
    try {
      await onReorder(ids);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Gespeicherte Ansichten verwalten"
      description="Ansichten speichern Filterdefinitionen, niemals Ergebnislisten."
      size="large"
      onClose={close}
    >
      {views.length === 0 ? (
        <p className="muted-copy">Noch keine eigene Ansicht gespeichert.</p>
      ) : (
        <div className="saved-view-manager">
          {views.map((view, index) => (
            <div key={view.id} className="saved-view-manager__row">
              <input
                aria-label={`Name von ${view.name}`}
                value={names[view.id] ?? view.name}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setNames((current) => ({ ...current, [view.id]: value }));
                }}
              />
              <IconButton
                label="Nach oben"
                disabled={busy || index === 0}
                onClick={() => void move(index, -1)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label="Nach unten"
                disabled={busy || index === views.length - 1}
                onClick={() => void move(index, 1)}
              >
                <ArrowDown />
              </IconButton>
              <Button
                icon={<Check />}
                disabled={busy || (names[view.id] ?? '').trim().length === 0}
                onClick={() => void onRename(view, names[view.id] ?? view.name)}
              >
                Speichern
              </Button>
              <IconButton label={`${view.name} löschen`} onClick={() => void onDelete(view)}>
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function TagManager({
  open,
  tags,
  onClose,
  onRename,
  onMerge,
  onDelete,
}: {
  open: boolean;
  tags: TagSummary[];
  onClose: () => void;
  onRename: (tag: TagSummary, name: string) => Promise<void>;
  onMerge: (source: TagSummary, target: TagSummary) => Promise<void>;
  onDelete: (tag: TagSummary) => Promise<void>;
}) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const effectiveSource = tags.some((tag) => tag.normalizedName === mergeSource)
    ? mergeSource
    : (tags[0]?.normalizedName ?? '');
  const effectiveTarget = tags.some((tag) => tag.normalizedName === mergeTarget)
    ? mergeTarget
    : (tags[1]?.normalizedName ?? tags[0]?.normalizedName ?? '');
  const source = tags.find((tag) => tag.normalizedName === effectiveSource);
  const target = tags.find((tag) => tag.normalizedName === effectiveTarget);
  const close = () => {
    setNames({});
    setMergeSource('');
    setMergeTarget('');
    onClose();
  };

  return (
    <Modal
      open={open}
      title="Tags verwalten"
      description="Schreibweise wird zentral normalisiert; der sichtbare Name bleibt erhalten."
      size="large"
      onClose={close}
    >
      <div className="tag-manager">
        {tags.length === 0 && (
          <p className="muted-copy">Dieser Tresor verwendet noch keine Tags.</p>
        )}
        {tags.map((tag) => (
          <div className="tag-manager__row" key={tag.normalizedName}>
            <input
              aria-label={`Tag ${tag.name} umbenennen`}
              value={names[tag.normalizedName] ?? tag.name}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setNames((current) => ({
                  ...current,
                  [tag.normalizedName]: value,
                }));
              }}
            />
            <span>{String(tag.usageCount)} Einträge</span>
            <Button onClick={() => void onRename(tag, names[tag.normalizedName] ?? tag.name)}>
              Umbenennen
            </Button>
            <IconButton label={`${tag.name} löschen`} onClick={() => void onDelete(tag)}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
        {tags.length >= 2 && (
          <section className="tag-merge" aria-labelledby="tag-merge-title">
            <h3 id="tag-merge-title">Tags zusammenführen</h3>
            <select
              aria-label="Quell-Tag"
              value={effectiveSource}
              onChange={(event) => setMergeSource(event.currentTarget.value)}
            >
              {tags.map((tag) => (
                <option value={tag.normalizedName} key={tag.normalizedName}>
                  {tag.name}
                </option>
              ))}
            </select>
            <span aria-hidden="true">→</span>
            <select
              aria-label="Ziel-Tag"
              value={effectiveTarget}
              onChange={(event) => setMergeTarget(event.currentTarget.value)}
            >
              {tags.map((tag) => (
                <option value={tag.normalizedName} key={tag.normalizedName}>
                  {tag.name}
                </option>
              ))}
            </select>
            <Button
              disabled={!source || !target || source.normalizedName === target.normalizedName}
              onClick={() => source && target && void onMerge(source, target)}
            >
              Zusammenführen
            </Button>
          </section>
        )}
      </div>
    </Modal>
  );
}

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const shortcuts = [
    ['Strg + K', 'Schnellzugriff öffnen'],
    ['Strg + F', 'Suche fokussieren'],
    ['Strg + N', 'Neuen Eintrag erstellen'],
    ['Strg + S', 'Geöffneten Editor speichern'],
    ['Strg + L', 'Kryptris sofort sperren'],
    ['Esc', 'Dialog, Editor oder Auswahl schließen'],
    ['Strg + A', 'Alle Einträge der Liste auswählen'],
    ['Strg/Klick', 'Einzelne Listeneinträge zur Auswahl hinzufügen'],
    ['Umschalt/Klick', 'Zusammenhängenden Listenbereich auswählen'],
  ];
  return (
    <Modal
      open={open}
      title="Tastenkürzel"
      description="Alle Kürzel gelten nur im entsperrten Kryptris-Fenster."
      size="medium"
      dismissOnBackdrop
      onClose={onClose}
    >
      <div className="shortcut-list">
        {shortcuts.map(([keys, description]) => (
          <div key={keys}>
            <kbd>{keys}</kbd>
            <span>{description}</span>
          </div>
        ))}
      </div>
      <InlineNotice kind="info">
        Der Schnellzugriff zeigt von Einträgen nur Titel und Untertitel, nie Passwörter, TOTP-Codes
        oder andere maskierte Werte.
      </InlineNotice>
      <Button icon={<Keyboard />} onClick={onClose}>
        Verstanden
      </Button>
    </Modal>
  );
}
