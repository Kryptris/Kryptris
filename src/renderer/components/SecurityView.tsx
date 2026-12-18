import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Database,
  FileCheck2,
  HardDriveDownload,
  Info,
  KeyRound,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import { formatNumber } from '../../shared/i18n/format';
import type {
  BreachListStatusDto,
  BreachScanReportDto,
  IntegrityReportDto,
  LocalJobKind,
  LocalJobProgressEvent,
  RecoveryReadinessState,
  RecoveryReadinessStatusDto,
  SecurityCenterCardDto,
  SecurityCenterEntryFindingDto,
  SecurityCenterReportDto,
  SecurityFindingKind,
  SecuritySeverity,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify, WorkspaceSection } from '../types';
import { type ErrorDetail, describeError, formatDate } from '../utils';
import { Button, EmptyState, Field, InlineNotice, LoadingState, Modal, PasswordInput } from './ui';

interface SecurityJob {
  requestId: string;
  kind: Extract<LocalJobKind, 'security-center' | 'integrity' | 'breach-import' | 'breach-scan'>;
}

export interface SecurityViewProps {
  progressEvents: LocalJobProgressEvent[];
  notify: Notify;
  onScanCenter: (input: {
    requestId: string;
    refresh?: boolean;
  }) => Promise<SecurityCenterReportDto>;
  onGetRecoveryReadiness: () => Promise<RecoveryReadinessStatusDto>;
  onTestRecoveryReadiness: (input: { recoveryKey: string }) => Promise<RecoveryReadinessStatusDto>;
  onScanIntegrity: (input: { requestId: string; refresh?: boolean }) => Promise<IntegrityReportDto>;
  onSaveIntegrityReport: (input: { reportId: string }) => Promise<boolean>;
  onGetBreachListStatus: () => Promise<BreachListStatusDto>;
  onImportBreachList: (input: {
    requestId: string;
    sourceLabel: string;
    sourceDate: string;
  }) => Promise<BreachListStatusDto | null>;
  onScanBreachList: (input: {
    requestId: string;
    refresh?: boolean;
  }) => Promise<BreachScanReportDto>;
  onRemoveBreachList: () => Promise<BreachListStatusDto>;
  onCancel: (requestId: string) => Promise<boolean>;
  onNavigate: (section: WorkspaceSection) => void;
  onOpenSettings: (tab: 'security' | 'factors') => void;
  onOpenEntry: (vaultId: string, entryId: string) => void;
}

// Entry findings are rendered in steps, so a vault with a thousand findings
// does not build and lay out every row at once: an opened group shows its first
// rows, 'Alle anzeigen' then shows them in steps of 100.
const GROUP_PREVIEW = 5;
const FINDINGS_STEP = 100;

type FindingGroupId =
  | 'weak'
  | 'reused'
  | 'old'
  | 'two-factor'
  | 'expiry'
  | 'incomplete'
  | 'unprotected-key'
  | 'sensitive-field';

// The groups in the order they show; every finding kind belongs to one group.
const FINDING_GROUPS: FindingGroupId[] = [
  'weak',
  'reused',
  'old',
  'two-factor',
  'expiry',
  'incomplete',
  'unprotected-key',
  'sensitive-field',
];

const FINDING_GROUP_OF: Record<SecurityFindingKind, FindingGroupId> = {
  weak: 'weak',
  reused: 'reused',
  old: 'old',
  'rotation-due': 'old',
  'two-factor-missing': 'two-factor',
  'expiry-reminder-due': 'expiry',
  incomplete: 'incomplete',
  'unprotected-key': 'unprotected-key',
  'sensitive-field': 'sensitive-field',
};

const SEVERITY_RANK: Record<SecuritySeverity, number> = {
  good: 0,
  info: 1,
  warning: 2,
  critical: 3,
};

interface FindingGroupData {
  id: FindingGroupId;
  severity: SecuritySeverity;
  findings: SecurityCenterEntryFindingDto[];
}

function groupFindings(findings: SecurityCenterEntryFindingDto[]): FindingGroupData[] {
  const byGroup = new Map<FindingGroupId, FindingGroupData>();
  for (const finding of findings) {
    const id = FINDING_GROUP_OF[finding.kind];
    let group = byGroup.get(id);
    if (group === undefined) {
      group = { id, severity: finding.severity, findings: [] };
      byGroup.set(id, group);
    }
    group.findings.push(finding);
    if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[group.severity]) {
      group.severity = finding.severity;
    }
  }
  return FINDING_GROUPS.flatMap((id) => byGroup.get(id) ?? []);
}

// The top of the precaution score's scale: main computes it as 100 minus penalties.
const SCORE_MAX = 100;

const RECOVERY_SEVERITY: Record<RecoveryReadinessState, SecuritySeverity> = {
  'not-configured': 'warning',
  'never-tested': 'warning',
  failed: 'critical',
  stale: 'warning',
  ready: 'good',
};

