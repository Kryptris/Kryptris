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
import { useMessages } from '../i18n';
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
  const m = useMessages();
  const b = m.batch;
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
      <section className="batch-bar" aria-label={b.label} aria-live="polite">
        <strong className="batch-bar__count">{b.selected(selectedCount)}</strong>
        {trashView ? (
          <>
            <IconButton
              label={b.restore}
              disabled={busy}
              onClick={() => void onRun({ type: 'restore' })}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              label={b.purge}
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
              label={b.toFolder}
              className="icon-button"
              disabled={busy}
              trigger={<FolderInput aria-hidden="true" />}
            >
              <MenuItem onSelect={() => void onRun({ type: 'folder-set', folderId: null })}>
                {m.common.noFolder}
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
            <IconButton label={b.tags} disabled={busy} onClick={() => setTagMode('tags-add')}>
              <Tags />
            </IconButton>
            <IconButton
              label={b.toTrash}
              disabled={busy}
              onClick={() => void onRun({ type: 'trash' })}
            >
              <Trash2 />
            </IconButton>
          </>
        )}
        <MenuButton
          iconOnly
          label={b.more}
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
                {b.favorite}
              </MenuItem>
              <MenuItem
                icon={<StarOff />}
                onSelect={() => void onRun({ type: 'favorite', value: false })}
              >
                {b.unfavorite}
              </MenuItem>
              <MenuItem icon={<Tags />} onSelect={() => setTagMode('tags-remove')}>
                {b.removeTags}
              </MenuItem>
              {hasOtherVault && (
                <>
                  <MenuSeparator />
                  <MenuItem icon={<Copy />} onSelect={() => setTransferMode('copy-to-vault')}>
                    {b.copyToVault}
                  </MenuItem>
                  <MenuItem icon={<MoveRight />} onSelect={() => setTransferMode('move-to-vault')}>
                    {b.moveToVault}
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
            {b.selectAll}
          </MenuItem>
        </MenuButton>
        <IconButton label={b.clear} disabled={busy} onClick={onClear}>
          <X />
        </IconButton>
      </section>

      <Modal
        open={tagMode !== null}
        title={tagMode === 'tags-add' ? b.addTags : b.removeTags}
        description={b.scope(selectedCount)}
        size="small"
        onClose={closeTags}
        footer={
          <>
            <Button variant="ghost" onClick={closeTags}>
              {m.common.cancel}
            </Button>
            <Button variant="primary" busy={busy} onClick={() => void runTags()}>
              {b.apply}
            </Button>
          </>
        }
      >
        <Field label={b.tagsLabel} hint={b.tagsHint}>
          <input
            autoFocus
            value={tagValue}
            onChange={(event) => setTagValue(event.currentTarget.value)}
          />
        </Field>
      </Modal>

      <Modal
        open={purgeOpen}
        title={b.purgeDialog.title}
        description={b.purgeDialog.description}
        size="small"
        onClose={closePurge}
      >
        <div className="stack">
          <InlineNotice kind="warning">{b.purgeDialog.warning(selectedCount)}</InlineNotice>
          <Field label={b.purgeDialog.count(selectedCount)}>
            <input
              inputMode="numeric"
              value={purgeCount}
              onChange={(event) => setPurgeCount(event.currentTarget.value)}
            />
          </Field>
          <Field label={m.common.masterPassword}>
            <PasswordInput
              value={purgePassword}
              onChange={setPurgePassword}
              autoComplete="current-password"
            />
          </Field>
          <div className="modal__inline-actions">
            <Button variant="ghost" onClick={closePurge}>
              {m.common.cancel}
            </Button>
            <Button
              variant="danger"
              busy={busy}
              disabled={purgeCount !== String(selectedCount) || purgePassword.length === 0}
              onClick={() => void purge()}
            >
              {b.purgeDialog.confirm}
            </Button>
          </div>
        </div>
      </Modal>

      <VaultTransferDialog
        mode={transferMode}
        vaults={vaults}
        activeVaultId={activeVaultId}
        description={b.scope(selectedCount)}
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
  const m = useMessages();
  const t = m.vaultTransfer;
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
      title={mode === 'copy-to-vault' ? t.copyTitle : t.moveTitle}
      description={description}
      size="small"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {m.common.cancel}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={targetVaultId.length === 0}
            onClick={() => void transfer()}
          >
            {mode === 'copy-to-vault' ? t.copy : t.move}
          </Button>
        </>
      }
    >
      <Field label={t.target}>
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
  const m = useMessages();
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
      title={m.commands.labels.manageViews}
      description={m.savedViewManager.description}
      size="large"
      onClose={close}
    >
      {views.length === 0 ? (
        <p className="muted-copy">{m.savedViewManager.empty}</p>
      ) : (
        <div className="saved-view-manager">
          {views.map((view, index) => (
            <div key={view.id} className="saved-view-manager__row">
              <input
                aria-label={m.savedViewManager.name(view.name)}
                value={names[view.id] ?? view.name}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setNames((current) => ({ ...current, [view.id]: value }));
                }}
              />
              <IconButton
                label={m.savedViewManager.up}
                disabled={busy || index === 0}
                onClick={() => void move(index, -1)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label={m.savedViewManager.down}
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
                {m.common.save}
              </Button>
              <IconButton
                label={m.common.deleteItem(view.name)}
                onClick={() => void onDelete(view)}
              >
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
  const m = useMessages();
  const t = m.tagManager;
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
      title={m.entryList.filters.manageTags}
      description={t.description}
      size="large"
      onClose={close}
    >
      <div className="tag-manager">
        {tags.length === 0 && <p className="muted-copy">{t.empty}</p>}
        {tags.map((tag) => (
          <div className="tag-manager__row" key={tag.normalizedName}>
            <input
              aria-label={t.rename(tag.name)}
              value={names[tag.normalizedName] ?? tag.name}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setNames((current) => ({
                  ...current,
                  [tag.normalizedName]: value,
                }));
              }}
            />
            <span>{t.usage(tag.usageCount)}</span>
            <Button onClick={() => void onRename(tag, names[tag.normalizedName] ?? tag.name)}>
              {t.renameButton}
            </Button>
            <IconButton label={m.common.deleteItem(tag.name)} onClick={() => void onDelete(tag)}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
        {tags.length >= 2 && (
          <section className="tag-merge" aria-labelledby="tag-merge-title">
            <h3 id="tag-merge-title">{t.merge.title}</h3>
            <select
              aria-label={t.merge.source}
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
              aria-label={t.merge.target}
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
              {t.merge.submit}
            </Button>
          </section>
        )}
      </div>
    </Modal>
  );
}

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = useMessages();
  const s = m.shortcuts;
  const { ctrl, shift, click } = m.keys;
  const shortcuts = [
    [`${ctrl} + K`, s.openSwitcher],
    [`${ctrl} + F`, s.focusSearch],
    [`${ctrl} + N`, s.newEntry],
    [`${ctrl} + S`, s.save],
    [`${ctrl} + L`, s.lock],
    ['Esc', s.close],
    [`${ctrl} + A`, s.selectAll],
    [`${ctrl}/${click}`, s.addToSelection],
    [`${shift}/${click}`, s.selectRange],
  ];
  return (
    <Modal
      open={open}
      title={m.commands.labels.shortcuts}
      description={s.description}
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
      <InlineNotice kind="info">{s.switcherPrivacy}</InlineNotice>
      <Button icon={<Keyboard />} onClick={onClose}>
        {s.done}
      </Button>
    </Modal>
  );
}
