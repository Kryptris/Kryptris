import {
  AlertTriangle,
  Check,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  type DataQualityFindingDto,
  type DataQualityFixPreviewDto,
  type DataQualityFixResultDto,
  type DataQualityReferenceDto,
  type DataQualityReportDto,
  type DuplicateCandidateDto,
  type DuplicateEntryReferenceDto,
  type DuplicateMergeChoiceDto,
  type DuplicateMergeCollectionChoiceDto,
  type DuplicateMergeDescriptionDto,
  type DuplicateMergeResultDto,
  type DuplicateScanDto,
  type LocalJobProgressEvent,
} from '../../shared/models';
import { useMessages } from '../i18n';
import { type ErrorDetail, describeError, formatDate } from '../utils';
import { Button, EmptyState, InlineNotice, LoadingState, Modal } from './ui';

export type QualityTab = 'duplicates' | 'data-quality';
type ScanKind = 'duplicates' | 'data-quality';

export interface RefreshableQualityScanRequest {
  requestId: string;
  refresh: boolean;
}

export interface DuplicateMergeDescriptionRequest {
  survivor: DuplicateEntryReferenceDto;
  duplicate: DuplicateEntryReferenceDto;
}

export interface DuplicateMergeExecutionRequest extends DuplicateMergeDescriptionRequest {
  fieldChoices: DuplicateMergeChoiceDto[];
  collectionChoices: DuplicateMergeCollectionChoiceDto[];
}

/** The hits of the last checks on screen, null before a check. */
export interface QualityCounts {
  duplicates: number | null;
  findings: number | null;
}

export interface DataQualityViewsProps {
  /** Which check is shown; the Sicherheit page's tabs choose it. */
  tab: QualityTab;
  progress: LocalJobProgressEvent | null;
  onScanDuplicates: (request: RefreshableQualityScanRequest) => Promise<DuplicateScanDto>;
  onDescribeMerge: (
    request: DuplicateMergeDescriptionRequest,
  ) => Promise<DuplicateMergeDescriptionDto>;
  onMerge: (request: DuplicateMergeExecutionRequest) => Promise<DuplicateMergeResultDto>;
  onTrashCandidate: (reference: DuplicateEntryReferenceDto) => Promise<unknown>;
  onScanDataQuality: (request: RefreshableQualityScanRequest) => Promise<DataQualityReportDto>;
  onPreviewFix: (findingId: string) => Promise<DataQualityFixPreviewDto>;
  onApplyFix: (token: string) => Promise<DataQualityFixResultDto>;
  onCancel: (requestId: string) => Promise<boolean>;
  onOpenFinding?: (reference: DataQualityReferenceDto) => void;
  /** Told the hit counts whenever a check is answered, for the page's tab badges. */
  onCountsChange?: (counts: QualityCounts) => void;
}

const toReference = (reference: DuplicateEntryReferenceDto): DuplicateEntryReferenceDto => ({
  vaultId: reference.vaultId,
  entryId: reference.entryId,
  updatedAt: reference.updatedAt,
});

const sameReference = (
  left: DuplicateEntryReferenceDto,
  right: DuplicateEntryReferenceDto,
): boolean => left.vaultId === right.vaultId && left.entryId === right.entryId;

