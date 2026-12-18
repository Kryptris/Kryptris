import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  FileJson,
  FileSpreadsheet,
  FileUp,
  Import,
  LockKeyhole,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';
import { memo, useCallback, useEffect, useId, useState } from 'react';

import type {
  AppState,
  ExportFormat,
  ImportCandidate,
  ImportFormat,
  ImportMapping,
  ImportMappingProfile,
  ImportPreview,
  ImportSummary,
  UnusableAttachmentItem,
  VaultPackagePreviewDto,
} from '../../shared/models';
import { useManualBackup } from '../hooks/useManualBackup';
import type { Notify } from '../types';
import { describeError, describeUnusableAttachment, type ErrorDetail, formatDate } from '../utils';
import { Button, EmptyState, Field, InlineNotice, PasswordInput, ToolPage } from './ui';

const IMPORT_FORMATS: Array<{ value: ImportFormat; label: string; description: string }> = [
  { value: 'bitwarden-json', label: 'Bitwarden', description: 'JSON-Export' },
  { value: 'onepassword-csv', label: '1Password', description: 'CSV-Export' },
  { value: 'lastpass-csv', label: 'LastPass', description: 'CSV-Export' },
  { value: 'keepass-csv', label: 'KeePass / KeePassXC', description: 'CSV-Export' },
  { value: 'protonpass-json', label: 'Proton Pass', description: 'ZIP- oder JSON-Export' },
  { value: 'protonpass-csv', label: 'Proton Pass', description: 'CSV-Export' },
  { value: 'dashlane-csv', label: 'Dashlane', description: 'Credentials-CSV' },
  { value: 'nordpass-csv', label: 'NordPass', description: 'CSV-Export' },
  { value: 'roboform-csv', label: 'RoboForm', description: 'CSV-Export' },
  { value: 'chrome-csv', label: 'Google Chrome', description: 'Passwort-CSV' },
  { value: 'edge-csv', label: 'Microsoft Edge', description: 'Passwort-CSV' },
  { value: 'firefox-csv', label: 'Mozilla Firefox', description: 'Passwort-CSV' },
  { value: 'generic-csv', label: 'Generisches CSV', description: 'Felder selbst zuordnen' },
  { value: 'generic-json', label: 'Generisches JSON', description: 'Felder selbst zuordnen' },
];

// Rows of the import preview are rendered in steps, so a large export never
// builds thousands of rows at once.
const IMPORT_PREVIEW_STEP = 200;

const EMPTY_MAPPING: ImportMapping = {
  title: '',
  username: '',
  password: '',
  url: '',
  note: '',
  folder: '',
  tags: '',
};

