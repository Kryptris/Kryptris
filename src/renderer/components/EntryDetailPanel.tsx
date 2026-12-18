import {
  ArchiveRestore,
  Check,
  Copy,
  Download,
  EllipsisVertical,
  Eye,
  FileText,
  FolderInput,
  Gauge,
  Image,
  Info,
  LockKeyhole,
  MoveRight,
  OctagonX,
  Pencil,
  Plus,
  RefreshCw,
  QrCode,
  ShieldCheck,
  Star,
  Trash2,
  TriangleAlert,
  Wifi,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';

import { formatDate as formatCalendarDate } from '../../shared/i18n/format';
import type {
  AppState,
  AttachmentMetadata,
  AttachmentPreview,
  BatchEntryAction,
  EntryDetail,
  EntrySummary,
  Folder,
  TotpCode,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { type ErrorDetail, describeError, formatBytes, formatDate } from '../utils';
import { EntryAvatar } from './EntryIcon';
import { MenuButton, MenuItem, MenuSeparator } from './Menu';
import { VaultTransferDialog } from './ProductivityViews';
import {
  Button,
  EmptyState,
  Field,
  IconButton,
  InlineNotice,
  LoadingState,
  Modal,
  PasswordConfirm,
  PasswordInput,
} from './ui';

/** How long a revealed secret stays visible before it is masked again. */
const REVEAL_SECONDS = 30;

/** The state icon beside the label; a critical entry never shows a check. */
const SECURITY_ICONS = {
  good: Check,
  info: Info,
  warning: TriangleAlert,
  critical: OctagonX,
} as const;

interface EntryDetailPanelProps {
  detail: EntryDetail | null;
  /** A star main confirmed that `detail` does not show yet. */
  favorite?: boolean | undefined;
  summary: EntrySummary | null;
  state: AppState;
  /** No detail for the open entry (yet). False while a shown entry is asked for again. */
  loading: boolean;
  /** The last request for the open entry failed. */
  error: ErrorDetail | null;
  /** The list is loaded and has rows: only then does an empty panel ask to choose one. */
  canChoose: boolean;
  focusMode: boolean;
  notify: Notify;
  onEdit: () => void;
  onToggleFavorite: () => void;
  onMoveToTrash: () => void;
  onRestore: () => void;
  onPurge: (password: string) => Promise<void>;
  /** The folders of the open vault, for "In Ordner verschieben …". */
  folders: Folder[];
  /** A batch action for this one entry (folder, other vault) is running. */
  actionBusy: boolean;
  /** Runs a batch action for exactly this entry; resolves true once main has done it. */
  onRunAction: (action: BatchEntryAction) => Promise<boolean>;
  /** The user's own "Aktualisieren" and "Erneut versuchen". Changes made here arrive without it. */
  onRefresh: () => void;
  onBack: () => void;
  /** Opens the Sicherheit page. */
  onOpenSecurity: () => void;
}

export function EntryDetailPanel({
  detail,
  favorite,
  summary,
  state,
  loading,
  error,
  canChoose,
  focusMode,
  notify,
  onEdit,
  onToggleFavorite,
  onMoveToTrash,
  onRestore,
  onPurge,
  folders,
  actionBusy,
  onRunAction,
  onRefresh,
  onBack,
  onOpenSecurity,
}: EntryDetailPanelProps) {
  const m = useMessages();
  // Revealed values belong to the version of the entry they were revealed for (`entry`). A reveal
  // that resolves after another entry was opened is dropped, and a saved change hides them again.
  const entryKey = detail ? `${detail.vaultId}\n${detail.id}\n${detail.updatedAt}` : null;
  const [revealed, setRevealed] = useState<{
    entry: string | null;
    values: Record<string, string>;
  }>({ entry: entryKey, values: {} });
  const revealedValues = revealed.entry === entryKey ? revealed.values : {};
  const [revealPath, setRevealPath] = useState<string | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  // '' is "Ohne Ordner"; null: the entry's own folder until the user picks one.
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const [transferMode, setTransferMode] = useState<'copy-to-vault' | 'move-to-vault' | null>(null);
  const [busyAttachment, setBusyAttachment] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    attachment: AttachmentMetadata;
    content: AttachmentPreview;
  } | null>(null);
  const [totp, setTotp] = useState<TotpCode | null>(null);
  // A configured TOTP whose code could not be made; never shown as "no TOTP".
  const [totpError, setTotpError] = useState<ErrorDetail | null>(null);
  const [privateKeyExportOpen, setPrivateKeyExportOpen] = useState(false);
  const [privateKeyPassword, setPrivateKeyPassword] = useState('');
  const [privateKeyConfirmation, setPrivateKeyConfirmation] = useState('');
  const [wifiQrData, setWifiQrData] = useState<string | null>(null);

  // The resets below run while rendering, when the value they follow changes; not in an effect.
  const [shownEntryKey, setShownEntryKey] = useState(entryKey);
  if (shownEntryKey !== entryKey) {
    setShownEntryKey(entryKey);
    setRevealed({ entry: entryKey, values: {} });
    setPreview(null);
    setWifiQrData(null);
  }

  const [shownEntryId, setShownEntryId] = useState(detail?.id);
  if (shownEntryId !== detail?.id) {
    setShownEntryId(detail?.id);
    setRevealPath(null);
    setTotpError(null);
    // The open entry can change without the user picking another one (it left the list). A
    // confirmation that was opened for it must not end up acting on its successor.
    setPurgeOpen(false);
    setFolderOpen(false);
    setTargetFolderId(null);
    setTransferMode(null);
    setPrivateKeyExportOpen(false);
    setPrivateKeyPassword('');
    setPrivateKeyConfirmation('');
  }

  const [shownFocusMode, setShownFocusMode] = useState(focusMode);
  if (shownFocusMode !== focusMode) {
    setShownFocusMode(focusMode);
    if (focusMode) setPreview(null);
  }

  useEffect(() => {
    if (Object.keys(revealed.values).length === 0) return;
    const timer = window.setTimeout(
      () => setRevealed((current) => ({ ...current, values: {} })),
      REVEAL_SECONDS * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [revealed]);

  const totpEntry = detail && detail.totpConfigured && !detail.deletedAt ? detail : null;

  // State changes only once main has answered.
  const requestTotp = useCallback(
    (entry: EntryDetail) =>
      window.vaulta.totp.getCode({ vaultId: entry.vaultId, entryId: entry.id }).then(
        (code) => {
          setTotp(code);
          setTotpError(null);
        },
        (error: unknown) => {
          setTotp(null);
          setTotpError(describeError(error));
        },
      ),
    [],
  );

  const refreshTotp = useCallback(async () => {
    if (!totpEntry) {
      setTotp(null);
      setTotpError(null);
      return;
    }
    await requestTotp(totpEntry);
  }, [requestTotp, totpEntry]);

  // An entry without a usable TOTP shows none at once (while rendering); one with a TOTP asks
  // main for its code after rendering.
  const [shownDetail, setShownDetail] = useState(detail);
  if (shownDetail !== detail) {
    setShownDetail(detail);
    if (!totpEntry) {
      setTotp(null);
      setTotpError(null);
    }
  }

  useEffect(() => {
    if (totpEntry) void requestTotp(totpEntry);
  }, [requestTotp, totpEntry]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTotp((current) => {
        if (!current) return null;
        if (current.remainingSeconds <= 1) {
          void refreshTotp();
          return current;
        }
        return { ...current, remainingSeconds: current.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refreshTotp]);

  const failure = error !== null && (
    <InlineNotice kind="error" title={m.workspace.openEntryFailed} detail={error}>
      {' '}
      <Button variant="ghost" onClick={onRefresh}>
        {m.common.retry}
      </Button>
    </InlineNotice>
  );
  if (loading)
    return (
      <section className="detail-panel">
        {failure || <LoadingState label={m.entryDetail.decrypting} />}
      </section>
    );
  if (!detail) {
    return (
      <section className="detail-panel detail-panel--empty">
        {canChoose && (
          <EmptyState
            title={m.entryDetail.choose.title}
            description={m.entryDetail.choose.description}
          />
        )}
      </section>
    );
  }
  const shownFavorite = favorite ?? detail.favorite;

  const reveal = async (path: string, password?: string) => {
    try {
      const input = password
        ? { vaultId: detail.vaultId, entryId: detail.id, fieldPath: path, masterPassword: password }
        : { vaultId: detail.vaultId, entryId: detail.id, fieldPath: path };
      const value = await window.vaulta.entries.reveal(input);
      setRevealed((current) =>
        current.entry === entryKey
          ? { ...current, values: { ...current.values, [path]: value } }
          : current,
      );
      setRevealPath(null);
    } catch (error: unknown) {
      notify('error', m.entryDetail.revealFailed, describeError(error));
    }
  };

  const copy = async (path: string, label: string) => {
    try {
      await window.vaulta.entries.copy({
        vaultId: detail.vaultId,
        entryId: detail.id,
        fieldPath: path,
      });
      notify('success', m.entryDetail.copied(label), m.switcher.clipboardClears);
    } catch (error: unknown) {
      notify('error', m.common.copyFailed, describeError(error));
    }
  };

  const addAttachment = async () => {
    setBusyAttachment('add');
    try {
      const added = await window.vaulta.attachments.add({
        vaultId: detail.vaultId,
        entryId: detail.id,
      });
      if (added) notify('success', m.entryDetail.attachments.added, added.name);
    } catch (error: unknown) {
      notify('error', m.entryDetail.attachments.addFailed, describeError(error));
    } finally {
      setBusyAttachment(null);
    }
  };

  const removeAttachment = async (attachment: AttachmentMetadata) => {
    setBusyAttachment(attachment.id);
    try {
      await window.vaulta.attachments.remove({
        vaultId: detail.vaultId,
        entryId: detail.id,
        attachmentId: attachment.id,
      });
      notify('success', m.entryDetail.attachments.removed, attachment.name);
    } catch (error: unknown) {
      notify('error', m.entryDetail.attachments.removeFailed, describeError(error));
    } finally {
      setBusyAttachment(null);
    }
  };

  const exportAttachment = async (attachment: AttachmentMetadata) => {
    setBusyAttachment(attachment.id);
    try {
      const exported = await window.vaulta.attachments.export({
        vaultId: detail.vaultId,
        entryId: detail.id,
        attachmentId: attachment.id,
      });
      if (exported)
        notify(
          'success',
          m.entryDetail.attachments.exported.title,
          m.entryDetail.attachments.exported.message,
        );
    } catch (error: unknown) {
      notify('error', m.entryDetail.exportFailed, describeError(error));
    } finally {
      setBusyAttachment(null);
    }
  };

  const previewAttachment = async (attachment: AttachmentMetadata) => {
    setBusyAttachment(attachment.id);
    try {
      const content = await window.vaulta.attachments.preview({
        vaultId: detail.vaultId,
        entryId: detail.id,
        attachmentId: attachment.id,
      });
      setPreview({ attachment, content });
    } catch (error: unknown) {
      notify('error', m.entryDetail.attachments.previewUnavailable, describeError(error));
    } finally {
      setBusyAttachment(null);
    }
  };

  const shownFolderId = targetFolderId ?? detail.folderId ?? '';
  const closeFolder = () => {
    setFolderOpen(false);
    setTargetFolderId(null);
  };
  const moveToFolder = async () => {
    const folderId = shownFolderId === '' ? null : shownFolderId;
    if (!(await onRunAction({ type: 'folder-set', folderId }))) return;
    closeFolder();
  };

  const securityState = summary?.securityState ?? 'info';
  const securityLabel = m.securityStates[securityState];
  const SecurityIcon = SECURITY_ICONS[securityState];

  return (
    <section className="detail-panel" aria-label={m.entryDetail.label(detail.title)}>
      <header className="detail-header">
        <IconButton label={m.entryDetail.backToList} className="detail-back" onClick={onBack}>
          <X />
        </IconButton>
        <EntryAvatar title={detail.title} large />
        <div className="detail-header__title">
          <div>
            <h1>{detail.title}</h1>
            <IconButton
              label={shownFavorite ? m.entryList.removeFavorite : m.entryList.addFavorite}
              className={shownFavorite ? 'favorite-toggle is-on' : 'favorite-toggle'}
              onClick={onToggleFavorite}
            >
              <Star fill={shownFavorite ? 'currentColor' : 'none'} />
            </IconButton>
          </div>
          <small>{m.entryDetail.changed(formatDate(detail.updatedAt))}</small>
        </div>
        <div className="detail-header__actions">
          {detail.deletedAt ? (
            <>
              <Button
                icon={<ArchiveRestore />}
                onClick={onRestore}
                data-testid="restore-entry-button"
              >
                {m.entryDetail.restore}
              </Button>
              <Button
                variant="danger-ghost"
                icon={<Trash2 />}
                onClick={() => setPurgeOpen(true)}
                data-testid="purge-entry-button"
              >
                {m.entryDetail.purge}
              </Button>
            </>
          ) : (
            <>
              <Button
                icon={<Pencil />}
                className="detail-header__edit"
                onClick={onEdit}
                data-testid="edit-entry-button"
              >
                {m.entryDetail.edit}
              </Button>
              {/* Below 1280 px only the icon shows; the name and the tooltip stay. */}
              <Button
                variant="primary"
                icon={<Copy />}
                className="detail-header__copy"
                aria-label={m.entryDetail.copy}
                title={m.entryDetail.copy}
                disabled={!detail.fields.some((field) => field.copyable)}
                onClick={() => {
                  const primary =
                    detail.fields.find((field) => field.secret && field.copyable) ??
                    detail.fields.find((field) => field.copyable);
                  if (primary) void copy(primary.path, primary.label);
                }}
              >
                {m.entryDetail.copy}
              </Button>
            </>
          )}
          <MenuButton
            iconOnly
            label={m.entryDetail.moreActions}
            className="icon-button"
            trigger={<EllipsisVertical aria-hidden="true" />}
          >
            {!detail.deletedAt && (
              <>
                <MenuItem icon={<FolderInput />} onSelect={() => setFolderOpen(true)}>
                  {m.entryDetail.moveToFolder}
                </MenuItem>
                {state.vaults.length > 1 && (
                  <>
                    <MenuItem icon={<Copy />} onSelect={() => setTransferMode('copy-to-vault')}>
                      {m.entryDetail.copyToVault}
                    </MenuItem>
                    <MenuItem
                      icon={<MoveRight />}
                      onSelect={() => setTransferMode('move-to-vault')}
                    >
                      {m.entryDetail.moveToVault}
                    </MenuItem>
                  </>
                )}
              </>
            )}
            <MenuItem icon={<RefreshCw />} onSelect={onRefresh}>
              {m.entryDetail.refresh}
            </MenuItem>
            {!detail.deletedAt && (
              <>
                <MenuSeparator />
                <MenuItem danger icon={<Trash2 />} onSelect={onMoveToTrash}>
                  {m.entryDetail.moveToTrash}
                </MenuItem>
              </>
            )}
          </MenuButton>
        </div>
      </header>

      <div className="detail-scroll">
        <div className="detail-content">
          {failure}
          <div className="detail-fields">
            {detail.fields.map((field) => {
              const visibleValue = field.secret ? revealedValues[field.path] : field.value;
              return (
                <div className="display-field" key={field.path}>
                  <span className="display-field__label">{field.label}</span>
                  <div
                    className={`display-field__value ${field.kind === 'multiline' || field.kind === 'markdown' ? 'is-multiline' : ''}`}
                  >
                    {field.kind === 'boolean' ? (
                      <span>{visibleValue === 'true' ? m.entryDetail.yes : m.entryDetail.no}</span>
                    ) : field.kind === 'markdown' ? (
                      <div className="markdown-content">
                        <SafeMarkdown value={visibleValue ?? ''} />
                      </div>
                    ) : field.secret && field.empty ? (
                      <span title={m.entryDetail.notStored}>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">{m.entryDetail.notStored}</span>
                      </span>
                    ) : field.secret && !visibleValue ? (
                      <span className="secret-dots" aria-label={m.entryDetail.maskedValue}>
                        ••••••••••••••••
                      </span>
                    ) : field.secret ? (
                      <span className="secret-value">{visibleValue}</span>
                    ) : (
                      <span>{visibleValue || '—'}</span>
                    )}
                    <span className="display-field__actions">
                      {field.secret && !field.empty && (
                        <IconButton
                          label={
                            visibleValue
                              ? m.entryDetail.hideField(field.label)
                              : m.entryDetail.showField(field.label)
                          }
                          onClick={() => {
                            if (visibleValue) {
                              setRevealed((current) => {
                                const values = { ...current.values };
                                delete values[field.path];
                                return { ...current, values };
                              });
                            } else if (state.settings?.requireMasterForReveal) {
                              setRevealPath(field.path);
                            } else {
                              void reveal(field.path);
                            }
                          }}
                        >
                          <Eye />
                        </IconButton>
                      )}
                      {field.copyable && (
                        <IconButton
                          label={m.entryDetail.copyField(field.label)}
                          onClick={() => void copy(field.path, field.label)}
                        >
                          <Copy />
                        </IconButton>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
            {totp && (
              <div className="display-field">
                <span className="display-field__label">{m.entryDetail.totp.label}</span>
                <div className="display-field__value totp-field">
                  <strong className="secret-value">{totp.code.replace(/(.{3})/u, '$1 ')}</strong>
                  <span
                    className="totp-ring"
                    aria-label={m.entryDetail.totp.remaining(totp.remainingSeconds)}
                  >
                    {totp.remainingSeconds}
                  </span>
                  <IconButton
                    label={m.entryDetail.totp.copy}
                    onClick={() => {
                      void window.vaulta.totp
                        .copy({ vaultId: detail.vaultId, entryId: detail.id })
                        .then(() => notify('success', m.entryDetail.totp.copied))
                        .catch((error: unknown) =>
                          notify('error', m.common.copyFailed, describeError(error)),
                        );
                    }}
                  >
                    <Copy />
                  </IconButton>
                </div>
              </div>
            )}
            {totpError !== null && (
              <InlineNotice kind="error" title={m.entryDetail.totp.failed} detail={totpError}>
                {' '}
                <Button variant="ghost" onClick={() => void refreshTotp()}>
                  {m.common.retry}
                </Button>
              </InlineNotice>
            )}
            {!focusMode && detail.tags.length > 0 && (
              <div className="display-field display-field--tags">
                <span className="display-field__label">{m.entryDetail.tags}</span>
                <div className="tag-list">
                  {detail.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {!focusMode && detail.note && (
            <section className="info-card">
              <header>
                <FileText />
                <h2>{m.entryDetail.notes}</h2>
              </header>
              <div className="markdown-content">
                <SafeMarkdown value={detail.note} />
              </div>
            </section>
          )}

          {(detail.type === 'credential' || detail.lifecycle.expiryReminderDate !== null) && (
            <section className="info-card">
              <header>
                <RefreshCw />
                <h2>{m.entryDetail.lifecycle.title}</h2>
              </header>
              {detail.type === 'credential' && (
                <div className="display-field">
                  <span className="display-field__label">{m.entryDetail.lifecycle.rotation}</span>
                  <div className="display-field__value">
                    <span>
                      {detail.lifecycle.rotationExcluded
                        ? m.entryDetail.lifecycle.excluded
                        : detail.lifecycle.rotationIntervalDays === null
                          ? m.entryDetail.lifecycle.noReminder
                          : m.entryDetail.lifecycle.interval(
                              detail.lifecycle.rotationIntervalDays,
                              detail.lifecycle.nextRotationDate
                                ? formatDateOnly(detail.lifecycle.nextRotationDate)
                                : null,
                            )}
                    </span>
                  </div>
                </div>
              )}
              {detail.type === 'credential' && (
                <div className="display-field">
                  <span className="display-field__label">{m.entryDetail.lifecycle.twoFactor}</span>
                  <div className="display-field__value">
                    <span>{m.twoFactorStatus[detail.lifecycle.twoFactorStatus]}</span>
                  </div>
                </div>
              )}
              {detail.lifecycle.expiryReminderDate !== null && (
                <div className="display-field">
                  <span className="display-field__label">{m.entryDetail.lifecycle.expiry}</span>
                  <div className="display-field__value">
                    <span>{formatDateOnly(detail.lifecycle.expiryReminderDate)}</span>
                  </div>
                </div>
              )}
            </section>
          )}

          {detail.type === 'ssh-key' && !detail.deletedAt && (
            <section className="sensitive-action-card">
              <div>
                <LockKeyhole />
                <span>
                  <strong>{m.entryDetail.privateKey.title}</strong>
                  <small>{m.entryDetail.privateKey.hint}</small>
                </span>
              </div>
              <Button
                variant="danger-ghost"
                icon={<Download />}
                onClick={() => setPrivateKeyExportOpen(true)}
              >
                {m.entryDetail.privateKey.prepare}
              </Button>
            </section>
          )}

          {detail.type === 'wifi' && !detail.deletedAt && (
            <section className="sensitive-action-card">
              <div>
                <Wifi />
                <span>
                  <strong>{m.entryDetail.wifiQr.cardTitle}</strong>
                  <small>{m.entryDetail.wifiQr.cardHint}</small>
                </span>
              </div>
              <Button
                icon={<QrCode />}
                onClick={() => {
                  void window.vaulta.entries
                    .wifiQr({ vaultId: detail.vaultId, entryId: detail.id })
                    .then(setWifiQrData)
                    .catch((error: unknown) =>
                      notify('error', m.entryDetail.wifiQr.failed, describeError(error)),
                    );
                }}
              >
                {m.entryDetail.wifiQr.show}
              </Button>
            </section>
          )}

          <div className="detail-cards">
            <section className="info-card attachment-card">
              <header>
                <div>
                  <FileText />
                  <h2>{m.entryDetail.attachments.title}</h2>
                </div>
                <span>{String(detail.attachments.length)}</span>
              </header>
              <div className="attachment-list">
                {detail.attachments.map((attachment) => (
                  <article key={attachment.id}>
                    <FileText />
                    <div>
                      <strong>{attachment.name}</strong>
                      <small>
                        {formatBytes(attachment.size)} · {formatDate(attachment.createdAt)}
                      </small>
                    </div>
                    {!focusMode && attachment.previewable && (
                      <IconButton
                        label={m.entryDetail.attachments.view(attachment.name)}
                        disabled={busyAttachment === attachment.id}
                        onClick={() => void previewAttachment(attachment)}
                      >
                        <Eye />
                      </IconButton>
                    )}
                    <IconButton
                      label={m.entryDetail.attachments.export(attachment.name)}
                      disabled={busyAttachment === attachment.id}
                      onClick={() => void exportAttachment(attachment)}
                    >
                      <Download />
                    </IconButton>
                    <IconButton
                      label={m.common.removeItem(attachment.name)}
                      disabled={busyAttachment === attachment.id}
                      onClick={() => void removeAttachment(attachment)}
                    >
                      <Trash2 />
                    </IconButton>
                  </article>
                ))}
                {detail.attachments.length === 0 && <p>{m.entryDetail.attachments.none}</p>}
              </div>
              {!detail.deletedAt && (
                <Button
                  icon={<Plus />}
                  busy={busyAttachment === 'add'}
                  onClick={() => void addAttachment()}
                >
                  {m.entryDetail.attachments.add}
                </Button>
              )}
            </section>

            <section className={`info-card security-card security-card--${securityState}`}>
              <header>
                <div>
                  <ShieldCheck />
                  <h2>{m.nav.security}</h2>
                </div>
                <span className="security-chip">
                  <SecurityIcon aria-hidden="true" /> {securityLabel}
                </span>
              </header>
              <div
                className="security-bars"
                role="img"
                aria-label={m.entryList.securityState(securityLabel)}
              >
                {[1, 2, 3, 4, 5].map((value) => (
                  <span key={value} />
                ))}
              </div>
              <p>
                {summary?.securityState === 'good'
                  ? m.entryDetail.security.good
                  : m.entryDetail.security.hint(m.nav.security)}
              </p>
              <Button variant="ghost" icon={<Gauge />} onClick={onOpenSecurity}>
                {m.entryDetail.security.details}
              </Button>
            </section>
          </div>

          <footer className="detail-metadata">
            <span>{m.entryDetail.created(formatDate(detail.createdAt))}</span>
            <span>{m.entryDetail.lastChanged(formatDate(detail.updatedAt))}</span>
          </footer>
        </div>
      </div>

      <PasswordConfirm
        open={Boolean(revealPath)}
        title={m.entryDetail.reveal.title}
        description={m.entryDetail.reveal.description(REVEAL_SECONDS)}
        onClose={() => setRevealPath(null)}
        onConfirm={async (password) => {
          if (revealPath) await reveal(revealPath, password);
        }}
      />
      <PasswordConfirm
        open={purgeOpen}
        title={m.entryDetail.purgeQuestion.title}
        description={m.entryDetail.purgeQuestion.description}
        confirmationLabel={m.entryDetail.purgeQuestion.confirm}
        danger
        onClose={() => setPurgeOpen(false)}
        onConfirm={async (password) => {
          await onPurge(password);
          setPurgeOpen(false);
        }}
      />
      <Modal
        open={Boolean(preview) && !focusMode}
        title={preview?.attachment.name ?? m.entryDetail.preview.title}
        description={m.entryDetail.preview.description}
        size="large"
        dismissOnBackdrop
        onClose={() => setPreview(null)}
      >
        {preview?.content.kind === 'image' && (
          <div className="attachment-preview attachment-preview--image">
            <Image />
            <img src={preview.content.data} alt={preview.attachment.name} />
          </div>
        )}
        {preview?.content.kind === 'text' && (
          <pre className="attachment-preview attachment-preview--text">{preview.content.data}</pre>
        )}
        {preview?.content.kind === 'pdf' && (
          <div className="attachment-preview attachment-preview--pdf">
            <iframe title={preview.attachment.name} src={preview.content.data} sandbox="" />
          </div>
        )}
        {preview && <InlineNotice kind="info">{m.entryDetail.preview.notice}</InlineNotice>}
      </Modal>
      <Modal
        open={privateKeyExportOpen}
        title={m.entryDetail.privateKey.title}
        description={m.entryDetail.privateKey.description}
        onClose={() => {
          setPrivateKeyExportOpen(false);
          setPrivateKeyPassword('');
          setPrivateKeyConfirmation('');
        }}
      >
        <div className="stack">
          <InlineNotice kind="error" title={m.entryDetail.privateKey.warningTitle}>
            {m.entryDetail.privateKey.warning}
          </InlineNotice>
          <Field label={m.entryDetail.privateKey.confirmLabel(m.confirmations.exportPrivateKey)}>
            <input
              value={privateKeyConfirmation}
              autoComplete="off"
              onChange={(event) =>
                setPrivateKeyConfirmation(event.currentTarget.value.toUpperCase())
              }
            />
          </Field>
          <Field label={m.common.masterPassword}>
            <PasswordInput
              value={privateKeyPassword}
              autoComplete="current-password"
              onChange={setPrivateKeyPassword}
            />
          </Field>
          <div className="modal__inline-actions">
            <Button variant="ghost" onClick={() => setPrivateKeyExportOpen(false)}>
              {m.common.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={
                privateKeyConfirmation !== m.confirmations.exportPrivateKey || !privateKeyPassword
              }
              onClick={() => {
                void window.vaulta.entries
                  .exportPrivateKey({
                    vaultId: detail.vaultId,
                    entryId: detail.id,
                    masterPassword: privateKeyPassword,
                    confirmation: privateKeyConfirmation,
                  })
                  .then((exported) => {
                    if (exported)
                      notify(
                        'warning',
                        m.entryDetail.privateKey.exported.title,
                        m.entryDetail.privateKey.exported.message,
                      );
                    setPrivateKeyExportOpen(false);
                    setPrivateKeyPassword('');
                    setPrivateKeyConfirmation('');
                  })
                  .catch((error: unknown) =>
                    notify('error', m.entryDetail.exportFailed, describeError(error)),
                  );
              }}
            >
              {m.entryDetail.privateKey.submit}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        open={folderOpen}
        title={m.entryDetail.moveDialog.title}
        description={m.entryDetail.moveDialog.description(detail.title)}
        size="small"
        onClose={closeFolder}
        footer={
          <>
            <Button variant="ghost" onClick={closeFolder}>
              {m.common.cancel}
            </Button>
            <Button variant="primary" busy={actionBusy} onClick={() => void moveToFolder()}>
              {m.entryDetail.moveDialog.submit}
            </Button>
          </>
        }
      >
        <Field label={m.common.folder}>
          <select
            value={shownFolderId}
            onChange={(event) => setTargetFolderId(event.currentTarget.value)}
          >
            <option value="">{m.common.noFolder}</option>
            {folders.map((folder) => (
              <option value={folder.id} key={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </Field>
      </Modal>
      <VaultTransferDialog
        mode={transferMode}
        vaults={state.vaults}
        activeVaultId={detail.vaultId}
        description={m.entryDetail.transferDescription(detail.title)}
        busy={actionBusy}
        onClose={() => setTransferMode(null)}
        onRun={onRunAction}
      />
      <Modal
        open={Boolean(wifiQrData)}
        title={m.entryDetail.wifiQr.title}
        description={m.entryDetail.wifiQr.description}
        size="small"
        dismissOnBackdrop
        onClose={() => setWifiQrData(null)}
      >
        {wifiQrData && (
          <div className="wifi-qr">
            <img src={wifiQrData} alt={m.entryDetail.wifiQr.alt(detail.title)} />
            <InlineNotice kind="warning">{m.entryDetail.wifiQr.warning}</InlineNotice>
          </div>
        )}
      </Modal>
    </section>
  );
}

// Links are shown, never followed; images are never loaded.
const MARKDOWN_COMPONENTS: Components = {
  a: ({ children }) => <span className="markdown-link">{children}</span>,
  img: ({ alt }) => <RemovedImage description={alt} />,
};

/** An image of a note, named instead of loaded; a component, so that it follows the language. */
function RemovedImage({ description }: { description: string | undefined }) {
  const m = useMessages();
  return <span>{m.entryDetail.imageRemoved(description)}</span>;
}

/** Parsing a long note costs tens of milliseconds: only a changed note is parsed again (RS-7). */
const SafeMarkdown = memo(function SafeMarkdown({ value }: { value: string }) {
  return <ReactMarkdown components={MARKDOWN_COMPONENTS}>{value}</ReactMarkdown>;
});

function formatDateOnly(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return formatCalendarDate(new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)), {
    utc: true,
  });
}