const BREACH_STATUS_SEVERITY: Record<BreachListStatusDto['state'], SecuritySeverity> = {
  'not-configured': 'info',
  ready: 'good',
  missing: 'warning',
  corrupt: 'critical',
};

export function SecurityView({
  progressEvents,
  notify,
  onScanCenter,
  onGetRecoveryReadiness,
  onTestRecoveryReadiness,
  onScanIntegrity,
  onSaveIntegrityReport,
  onGetBreachListStatus,
  onImportBreachList,
  onScanBreachList,
  onRemoveBreachList,
  onCancel,
  onNavigate,
  onOpenSettings,
  onOpenEntry,
}: SecurityViewProps) {
  const m = useMessages();
  const [center, setCenter] = useState<SecurityCenterReportDto | null>(null);
  const [recovery, setRecovery] = useState<RecoveryReadinessStatusDto | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityReportDto | null>(null);
  const [breachStatus, setBreachStatus] = useState<BreachListStatusDto | null>(null);
  const [breachReport, setBreachReport] = useState<BreachScanReportDto | null>(null);
  const [activeJob, setActiveJob] = useState<SecurityJob | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [loadingMetadata, setLoadingMetadata] = useState(true);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [recoveryDialogOpen, setRecoveryDialogOpen] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | ErrorDetail | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [sourceLabel, setSourceLabel] = useState('');
  const [sourceDate, setSourceDate] = useState('');
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [removeConfirmed, setRemoveConfirmed] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  // Open groups and how many of their rows show; a group that is not in the map is collapsed.
  const [openGroups, setOpenGroups] = useState<ReadonlyMap<FindingGroupId, number>>(
    () => new Map(),
  );
  const activeJobRef = useRef<SecurityJob | null>(null);
  const mountedRef = useRef(true);
  const initialLoadStartedRef = useRef(false);
  const findingsRef = useRef<HTMLElement>(null);
  const breachFindingsRef = useRef<HTMLElement>(null);

  const setJob = (job: SecurityJob | null) => {
    activeJobRef.current = job;
    setActiveJob(job);
  };

  const currentProgress =
    activeJob === null
      ? null
      : (progressEvents.find(
          (event) => event.job === activeJob.kind && event.requestId === activeJob.requestId,
        ) ?? null);

  const runCenterScan = async (refresh: boolean) => {
    if (activeJobRef.current !== null) return;
    const job = { requestId: crypto.randomUUID(), kind: 'security-center' as const };
    setJob(job);
    setError(null);
    setLiveMessage(m.security.live.centerStarted);
    try {
      const report = await onScanCenter({ requestId: job.requestId, refresh });
      if (!mountedRef.current) return;
      setCenter(report);
      setLiveMessage(m.security.live.centerDone(report.score, SCORE_MAX));
    } catch (scanError: unknown) {
      if (!mountedRef.current) return;
      setError(describeError(scanError));
      setLiveMessage(m.security.live.centerFailed);
    } finally {
      const currentJob = activeJobRef.current as SecurityJob | null;
      if (mountedRef.current && currentJob?.requestId === job.requestId) setJob(null);
      if (mountedRef.current) setCancelling(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    if (!initialLoadStartedRef.current) {
      initialLoadStartedRef.current = true;
      void Promise.all([onGetRecoveryReadiness(), onGetBreachListStatus()])
        .then(([nextRecovery, nextBreach]) => {
          if (!mountedRef.current) return;
          setRecovery(nextRecovery);
          setBreachStatus(nextBreach);
        })
        .catch((metadataError: unknown) => {
          if (mountedRef.current) setError(describeError(metadataError));
        })
        .finally(() => {
          if (mountedRef.current) setLoadingMetadata(false);
        });
      void runCenterScan(false);
    }
    return () => {
      mountedRef.current = false;
      const job = activeJobRef.current;
      if (job !== null) void onCancel(job.requestId).catch(() => undefined);
    };
    // Die Callback-Referenzen stammen aus der API-Bridge; der Guard verhindert Doppelstarts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshCenter = () => {
    void runCenterScan(true);
  };

  const finishJob = (job: SecurityJob) => {
    if (activeJobRef.current?.requestId === job.requestId) setJob(null);
    setCancelling(false);
  };

  const refreshCenterAfterAction = () => {
    if (activeJobRef.current === null) void runCenterScan(true);
  };

  const runIntegrity = async (refresh: boolean) => {
    if (activeJobRef.current !== null) return;
    const job = { requestId: crypto.randomUUID(), kind: 'integrity' as const };
    setJob(job);
    setError(null);
    setLiveMessage(m.security.live.integrityStarted);
    try {
      const report = await onScanIntegrity({ requestId: job.requestId, refresh });
      if (!mountedRef.current) return;
      setIntegrity(report);
      setLiveMessage(
        report.success
          ? m.security.live.integrityClean
          : m.security.live.integrityFindings(report.findings.length),
      );
    } catch (scanError: unknown) {
      if (!mountedRef.current) return;
      setError(describeError(scanError));
      setLiveMessage(m.security.live.integrityFailed);
    } finally {
      if (mountedRef.current) {
        finishJob(job);
        refreshCenterAfterAction();
      }
    }
  };

  const submitRecoveryTest = async (event: FormEvent) => {
    event.preventDefault();
    if (recoveryBusy || recoveryKey.trim().length === 0) return;
    const submittedKey = recoveryKey;
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const status = await onTestRecoveryReadiness({ recoveryKey: submittedKey });
      if (!mountedRef.current) return;
      setRecovery(status);
      setRecoveryDialogOpen(false);
      notify(
        status.state === 'ready' ? 'success' : 'warning',
        status.state === 'ready'
          ? m.security.notices.recoveryReady
          : m.security.notices.recoveryNotReady,
      );
      refreshCenterAfterAction();
    } catch (testError: unknown) {
      if (mountedRef.current) {
        setRecoveryError(describeError(testError));
        void onGetRecoveryReadiness()
          .then((status) => {
            if (mountedRef.current) {
              setRecovery(status);
              refreshCenterAfterAction();
            }
          })
          .catch(() => undefined);
      }
    } finally {
      if (mountedRef.current) {
        setRecoveryKey('');
        setRecoveryBusy(false);
      }
    }
  };

  const closeRecoveryDialog = () => {
    setRecoveryDialogOpen(false);
    setRecoveryKey('');
    setRecoveryError(null);
  };

  const submitBreachImport = async (event: FormEvent) => {
    event.preventDefault();
    if (
      activeJobRef.current !== null ||
      sourceLabel.trim().length === 0 ||
      sourceDate.length === 0
    ) {
      return;
    }
    const job = { requestId: crypto.randomUUID(), kind: 'breach-import' as const };
    setJob(job);
    setImportDialogOpen(false);
    setError(null);
    setLiveMessage(m.security.live.breachImporting);
    try {
      const status = await onImportBreachList({
        requestId: job.requestId,
        sourceLabel: sourceLabel.trim(),
        sourceDate,
      });
      if (!mountedRef.current) return;
      if (status === null) {
        setLiveMessage(m.security.live.breachImportEnded);
        return;
      }
      setBreachStatus(status);
      setBreachReport(null);
      setSourceLabel('');
      setSourceDate('');
      notify('success', m.security.notices.breachImported, m.security.notices.noNetwork);
    } catch (importError: unknown) {
      if (!mountedRef.current) return;
      setError(describeError(importError));
      setLiveMessage(m.security.live.breachImportFailed);
    } finally {
      if (mountedRef.current) {
        finishJob(job);
        refreshCenterAfterAction();
      }
    }
  };

  const runBreachScan = async (refresh: boolean) => {
    if (activeJobRef.current !== null || breachStatus?.state !== 'ready') return;
    const job = { requestId: crypto.randomUUID(), kind: 'breach-scan' as const };
    setJob(job);
    setError(null);
    setLiveMessage(m.security.live.breachScanStarted);
    try {
      const report = await onScanBreachList({ requestId: job.requestId, refresh });
      if (!mountedRef.current) return;
      setBreachReport(report);
      setLiveMessage(
        report.findings.length === 0
          ? m.security.live.breachScanClean
          : m.security.live.breachScanFindings(report.findings.length),
      );
    } catch (scanError: unknown) {
      if (!mountedRef.current) return;
      setError(describeError(scanError));
      setLiveMessage(m.security.live.breachScanFailed);
      void onGetBreachListStatus()
        .then((status) => {
          if (mountedRef.current) setBreachStatus(status);
        })
        .catch(() => undefined);
    } finally {
      if (mountedRef.current) {
        finishJob(job);
        refreshCenterAfterAction();
      }
    }
  };

  const removeBreachList = async () => {
    if (!removeConfirmed || removeBusy || activeJobRef.current !== null) return;
    setRemoveBusy(true);
    try {
      const status = await onRemoveBreachList();
      if (!mountedRef.current) return;
      setBreachStatus(status);
      setBreachReport(null);
      setRemoveDialogOpen(false);
      setRemoveConfirmed(false);
      notify('success', m.security.notices.breachRemoved);
      refreshCenterAfterAction();
    } catch (removeError: unknown) {
      if (mountedRef.current) setError(describeError(removeError));
    } finally {
      if (mountedRef.current) setRemoveBusy(false);
    }
  };

  const cancelActiveJob = async () => {
    const job = activeJobRef.current;
    if (job === null || cancelling) return;
    setCancelling(true);
    try {
      const accepted = await onCancel(job.requestId);
      setLiveMessage(accepted ? m.security.live.cancelRequested : m.security.live.alreadyDone);
    } catch (cancelError: unknown) {
      setError(describeError(cancelError));
    } finally {
      if (mountedRef.current) setCancelling(false);
    }
  };

  const saveIntegrityReport = async () => {
    if (integrity === null || saveBusy) return;
    setSaveBusy(true);
    try {
      const saved = await onSaveIntegrityReport({ reportId: integrity.reportId });
      if (saved) notify('success', m.security.notices.integritySaved);
    } catch (saveError: unknown) {
      setError(describeError(saveError));
    } finally {
      setSaveBusy(false);
    }
  };

  const openEntry = useStableCallback(onOpenEntry);
  const entryFindings = center?.entryFindings;
  const findingGroups = useMemo(() => groupFindings(entryFindings ?? []), [entryFindings]);

  const toggleGroup = useCallback((id: FindingGroupId) => {
    setOpenGroups((current) => {
      const next = new Map(current);
      if (next.has(id)) next.delete(id);
      else next.set(id, GROUP_PREVIEW);
      return next;
    });
  }, []);

  const showGroupRows = useCallback((id: FindingGroupId) => {
    setOpenGroups((current) => {
      const shown = current.get(id) ?? 0;
      return new Map(current).set(
        id,
        shown <= GROUP_PREVIEW ? FINDINGS_STEP : shown + FINDINGS_STEP,
      );
    });
  }, []);

  const handleCardAction = useStableCallback((card: SecurityCenterCardDto) => {
    switch (card.action) {
      case 'review-credentials':
        findingsRef.current?.focus();
        break;
      case 'review-data-quality':
        onNavigate('quality');
        break;
      case 'open-factor-settings':
        onOpenSettings('factors');
        break;
      case 'change-master-password':
        onOpenSettings('security');
        break;
      case 'open-backups':
        onNavigate('backup');
        break;
      case 'test-recovery':
        setRecoveryDialogOpen(true);
        break;
      case 'run-integrity':
        void runIntegrity(true);
        break;
      case 'configure-breach-list':
        setImportDialogOpen(true);
        break;
      case 'review-breach-findings':
        breachFindingsRef.current?.focus();
        break;
      case 'none':
        break;
    }
  });

  return (
    <section className="tool-view security-center">
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>
      <header className="security-score">
        {center === null ? (
          <LoadingState label={m.security.preparing} />
        ) : (
          <>
            <div
              className="security-score__value"
              aria-label={m.security.score.label(center.score, SCORE_MAX)}
            >
              <strong>{String(center.score)}</strong>
              <span>{m.security.score.outOf(SCORE_MAX)}</span>
            </div>
            <div className="security-score__text">
              <h2>
                {center.score >= 80
                  ? m.security.score.good
                  : center.score >= 55
                    ? m.security.score.some
                    : m.security.score.open}
              </h2>
              <p>{m.security.score.explanation(formatDate(center.generatedAt))}</p>
            </div>
          </>
        )}
        <Button
          icon={<RefreshCw aria-hidden="true" />}
          busy={activeJob?.kind === 'security-center'}
          disabled={activeJob !== null && activeJob.kind !== 'security-center'}
          onClick={refreshCenter}
        >
          {m.security.score.rescan}
        </Button>
      </header>

      {error !== null && (
        <InlineNotice kind="error" title={m.security.actionFailed} detail={error} />
      )}

      {activeJob !== null && (
        <SecurityJobProgress
          job={activeJob}
          progress={currentProgress}
          cancelling={cancelling}
          onCancel={() => void cancelActiveJob()}
        />
      )}

      {center !== null && (
        <>
          <section
            className="security-center__section security-center__findings"
            aria-labelledby="credential-findings-title"
            ref={findingsRef}
            tabIndex={-1}
          >
            <h2 id="credential-findings-title">{m.security.findingsTitle}</h2>
            {findingGroups.length === 0 ? (
              <EmptyState
                title={m.security.noFindings.title}
                description={m.security.noFindings.description}
              />
            ) : (
              <div className="finding-groups">
                {findingGroups.map((group) => (
                  <FindingGroup
                    key={group.id}
                    group={group}
                    visible={openGroups.get(group.id) ?? 0}
                    onToggle={toggleGroup}
                    onShow={showGroupRows}
                    onOpenEntry={openEntry}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="security-center__section" aria-labelledby="security-areas-title">
            <h2 id="security-areas-title">{m.security.areasTitle}</h2>
            <ul className="security-areas" aria-label={m.security.areasLabel}>
              {center.cards.map((card) => (
                <SecurityAreaRow
                  key={card.id}
                  card={card}
                  disabled={activeJob !== null}
                  onAction={handleCardAction}
                />
              ))}
            </ul>
          </section>
        </>
      )}

      <section className="security-center__section" aria-labelledby="security-deeper-title">
        <h2 id="security-deeper-title">{m.security.deeperTitle}</h2>
        <div className="security-center__details">
          <RecoveryPanel
            status={recovery}
            loading={loadingMetadata}
            disabled={activeJob !== null}
            onTest={() => setRecoveryDialogOpen(true)}
          />
          <IntegrityPanel
            report={integrity}
            busy={activeJob?.kind === 'integrity'}
            saveBusy={saveBusy}
            disabled={activeJob !== null && activeJob.kind !== 'integrity'}
            onScan={() => void runIntegrity(true)}
            onSave={() => void saveIntegrityReport()}
          />
        </div>
        <BreachPanel
          status={breachStatus}
          report={breachReport}
          loading={loadingMetadata}
          busy={activeJob?.kind === 'breach-import' || activeJob?.kind === 'breach-scan'}
          disabled={activeJob !== null}
          findingsRef={breachFindingsRef}
          onImport={() => setImportDialogOpen(true)}
          onScan={() => void runBreachScan(true)}
          onRemove={() => setRemoveDialogOpen(true)}
          onOpenEntry={onOpenEntry}
        />
      </section>

      <Modal
        open={recoveryDialogOpen}
        title={m.security.recovery.dialog.title}
        description={m.security.recovery.dialog.description}
        size="small"
        onClose={closeRecoveryDialog}
      >
        <form
          className="security-center__dialog-form"
          onSubmit={(event) => void submitRecoveryTest(event)}
        >
          <Field label={m.common.recoveryKey} hint={m.security.recovery.dialog.hint}>
            <PasswordInput
              value={recoveryKey}
              onChange={setRecoveryKey}
              autoComplete="off"
              autoFocus
              ariaLabel={m.common.recoveryKey}
            />
          </Field>
          {recoveryError !== null && (
            <InlineNotice
              kind="error"
              title={m.security.recovery.dialog.failed}
              detail={recoveryError}
            />
          )}
          <div className="security-center__dialog-actions">
            <Button
              type="button"
              variant="ghost"
              disabled={recoveryBusy}
              onClick={closeRecoveryDialog}
            >
              {m.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              busy={recoveryBusy}
              disabled={recoveryKey.trim().length === 0}
            >
              {m.security.recovery.dialog.submit}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={importDialogOpen}
        title={m.security.breach.importDialog.title}
        description={m.security.breach.importDialog.description}
        size="small"
        onClose={() => setImportDialogOpen(false)}
      >
        <form
          className="security-center__dialog-form"
          onSubmit={(event) => void submitBreachImport(event)}
        >
          <Field
            label={m.security.breach.importDialog.sourceLabel}
            hint={m.security.breach.importDialog.sourceLabelHint}
          >
            <input
              autoFocus
              aria-label={m.security.breach.importDialog.sourceLabel}
              value={sourceLabel}
              maxLength={120}
              onChange={(event) => setSourceLabel(event.currentTarget.value)}
            />
          </Field>
          <Field
            label={m.security.breach.importDialog.sourceDate}
            hint={m.security.breach.importDialog.sourceDateHint}
          >
            <input
              type="date"
              aria-label={m.security.breach.importDialog.sourceDate}
              value={sourceDate}
              onChange={(event) => setSourceDate(event.currentTarget.value)}
            />
          </Field>
          <InlineNotice kind="info">{m.security.breach.importDialog.local}</InlineNotice>
          <div className="security-center__dialog-actions">
            <Button type="button" variant="ghost" onClick={() => setImportDialogOpen(false)}>
              {m.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<HardDriveDownload aria-hidden="true" />}
              disabled={sourceLabel.trim().length === 0 || sourceDate.length === 0}
            >
              {m.security.breach.importDialog.choose}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={removeDialogOpen}
        title={m.security.breach.removeDialog.title}
        description={m.security.breach.removeDialog.description}
        size="small"
        onClose={() => {
          if (!removeBusy) {
            setRemoveDialogOpen(false);
            setRemoveConfirmed(false);
          }
        }}
      >
        <div className="security-center__dialog-form">
          <InlineNotice kind="warning" title={m.security.breach.removeDialog.reimportTitle}>
            {m.security.breach.removeDialog.reimport}
          </InlineNotice>
          <label className="check-row">
            <input
              type="checkbox"
              checked={removeConfirmed}
              onChange={(event) => setRemoveConfirmed(event.currentTarget.checked)}
            />
            <span>{m.security.breach.removeDialog.confirm}</span>
          </label>
          <div className="security-center__dialog-actions">
            <Button
              variant="ghost"
              disabled={removeBusy}
              onClick={() => {
                setRemoveDialogOpen(false);
                setRemoveConfirmed(false);
              }}
            >
              {m.common.cancel}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 aria-hidden="true" />}
              busy={removeBusy}
              disabled={!removeConfirmed}
              onClick={() => void removeBreachList()}
            >
              {m.security.breach.remove}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}

/** A stable function that calls the latest `callback`, so memoized rows keep equal props. */
function useStableCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
): (...args: Args) => void {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);
  return useCallback((...args: Args) => callbackRef.current(...args), []);
}

const EntryFindingRow = memo(function EntryFindingRow({
  finding,
  onOpenEntry,
}: {
  finding: SecurityCenterEntryFindingDto;
  onOpenEntry: (vaultId: string, entryId: string) => void;
}) {
  const m = useMessages();
  return (
    <button
      type="button"
      className={`security-center__finding security-center__finding--${finding.severity}`}
      onClick={() => onOpenEntry(finding.vaultId, finding.entryId)}
    >
      <FindingIcon severity={finding.severity} />
      <span>
        <strong>{finding.entryTitle}</strong>
        <small>{m.security.entryFinding(finding.title, finding.vaultName)}</small>
        <span>{finding.recommendation}</span>
      </span>
    </button>
  );
});

const FindingGroup = memo(function FindingGroup({
  group,
  visible,
  onToggle,
  onShow,
  onOpenEntry,
}: {
  group: FindingGroupData;
  /** Rows on screen; 0 while the group is collapsed. */
  visible: number;
  onToggle: (id: FindingGroupId) => void;
  onShow: (id: FindingGroupId) => void;
  onOpenEntry: (vaultId: string, entryId: string) => void;
}) {
  const m = useMessages();
  const panelId = useId();
  const label = m.security.groups[group.id];
  const total = group.findings.length;
  const expanded = visible > 0;
  const shown = Math.min(visible, total);
  return (
    <section className={`finding-group finding-group--${group.severity}`}>
      <h3>
        <button
          type="button"
          className="finding-group__toggle"
          aria-expanded={expanded}
          aria-label={m.security.group.label(label, total)}
          {...(expanded ? { 'aria-controls': panelId } : {})}
          onClick={() => onToggle(group.id)}
        >
          <ChevronRight className="finding-group__chevron" aria-hidden="true" />
          <FindingIcon severity={group.severity} />
          <span>{label}</span>
          <span className="finding-group__count">{m.common.figure(total)}</span>
        </button>
      </h3>
      {expanded && (
        <div id={panelId}>
          <div className="security-center__finding-list">
            {group.findings.slice(0, shown).map((finding) => (
              <EntryFindingRow key={finding.id} finding={finding} onOpenEntry={onOpenEntry} />
            ))}
          </div>
          {shown < total && (
            <div className="security-center__more">
              <span>{m.security.group.shown(shown, total)}</span>
              <Button variant="ghost" onClick={() => onShow(group.id)}>
                {shown <= GROUP_PREVIEW
                  ? m.security.group.showAll
                  : m.security.group.showMore(Math.min(FINDINGS_STEP, total - shown))}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
});

const SecurityAreaRow = memo(function SecurityAreaRow({
  card,
  disabled,
  onAction,
}: {
  card: SecurityCenterCardDto;
  disabled: boolean;
  onAction: (card: SecurityCenterCardDto) => void;
}) {
  const m = useMessages();
  const copy = m.security.cards[card.id];
  const detail =
    card.findingCodes.length > 0
      ? card.findingCodes.map((code) => m.security.findings[code]).join(' ')
      : copy.description;
  return (
    <li className={`security-area security-area--${card.severity}`}>
      <FindingIcon severity={card.severity} />
      <span className="security-area__text">
        <strong>{copy.title}</strong>
        <small>
          {detail}
          {card.calculatedAt === null ? ` ${m.security.notCalculated}` : ''}
        </small>
      </span>
      <span className="security-area__state">
        {m.securityStates[card.severity]}
        {card.count > 0 ? ` · ${m.common.figure(card.count)}` : ''}
      </span>
      {card.action === 'none' ? (
        <span className="security-area__complete">{m.security.actions.none}</span>
      ) : (
        <Button variant="secondary" disabled={disabled} onClick={() => onAction(card)}>
          {m.security.actions[card.action]}
        </Button>
      )}
    </li>
  );
});

function RecoveryPanel({
  status,
  loading,
  disabled,
  onTest,
}: {
  status: RecoveryReadinessStatusDto | null;
  loading: boolean;
  disabled: boolean;
  onTest: () => void;
}) {
  const m = useMessages();
  return (
    <section className="tool-card security-center__detail-card" aria-labelledby="recovery-title">
      <header>
        <div>
          <KeyRound aria-hidden="true" />
          <div>
            <h2 id="recovery-title">{m.security.recovery.title}</h2>
            <p>{m.security.recovery.description}</p>
          </div>
        </div>
      </header>
      {loading && status === null ? (
        <LoadingState label={m.security.recovery.loading} />
      ) : status === null ? (
        <p className="security-center__muted">{m.security.unavailable}</p>
      ) : (
        <div className="security-center__detail-body">
          <StatusBadge severity={RECOVERY_SEVERITY[status.state]}>
            {m.security.recoveryStates[status.state]}
          </StatusBadge>
          <dl className="security-center__metadata">
            <div>
              <dt>{m.security.recovery.lastTest}</dt>
              <dd>
                {status.lastTestedAt === null
                  ? m.security.recovery.never
                  : formatDate(status.lastTestedAt)}
              </dd>
            </div>
            <div>
              <dt>{m.security.recovery.dueAfter}</dt>
              <dd>{m.security.recovery.days(status.staleAfterDays)}</dd>
            </div>
          </dl>
          {status.state !== 'not-configured' && (
            <Button variant="ghost" disabled={disabled} onClick={onTest}>
              {m.security.recovery.test}
            </Button>
          )}
          {status.state === 'not-configured' && (
            <p className="security-center__muted">{m.security.recovery.notConfigured}</p>
          )}
        </div>
      )}
    </section>
  );
}

function IntegrityPanel({
  report,
  busy,
  saveBusy,
  disabled,
  onScan,
  onSave,
}: {
  report: IntegrityReportDto | null;
  busy: boolean;
  saveBusy: boolean;
  disabled: boolean;
  onScan: () => void;
  onSave: () => void;
}) {
  const m = useMessages();
  return (
    <section className="tool-card security-center__detail-card" aria-labelledby="integrity-title">
      <header>
        <div>
          <FileCheck2 aria-hidden="true" />
          <div>
            <h2 id="integrity-title">{m.security.integrity.title}</h2>
            <p>{m.security.integrity.description}</p>
          </div>
        </div>
      </header>
      <div className="security-center__detail-body">
        {report === null ? (
          <p className="security-center__muted">{m.security.integrity.noReport}</p>
        ) : (
          <>
            <StatusBadge severity={report.success ? 'good' : 'critical'}>
              {report.success
                ? m.security.integrity.clean
                : m.security.integrity.findings(report.findings.length)}
            </StatusBadge>
            <p className="security-center__muted">
              {m.security.integrity.scanned(
                report.scannedVaults,
                report.scannedEntries,
                report.scannedAttachments,
                formatDate(report.generatedAt),
              )}
            </p>
            {report.findings.length > 0 && (
              <ul className="security-center__technical-findings">
                {report.findings.map((finding) => (
                  <li key={finding.id}>
                    <FindingIcon severity={finding.severity} />
                    <span>
                      <strong>{m.security.integrityFindings[finding.code]}</strong>
                      <small>
                        {m.security.integrity.scope(
                          m.security.scopes[finding.scope],
                          m.securityStates[finding.severity],
                        )}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <div className="security-center__inline-actions">
          <Button
            variant="ghost"
            icon={<RefreshCw aria-hidden="true" />}
            busy={busy}
            disabled={disabled}
            onClick={onScan}
          >
            {m.security.actions['run-integrity']}
          </Button>
          {report !== null && (
            <Button
              variant="ghost"
              icon={<Save aria-hidden="true" />}
              busy={saveBusy}
              disabled={busy}
              onClick={onSave}
            >
              {m.security.integrity.save}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function BreachPanel({
  status,
  report,
  loading,
  busy,
  disabled,
  findingsRef,
  onImport,
  onScan,
  onRemove,
  onOpenEntry,
}: {
  status: BreachListStatusDto | null;
  report: BreachScanReportDto | null;
  loading: boolean;
  busy: boolean;
  disabled: boolean;
  findingsRef: React.RefObject<HTMLElement | null>;
  onImport: () => void;
  onScan: () => void;
  onRemove: () => void;
  onOpenEntry: (vaultId: string, entryId: string) => void;
}) {
  const m = useMessages();
  return (
    <section
      className="tool-card security-center__breach"
      aria-labelledby="breach-title"
      ref={findingsRef}
      tabIndex={-1}
    >
      <header>
        <div>
          <Database aria-hidden="true" />
          <div>
            <h2 id="breach-title">{m.security.cards['breach-list'].title}</h2>
            <p>{m.security.breach.description}</p>
          </div>
        </div>
      </header>
      {loading && status === null ? (
        <LoadingState label={m.security.breach.loading} />
      ) : status === null ? (
        <p className="security-center__muted">{m.security.unavailable}</p>
      ) : (
        <div className="security-center__breach-body">
          <div className="security-center__breach-status">
            <StatusBadge severity={BREACH_STATUS_SEVERITY[status.state]}>
              {m.security.breachStates[status.state]}
            </StatusBadge>
            {status.state !== 'not-configured' && (
              <dl className="security-center__metadata">
                <div>
                  <dt>{m.security.breach.source}</dt>
                  <dd>{status.sourceLabel ?? m.security.breach.unnamed}</dd>
                </div>
                <div>
                  <dt>{m.security.breach.asOf}</dt>
                  <dd>{status.sourceDate ?? m.security.breach.unknown}</dd>
                </div>
                <div>
                  <dt>{m.security.breach.imported}</dt>
                  <dd>
                    {status.importedAt === null
                      ? m.security.breach.unknown
                      : formatDate(status.importedAt)}
                  </dd>
                </div>
                <div>
                  <dt>{m.security.breach.records}</dt>
                  <dd>{formatNumber(status.recordCount)}</dd>
                </div>
              </dl>
            )}
            <div className="security-center__inline-actions">
              <Button
                variant="ghost"
                icon={<HardDriveDownload aria-hidden="true" />}
                disabled={disabled}
                onClick={onImport}
              >
                {status.state === 'not-configured'
                  ? m.security.actions['configure-breach-list']
                  : m.security.breach.replace}
              </Button>
              {status.state === 'ready' && (
                <Button
                  variant="ghost"
                  icon={<RefreshCw aria-hidden="true" />}
                  busy={busy}
                  disabled={disabled}
                  onClick={onScan}
                >
                  {m.security.breach.scan}
                </Button>
              )}
              {status.state !== 'not-configured' && (
                <Button
                  variant="danger-ghost"
                  icon={<Trash2 aria-hidden="true" />}
                  disabled={disabled}
                  onClick={onRemove}
                >
                  {m.security.breach.remove}
                </Button>
              )}
            </div>
          </div>
          <div className="security-center__breach-results">
            {report === null ? (
              <EmptyState
                title={m.security.breach.noScan.title}
                description={m.security.breach.noScan.description}
              />
            ) : (
              <>
                <div className="security-center__result-summary">
                  <StatusBadge severity={report.findings.length === 0 ? 'good' : 'critical'}>
                    {report.findings.length === 0
                      ? m.security.breach.noMatches
                      : m.security.breach.affected(report.findings.length)}
                  </StatusBadge>
                  <span>
                    {m.security.breach.checked(
                      report.checkedPasswords,
                      report.checkedEntries,
                      formatDate(report.generatedAt),
                    )}
                  </span>
                </div>
                {report.findings.length > 0 && (
                  <div className="security-center__finding-list">
                    {report.findings.map((finding) => (
                      <button
                        type="button"
                        key={finding.id}
                        className="security-center__finding security-center__finding--critical"
                        onClick={() => onOpenEntry(finding.vaultId, finding.entryId)}
                      >
                        <CircleAlert aria-hidden="true" />
                        <span>
                          <strong>{m.security.breach.found}</strong>
                          <small>
                            {m.security.entryFinding(finding.entryTitle, finding.vaultName)}
                          </small>
                          <span>{m.security.breach.change}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function SecurityJobProgress({
  job,
  progress,
  cancelling,
  onCancel,
}: {
  job: SecurityJob;
  progress: LocalJobProgressEvent | null;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const m = useMessages();
  const total = Math.max(1, progress?.total ?? 1);
  const completed = Math.min(total, Math.max(0, progress?.completed ?? 0));
  // Main reports the phase as a string; one the catalogue does not know reads as running.
  const phases: Readonly<Record<string, string | undefined>> = m.security.phases;
  const phase =
    progress === null
      ? m.security.job.preparing
      : (phases[progress.phase] ?? m.security.job.running);
  const title = m.security.jobs[job.kind];
  return (
    <section className="security-center__job" aria-labelledby="security-job-title">
      <div>
        <strong id="security-job-title">{title}</strong>
        <span>
          {phase}
          {progress !== null && progress.total > 0
            ? ` · ${m.security.job.progress(completed, progress.total)}`
            : ''}
        </span>
      </div>
      <progress
        max={total}
        value={completed}
        aria-label={m.security.job.label(title, phase)}
        aria-valuetext={
          progress !== null && progress.total > 0
            ? m.security.job.completed(completed, progress.total)
            : m.security.job.waiting
        }
      />
      <Button variant="ghost" icon={<X aria-hidden="true" />} busy={cancelling} onClick={onCancel}>
        {m.common.cancel}
      </Button>
    </section>
  );
}

function StatusBadge({ severity, children }: { severity: SecuritySeverity; children: ReactNode }) {
  return (
    <span className={`security-center__status security-center__status--${severity}`}>
      {children}
    </span>
  );
}

function FindingIcon({ severity }: { severity: SecuritySeverity }) {
  if (severity === 'critical') return <CircleAlert aria-hidden="true" />;
  if (severity === 'warning') return <AlertTriangle aria-hidden="true" />;
  if (severity === 'good') return <CheckCircle2 aria-hidden="true" />;
  return <Info aria-hidden="true" />;
}
