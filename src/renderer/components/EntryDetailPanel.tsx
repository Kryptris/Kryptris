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
      30_000,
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
    <InlineNotice kind="error" title="Eintrag konnte nicht geöffnet werden" detail={error}>
      {' '}
      <Button variant="ghost" onClick={onRefresh}>
        Erneut versuchen
      </Button>
    </InlineNotice>
  );
  if (loading)
    return (
      <section className="detail-panel">
        {failure || <LoadingState label="Eintrag wird entschlüsselt …" />}
      </section>
    );
  if (!detail) {
    return (
      <section className="detail-panel detail-panel--empty">
        {canChoose && (
          <EmptyState
            title="Eintrag auswählen"
            description="Wähle links einen Eintrag aus, um seine sicheren Details anzuzeigen."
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
      notify('error', 'Wert konnte nicht angezeigt werden', describeError(error));
    }
  };

  const copy = async (path: string, label: string) => {
    try {
      await window.vaulta.entries.copy({
        vaultId: detail.vaultId,
        entryId: detail.id,
        fieldPath: path,
      });
      notify('success', `${label} kopiert`, 'Die Zwischenablage wird automatisch geleert.');
    } catch (error: unknown) {
      notify('error', 'Kopieren fehlgeschlagen', describeError(error));
    }
  };

  const addAttachment = async () => {
    setBusyAttachment('add');
    try {
      const added = await window.vaulta.attachments.add({
        vaultId: detail.vaultId,
        entryId: detail.id,
      });
      if (added) notify('success', 'Anhang verschlüsselt hinzugefügt', added.name);
    } catch (error: unknown) {
      notify('error', 'Anhang konnte nicht hinzugefügt werden', describeError(error));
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
      notify('success', 'Anhang entfernt', attachment.name);
    } catch (error: unknown) {
      notify('error', 'Anhang konnte nicht entfernt werden', describeError(error));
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
        notify('success', 'Anhang exportiert', 'Die Zielkopie liegt unverschlüsselt vor.');
    } catch (error: unknown) {
      notify('error', 'Export fehlgeschlagen', describeError(error));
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
      notify('error', 'Vorschau nicht verfügbar', describeError(error));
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
    <section className="detail-panel" aria-label={`Details für ${detail.title}`}>
      <header className="detail-header">
        <IconButton label="Zurück zur Liste" className="detail-back" onClick={onBack}>
          <X />
        </IconButton>
        <EntryAvatar title={detail.title} large />
        <div className="detail-header__title">
          <div>
            <h1>{detail.title}</h1>
            <IconButton
              label={shownFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
              className={shownFavorite ? 'favorite-toggle is-on' : 'favorite-toggle'}
              onClick={onToggleFavorite}
            >
              <Star fill={shownFavorite ? 'currentColor' : 'none'} />
            </IconButton>
          </div>
          <small>Geändert {formatDate(detail.updatedAt)}</small>
        </div>
        <div className="detail-header__actions">
          {detail.deletedAt ? (
            <>
              <Button
                icon={<ArchiveRestore />}
                onClick={onRestore}
                data-testid="restore-entry-button"
              >
                Wiederherstellen
              </Button>
              <Button
                variant="danger-ghost"
                icon={<Trash2 />}
                onClick={() => setPurgeOpen(true)}
                data-testid="purge-entry-button"
              >
                Endgültig löschen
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
                Bearbeiten
              </Button>
              {/* Below 1280 px only the icon shows; the name and the tooltip stay. */}
              <Button
                variant="primary"
                icon={<Copy />}
                className="detail-header__copy"
                aria-label="Kopieren"
                title="Kopieren"
                disabled={!detail.fields.some((field) => field.copyable)}
                onClick={() => {
                  const primary =
                    detail.fields.find((field) => field.secret && field.copyable) ??
                    detail.fields.find((field) => field.copyable);
                  if (primary) void copy(primary.path, primary.label);
                }}
              >
                Kopieren
              </Button>
            </>
          )}
          <MenuButton
            iconOnly
            label="Weitere Aktionen"
            className="icon-button"
            trigger={<EllipsisVertical aria-hidden="true" />}
          >
            {!detail.deletedAt && (
              <>
                <MenuItem icon={<FolderInput />} onSelect={() => setFolderOpen(true)}>
                  In Ordner verschieben …
                </MenuItem>
                {state.vaults.length > 1 && (
                  <>
                    <MenuItem icon={<Copy />} onSelect={() => setTransferMode('copy-to-vault')}>
                      In anderen Tresor kopieren …
                    </MenuItem>
                    <MenuItem
                      icon={<MoveRight />}
                      onSelect={() => setTransferMode('move-to-vault')}
                    >
                      In anderen Tresor verschieben …
                    </MenuItem>
                  </>
                )}
              </>
            )}
            <MenuItem icon={<RefreshCw />} onSelect={onRefresh}>
              Aktualisieren
            </MenuItem>
            {!detail.deletedAt && (
              <>
                <MenuSeparator />
                <MenuItem danger icon={<Trash2 />} onSelect={onMoveToTrash}>
                  In Papierkorb verschieben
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
                      <span>{visibleValue === 'true' ? 'Ja' : 'Nein'}</span>
                    ) : field.kind === 'markdown' ? (
                      <div className="markdown-content">
                        <SafeMarkdown value={visibleValue ?? ''} />
                      </div>
                    ) : field.secret && field.empty ? (
                      <span title="Nicht gespeichert">
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Nicht gespeichert</span>
                      </span>
                    ) : field.secret && !visibleValue ? (
                      <span className="secret-dots" aria-label="Maskierter Wert">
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
                            visibleValue ? `${field.label} ausblenden` : `${field.label} anzeigen`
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
                          label={`${field.label} kopieren`}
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
                <span className="display-field__label">TOTP-Code</span>
                <div className="display-field__value totp-field">
                  <strong className="secret-value">{totp.code.replace(/(.{3})/u, '$1 ')}</strong>
                  <span
                    className="totp-ring"
                    aria-label={`${String(totp.remainingSeconds)} Sekunden verbleibend`}
                  >
                    {totp.remainingSeconds}
                  </span>
                  <IconButton
                    label="TOTP-Code kopieren"
                    onClick={() => {
                      void window.vaulta.totp
                        .copy({ vaultId: detail.vaultId, entryId: detail.id })
                        .then(() => notify('success', 'TOTP-Code kopiert'))
                        .catch((error: unknown) =>
                          notify('error', 'Kopieren fehlgeschlagen', describeError(error)),
                        );
                    }}
                  >
                    <Copy />
                  </IconButton>
                </div>
              </div>
            )}
            {totpError !== null && (
              <InlineNotice
                kind="error"
                title="TOTP-Code konnte nicht erzeugt werden"
                detail={totpError}
              >
                {' '}
                <Button variant="ghost" onClick={() => void refreshTotp()}>
                  Erneut versuchen
                </Button>
              </InlineNotice>
            )}
            {!focusMode && detail.tags.length > 0 && (
              <div className="display-field display-field--tags">
                <span className="display-field__label">Tags</span>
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
                <h2>Notizen</h2>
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
                <h2>Lebenszyklus</h2>
              </header>
              {detail.type === 'credential' && (
                <div className="display-field">
                  <span className="display-field__label">Rotation</span>
                  <div className="display-field__value">
                    <span>
                      {detail.lifecycle.rotationExcluded
                        ? 'Bewusst ausgenommen'
                        : detail.lifecycle.rotationIntervalDays === null
                          ? 'Keine Erinnerung'
                          : `Alle ${String(detail.lifecycle.rotationIntervalDays)} Tage${detail.lifecycle.nextRotationDate ? ` · nächste am ${formatDateOnly(detail.lifecycle.nextRotationDate)}` : ''}`}
                    </span>
                  </div>
                </div>
              )}
              {detail.type === 'credential' && (
                <div className="display-field">
                  <span className="display-field__label">Lokal markierter Zwei-Faktor-Status</span>
                  <div className="display-field__value">
                    <span>
                      {
                        { unknown: 'Unbekannt', active: 'Aktiv', inactive: 'Nicht aktiv' }[
                          detail.lifecycle.twoFactorStatus
                        ]
                      }
                    </span>
                  </div>
                </div>
              )}
              {detail.lifecycle.expiryReminderDate !== null && (
                <div className="display-field">
                  <span className="display-field__label">Ablauf-Erinnerung</span>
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
                  <strong>Privaten Schlüssel exportieren</strong>
                  <small>
                    Der Export wird unverschlüsselt geschrieben und benötigt Master-Passwort plus
                    bewusste Bestätigung.
                  </small>
                </span>
              </div>
              <Button
                variant="danger-ghost"
                icon={<Download />}
                onClick={() => setPrivateKeyExportOpen(true)}
              >
                Export vorbereiten
              </Button>
            </section>
          )}

          {detail.type === 'wifi' && !detail.deletedAt && (
            <section className="sensitive-action-card">
              <div>
                <Wifi />
                <span>
                  <strong>WLAN-QR-Code anzeigen</strong>
                  <small>
                    Der QR-Code enthält SSID und Passwort und wird ausschließlich lokal erzeugt.
                  </small>
                </span>
              </div>
              <Button
                icon={<QrCode />}
                onClick={() => {
                  void window.vaulta.entries
                    .wifiQr({ vaultId: detail.vaultId, entryId: detail.id })
                    .then(setWifiQrData)
                    .catch((error: unknown) =>
                      notify('error', 'QR-Code konnte nicht erzeugt werden', describeError(error)),
                    );
                }}
              >
                QR-Code anzeigen
              </Button>
            </section>
          )}

          <div className="detail-cards">
            <section className="info-card attachment-card">
              <header>
                <div>
                  <FileText />
                  <h2>Anhänge</h2>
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
                        label={`${attachment.name} sicher ansehen`}
                        disabled={busyAttachment === attachment.id}
                        onClick={() => void previewAttachment(attachment)}
                      >
                        <Eye />
                      </IconButton>
                    )}
                    <IconButton
                      label={`${attachment.name} exportieren`}
                      disabled={busyAttachment === attachment.id}
                      onClick={() => void exportAttachment(attachment)}
                    >
                      <Download />
                    </IconButton>
                    <IconButton
                      label={`${attachment.name} entfernen`}
                      disabled={busyAttachment === attachment.id}
                      onClick={() => void removeAttachment(attachment)}
                    >
                      <Trash2 />
                    </IconButton>
                  </article>
                ))}
                {detail.attachments.length === 0 && <p>Noch keine Anhänge.</p>}
              </div>
              {!detail.deletedAt && (
                <Button
                  icon={<Plus />}
                  busy={busyAttachment === 'add'}
                  onClick={() => void addAttachment()}
                >
                  Anhang hinzufügen
                </Button>
              )}
            </section>

            <section className={`info-card security-card security-card--${securityState}`}>
              <header>
                <div>
                  <ShieldCheck />
                  <h2>Sicherheit</h2>
                </div>
                <span className="security-chip">
                  <SecurityIcon aria-hidden="true" /> {securityLabel}
                </span>
              </header>
              <div
                className="security-bars"
                role="img"
                aria-label={`Sicherheitszustand: ${securityLabel}`}
              >
                {[1, 2, 3, 4, 5].map((value) => (
                  <span key={value} />
                ))}
              </div>
              <p>
                {summary?.securityState === 'good'
                  ? 'Keine unmittelbaren lokalen Risiken für diesen Eintrag erkannt.'
                  : 'Unter „Sicherheit“ findest du konkrete lokale Empfehlungen.'}
              </p>
              <Button variant="ghost" icon={<Gauge />} onClick={onOpenSecurity}>
                Details anzeigen
              </Button>
            </section>
          </div>

          <footer className="detail-metadata">
            <span>Erstellt {formatDate(detail.createdAt)}</span>
            <span>Zuletzt geändert {formatDate(detail.updatedAt)}</span>
          </footer>
        </div>
      </div>

      <PasswordConfirm
        open={Boolean(revealPath)}
        title="Geheimnis anzeigen"
        description="Bestätige dein Master-Passwort. Der Wert wird nach 30 Sekunden wieder maskiert."
        onClose={() => setRevealPath(null)}
        onConfirm={async (password) => {
          if (revealPath) await reveal(revealPath, password);
        }}
      />
      <PasswordConfirm
        open={purgeOpen}
        title="Eintrag endgültig löschen?"
        description="Diese Aktion kann nicht rückgängig gemacht werden. Bestätige mit deinem Master-Passwort."
        confirmationLabel="Endgültig löschen"
        danger
        onClose={() => setPurgeOpen(false)}
        onConfirm={async (password) => {
          await onPurge(password);
          setPurgeOpen(false);
        }}
      />
      <Modal
        open={Boolean(preview) && !focusMode}
        title={preview?.attachment.name ?? 'Sichere Vorschau'}
        description="Die Vorschau existiert nur im entsperrten Arbeitsspeicher."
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
        {preview && (
          <InlineNotice kind="info">
            Vorschauen können Dateiinhalte darstellen. Öffne nur Anhänge, deren Ursprung du kennst.
          </InlineNotice>
        )}
      </Modal>
      <Modal
        open={privateKeyExportOpen}
        title="Privaten Schlüssel exportieren"
        description="Die Zieldatei ist nicht mehr durch Kryptris verschlüsselt. Verwahre sie nur so lange wie zwingend nötig."
        onClose={() => {
          setPrivateKeyExportOpen(false);
          setPrivateKeyPassword('');
          setPrivateKeyConfirmation('');
        }}
      >
        <div className="stack">
          <InlineNotice kind="error" title="Hochsensibler Klartextexport">
            Jede Person und jedes Programm mit Zugriff auf die exportierte Datei kann den privaten
            Schlüssel verwenden.
          </InlineNotice>
          <Field label="Zur Bestätigung PRIVATEN SCHLÜSSEL EXPORTIEREN eingeben">
            <input
              value={privateKeyConfirmation}
              autoComplete="off"
              onChange={(event) =>
                setPrivateKeyConfirmation(event.currentTarget.value.toUpperCase())
              }
            />
          </Field>
          <Field label="Master-Passwort">
            <PasswordInput
              value={privateKeyPassword}
              autoComplete="current-password"
              onChange={setPrivateKeyPassword}
            />
          </Field>
          <div className="modal__inline-actions">
            <Button variant="ghost" onClick={() => setPrivateKeyExportOpen(false)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              disabled={
                privateKeyConfirmation !== 'PRIVATEN SCHLÜSSEL EXPORTIEREN' || !privateKeyPassword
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
                        'Privater Schlüssel exportiert',
                        'Die Zieldatei liegt unverschlüsselt vor.',
                      );
                    setPrivateKeyExportOpen(false);
                    setPrivateKeyPassword('');
                    setPrivateKeyConfirmation('');
                  })
                  .catch((error: unknown) =>
                    notify('error', 'Export fehlgeschlagen', describeError(error)),
                  );
              }}
            >
              Unverschlüsselt exportieren
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        open={folderOpen}
        title="In Ordner verschieben"
        description={`„${detail.title}“ kommt in den gewählten Ordner.`}
        size="small"
        onClose={closeFolder}
        footer={
          <>
            <Button variant="ghost" onClick={closeFolder}>
              Abbrechen
            </Button>
            <Button variant="primary" busy={actionBusy} onClick={() => void moveToFolder()}>
              Verschieben
            </Button>
          </>
        }
      >
        <Field label="Ordner">
          <select
            value={shownFolderId}
            onChange={(event) => setTargetFolderId(event.currentTarget.value)}
          >
            <option value="">Ohne Ordner</option>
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
        description={`Die Aktion gilt für „${detail.title}“.`}
        busy={actionBusy}
        onClose={() => setTransferMode(null)}
        onRun={onRunAction}
      />
      <Modal
        open={Boolean(wifiQrData)}
        title="WLAN-QR-Code"
        description="Der QR-Code enthält das WLAN-Passwort. Zeige ihn nur Personen, die Zugang erhalten sollen."
        size="small"
        dismissOnBackdrop
        onClose={() => setWifiQrData(null)}
      >
        {wifiQrData && (
          <div className="wifi-qr">
            <img src={wifiQrData} alt={`QR-Code für ${detail.title}`} />
            <InlineNotice kind="warning">
              Schließe diese Ansicht nach dem Scannen. Screenshots können von Kryptris nicht
              vollständig verhindert werden.
            </InlineNotice>
          </div>
        )}
      </Modal>
    </section>
  );
}

// Links are shown, never followed; images are never loaded.
const MARKDOWN_COMPONENTS: Components = {
  a: ({ children }) => <span className="markdown-link">{children}</span>,
  img: ({ alt }) => <span>[Bild entfernt: {alt ?? 'ohne Beschreibung'}]</span>,
};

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