export function DataQualityViews({
  tab: activeTab,
  progress,
  onScanDuplicates,
  onDescribeMerge,
  onMerge,
  onTrashCandidate,
  onScanDataQuality,
  onPreviewFix,
  onApplyFix,
  onCancel,
  onOpenFinding,
  onCountsChange,
}: DataQualityViewsProps) {
  const m = useMessages();
  const [duplicateScan, setDuplicateScan] = useState<DuplicateScanDto | null>(null);
  const [qualityReport, setQualityReport] = useState<DataQualityReportDto | null>(null);
  const [activeJob, setActiveJob] = useState<{
    requestId: string;
    kind: ScanKind;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [mergeDescription, setMergeDescription] = useState<DuplicateMergeDescriptionDto | null>(
    null,
  );
  const [fieldChoices, setFieldChoices] = useState<
    Record<string, DuplicateMergeChoiceDto['source']>
  >({});
  const [collectionChoices, setCollectionChoices] = useState<
    Record<string, DuplicateMergeCollectionChoiceDto['strategy']>
  >({});
  const [mergeConfirmed, setMergeConfirmed] = useState(false);
  const [describeBusy, setDescribeBusy] = useState(false);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeResult, setMergeResult] = useState<DuplicateMergeResultDto | null>(null);
  const [trashCandidate, setTrashCandidate] = useState<DuplicateCandidateDto['left'] | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [trashError, setTrashError] = useState<string | ErrorDetail | null>(null);
  const [fixPreview, setFixPreview] = useState<DataQualityFixPreviewDto | null>(null);
  const [previewBusyFindingId, setPreviewBusyFindingId] = useState<string | null>(null);
  const [fixBusy, setFixBusy] = useState(false);
  const [fixResult, setFixResult] = useState<DataQualityFixResultDto | null>(null);

  const duplicatePanelRef = useRef<HTMLElement>(null);
  const activeJobRef = useRef(activeJob);
  const cancelRef = useRef(onCancel);

  useEffect(() => {
    activeJobRef.current = activeJob;
  }, [activeJob]);

  useEffect(() => {
    cancelRef.current = onCancel;
  }, [onCancel]);

  const duplicateCount = duplicateScan?.candidates.length ?? null;
  const findingCount = qualityReport?.findings.length ?? null;
  useEffect(() => {
    onCountsChange?.({ duplicates: duplicateCount, findings: findingCount });
  }, [duplicateCount, findingCount, onCountsChange]);

  useEffect(
    () => () => {
      const job = activeJobRef.current;
      if (job !== null) void cancelRef.current(job.requestId).catch(() => undefined);
    },
    [],
  );

  const currentProgress =
    progress !== null &&
    progress.requestId === activeJob?.requestId &&
    progress.job === activeJob.kind
      ? progress
      : null;

  const runDuplicateScan = async (refresh: boolean) => {
    if (activeJobRef.current !== null) return;
    const requestId = crypto.randomUUID();
    const job = { requestId, kind: 'duplicates' as const };
    activeJobRef.current = job;
    setActiveJob(job);
    setError(null);
    setMergeResult(null);
    setLiveMessage(
      refresh ? m.dataQuality.live.duplicatesRefreshing : m.dataQuality.live.duplicatesStarted,
    );
    try {
      const result = await onScanDuplicates({ requestId, refresh });
      setDuplicateScan(result);
      setLiveMessage(m.dataQuality.live.duplicatesFound(result.candidates.length));
    } catch (scanError: unknown) {
      setError(describeError(scanError));
      setLiveMessage(m.dataQuality.live.duplicatesFailed);
    } finally {
      if (activeJobRef.current?.requestId === requestId) {
        activeJobRef.current = null;
        setActiveJob(null);
      }
      setCancelling(false);
    }
  };

  const runDataQualityScan = async (refresh: boolean) => {
    if (activeJobRef.current !== null) return;
    const requestId = crypto.randomUUID();
    const job = { requestId, kind: 'data-quality' as const };
    activeJobRef.current = job;
    setActiveJob(job);
    setError(null);
    setFixResult(null);
    setLiveMessage(
      refresh ? m.dataQuality.live.qualityRefreshing : m.dataQuality.live.qualityStarted,
    );
    try {
      const result = await onScanDataQuality({ requestId, refresh });
      setQualityReport(result);
      setLiveMessage(m.dataQuality.live.findingsFound(result.findings.length));
    } catch (scanError: unknown) {
      setError(describeError(scanError));
      setLiveMessage(m.dataQuality.live.qualityFailed);
    } finally {
      if (activeJobRef.current?.requestId === requestId) {
        activeJobRef.current = null;
        setActiveJob(null);
      }
      setCancelling(false);
    }
  };

  const cancelActiveJob = async () => {
    const job = activeJobRef.current;
    if (job === null || cancelling) return;
    setCancelling(true);
    try {
      const cancelled = await onCancel(job.requestId);
      setLiveMessage(
        cancelled ? m.dataQuality.live.cancelRequested : m.dataQuality.live.alreadyEnded,
      );
    } catch (cancelError: unknown) {
      setError(describeError(cancelError));
      setLiveMessage(m.dataQuality.live.cancelFailed);
      setCancelling(false);
    }
  };

  const openMerge = async (candidate: DuplicateCandidateDto, survivorSide: 'left' | 'right') => {
    const survivor = survivorSide === 'left' ? candidate.left : candidate.right;
    const duplicate = survivorSide === 'left' ? candidate.right : candidate.left;
    setDescribeBusy(true);
    setError(null);
    setMergeResult(null);
    try {
      const description = await onDescribeMerge({
        survivor: toReference(survivor),
        duplicate: toReference(duplicate),
      });
      setMergeDescription(description);
      setFieldChoices(
        Object.fromEntries(description.scalarFields.map((field) => [field.field, 'survivor'])),
      );
      setCollectionChoices(
        Object.fromEntries(description.collectionFields.map((field) => [field.field, 'union'])),
      );
      setMergeConfirmed(false);
      setLiveMessage(m.dataQuality.live.mergeOpened);
    } catch (descriptionError: unknown) {
      setError(describeError(descriptionError));
      setLiveMessage(m.dataQuality.live.mergeLoadFailed);
    } finally {
      setDescribeBusy(false);
    }
  };

  const closeMerge = () => {
    if (mergeBusy) return;
    setMergeDescription(null);
    setFieldChoices({});
    setCollectionChoices({});
    setMergeConfirmed(false);
  };

  const executeMerge = async () => {
    if (mergeDescription === null || !mergeConfirmed) return;
    setMergeBusy(true);
    setError(null);
    try {
      const result = await onMerge({
        survivor: toReference(mergeDescription.survivor),
        duplicate: toReference(mergeDescription.duplicate),
        fieldChoices: mergeDescription.scalarFields.map((field) => ({
          field: field.field,
          source: fieldChoices[field.field] ?? 'survivor',
        })),
        collectionChoices: mergeDescription.collectionFields.map((field) => ({
          field: field.field,
          strategy: collectionChoices[field.field] ?? 'union',
        })),
      });
      setMergeResult(result);
      setDuplicateScan((current) =>
        current === null
          ? current
          : {
              ...current,
              candidates: current.candidates.filter(
                (candidate) =>
                  !sameReference(candidate.left, result.survivor) &&
                  !sameReference(candidate.right, result.survivor) &&
                  !sameReference(candidate.left, result.duplicate) &&
                  !sameReference(candidate.right, result.duplicate),
              ),
            },
      );
      setMergeDescription(null);
      setFieldChoices({});
      setCollectionChoices({});
      setMergeConfirmed(false);
      setLiveMessage(m.dataQuality.live.merged);
    } catch (mergeError: unknown) {
      setError(describeError(mergeError));
      setLiveMessage(m.dataQuality.live.mergeFailed);
    } finally {
      setMergeBusy(false);
    }
  };

  const keepSeparate = (candidate: DuplicateCandidateDto) => {
    setDuplicateScan((current) =>
      current === null
        ? current
        : {
            ...current,
            candidates: current.candidates.filter(
              (currentCandidate) =>
                !(
                  sameReference(currentCandidate.left, candidate.left) &&
                  sameReference(currentCandidate.right, candidate.right)
                ),
            ),
          },
    );
    setLiveMessage(m.dataQuality.live.keptSeparate);
  };

  const openTrashConfirmation = (candidate: DuplicateCandidateDto['left']) => {
    setTrashError(null);
    setTrashCandidate(candidate);
  };

  const closeTrashConfirmation = () => {
    if (trashBusy) return;
    setTrashCandidate(null);
    setTrashError(null);
  };

  const confirmTrashCandidate = async () => {
    if (trashCandidate === null) return;
    const reference = toReference(trashCandidate);
    setTrashBusy(true);
    setTrashError(null);
    setError(null);
    try {
      await onTrashCandidate(reference);
      setDuplicateScan((current) =>
        current === null
          ? current
          : {
              ...current,
              candidates: current.candidates.filter(
                (candidate) =>
                  !sameReference(candidate.left, reference) &&
                  !sameReference(candidate.right, reference),
              ),
            },
      );
      setTrashCandidate(null);
      setLiveMessage(m.dataQuality.live.trashed);
      window.setTimeout(() => duplicatePanelRef.current?.focus(), 0);
    } catch (trashFailure: unknown) {
      setTrashError(describeError(trashFailure));
      setLiveMessage(m.dataQuality.live.trashFailed);
    } finally {
      setTrashBusy(false);
    }
  };

  const openFixPreview = async (finding: DataQualityFindingDto) => {
    setPreviewBusyFindingId(finding.id);
    setError(null);
    setFixResult(null);
    try {
      const preview = await onPreviewFix(finding.id);
      setFixPreview(preview);
      setLiveMessage(m.dataQuality.live.previewOpened);
    } catch (previewError: unknown) {
      setError(describeError(previewError));
      setLiveMessage(m.dataQuality.live.previewFailed);
    } finally {
      setPreviewBusyFindingId(null);
    }
  };

  const closeFixPreview = () => {
    if (!fixBusy) setFixPreview(null);
  };

  const applyFix = async () => {
    if (fixPreview === null) return;
    setFixBusy(true);
    setError(null);
    try {
      const result = await onApplyFix(fixPreview.token);
      setFixResult(result);
      setFixPreview(null);
      setQualityReport(null);
      setLiveMessage(m.dataQuality.live.fixApplied);
    } catch (fixError: unknown) {
      setError(describeError(fixError));
      setLiveMessage(m.dataQuality.live.fixFailed);
    } finally {
      setFixBusy(false);
    }
  };

  return (
    <section className="tool-view data-quality-view">
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </p>

      {error !== null && (
        <InlineNotice kind="error" title={m.dataQuality.actionFailed} detail={error} />
      )}

      {activeJob !== null && (
        <JobProgress
          kind={activeJob.kind}
          progress={currentProgress}
          cancelling={cancelling}
          onCancel={() => void cancelActiveJob()}
        />
      )}

      {activeTab === 'duplicates' ? (
        <section
          ref={duplicatePanelRef}
          aria-label={m.dataQuality.duplicatesLabel}
          aria-busy={activeJob?.kind === 'duplicates'}
          tabIndex={-1}
        >
          <DuplicatePanel
            scan={duplicateScan}
            busy={activeJob !== null || describeBusy}
            mergeResult={mergeResult}
            onScan={(refresh) => void runDuplicateScan(refresh)}
            onKeepSeparate={keepSeparate}
            onOpenMerge={(candidate, survivor) => void openMerge(candidate, survivor)}
            onTrashCandidate={openTrashConfirmation}
          />
        </section>
      ) : (
        <section
          aria-label={m.dataQuality.dataQualityLabel}
          aria-busy={activeJob?.kind === 'data-quality'}
        >
          <QualityPanel
            report={qualityReport}
            busy={activeJob !== null}
            previewBusyFindingId={previewBusyFindingId}
            fixResult={fixResult}
            onScan={(refresh) => void runDataQualityScan(refresh)}
            onPreviewFix={(finding) => void openFixPreview(finding)}
            {...(onOpenFinding === undefined ? {} : { onOpenFinding })}
          />
        </section>
      )}

      <MergeDialog
        description={mergeDescription}
        fieldChoices={fieldChoices}
        collectionChoices={collectionChoices}
        confirmed={mergeConfirmed}
        busy={mergeBusy}
        onFieldChoice={(field, source) => {
          setFieldChoices((current) => ({ ...current, [field]: source }));
          setMergeConfirmed(false);
        }}
        onCollectionChoice={(field, strategy) => {
          setCollectionChoices((current) => ({ ...current, [field]: strategy }));
          setMergeConfirmed(false);
        }}
        onConfirmedChange={setMergeConfirmed}
        onClose={closeMerge}
        onMerge={() => void executeMerge()}
      />

      <TrashCandidateDialog
        candidate={trashCandidate}
        busy={trashBusy}
        error={trashError}
        onClose={closeTrashConfirmation}
        onConfirm={() => void confirmTrashCandidate()}
      />

      <FixPreviewDialog
        preview={fixPreview}
        busy={fixBusy}
        onClose={closeFixPreview}
        onApply={() => void applyFix()}
      />
    </section>
  );
}