export function ImportView({
  vaultId,
  notify,
  onImported,
  onOpenDuplicates,
  onPackageImported,
}: {
  vaultId: string;
  notify: Notify;
  onImported: (entryIds: string[], summary: ImportSummary) => void;
  onOpenDuplicates: () => void;
  onPackageImported: (vaultId: string) => void;
}) {
  const [format, setFormat] = useState<ImportFormat>('bitwarden-json');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>(EMPTY_MAPPING);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  const [visibleRows, setVisibleRows] = useState(IMPORT_PREVIEW_STEP);
  const [busy, setBusy] = useState(false);
  const [mappingProfiles, setMappingProfiles] = useState<ImportMappingProfile[]>([]);
  // Saved mappings that cannot be read are shown as such, not as "none saved".
  const [mappingProfilesError, setMappingProfilesError] = useState<ErrorDetail | null>(null);
  const [mappingProfilesRetry, setMappingProfilesRetry] = useState(0);
  const [mappingProfileName, setMappingProfileName] = useState('');
  const [selectedMappingProfileId, setSelectedMappingProfileId] = useState('');
  const [completedSummary, setCompletedSummary] = useState<ImportSummary | null>(null);
  const [packagePassword, setPackagePassword] = useState('');
  const [packagePreview, setPackagePreview] = useState<VaultPackagePreviewDto | null>(null);
  const [packageTargetName, setPackageTargetName] = useState('');
  const [packageAllowNameConflict, setPackageAllowNameConflict] = useState(false);
  const [packageBusy, setPackageBusy] = useState(false);
  const [dropActive, setDropActive] = useState(false);

  useEffect(() => {
    let active = true;
    void window.vaulta.transfer
      .listMappingProfiles()
      .then((profiles) => {
        if (!active) return;
        setMappingProfiles(profiles);
        setMappingProfilesError(null);
      })
      .catch((error: unknown) => {
        if (active) setMappingProfilesError(describeError(error));
      });
    return () => {
      active = false;
    };
  }, [mappingProfilesRetry]);

  const applyImportPreview = useCallback((result: ImportPreview) => {
    setPreview(result);
    setMapping(result.mapping ?? EMPTY_MAPPING);
    setSelected(preselectedRows(result));
    setVisibleRows(IMPORT_PREVIEW_STEP);
    setCompletedSummary(null);
  }, []);

  const toggleRow = useCallback((sourceIndex: number, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(sourceIndex);
      else next.delete(sourceIndex);
      return next;
    });
  }, []);

  useEffect(() => {
    return window.vaulta.transfer.onDroppedImport((drop) => {
      if (busy || preview !== null) {
        notify(
          'info',
          'Ein Import läuft bereits',
          'Schließe zuerst die offene Importvorschau und lege die Datei dann erneut ab.',
        );
        return;
      }
      setBusy(true);
      // Like a chosen file, a dropped file gets its columns detected by Main; the mapping of an
      // earlier preview does not belong to it.
      void window.vaulta.transfer
        .previewDroppedImport({ token: drop.token, vaultId, format })
        .then((result) => {
          if (result) applyImportPreview(result);
        })
        .catch((error: unknown) => {
          notify('error', 'Importdatei konnte nicht gelesen werden', describeError(error));
        })
        .finally(() => setBusy(false));
    });
  }, [applyImportPreview, busy, format, notify, preview, vaultId]);

  const chooseFile = async () => {
    setBusy(true);
    try {
      const result = await window.vaulta.transfer.previewImport({ vaultId, format });
      if (result) {
        applyImportPreview(result);
      }
    } catch (error: unknown) {
      notify('error', 'Importdatei konnte nicht gelesen werden', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const remap = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await window.vaulta.transfer.remapImport({ token: preview.token, mapping });
      setPreview(result);
      setSelected(preselectedRows(result));
      setVisibleRows(IMPORT_PREVIEW_STEP);
      notify('success', 'Felder neu zugeordnet');
    } catch (error: unknown) {
      notify('error', 'Zuordnung fehlgeschlagen', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const execute = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await window.vaulta.transfer.executeImport({
        token: preview.token,
        vaultId,
        selectedRows: preview.candidates
          .filter((candidate) => selected.has(candidate.sourceIndex))
          .map((candidate) => candidate.sourceIndex),
      });
      notify(
        'success',
        `${String(result.imported)} Einträge importiert`,
        `${String(result.skipped)} übersprungen`,
      );
      setPreview(null);
      setCompletedSummary(result.summary);
      onImported(result.entryIds, result.summary);
    } catch (error: unknown) {
      notify('error', 'Import fehlgeschlagen', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const applyMappingProfile = (profileId: string) => {
    setSelectedMappingProfileId(profileId);
    const profile = mappingProfiles.find((candidate) => candidate.id === profileId);
    if (!profile) {
      setMappingProfileName('');
      return;
    }
    setMapping(profile.mapping);
    setMappingProfileName(profile.name);
  };

  const saveMappingProfile = async () => {
    const name = mappingProfileName.trim();
    if (!name) {
      notify('error', 'Name für Feldzuordnung fehlt', 'Gib einen Namen für diese Zuordnung ein.');
      return;
    }
    setBusy(true);
    try {
      const saved = await window.vaulta.transfer.saveMappingProfile({
        ...(selectedMappingProfileId ? { id: selectedMappingProfileId } : {}),
        name,
        mapping,
      });
      setMappingProfiles((current) => {
        const withoutSaved = current.filter((profile) => profile.id !== saved.id);
        return [...withoutSaved, saved].sort((left, right) =>
          left.name.localeCompare(right.name, 'de'),
        );
      });
      setSelectedMappingProfileId(saved.id);
      setMappingProfileName(saved.name);
      notify('success', 'Feldzuordnung gespeichert');
    } catch (error: unknown) {
      notify('error', 'Feldzuordnung konnte nicht gespeichert werden', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const removeMappingProfile = async () => {
    if (!selectedMappingProfileId) return;
    setBusy(true);
    try {
      const removed = await window.vaulta.transfer.removeMappingProfile({
        id: selectedMappingProfileId,
      });
      if (removed) {
        setMappingProfiles((current) =>
          current.filter((profile) => profile.id !== selectedMappingProfileId),
        );
        setSelectedMappingProfileId('');
        setMappingProfileName('');
        notify('success', 'Gespeicherte Feldzuordnung entfernt');
      }
    } catch (error: unknown) {
      notify('error', 'Feldzuordnung konnte nicht entfernt werden', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const previewPackage = async () => {
    setPackageBusy(true);
    try {
      const result = await window.vaulta.transfer.previewVaultPackage({
        exportPassword: packagePassword,
      });
      if (result) {
        setPackagePreview(result);
        setPackageTargetName(result.vaultName);
        setPackageAllowNameConflict(false);
      }
    } catch (error: unknown) {
      setPackagePreview(null);
      notify('error', 'Tresor-Paket konnte nicht geprüft werden', describeError(error));
    } finally {
      setPackageBusy(false);
    }
  };

  const importPackage = async () => {
    if (!packagePreview) return;
    setPackageBusy(true);
    try {
      const result = await window.vaulta.transfer.importVaultPackage({
        token: packagePreview.token,
        exportPassword: packagePassword,
        targetVaultName: packageTargetName,
        allowNameConflict: packageAllowNameConflict,
      });
      setPackagePassword('');
      setPackagePreview(null);
      setPackageTargetName('');
      notify(
        'success',
        'Tresor-Paket importiert',
        `${String(result.entryCount)} Einträge und ${String(result.attachmentCount)} Anhänge wurden lokal verschlüsselt angelegt.`,
      );
      onPackageImported(result.vaultId);
    } catch (error: unknown) {
      notify('error', 'Tresor-Paket konnte nicht importiert werden', describeError(error));
    } finally {
      setPackageBusy(false);
    }
  };

  const requiresNameConflictConfirmation =
    packagePreview !== null &&
    packagePreview.nameConflict &&
    packageTargetName.trim().localeCompare(packagePreview.vaultName.trim(), 'de', {
      sensitivity: 'base',
    }) === 0;

  return (
    <ToolPage
      title="Daten importieren"
      description="Quelle auswählen, Felder prüfen und mögliche Dubletten bewusst behandeln."
      className="transfer-view"
    >
      {!preview ? (
        <>
          <section className="tool-card import-source" aria-labelledby="import-source-title">
            <header>
              <div>
                <FileUp aria-hidden="true" />
                <h2 id="import-source-title">Quelle und Datei</h2>
              </div>
            </header>
            <div className="import-source__row">
              <Field label="Quelle">
                <select
                  value={format}
                  onChange={(event) => setFormat(event.currentTarget.value as ImportFormat)}
                >
                  {IMPORT_FORMATS.map((item) => (
                    <option value={item.value} key={item.value}>
                      {`${item.label} · ${item.description}`}
                    </option>
                  ))}
                </select>
              </Field>
              <Button
                variant="primary"
                icon={<FileUp />}
                busy={busy}
                onClick={() => void chooseFile()}
              >
                Datei auswählen und lokal prüfen
              </Button>
            </div>
            <div
              className={`import-drop-target${dropActive ? ' is-dragging' : ''}`}
              data-vaulta-import-drop-target
              onDragEnter={(event) => {
                if (event.dataTransfer.types.includes('Files')) setDropActive(true);
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('Files')) {
                  event.preventDefault();
                  setDropActive(true);
                }
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setDropActive(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropActive(false);
                if (event.dataTransfer.files.length !== 1)
                  notify('error', 'Bitte genau eine Importdatei ablegen');
              }}
            >
              <Upload aria-hidden="true" />
              <div>
                <strong>Oder Datei hier ablegen</strong>
                <p aria-live="polite">
                  Der Dateipfad bleibt im Preload und Main-Prozess; gelesen wird nur lokal.
                </p>
              </div>
            </div>
            <InlineNotice kind="warning" title="Quelldatei bleibt erhalten">
              Kryptris löscht Importdateien niemals automatisch. Behandle unverschlüsselte Exporte
              anschließend sicher.
            </InlineNotice>
            <InlineNotice kind="info" title="Enpass als generisches CSV">
              Für Enpass gibt es kein verlässlich dokumentiertes natives Exportlayout. Wähle deshalb
              „Generisches CSV“ und ordne die Spalten selbst zu.
            </InlineNotice>
          </section>
          {completedSummary && (
            <section className="tool-card import-result" aria-live="polite">
              <header>
                <div>
                  <Check />
                  <div>
                    <h2>Letzter Import</h2>
                    <p>Die Zählwerte enthalten keine importierten Feldwerte oder Geheimnisse.</p>
                  </div>
                </div>
                {completedSummary.duplicates > 0 && (
                  <Button onClick={onOpenDuplicates}>Dubletten prüfen</Button>
                )}
              </header>
              <div className="backup-facts" aria-label="Importzusammenfassung">
                <span>
                  <strong>{String(completedSummary.newEntries)}</strong>neu
                </span>
                <span>
                  <strong>{String(completedSummary.skippedEntries)}</strong>übersprungen
                </span>
                <span>
                  <strong>{String(completedSummary.duplicates)}</strong>Dubletten
                </span>
                <span>
                  <strong>
                    {String(completedSummary.warnings + completedSummary.invalidRows)}
                  </strong>
                  Hinweise
                </span>
              </div>
            </section>
          )}
          <section
            className="tool-card vault-package-transfer"
            aria-labelledby="package-import-title"
          >
            <header>
              <div>
                <Archive />
                <div>
                  <h2 id="package-import-title">Kryptris-Tresor-Paket importieren</h2>
                  <p>
                    Das Paket wird lokal geprüft und als neuer Tresor mit neuen Schlüsseln angelegt.
                  </p>
                </div>
              </div>
            </header>
            {!packagePreview ? (
              <>
                <Field
                  label="Exportpasswort des Pakets"
                  hint="Mindestens 12 Zeichen; es wird nur für diese lokale Prüfung verwendet."
                >
                  <PasswordInput
                    value={packagePassword}
                    autoComplete="off"
                    onChange={setPackagePassword}
                  />
                </Field>
                <Button
                  icon={<Archive />}
                  busy={packageBusy}
                  disabled={packagePassword.length < 12}
                  onClick={() => void previewPackage()}
                >
                  Paket auswählen und prüfen
                </Button>
              </>
            ) : (
              <>
                <dl className="package-preview-facts">
                  <div>
                    <dt>Tresor</dt>
                    <dd>{packagePreview.vaultName}</dd>
                  </div>
                  <div>
                    <dt>Exportiert</dt>
                    <dd>{formatDate(packagePreview.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>Einträge</dt>
                    <dd>{String(packagePreview.entryCount)}</dd>
                  </div>
                  <div>
                    <dt>Anhänge</dt>
                    <dd>{String(packagePreview.attachmentCount)}</dd>
                  </div>
                </dl>
                <Field label="Name des neuen Tresors">
                  <input
                    value={packageTargetName}
                    maxLength={100}
                    autoComplete="off"
                    onChange={(event) => {
                      setPackageTargetName(event.currentTarget.value);
                      setPackageAllowNameConflict(false);
                    }}
                  />
                </Field>
                {requiresNameConflictConfirmation && (
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={packageAllowNameConflict}
                      onChange={(event) => setPackageAllowNameConflict(event.currentTarget.checked)}
                    />
                    <span>
                      <strong>Gleichen Tresornamen bewusst erlauben</strong>
                      <small>Der bestehende Tresor wird nicht ersetzt oder zusammengeführt.</small>
                    </span>
                  </label>
                )}
                <InlineNotice kind="info">
                  Quelle, Pfad und alte Schlüssel werden nicht übernommen. Anhänge werden vor der
                  Veröffentlichung mit neuen lokalen Schlüsseln verschlüsselt.
                </InlineNotice>
                <footer className="card-actions">
                  <Button
                    variant="ghost"
                    disabled={packageBusy}
                    onClick={() => {
                      setPackagePreview(null);
                      setPackagePassword('');
                      setPackageTargetName('');
                    }}
                  >
                    Anderes Paket
                  </Button>
                  <Button
                    variant="primary"
                    busy={packageBusy}
                    disabled={
                      packageTargetName.trim().length === 0 ||
                      (requiresNameConflictConfirmation && !packageAllowNameConflict)
                    }
                    onClick={() => void importPackage()}
                  >
                    Als neuen Tresor importieren
                  </Button>
                </footer>
              </>
            )}
          </section>
        </>
      ) : (
        <>
          <div className="wizard-steps" aria-label="Importschritte">
            <span className="is-complete">
              <Check />
              Quelle
            </span>
            <span className="is-active">2 Vorschau</span>
            <span>3 Import</span>
          </div>
          <section className="tool-card import-summary">
            <header>
              <div>
                <FileUp />
                <div>
                  <h2>{preview.sourceName}</h2>
                  <p>
                    {String(preview.candidates.length)} erkannte Einträge ·{' '}
                    {String(preview.errors.length)} Fehler
                  </p>
                </div>
              </div>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Andere Datei
              </Button>
            </header>
          </section>
          {passwordColumnMissing(preview) && (
            <InlineNotice kind="warning" title="Keine Spalte ist dem Passwort zugeordnet">
              Die Einträge würden ohne Passwort importiert. Wähle unter „Felder zuordnen“ bei
              „Passwort“ die Spalte mit den Passwörtern und klicke auf „Zuordnung anwenden“. Enthält
              die Datei keine Passwörter, kannst du trotzdem importieren.
            </InlineNotice>
          )}
          {preview.mapping && (
            <section className="tool-card mapping-card">
              <header>
                <div>
                  <ArrowRight />
                  <h2>Felder zuordnen</h2>
                </div>
                <Button onClick={() => void remap()} busy={busy}>
                  Zuordnung anwenden
                </Button>
              </header>
              <div className="mapping-grid">
                {(Object.keys(mapping) as Array<keyof ImportMapping>).map((key) => (
                  <Field
                    label={
                      {
                        title: 'Titel',
                        username: 'Benutzername',
                        password: 'Passwort',
                        url: 'Webseite',
                        note: 'Notiz',
                        folder: 'Ordner',
                        tags: 'Tags',
                      }[key]
                    }
                    key={key}
                  >
                    <select
                      value={mapping[key]}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setMapping((current) => ({ ...current, [key]: value }));
                      }}
                    >
                      <option value="">Nicht importieren</option>
                      {preview.detectedColumns.map((column) => (
                        <option key={column}>{column}</option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              {mappingProfilesError !== null && (
                <InlineNotice
                  kind="error"
                  title="Gespeicherte Zuordnungen konnten nicht geladen werden"
                  detail={mappingProfilesError}
                >
                  {' '}
                  <Button
                    variant="ghost"
                    onClick={() => setMappingProfilesRetry((value) => value + 1)}
                  >
                    Erneut versuchen
                  </Button>
                </InlineNotice>
              )}
              <div className="mapping-profile-controls">
                <Field label="Gespeicherte Zuordnung">
                  <select
                    value={selectedMappingProfileId}
                    onChange={(event) => applyMappingProfile(event.currentTarget.value)}
                  >
                    <option value="">Neue Zuordnung</option>
                    {mappingProfiles.map((profile) => (
                      <option value={profile.id} key={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Name der Zuordnung">
                  <input
                    value={mappingProfileName}
                    maxLength={80}
                    autoComplete="off"
                    onChange={(event) => setMappingProfileName(event.currentTarget.value)}
                  />
                </Field>
                <div className="mapping-profile-controls__actions">
                  <Button busy={busy} onClick={() => void saveMappingProfile()}>
                    {selectedMappingProfileId ? 'Zuordnung aktualisieren' : 'Zuordnung speichern'}
                  </Button>
                  <Button
                    variant="ghost"
                    busy={busy}
                    disabled={!selectedMappingProfileId}
                    onClick={() => void removeMappingProfile()}
                  >
                    Entfernen
                  </Button>
                </div>
              </div>
              <InlineNotice kind="info">
                Gespeichert werden nur Spaltennamen und Zuordnungen, niemals importierte Werte,
                Passwörter oder Notizen.
              </InlineNotice>
            </section>
          )}
          {preview.errors.length > 0 && (
            <InlineNotice kind="warning" title={rowsNotImportedTitle(preview.errors)}>
              {preview.errors.slice(0, 3).map((error) => (
                <span className="notice-line" key={`${String(error.row)}-${error.message}`}>
                  Zeile {String(error.row)}: {error.message}
                </span>
              ))}
            </InlineNotice>
          )}
          <section className="tool-card import-table-card">
            <header>
              <div>
                <ShieldCheck />
                <h2>Importvorschau</h2>
              </div>
              <label className="check-row check-row--tiny">
                <input
                  type="checkbox"
                  checked={selected.size === preview.candidates.length && selected.size > 0}
                  onChange={(event) =>
                    setSelected(
                      event.currentTarget.checked
                        ? new Set(preview.candidates.map((candidate) => candidate.sourceIndex))
                        : new Set(),
                    )
                  }
                />
                <span>Alle auswählen</span>
              </label>
            </header>
            {preview.candidates.length === 0 ? (
              <EmptyState
                title="Keine Einträge erkannt"
                description="Prüfe Format und Feldzuordnung."
              />
            ) : (
              <>
                <div className="data-table" role="table">
                  <div className="data-table__head" role="row">
                    <span />
                    <span>Titel</span>
                    <span>Benutzername</span>
                    <span>Webseite</span>
                    <span>Status</span>
                  </div>
                  {preview.candidates.slice(0, visibleRows).map((candidate) => (
                    <ImportPreviewRow
                      key={candidate.sourceIndex}
                      candidate={candidate}
                      checked={selected.has(candidate.sourceIndex)}
                      onToggle={toggleRow}
                    />
                  ))}
                </div>
                {visibleRows < preview.candidates.length && (
                  <div className="data-table__more">
                    <span>
                      {String(visibleRows)} von {String(preview.candidates.length)} Zeilen angezeigt
                    </span>
                    <Button
                      variant="ghost"
                      onClick={() => setVisibleRows((current) => current + IMPORT_PREVIEW_STEP)}
                    >
                      {`Weitere ${String(
                        Math.min(IMPORT_PREVIEW_STEP, preview.candidates.length - visibleRows),
                      )} Zeilen anzeigen`}
                    </Button>
                  </div>
                )}
              </>
            )}
            <footer className="card-actions">
              <span>
                {String(selected.size)} von {String(preview.candidates.length)} ausgewählt
              </span>
              <Button
                variant="primary"
                busy={busy}
                disabled={selected.size === 0}
                icon={<Import />}
                onClick={() => void execute()}
              >
                Auswahl verschlüsselt importieren
              </Button>
            </footer>
          </section>
        </>
      )}
    </ToolPage>
  );
}

function preselectedRows(preview: ImportPreview): Set<number> {
  return new Set(
    preview.candidates
      .filter((candidate) => candidate.selected)
      .map((candidate) => candidate.sourceIndex),
  );
}

const ImportPreviewRow = memo(function ImportPreviewRow({
  candidate,
  checked,
  onToggle,
}: {
  candidate: ImportCandidate;
  checked: boolean;
  onToggle: (sourceIndex: number, checked: boolean) => void;
}) {
  return (
    <label className="data-table__row" role="row">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onToggle(candidate.sourceIndex, event.currentTarget.checked)}
      />
      <strong>{candidate.title || 'Ohne Titel'}</strong>
      <span>{candidate.username || '—'}</span>
      <span>{candidate.website || '—'}</span>
      <span>
        {candidate.duplicateOf ? (
          <em className="status-pill status-pill--warning">Mögliche Dublette</em>
        ) : (
          <em className="status-pill status-pill--good">Bereit</em>
        )}
        {candidate.warnings.map((warning) => (
          <small key={warning}>{warning}</small>
        ))}
      </span>
    </label>
  );
});

/** These formats bring their own structure; Main does not apply the field mapping to them. */
const FIXED_STRUCTURE_FORMATS: ReadonlySet<ImportFormat> = new Set([
  'bitwarden-json',
  'protonpass-json',
  'protonpass-csv',
]);

/** The applied mapping leaves the password out, so every previewed entry would lack one. */
function passwordColumnMissing(preview: ImportPreview): boolean {
  return (
    preview.mapping !== null &&
    preview.mapping.password === '' &&
    preview.candidates.length > 0 &&
    !FIXED_STRUCTURE_FORMATS.has(preview.format)
  );
}

function rowsNotImportedTitle(errors: ImportPreview['errors']): string {
  // One row can carry several errors; the heading counts rows.
  const rows = new Set(errors.map((error) => error.row)).size;
  return rows === 1
    ? 'Eine Zeile wird nicht importiert'
    : `${String(rows)} Zeilen werden nicht importiert`;
}

export function ExportView({ state, notify }: { state: AppState; notify: Notify }) {
  const [format, setFormat] = useState<ExportFormat>('vaulta-backup');
  const [selectedVaults, setSelectedVaults] = useState<string[]>(
    state.vaults.map((vault) => vault.id),
  );
  const [includeAttachments, setIncludeAttachments] = useState(false);
  const [warningAccepted, setWarningAccepted] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<UnusableAttachmentItem[]>([]);
  const manualBackup = useManualBackup();
  const formId = useId();

  const cleartext = format !== 'vaulta-backup';
  const canExport =
    (!cleartext || selectedVaults.length > 0) &&
    (!cleartext || (warningAccepted && confirmation === 'EXPORTIEREN' && Boolean(password)));

  // Another format asks again; reset while rendering, not in an effect.
  const [shownFormat, setShownFormat] = useState(format);
  if (shownFormat !== format) {
    setShownFormat(format);
    setWarningAccepted(false);
    setConfirmation('');
    setPassword('');
  }

  const execute = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setSkipped([]);
    try {
      if (format === 'vaulta-backup') {
        // The same manual backup as on the backup page, with the same question.
        const result = await manualBackup.run(() =>
          window.vaulta.backup.create({ automatic: false }),
        );
        if (result) {
          setSkipped(result.skipped);
          const left = result.skipped.length;
          notify(
            left === 0 ? 'success' : 'warning',
            'Verschlüsseltes Backup exportiert',
            left === 0
              ? result.backup.path
              : `${result.backup.path} – ${left === 1 ? '1 Anhang ist' : `${String(left)} Anhänge sind`} nicht enthalten.`,
          );
        }
        return;
      }
      const destination = await window.vaulta.transfer.export({
        format,
        vaultIds: selectedVaults,
        warningAccepted,
        confirmation,
        includeAttachments,
        masterPassword: password,
      });
      if (destination) notify('warning', 'Klartextexport erstellt', destination);
      setPassword('');
      setConfirmation('');
    } catch (error: unknown) {
      notify('error', 'Export fehlgeschlagen', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tool-view transfer-view">
      <header className="tool-view__header">
        <p>Das verschlüsselte Kryptris-Format ist immer die sicherste Wahl.</p>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={<Upload />}
          busy={busy}
          disabled={!canExport}
        >
          Exportziel wählen
        </Button>
      </header>
      <form id={formId} className="stack" onSubmit={(event) => void execute(event)}>
        <section className="tool-card">
          <header>
            <div>
              <FileUp />
              <h2>Format</h2>
            </div>
          </header>
          <div className="export-format-grid">
            <FormatOption
              value="vaulta-backup"
              selected={format}
              title="Kryptris-Backup"
              description="Verschlüsselt, vollständig und mit Integritätsprüfung"
              icon={<LockKeyhole />}
              onSelect={setFormat}
            />
            <FormatOption
              value="json"
              selected={format}
              title="JSON"
              description="Strukturiert, aber vollständig unverschlüsselt"
              icon={<FileJson />}
              onSelect={setFormat}
            />
            <FormatOption
              value="csv"
              selected={format}
              title="CSV"
              description="Kompatibel, aber unverschlüsselt und reduziert"
              icon={<FileSpreadsheet />}
              onSelect={setFormat}
            />
          </div>
        </section>
        <section className="tool-card">
          <header>
            <div>
              <ShieldCheck />
              <h2>{cleartext ? 'Tresore und Anhänge' : 'Vollständiger Backup-Umfang'}</h2>
            </div>
          </header>
          {cleartext ? (
            <>
              <div className="vault-check-list">
                {state.vaults.map((vault) => (
                  <label className="check-row" key={vault.id}>
                    <input
                      type="checkbox"
                      checked={selectedVaults.includes(vault.id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedVaults((current) =>
                          checked
                            ? [...current, vault.id]
                            : current.filter((id) => id !== vault.id),
                        );
                      }}
                    />
                    <span>
                      <strong>{vault.name}</strong>
                      <small>{String(vault.entryCount)} Einträge</small>
                    </span>
                  </label>
                ))}
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={includeAttachments}
                  onChange={(event) => setIncludeAttachments(event.currentTarget.checked)}
                />
                <span>
                  <strong>Anhänge einschließen</strong>
                  <small>Anhänge werden separat und unverschlüsselt ausgegeben.</small>
                </span>
              </label>
            </>
          ) : (
            <InlineNotice kind="success" title="Immer vollständig">
              Ein natives Backup enthält alle Tresore, Einträge, Einstellungen, Anhänge und das
              verschlüsselte Aktivitätsprotokoll. Der Umfang ist absichtlich nicht reduzierbar,
              damit eine vollständige Wiederherstellung möglich bleibt.
            </InlineNotice>
          )}
        </section>
        {cleartext && (
          <section className="tool-card danger-zone">
            <header>
              <div>
                <AlertTriangle />
                <h2>Mehrstufige Klartextbestätigung</h2>
              </div>
            </header>
            <InlineNotice kind="error" title="Export ist nicht geschützt">
              Jede Person und jedes Programm mit Zugriff auf den Zielordner kann Passwörter und
              andere Geheimnisse lesen.
            </InlineNotice>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warningAccepted}
                onChange={(event) => setWarningAccepted(event.currentTarget.checked)}
              />
              <span>
                <strong>Ich verstehe, dass die Datei unverschlüsselt ist.</strong>
              </span>
            </label>
            <Field label="Zur Bestätigung EXPORTIEREN eingeben">
              <input
                value={confirmation}
                autoComplete="off"
                onChange={(event) => setConfirmation(event.currentTarget.value.toUpperCase())}
              />
            </Field>
            <Field label="Master-Passwort">
              <PasswordInput
                value={password}
                autoComplete="current-password"
                onChange={setPassword}
              />
            </Field>
          </section>
        )}
        <InlineNotice kind={cleartext ? 'warning' : 'success'}>
          {cleartext
            ? 'Wähle einen sicheren Zielordner und lösche nicht mehr benötigte Klartextkopien.'
            : 'Dieses Format bewahrt Verschlüsselung, Anhänge und Integritätsinformationen.'}
        </InlineNotice>
        {!cleartext && skipped.length > 0 && (
          <InlineNotice kind="warning" title="Backup erstellt. Nicht enthalten:">
            <ul className="backup-skip-list">
              {skipped.map((item, index) => (
                <li key={index}>• {describeUnusableAttachment(item)}</li>
              ))}
            </ul>
          </InlineNotice>
        )}
      </form>
      {manualBackup.dialog}
    </section>
  );
}

/** Exports one vault as a portable package (the Tresor-Paket tab). */
export function VaultPackageExportPanel({ state, notify }: { state: AppState; notify: Notify }) {
  const [vaultId, setVaultId] = useState(state.vaults[0]?.id ?? '');
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const formId = useId();

  // A vault that left the list is replaced while rendering, not in an effect.
  const [shownVaults, setShownVaults] = useState(state.vaults);
  if (shownVaults !== state.vaults) {
    setShownVaults(state.vaults);
    setVaultId((current) =>
      state.vaults.some((vault) => vault.id === current) ? current : (state.vaults[0]?.id ?? ''),
    );
  }

  if (state.vaults.length === 0) return null;

  const exportPackage = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirmation) return;
    setBusy(true);
    try {
      const result = await window.vaulta.transfer.exportVaultPackage({
        vaultId,
        exportPassword: password,
        includeAttachments,
      });
      if (result) {
        notify(
          'success',
          'Verschlüsseltes Tresor-Paket exportiert',
          `${String(result.entryCount)} Einträge${result.includesAttachments ? ` und ${String(result.attachmentCount)} Anhänge` : ''}; Pfad und Schlüssel bleiben lokal.`,
        );
      }
      setPassword('');
      setConfirmation('');
    } catch (error: unknown) {
      notify('error', 'Tresor-Paket konnte nicht exportiert werden', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tool-view transfer-view">
      <header className="tool-view__header">
        <p>Ein portables Paket enthält einen Tresor, aber niemals dein Profil oder lokale Keys.</p>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={<Archive />}
          busy={busy}
          disabled={!vaultId || password.length < 12 || password !== confirmation}
        >
          Paketexportziel wählen
        </Button>
      </header>
      <form
        id={formId}
        className="tool-card vault-package-transfer"
        aria-labelledby="package-export-title"
        onSubmit={(event) => void exportPackage(event)}
      >
        <header>
          <div>
            <Archive />
            <h2 id="package-export-title">Einzelnen Tresor als Paket exportieren</h2>
          </div>
        </header>
        <div className="vault-package-export-fields">
          <Field label="Tresor">
            <select value={vaultId} onChange={(event) => setVaultId(event.currentTarget.value)}>
              {state.vaults.map((vault) => (
                <option value={vault.id} key={vault.id}>
                  {vault.name} ({String(vault.entryCount)} Einträge)
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Exportpasswort"
            hint="Mindestens 12 Zeichen; verwende ein eigenständiges Passwort."
          >
            <PasswordInput value={password} autoComplete="off" onChange={setPassword} />
          </Field>
          <Field label="Exportpasswort wiederholen">
            <PasswordInput value={confirmation} autoComplete="off" onChange={setConfirmation} />
          </Field>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={includeAttachments}
            onChange={(event) => setIncludeAttachments(event.currentTarget.checked)}
          />
          <span>
            <strong>Anhänge einschließen</strong>
            <small>
              Anhänge bleiben im Paket verschlüsselt und werden beim Import neu verschlüsselt.
            </small>
          </span>
        </label>
        {confirmation && password !== confirmation && (
          <InlineNotice kind="error">
            Die beiden Exportpasswörter stimmen nicht überein.
          </InlineNotice>
        )}
        <footer className="card-actions">
          <span>Argon2id und ein eigener zufälliger Paketschlüssel schützen dieses Format.</span>
        </footer>
      </form>
    </section>
  );
}

function FormatOption({
  value,
  selected,
  title,
  description,
  icon,
  onSelect,
}: {
  value: ExportFormat;
  selected: ExportFormat;
  title: string;
  description: string;
  icon: ReactNode;
  onSelect: (value: ExportFormat) => void;
}) {
  return (
    <button
      type="button"
      className={selected === value ? 'is-active' : ''}
      aria-pressed={selected === value}
      onClick={() => onSelect(value)}
    >
      {icon}
      <span>
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      {selected === value && <Check />}
    </button>
  );
}
