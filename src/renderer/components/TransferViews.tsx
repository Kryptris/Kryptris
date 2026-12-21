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

import {
  EXPORT_PASSWORD_MIN_LENGTH,
  type AppState,
  type ExportFormat,
  type ImportCandidate,
  type ImportFormat,
  type ImportMapping,
  type ImportMappingProfile,
  type ImportPreview,
  type ImportSummary,
  type UnusableAttachmentItem,
  type VaultPackagePreviewDto,
} from '../../shared/models';
import { useManualBackup } from '../hooks/useManualBackup';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { describeError, describeUnusableAttachment, type ErrorDetail, formatDate } from '../utils';
import { Button, EmptyState, Field, InlineNotice, PasswordInput, ToolPage } from './ui';

/** The import sources in the order the picker offers them; their texts are in the catalogue. */
const IMPORT_FORMATS: readonly ImportFormat[] = [
  'bitwarden-json',
  'onepassword-csv',
  'lastpass-csv',
  'keepass-csv',
  'protonpass-json',
  'protonpass-csv',
  'dashlane-csv',
  'nordpass-csv',
  'roboform-csv',
  'chrome-csv',
  'edge-csv',
  'firefox-csv',
  'generic-csv',
  'generic-json',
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
  const m = useMessages();
  const t = m.transfer.import;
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
        notify('info', t.busy.title, t.busy.message);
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
          notify('error', t.readFailed, describeError(error));
        })
        .finally(() => setBusy(false));
    });
  }, [applyImportPreview, busy, format, notify, preview, t, vaultId]);

  const chooseFile = async () => {
    setBusy(true);
    try {
      const result = await window.vaulta.transfer.previewImport({ vaultId, format });
      if (result) {
        applyImportPreview(result);
      }
    } catch (error: unknown) {
      notify('error', t.readFailed, describeError(error));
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
      setMapping(result.mapping ?? EMPTY_MAPPING);
      setSelected(preselectedRows(result));
      setVisibleRows(IMPORT_PREVIEW_STEP);
      notify('success', t.mapping.remapped);
    } catch (error: unknown) {
      notify('error', t.mapping.remapFailed, describeError(error));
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
      notify('success', t.imported(result.imported), t.skipped(result.skipped));
      setPreview(null);
      setCompletedSummary(result.summary);
      onImported(result.entryIds, result.summary);
    } catch (error: unknown) {
      notify('error', t.failed, describeError(error));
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
      notify('error', t.mapping.nameMissing.title, t.mapping.nameMissing.message);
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
      notify('success', t.mapping.profileSaved);
    } catch (error: unknown) {
      notify('error', t.mapping.profileSaveFailed, describeError(error));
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
        notify('success', t.mapping.profileRemoved);
      }
    } catch (error: unknown) {
      notify('error', t.mapping.profileRemoveFailed, describeError(error));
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
      notify('error', m.transfer.packageImport.checkFailed, describeError(error));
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
        m.transfer.packageImport.imported.title,
        m.transfer.packageImport.imported.message(result.entryCount, result.attachmentCount),
      );
      onPackageImported(result.vaultId);
    } catch (error: unknown) {
      notify('error', m.transfer.packageImport.failed, describeError(error));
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
    <ToolPage title={t.title} description={t.description} className="transfer-view">
      {!preview ? (
        <>
          <section className="tool-card import-source" aria-labelledby="import-source-title">
            <header>
              <div>
                <FileUp aria-hidden="true" />
                <h2 id="import-source-title">{t.sourceTitle}</h2>
              </div>
            </header>
            <div className="import-source__row">
              <Field label={t.source}>
                <select
                  value={format}
                  onChange={(event) => setFormat(event.currentTarget.value as ImportFormat)}
                >
                  {IMPORT_FORMATS.map((item) => (
                    <option value={item} key={item}>
                      {`${t.formats[item].label} · ${t.formats[item].description}`}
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
                {t.chooseFile}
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
                if (event.dataTransfer.files.length !== 1) notify('error', t.dropOne);
              }}
            >
              <Upload aria-hidden="true" />
              <div>
                <strong>{t.dropHere}</strong>
                <p aria-live="polite">{t.dropLocal}</p>
              </div>
            </div>
            <InlineNotice kind="warning" title={t.sourceKept.title}>
              {t.sourceKept.message}
            </InlineNotice>
            <InlineNotice kind="info" title={t.enpass.title}>
              {t.enpass.message(t.formats['generic-csv'].label)}
            </InlineNotice>
          </section>
          {completedSummary && (
            <section className="tool-card import-result" aria-live="polite">
              <header>
                <div>
                  <Check />
                  <div>
                    <h2>{t.last.title}</h2>
                    <p>{t.last.description}</p>
                  </div>
                </div>
                {completedSummary.duplicates > 0 && (
                  <Button onClick={onOpenDuplicates}>{t.last.checkDuplicates}</Button>
                )}
              </header>
              <div className="backup-facts" aria-label={t.last.label}>
                <span>
                  <strong>{String(completedSummary.newEntries)}</strong>
                  {t.last.newEntries}
                </span>
                <span>
                  <strong>{String(completedSummary.skippedEntries)}</strong>
                  {t.last.skipped}
                </span>
                <span>
                  <strong>{String(completedSummary.duplicates)}</strong>
                  {t.last.duplicates}
                </span>
                <span>
                  <strong>
                    {String(completedSummary.warnings + completedSummary.invalidRows)}
                  </strong>
                  {t.last.notices}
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
                  <h2 id="package-import-title">{m.transfer.packageImport.title}</h2>
                  <p>{m.transfer.packageImport.description}</p>
                </div>
              </div>
            </header>
            {!packagePreview ? (
              <>
                <Field
                  label={m.transfer.packageImport.password}
                  hint={m.transfer.packageImport.passwordHint(EXPORT_PASSWORD_MIN_LENGTH)}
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
                  disabled={packagePassword.length < EXPORT_PASSWORD_MIN_LENGTH}
                  onClick={() => void previewPackage()}
                >
                  {m.transfer.packageImport.choose}
                </Button>
              </>
            ) : (
              <>
                <dl className="package-preview-facts">
                  <div>
                    <dt>{m.transfer.vault}</dt>
                    <dd>{packagePreview.vaultName}</dd>
                  </div>
                  <div>
                    <dt>{m.transfer.packageImport.exported}</dt>
                    <dd>{formatDate(packagePreview.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>{m.transfer.packageImport.entries}</dt>
                    <dd>{String(packagePreview.entryCount)}</dd>
                  </div>
                  <div>
                    <dt>{m.transfer.packageImport.attachments}</dt>
                    <dd>{String(packagePreview.attachmentCount)}</dd>
                  </div>
                </dl>
                <Field label={m.transfer.packageImport.targetName}>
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
                      <strong>{m.transfer.packageImport.allowSameName}</strong>
                      <small>{m.transfer.packageImport.sameNameHint}</small>
                    </span>
                  </label>
                )}
                <InlineNotice kind="info">{m.transfer.packageImport.newKeys}</InlineNotice>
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
                    {m.transfer.packageImport.other}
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
                    {m.transfer.packageImport.submit}
                  </Button>
                </footer>
              </>
            )}
          </section>
        </>
      ) : (
        <>
          <div className="wizard-steps" aria-label={t.steps.label}>
            <span className="is-complete">
              <Check />
              {t.steps.source}
            </span>
            <span className="is-active">{t.steps.preview}</span>
            <span>{t.steps.import}</span>
          </div>
          <section className="tool-card import-summary">
            <header>
              <div>
                <FileUp />
                <div>
                  <h2>{preview.sourceName}</h2>
                  <p>{t.found(preview.candidates.length, preview.errors.length)}</p>
                </div>
              </div>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                {t.otherFile}
              </Button>
            </header>
          </section>
          {passwordColumnMissing(preview) && (
            <InlineNotice kind="warning" title={t.passwordUnmapped.title}>
              {t.passwordUnmapped.message(
                t.mapping.title,
                t.mapping.fields.password,
                t.mapping.apply,
              )}
            </InlineNotice>
          )}
          {preview.mapping && (
            <section className="tool-card mapping-card">
              <header>
                <div>
                  <ArrowRight />
                  <h2>{t.mapping.title}</h2>
                </div>
                <Button onClick={() => void remap()} busy={busy}>
                  {t.mapping.apply}
                </Button>
              </header>
              <div className="mapping-grid">
                {(Object.keys(mapping) as Array<keyof ImportMapping>).map((key) => (
                  <Field label={t.mapping.fields[key]} key={key}>
                    <select
                      value={mapping[key]}
                      disabled={busy}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setMapping((current) => ({ ...current, [key]: value }));
                      }}
                    >
                      <option value="">{t.mapping.skip}</option>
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
                  title={t.mapping.profilesFailed}
                  detail={mappingProfilesError}
                >
                  {' '}
                  <Button
                    variant="ghost"
                    onClick={() => setMappingProfilesRetry((value) => value + 1)}
                  >
                    {m.common.retry}
                  </Button>
                </InlineNotice>
              )}
              <div className="mapping-profile-controls">
                <Field label={t.mapping.profile}>
                  <select
                    value={selectedMappingProfileId}
                    disabled={busy}
                    onChange={(event) => applyMappingProfile(event.currentTarget.value)}
                  >
                    <option value="">{t.mapping.newProfile}</option>
                    {mappingProfiles.map((profile) => (
                      <option value={profile.id} key={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t.mapping.name}>
                  <input
                    value={mappingProfileName}
                    maxLength={80}
                    autoComplete="off"
                    onChange={(event) => setMappingProfileName(event.currentTarget.value)}
                  />
                </Field>
                <div className="mapping-profile-controls__actions">
                  <Button busy={busy} onClick={() => void saveMappingProfile()}>
                    {selectedMappingProfileId ? t.mapping.update : t.mapping.save}
                  </Button>
                  <Button
                    variant="ghost"
                    busy={busy}
                    disabled={!selectedMappingProfileId}
                    onClick={() => void removeMappingProfile()}
                  >
                    {t.mapping.remove}
                  </Button>
                </div>
              </div>
              <InlineNotice kind="info">{t.mapping.privacy}</InlineNotice>
            </section>
          )}
          {preview.errors.length > 0 && (
            <InlineNotice kind="warning" title={t.rowsNotImported(countErrorRows(preview.errors))}>
              {preview.errors.slice(0, 3).map((error) => (
                <span className="notice-line" key={`${String(error.row)}-${error.message}`}>
                  {t.rowError(error.row, error.message)}
                </span>
              ))}
            </InlineNotice>
          )}
          <section className="tool-card import-table-card">
            <header>
              <div>
                <ShieldCheck />
                <h2>{t.preview.title}</h2>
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
                <span>{t.preview.selectAll}</span>
              </label>
            </header>
            {preview.candidates.length === 0 ? (
              <EmptyState title={t.preview.emptyTitle} description={t.preview.emptyDescription} />
            ) : (
              <>
                <div className="data-table" role="table">
                  <div className="data-table__head" role="row">
                    <span />
                    <span>{t.mapping.fields.title}</span>
                    <span>{t.mapping.fields.username}</span>
                    <span>{t.mapping.fields.url}</span>
                    <span>{t.preview.status}</span>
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
                    <span>{t.preview.shown(visibleRows, preview.candidates.length)}</span>
                    <Button
                      variant="ghost"
                      onClick={() => setVisibleRows((current) => current + IMPORT_PREVIEW_STEP)}
                    >
                      {t.preview.showMore(
                        Math.min(IMPORT_PREVIEW_STEP, preview.candidates.length - visibleRows),
                      )}
                    </Button>
                  </div>
                )}
              </>
            )}
            <footer className="card-actions">
              <span>{t.preview.selected(selected.size, preview.candidates.length)}</span>
              <Button
                variant="primary"
                busy={busy}
                disabled={selected.size === 0}
                icon={<Import />}
                onClick={() => void execute()}
              >
                {t.preview.submit}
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
  const t = useMessages().transfer.import.preview;
  return (
    <label className="data-table__row" role="row">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onToggle(candidate.sourceIndex, event.currentTarget.checked)}
      />
      <strong>{candidate.title || t.untitled}</strong>
      <span>{candidate.username || '—'}</span>
      <span>{candidate.website || '—'}</span>
      <span>
        {candidate.duplicateOf ? (
          <em className="status-pill status-pill--warning">{t.possibleDuplicate}</em>
        ) : (
          <em className="status-pill status-pill--good">{t.ready}</em>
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

function countErrorRows(errors: ImportPreview['errors']): number {
  // One row can carry several errors; the heading counts rows.
  return new Set(errors.map((error) => error.row)).size;
}

export function ExportView({ state, notify }: { state: AppState; notify: Notify }) {
  const m = useMessages();
  const t = m.transfer.export;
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
    (!cleartext ||
      (warningAccepted && confirmation === m.confirmations.exportCleartext && Boolean(password)));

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
            t.backupExported,
            left === 0 ? result.backup.path : t.backupIncomplete(result.backup.path, left),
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
      if (destination) notify('warning', t.cleartextCreated, destination);
      setPassword('');
      setConfirmation('');
    } catch (error: unknown) {
      notify('error', t.failed, describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tool-view transfer-view">
      <header className="tool-view__header">
        <p>{t.lead}</p>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={<Upload />}
          busy={busy}
          disabled={!canExport}
        >
          {t.submit}
        </Button>
      </header>
      <form id={formId} className="stack" onSubmit={(event) => void execute(event)}>
        <section className="tool-card">
          <header>
            <div>
              <FileUp />
              <h2>{t.format}</h2>
            </div>
          </header>
          <div className="export-format-grid">
            <FormatOption
              value="vaulta-backup"
              selected={format}
              title={t.formats['vaulta-backup'].title}
              description={t.formats['vaulta-backup'].description}
              icon={<LockKeyhole />}
              onSelect={setFormat}
            />
            <FormatOption
              value="json"
              selected={format}
              title={t.formats.json.title}
              description={t.formats.json.description}
              icon={<FileJson />}
              onSelect={setFormat}
            />
            <FormatOption
              value="csv"
              selected={format}
              title={t.formats.csv.title}
              description={t.formats.csv.description}
              icon={<FileSpreadsheet />}
              onSelect={setFormat}
            />
          </div>
        </section>
        <section className="tool-card">
          <header>
            <div>
              <ShieldCheck />
              <h2>{cleartext ? t.scopeCleartext : t.scopeBackup}</h2>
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
                      <small>{t.vaultEntries(vault.entryCount)}</small>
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
                  <strong>{m.transfer.includeAttachments}</strong>
                  <small>{t.attachmentsCleartext}</small>
                </span>
              </label>
            </>
          ) : (
            <InlineNotice kind="success" title={t.complete.title}>
              {t.complete.message}
            </InlineNotice>
          )}
        </section>
        {cleartext && (
          <section className="tool-card danger-zone">
            <header>
              <div>
                <AlertTriangle />
                <h2>{t.confirmTitle}</h2>
              </div>
            </header>
            <InlineNotice kind="error" title={t.unprotected.title}>
              {t.unprotected.message}
            </InlineNotice>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warningAccepted}
                onChange={(event) => setWarningAccepted(event.currentTarget.checked)}
              />
              <span>
                <strong>{t.understood}</strong>
              </span>
            </label>
            <Field label={t.confirmLabel(m.confirmations.exportCleartext)}>
              <input
                value={confirmation}
                autoComplete="off"
                onChange={(event) => setConfirmation(event.currentTarget.value.toUpperCase())}
              />
            </Field>
            <Field label={m.common.masterPassword}>
              <PasswordInput
                value={password}
                autoComplete="current-password"
                onChange={setPassword}
              />
            </Field>
          </section>
        )}
        <InlineNotice kind={cleartext ? 'warning' : 'success'}>
          {cleartext ? t.cleartextAdvice : t.backupAdvice}
        </InlineNotice>
        {!cleartext && skipped.length > 0 && (
          <InlineNotice kind="warning" title={t.skippedTitle}>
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
  const m = useMessages();
  const t = m.transfer.packageExport;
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
          t.exported.title,
          t.exported.message(
            result.entryCount,
            result.includesAttachments ? result.attachmentCount : null,
          ),
        );
      }
      setPassword('');
      setConfirmation('');
    } catch (error: unknown) {
      notify('error', t.failed, describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tool-view transfer-view">
      <header className="tool-view__header">
        <p>{t.lead}</p>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={<Archive />}
          busy={busy}
          disabled={
            !vaultId || password.length < EXPORT_PASSWORD_MIN_LENGTH || password !== confirmation
          }
        >
          {t.submit}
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
            <h2 id="package-export-title">{t.title}</h2>
          </div>
        </header>
        <div className="vault-package-export-fields">
          <Field label={m.transfer.vault}>
            <select value={vaultId} onChange={(event) => setVaultId(event.currentTarget.value)}>
              {state.vaults.map((vault) => (
                <option value={vault.id} key={vault.id}>
                  {t.vaultOption(vault.name, vault.entryCount)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t.password} hint={t.passwordHint(EXPORT_PASSWORD_MIN_LENGTH)}>
            <PasswordInput value={password} autoComplete="off" onChange={setPassword} />
          </Field>
          <Field label={t.repeat}>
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
            <strong>{m.transfer.includeAttachments}</strong>
            <small>{t.attachmentsEncrypted}</small>
          </span>
        </label>
        {confirmation && password !== confirmation && (
          <InlineNotice kind="error">{t.mismatch}</InlineNotice>
        )}
        <footer className="card-actions">
          <span>{t.protection}</span>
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