function JobProgress({
  kind,
  progress,
  cancelling,
  onCancel,
}: {
  kind: ScanKind;
  progress: LocalJobProgressEvent | null;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const m = useMessages();
  const total = Math.max(1, progress?.total ?? 1);
  const completed = Math.min(total, Math.max(0, progress?.completed ?? 0));
  const title = m.dataQuality.jobs[kind];
  // Main reports the phase as a string; one the catalogue does not know reads as running.
  const phases: Readonly<Record<string, string | undefined>> = m.dataQuality.phases;
  const phase =
    progress === null ? m.dataQuality.preparing : (phases[progress.phase] ?? m.dataQuality.running);

  return (
    <section className="quality-job" aria-labelledby="quality-job-title">
      <div>
        <strong id="quality-job-title">{title}</strong>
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

function DuplicatePanel({
  scan,
  busy,
  mergeResult,
  onScan,
  onKeepSeparate,
  onOpenMerge,
  onTrashCandidate,
}: {
  scan: DuplicateScanDto | null;
  busy: boolean;
  mergeResult: DuplicateMergeResultDto | null;
  onScan: (refresh: boolean) => void;
  onKeepSeparate: (candidate: DuplicateCandidateDto) => void;
  onOpenMerge: (candidate: DuplicateCandidateDto, survivor: 'left' | 'right') => void;
  onTrashCandidate: (candidate: DuplicateCandidateDto['left']) => void;
}) {
  const m = useMessages();
  return (
    <div className="quality-panel">
      <header className="quality-panel__header">
        <div>
          <h2>{m.dataQuality.duplicates.title}</h2>
          <p>{m.dataQuality.duplicates.description}</p>
        </div>
        <Button
          icon={<RefreshCw aria-hidden="true" />}
          busy={busy}
          onClick={() => onScan(scan !== null)}
        >
          {scan === null ? m.dataQuality.checkNow : m.dataQuality.refresh}
        </Button>
      </header>

      {mergeResult !== null && (
        <InlineNotice kind="success" title={m.dataQuality.duplicates.mergedTitle}>
          {m.dataQuality.duplicates.copiedAttachments(mergeResult.copiedAttachments)}{' '}
          {m.dataQuality.duplicates.deduplicatedAttachments(mergeResult.deduplicatedAttachments)}
        </InlineNotice>
      )}

      {scan === null ? (
        busy ? (
          <LoadingState label={m.dataQuality.duplicates.searching} />
        ) : (
          <EmptyState
            title={m.dataQuality.duplicates.emptyTitle}
            description={m.dataQuality.duplicates.emptyDescription}
            action={
              <Button icon={<Search aria-hidden="true" />} onClick={() => onScan(false)}>
                {m.dataQuality.duplicates.check}
              </Button>
            }
          />
        )
      ) : (
        <>
          <div className="quality-summary" aria-label={m.dataQuality.duplicates.summary.label}>
            <span>
              <strong>{m.common.figure(scan.activeEntryCount)}</strong>
              <small>{m.dataQuality.duplicates.summary.checked(scan.activeEntryCount)}</small>
            </span>
            <span>
              <strong>{m.common.figure(scan.candidates.length)}</strong>
              <small>{m.dataQuality.duplicates.summary.pairs(scan.candidates.length)}</small>
            </span>
            <span>
              <strong>
                {scan.truncated
                  ? m.dataQuality.duplicates.summary.limited
                  : m.dataQuality.duplicates.summary.complete}
              </strong>
              <small>{m.dataQuality.duplicates.summary.scope}</small>
            </span>
          </div>
          {scan.truncated && (
            <InlineNotice kind="warning" title={m.dataQuality.duplicates.truncatedTitle}>
              {m.dataQuality.duplicates.truncated}
            </InlineNotice>
          )}
          {scan.candidates.length === 0 ? (
            <EmptyState
              title={m.dataQuality.duplicates.noneTitle}
              description={m.dataQuality.duplicates.none}
            />
          ) : (
            <div className="duplicate-list">
              {scan.candidates.map((candidate) => (
                <article
                  className="duplicate-card"
                  key={`${candidate.left.vaultId}:${candidate.left.entryId}:${candidate.right.vaultId}:${candidate.right.entryId}`}
                >
                  <header>
                    <div>
                      <span
                        className={`status-pill ${
                          candidate.confidence === 'likely' ? 'status-pill--warning' : ''
                        }`}
                      >
                        {candidate.confidence === 'likely'
                          ? m.dataQuality.duplicates.likely
                          : m.dataQuality.duplicates.possible}
                      </span>
                      <span>{m.entryTypes[candidate.type]}</span>
                    </div>
                    <small>{m.dataQuality.duplicates.reasonCount(candidate.reasons.length)}</small>
                  </header>
                  <div className="duplicate-card__entries">
                    <DuplicateSide
                      label={m.dataQuality.duplicates.left}
                      candidate={candidate.left}
                      busy={busy}
                      onTrash={onTrashCandidate}
                    />
                    <span className="duplicate-card__separator" aria-hidden="true">
                      ⇄
                    </span>
                    <DuplicateSide
                      label={m.dataQuality.duplicates.right}
                      candidate={candidate.right}
                      busy={busy}
                      onTrash={onTrashCandidate}
                    />
                  </div>
                  <div className="duplicate-card__reasons">
                    <strong>{m.dataQuality.duplicates.why}</strong>
                    <ul>
                      {candidate.reasons.map((reason) => (
                        <li key={reason}>
                          <Check aria-hidden="true" />
                          <span>{m.dataQuality.reasons[reason]}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <footer>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => onKeepSeparate(candidate)}
                    >
                      {m.dataQuality.duplicates.keepSeparate}
                    </Button>
                    <div>
                      <Button disabled={busy} onClick={() => onOpenMerge(candidate, 'left')}>
                        {m.dataQuality.duplicates.leftAsMain}
                      </Button>
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() => onOpenMerge(candidate, 'right')}
                      >
                        {m.dataQuality.duplicates.rightAsMain}
                      </Button>
                    </div>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function DuplicateSide({
  label,
  candidate,
  busy,
  onTrash,
}: {
  label: string;
  candidate: DuplicateCandidateDto['left'];
  busy: boolean;
  onTrash: (candidate: DuplicateCandidateDto['left']) => void;
}) {
  const m = useMessages();
  return (
    <div className="duplicate-side">
      <small>{label}</small>
      <strong>{candidate.title || m.dataQuality.duplicates.untitled}</strong>
      {candidate.vaultName && <span>{m.dataQuality.duplicates.vault(candidate.vaultName)}</span>}
      <span>{candidate.subtitle || m.dataQuality.duplicates.noDescription}</span>
      <time dateTime={candidate.updatedAt}>
        {m.dataQuality.duplicates.changed(formatDate(candidate.updatedAt))}
      </time>
      <Button
        variant="danger-ghost"
        icon={<Trash2 aria-hidden="true" />}
        disabled={busy}
        onClick={() => onTrash(candidate)}
      >
        {m.dataQuality.duplicates.moveToTrash}
      </Button>
    </div>
  );
}

function QualityPanel({
  report,
  busy,
  previewBusyFindingId,
  fixResult,
  onScan,
  onPreviewFix,
  onOpenFinding,
}: {
  report: DataQualityReportDto | null;
  busy: boolean;
  previewBusyFindingId: string | null;
  fixResult: DataQualityFixResultDto | null;
  onScan: (refresh: boolean) => void;
  onPreviewFix: (finding: DataQualityFindingDto) => void;
  onOpenFinding?: (reference: DataQualityReferenceDto) => void;
}) {
  const m = useMessages();
  return (
    <div className="quality-panel">
      <header className="quality-panel__header">
        <div>
          <h2>{m.dataQuality.quality.title}</h2>
          <p>{m.dataQuality.quality.description}</p>
        </div>
        <Button
          icon={<RefreshCw aria-hidden="true" />}
          busy={busy}
          onClick={() => onScan(report !== null)}
        >
          {report === null ? m.dataQuality.checkNow : m.dataQuality.refresh}
        </Button>
      </header>

      {fixResult !== null && (
        <InlineNotice kind="success" title={m.dataQuality.quality.fixedTitle}>
          {m.dataQuality.quality.entriesAdjusted(fixResult.affectedEntryIds.length)}{' '}
          {m.dataQuality.quality.savedViewsCleaned(fixResult.savedViewsChanged)}{' '}
          {m.dataQuality.quality.checkAgain}
        </InlineNotice>
      )}

      {report === null ? (
        busy ? (
          <LoadingState label={m.dataQuality.quality.checking} />
        ) : (
          <EmptyState
            title={m.dataQuality.quality.emptyTitle}
            description={m.dataQuality.quality.emptyDescription}
            action={
              <Button icon={<ShieldCheck aria-hidden="true" />} onClick={() => onScan(false)}>
                {m.dataQuality.quality.check}
              </Button>
            }
          />
        )
      ) : (
        <>
          <div className="quality-summary" aria-label={m.dataQuality.quality.summary.label}>
            <span>
              <strong>{m.common.figure(report.scannedEntries)}</strong>
              <small>{m.dataQuality.quality.summary.checked(report.scannedEntries)}</small>
            </span>
            <span>
              <strong>{m.common.figure(report.findings.length)}</strong>
              <small>{m.dataQuality.quality.summary.findings(report.findings.length)}</small>
            </span>
            <span>
              <strong>{formatDate(report.generatedAt)}</strong>
              <small>{m.dataQuality.quality.summary.date}</small>
            </span>
          </div>
          {report.findings.length === 0 ? (
            <EmptyState
              title={m.dataQuality.quality.noneTitle}
              description={m.dataQuality.quality.none}
            />
          ) : (
            <div className="quality-finding-list" aria-label={m.dataQuality.quality.listLabel}>
              {report.findings.map((finding) => {
                const copy = m.dataQuality.findings[finding.code];
                return (
                  <article className="quality-finding" key={finding.id}>
                    <span
                      className={`quality-finding__icon quality-finding__icon--${finding.severity}`}
                      aria-hidden="true"
                    >
                      {finding.severity === 'warning' ? <AlertTriangle /> : <ShieldCheck />}
                    </span>
                    <div>
                      <header>
                        <div>
                          <span className="status-pill">
                            {m.dataQuality.quality.severity[finding.severity]}
                          </span>
                          <small>{m.dataQuality.references[finding.reference.kind]}</small>
                        </div>
                        <h3>{copy.title}</h3>
                      </header>
                      <p>{copy.description}</p>
                    </div>
                    <div className="quality-finding__action">
                      {onOpenFinding !== undefined &&
                        (finding.reference.kind === 'entry' ||
                          (finding.reference.kind === 'attachment' &&
                            finding.reference.entryId !== null)) && (
                          <Button variant="ghost" onClick={() => onOpenFinding(finding.reference)}>
                            {m.dataQuality.quality.openEntry}
                          </Button>
                        )}
                      {finding.fixCode === null ? (
                        <span>{m.dataQuality.quality.manual}</span>
                      ) : (
                        <Button
                          icon={<Wrench aria-hidden="true" />}
                          busy={previewBusyFindingId === finding.id}
                          disabled={
                            previewBusyFindingId !== null && previewBusyFindingId !== finding.id
                          }
                          onClick={() => onPreviewFix(finding)}
                        >
                          {m.dataQuality.quality.reviewFix}
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MergeDialog({
  description,
  fieldChoices,
  collectionChoices,
  confirmed,
  busy,
  onFieldChoice,
  onCollectionChoice,
  onConfirmedChange,
  onClose,
  onMerge,
}: {
  description: DuplicateMergeDescriptionDto | null;
  fieldChoices: Record<string, DuplicateMergeChoiceDto['source']>;
  collectionChoices: Record<string, DuplicateMergeCollectionChoiceDto['strategy']>;
  confirmed: boolean;
  busy: boolean;
  onFieldChoice: (field: string, source: DuplicateMergeChoiceDto['source']) => void;
  onCollectionChoice: (
    field: string,
    strategy: DuplicateMergeCollectionChoiceDto['strategy'],
  ) => void;
  onConfirmedChange: (confirmed: boolean) => void;
  onClose: () => void;
  onMerge: () => void;
}) {
  const m = useMessages();
  return (
    <Modal
      open={description !== null}
      title={m.dataQuality.merge.title}
      description={m.dataQuality.merge.description}
      size="wide"
      onClose={onClose}
      closeLabel={m.dataQuality.merge.close}
      footer={
        <div className="merge-dialog__footer">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={!confirmed} onClick={onMerge}>
            {m.dataQuality.merge.submit}
          </Button>
        </div>
      }
    >
      {description !== null && (
        <div className="merge-dialog">
          <div className="merge-overview">
            <div>
              <small>{m.dataQuality.merge.survivorKept}</small>
              <strong>{description.survivor.title || m.dataQuality.duplicates.untitled}</strong>
              <span>{description.survivor.subtitle || m.dataQuality.duplicates.noDescription}</span>
            </div>
            <span aria-hidden="true">←</span>
            <div>
              <small>{m.dataQuality.merge.duplicateTrashed}</small>
              <strong>{description.duplicate.title || m.dataQuality.duplicates.untitled}</strong>
              <span>
                {description.duplicate.subtitle || m.dataQuality.duplicates.noDescription}
              </span>
            </div>
          </div>

          {description.scalarFields.length > 0 && (
            <section aria-labelledby="merge-fields-title">
              <div className="subsection-heading">
                <div>
                  <h3 id="merge-fields-title">{m.dataQuality.merge.fieldsTitle}</h3>
                  <p>{m.dataQuality.merge.fieldsDescription}</p>
                </div>
              </div>
              <div className="merge-field-list">
                {description.scalarFields.map((field) => (
                  <fieldset className="merge-field" key={field.field}>
                    <legend>
                      {field.label}
                      {field.secret && <span>{m.dataQuality.merge.secretField}</span>}
                    </legend>
                    <div className="merge-field__options">
                      <label
                        className={
                          (fieldChoices[field.field] ?? 'survivor') === 'survivor'
                            ? 'is-selected'
                            : ''
                        }
                      >
                        <input
                          type="radio"
                          name={`merge-field-${field.field}`}
                          value="survivor"
                          checked={(fieldChoices[field.field] ?? 'survivor') === 'survivor'}
                          onChange={() => onFieldChoice(field.field, 'survivor')}
                        />
                        <span>
                          <strong>{m.dataQuality.merge.fromSurvivor}</strong>
                          <span className="merge-value">
                            {field.survivorPreview || m.dataQuality.merge.empty}
                          </span>
                        </span>
                      </label>
                      <label
                        className={fieldChoices[field.field] === 'duplicate' ? 'is-selected' : ''}
                      >
                        <input
                          type="radio"
                          name={`merge-field-${field.field}`}
                          value="duplicate"
                          checked={fieldChoices[field.field] === 'duplicate'}
                          onChange={() => onFieldChoice(field.field, 'duplicate')}
                        />
                        <span>
                          <strong>{m.dataQuality.merge.fromDuplicate}</strong>
                          <span className="merge-value">
                            {field.duplicatePreview || m.dataQuality.merge.empty}
                          </span>
                        </span>
                      </label>
                    </div>
                  </fieldset>
                ))}
              </div>
            </section>
          )}

          {description.collectionFields.length > 0 && (
            <section aria-labelledby="merge-collections-title">
              <div className="subsection-heading">
                <div>
                  <h3 id="merge-collections-title">{m.dataQuality.merge.collectionsTitle}</h3>
                  <p>{m.dataQuality.merge.collectionsDescription}</p>
                </div>
              </div>
              <div className="merge-collection-list">
                {description.collectionFields.map((field) => (
                  <fieldset className="merge-collection" key={field.field}>
                    <legend>{field.label}</legend>
                    <label>
                      <input
                        type="radio"
                        name={`merge-collection-${field.field}`}
                        checked={collectionChoices[field.field] === 'survivor'}
                        onChange={() => onCollectionChoice(field.field, 'survivor')}
                      />
                      <span>
                        {m.dataQuality.merge.survivorOnly}
                        <small>{m.dataQuality.merge.present(field.survivorCount)}</small>
                      </span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={`merge-collection-${field.field}`}
                        checked={collectionChoices[field.field] === 'duplicate'}
                        onChange={() => onCollectionChoice(field.field, 'duplicate')}
                      />
                      <span>
                        {m.dataQuality.merge.duplicateOnly}
                        <small>{m.dataQuality.merge.present(field.duplicateCount)}</small>
                      </span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={`merge-collection-${field.field}`}
                        checked={(collectionChoices[field.field] ?? 'union') === 'union'}
                        onChange={() => onCollectionChoice(field.field, 'union')}
                      />
                      <span>
                        {m.dataQuality.merge.union}
                        <small>{m.dataQuality.merge.unionHint}</small>
                      </span>
                    </label>
                  </fieldset>
                ))}
              </div>
            </section>
          )}

          {description.potentialAttachmentDuplicates > 0 && (
            <InlineNotice kind="info" title={m.dataQuality.merge.attachmentsTitle}>
              {m.dataQuality.merge.attachments(description.potentialAttachmentDuplicates)}
            </InlineNotice>
          )}

          <label className="merge-confirmation">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => onConfirmedChange(event.currentTarget.checked)}
            />
            <span>
              <strong>{m.dataQuality.merge.confirmTitle}</strong>
              {m.dataQuality.merge.confirm}
            </span>
          </label>
        </div>
      )}
    </Modal>
  );
}

function TrashCandidateDialog({
  candidate,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  candidate: DuplicateCandidateDto['left'] | null;
  busy: boolean;
  error: string | ErrorDetail | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const m = useMessages();
  return (
    <Modal
      open={candidate !== null}
      title={m.dataQuality.trash.title}
      description={m.dataQuality.trash.description}
      size="small"
      onClose={onClose}
      closeLabel={m.dataQuality.trash.close}
      footer={
        <div className="merge-dialog__footer">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            variant="danger"
            icon={<Trash2 aria-hidden="true" />}
            busy={busy}
            onClick={onConfirm}
          >
            {m.dataQuality.duplicates.moveToTrash}
          </Button>
        </div>
      }
    >
      {candidate !== null && (
        <div className="trash-candidate-confirmation">
          <InlineNotice kind="warning" title={m.dataQuality.trash.noticeTitle}>
            <strong>{candidate.title || m.dataQuality.duplicates.untitled}</strong>
            {candidate.subtitle && <span>{candidate.subtitle}</span>}
          </InlineNotice>
          <p>{m.dataQuality.trash.restorable}</p>
          {error !== null && (
            <InlineNotice kind="error" title={m.dataQuality.trash.failed} detail={error} />
          )}
        </div>
      )}
    </Modal>
  );
}

function FixPreviewDialog({
  preview,
  busy,
  onClose,
  onApply,
}: {
  preview: DataQualityFixPreviewDto | null;
  busy: boolean;
  onClose: () => void;
  onApply: () => void;
}) {
  const m = useMessages();
  return (
    <Modal
      open={preview !== null}
      title={preview?.title ?? m.dataQuality.fix.title}
      description={m.dataQuality.fix.description}
      size="medium"
      onClose={onClose}
      closeLabel={m.dataQuality.fix.close}
      footer={
        <div className="merge-dialog__footer">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            variant="primary"
            icon={<Wrench aria-hidden="true" />}
            busy={busy}
            onClick={onApply}
          >
            {m.dataQuality.fix.confirm}
          </Button>
        </div>
      }
    >
      {preview !== null && (
        <div className="quality-fix-preview">
          <span aria-hidden="true">
            <Wrench />
          </span>
          <div>
            <strong>{m.dataQuality.fix.proposed}</strong>
            <p>{preview.description}</p>
            <small>{m.dataQuality.fix.validUntil(formatDate(preview.expiresAt))}</small>
          </div>
        </div>
      )}
    </Modal>
  );
}
