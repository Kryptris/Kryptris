import {
  ArchiveRestore,
  CalendarClock,
  Check,
  DatabaseBackup,
  FolderOpen,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';

import type {
  AppState,
  AuditEvent,
  BackupHealthSnapshot,
  RestoreDryRunResult,
} from '../../shared/models';
import { messages } from '../../shared/i18n';
import type { Notify } from '../types';
import { type ManualBackupOutcome, useManualBackup } from '../hooks/useManualBackup';
import { useMessages } from '../i18n';
import { describeError, describeUnusableAttachment, formatBytes, formatDate } from '../utils';
import { BackupRestoreModal } from './BackupRestoreModal';
import { Button, EmptyState, InlineNotice, ToolPage } from './ui';

function BackupHealthDetails({ health }: { health: BackupHealthSnapshot }) {
  const m = useMessages().backup;
  const t = m.health;
  const latest = health.latestBackup;
  const backupDate = (value: string | null): string =>
    value === null ? t.summary.none : formatDate(value);
  const reachability = health.targetReachable ? t.reachable : t.unreachable;
  return (
    <>
      <InlineNotice
        kind={health.targetReachable ? 'success' : 'warning'}
        title={reachability.title}
      >
        {reachability.message}
      </InlineNotice>
      {health.sameDriveWarning && (
        <InlineNotice kind="warning" title={t.sameDrive.title}>
          {t.sameDrive.message}
        </InlineNotice>
      )}
      {health.unreadableBackupCount > 0 && (
        <InlineNotice kind="warning" title={t.unreadable.title}>
          {t.unreadable.message(health.unreadableBackupCount)}
        </InlineNotice>
      )}
      <dl className="security-center__metadata" aria-label={t.summary.label}>
        <div>
          <dt>{t.summary.checked}</dt>
          <dd>{String(health.backupCount)}</dd>
        </div>
        <div>
          <dt>{t.summary.totalSize}</dt>
          <dd>{formatBytes(health.totalSize)}</dd>
        </div>
        <div>
          <dt>{t.summary.daily}</dt>
          <dd>{String(health.generations.daily)}</dd>
        </div>
        <div>
          <dt>{t.summary.weekly}</dt>
          <dd>{String(health.generations.weekly)}</dd>
        </div>
        <div>
          <dt>{t.summary.monthly}</dt>
          <dd>{String(health.generations.monthly)}</dd>
        </div>
        <div>
          <dt>{t.summary.lastSuccess}</dt>
          <dd>{backupDate(health.lastSuccessfulBackupAt)}</dd>
        </div>
        <div>
          <dt>{t.summary.lastDryRun}</dt>
          <dd>{backupDate(health.lastSemanticVerificationAt)}</dd>
        </div>
      </dl>
      {latest === null ? (
        <InlineNotice kind="info" title={t.latest.noneTitle}>
          {t.latest.noneMessage}
        </InlineNotice>
      ) : (
        <dl className="security-center__metadata" aria-label={t.latest.label}>
          <div>
            <dt>{t.latest.label}</dt>
            <dd>{formatDate(latest.createdAt)}</dd>
          </div>
          <div>
            <dt>{t.latest.mode}</dt>
            <dd>{latest.automatic ? t.latest.automatic : t.latest.manual}</dd>
          </div>
          <div>
            <dt>{m.facts.vaults}</dt>
            <dd>{String(latest.vaultCount)}</dd>
          </div>
          <div>
            <dt>{m.facts.attachments}</dt>
            <dd>{String(latest.attachmentCount)}</dd>
          </div>
          <div>
            <dt>{m.facts.size}</dt>
            <dd>{formatBytes(latest.size)}</dd>
          </div>
        </dl>
      )}
      {health.lastFailure !== null && (
        <InlineNotice kind="warning" title={t.lastFailure}>
          {formatDate(health.lastFailure.occurredAt)} · {t.failures[health.lastFailure.code]}
        </InlineNotice>
      )}
    </>
  );
}

/** An action asked for from outside the page (Strg+K); each request object runs once. */
export interface BackupRequest {
  action: 'create' | 'restore' | 'dry-run';
}

/** The status the live region announces, as a key into the catalogue's backup.health texts. */
type HealthLiveMessage = 'loading' | 'refreshing' | 'updated' | 'failedLive';

export function BackupView({
  state,
  notify,
  onStateChange,
  onOpenSettings,
  request = null,
}: {
  state: AppState;
  notify: Notify;
  onStateChange: (state: AppState) => void;
  /** Einstellungen › Backups, the one place where the backup settings change. */
  onOpenSettings: () => void;
  request?: BackupRequest | null;
}) {
  const copy = useMessages();
  const m = copy.backup;
  const [lastBackup, setLastBackup] = useState<ManualBackupOutcome | null>(null);
  const manualBackup = useManualBackup();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<BackupHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  // The failure itself, not its text: the detail is described at render, so a fallback text
  // follows a language switch like every other label.
  const [healthError, setHealthError] = useState<{ cause: unknown } | null>(null);
  // A key, not a text, so the live region follows the language. Null until the first request
  // answers: the loading text is shown then.
  const [healthLiveMessage, setHealthLiveMessage] = useState<HealthLiveMessage | null>(null);
  const healthRequestRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The request alone; state changes only once it has answered. loadHealth shows the loading
  // state first, the initial state does so for the first request. The toast text is read when the
  // request runs, so a language switch starts no new request.
  const requestHealth = useCallback(
    (refresh: boolean): Promise<void> => {
      if (healthRequestRef.current) return Promise.resolve();
      healthRequestRef.current = true;
      const text = messages().backup;
      return window.vaulta.backup
        .getHealth({ requestId: crypto.randomUUID(), refresh })
        .then(
          (next) => {
            if (!mountedRef.current) return;
            setHealth(next);
            setHealthError(null);
            setHealthLiveMessage('updated');
          },
          (error: unknown) => {
            if (!mountedRef.current) return;
            setHealthError({ cause: error });
            setHealthLiveMessage('failedLive');
            notify('error', text.health.failed, describeError(error, text.checkDestination));
          },
        )
        .finally(() => {
          healthRequestRef.current = false;
          if (mountedRef.current) setHealthLoading(false);
        });
    },
    [notify],
  );

  const loadHealth = useCallback(
    async (refresh: boolean) => {
      if (healthRequestRef.current) return;
      if (mountedRef.current) {
        setHealthLoading(true);
        setHealthLiveMessage(refresh ? 'refreshing' : 'loading');
      }
      await requestHealth(refresh);
    },
    [requestHealth],
  );

  useEffect(() => {
    void requestHealth(false);
  }, [requestHealth]);

  const createBackup = async () => {
    setBusy(true);
    try {
      const result = await manualBackup.run(() =>
        window.vaulta.backup.create({ automatic: false }),
      );
      if (result) {
        setLastBackup(result);
        const left = result.skipped.length;
        notify(
          left === 0 ? 'success' : 'warning',
          m.created.title,
          left === 0 ? m.created.refreshing : m.created.notIncluded(left),
        );
        void loadHealth(true);
      }
    } catch (error: unknown) {
      notify('error', m.failed, describeError(error, m.checkDestination));
    } finally {
      setBusy(false);
    }
  };

  const handledRequest = useRef<BackupRequest | null>(null);
  const runRequest = useEffectEvent((next: BackupRequest) => {
    if (next.action === 'create') void createBackup();
    else if (next.action === 'restore') setRestoreOpen(true);
    else setDryRunOpen(true);
  });
  useEffect(() => {
    if (request === null || handledRequest.current === request) return;
    handledRequest.current = request;
    runRequest(request);
  }, [request]);

  const rotation = state.settings?.backupRotation ?? { daily: 7, weekly: 4, monthly: 6 };

  return (
    <section className="tool-view">
      <header className="tool-view__header">
        <p>{m.lead}</p>
        <Button
          variant="primary"
          icon={<DatabaseBackup />}
          busy={busy}
          onClick={() => void createBackup()}
        >
          {m.createNow}
        </Button>
      </header>
      <div className="dashboard-grid dashboard-grid--two">
        <section className="tool-card backup-destination">
          <header>
            <div>
              <FolderOpen />
              <h2>{m.destination.title}</h2>
            </div>
          </header>
          <div className="path-display">
            <FolderOpen />
            <span>{state.settings?.backupFolder ?? m.destination.askEachTime}</span>
          </div>
          <Button onClick={onOpenSettings}>{m.destination.change}</Button>
          <InlineNotice kind="info">{m.destination.separateDrive}</InlineNotice>
        </section>
        <section className="tool-card">
          <header>
            <div>
              <CalendarClock />
              <h2>{m.rotation.title}</h2>
            </div>
          </header>
          <div className="rotation-stats">
            <div>
              <strong>{String(rotation.daily)}</strong>
              <span>{m.rotation.daily}</span>
            </div>
            <div>
              <strong>{String(rotation.weekly)}</strong>
              <span>{m.rotation.weekly}</span>
            </div>
            <div>
              <strong>{String(rotation.monthly)}</strong>
              <span>{m.rotation.monthly}</span>
            </div>
          </div>
          <p className="muted-copy">
            {m.rotation.automatic(
              state.settings?.automaticBackups === true,
              copy.nav.settings,
              copy.settingsTabs.backup,
            )}
          </p>
        </section>
      </div>
      <section
        className="tool-card"
        aria-labelledby="backup-health-title"
        aria-busy={healthLoading}
      >
        <header>
          <div>
            <ShieldCheck />
            <div>
              <h2 id="backup-health-title">{m.health.title}</h2>
              <p>{m.health.description}</p>
            </div>
          </div>
          <Button icon={<RefreshCw />} busy={healthLoading} onClick={() => void loadHealth(true)}>
            {copy.common.refresh}
          </Button>
        </header>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {m.health[healthLiveMessage ?? 'loading']}
        </p>
        {healthError !== null && (
          <InlineNotice
            kind="error"
            title={m.health.failed}
            detail={describeError(healthError.cause, m.checkDestination)}
          >
            {' '}
            <Button variant="ghost" busy={healthLoading} onClick={() => void loadHealth(true)}>
              {copy.common.retry}
            </Button>
          </InlineNotice>
        )}
        {health !== null ? (
          <BackupHealthDetails health={health} />
        ) : (
          healthError === null && <InlineNotice kind="info">{m.health.loadingLocally}</InlineNotice>
        )}
      </section>
      {lastBackup && (
        <section className="tool-card last-backup">
          <header>
            <div>
              <Check />
              <h2>{m.session.title}</h2>
            </div>
          </header>
          <div className="backup-facts">
            <span>
              <strong>{formatDate(lastBackup.backup.createdAt)}</strong>
              {m.facts.time}
            </span>
            <span>
              <strong>{formatBytes(lastBackup.backup.size)}</strong>
              {m.facts.size}
            </span>
            <span>
              <strong>{String(lastBackup.backup.vaultCount)}</strong>
              {m.facts.vaults}
            </span>
            <span>
              <strong>{String(lastBackup.backup.attachmentCount)}</strong>
              {m.facts.attachments}
            </span>
          </div>
          {lastBackup.skipped.length > 0 && (
            <InlineNotice kind="warning" title={m.session.notIncludedTitle}>
              <ul className="backup-skip-list">
                {lastBackup.skipped.map((item, index) => (
                  <li key={index}>• {describeUnusableAttachment(item)}</li>
                ))}
              </ul>
            </InlineNotice>
          )}
        </section>
      )}
      <section className="tool-card restore-card">
        <header>
          <div>
            <Check />
            <div>
              <h2>{m.dryRun.title}</h2>
              <p>{m.dryRun.description}</p>
            </div>
          </div>
          <Button icon={<ShieldCheck />} onClick={() => setDryRunOpen(true)}>
            {m.dryRun.start}
          </Button>
        </header>
        <InlineNotice kind="info">{m.dryRun.note}</InlineNotice>
      </section>
      <section className="tool-card restore-card">
        <header>
          <div>
            <ArchiveRestore />
            <div>
              <h2>{copy.common.restoreBackup}</h2>
              <p>{m.restore.description}</p>
            </div>
          </div>
          <Button icon={<RotateCcw />} onClick={() => setRestoreOpen(true)}>
            {m.restore.wizard}
          </Button>
        </header>
        <InlineNotice kind="warning">{m.restore.warning}</InlineNotice>
      </section>
      <BackupRestoreModal
        open={restoreOpen}
        notify={notify}
        onClose={() => setRestoreOpen(false)}
        onRestored={onStateChange}
      />
      <BackupRestoreModal
        open={dryRunOpen}
        mode="dry-run"
        notify={notify}
        onClose={() => setDryRunOpen(false)}
        onRestored={onStateChange}
        onDryRunCompleted={(result: RestoreDryRunResult) => {
          const missing = result.missingAttachments;
          if (missing > 0) {
            notify('warning', m.dryRun.checked, m.dryRun.missing(missing));
          } else {
            notify(
              'success',
              m.dryRun.checked,
              m.dryRun.verified(result.vaultCount, result.attachmentCount),
            );
          }
          void loadHealth(true);
        }}
      />
      {manualBackup.dialog}
    </section>
  );
}

export function AuditView({ notify }: { notify: Notify }) {
  const copy = useMessages();
  const t = copy.auditLog;
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [filter, setFilter] = useState<'all' | AuditEvent['type']>('all');
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  // A protocol that cannot be read (damaged file) is shown in place of the list.
  // The failure itself: its detail is described at render, so a fallback text follows the language.
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null);
  const listTitleId = useId();

  const load = async (reset = false) => {
    setLoading(true);
    try {
      const values = await window.vaulta.audit.list({
        offset: reset ? 0 : events.length,
        limit: 100,
      });
      setEvents((current) => (reset ? values : [...current, ...values]));
      setHasMore(values.length === 100);
      if (reset) setLoadError(null);
    } catch (error: unknown) {
      if (reset) setLoadError({ cause: error });
      else notify('error', t.loadFailed, describeError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void window.vaulta.audit
      .list({ offset: 0, limit: 100 })
      .then((values) => {
        if (!active) return;
        setEvents(values);
        setHasMore(values.length === 100);
      })
      .catch((error: unknown) => {
        if (active) setLoadError({ cause: error });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const shown = useMemo(
    () => (filter === 'all' ? events : events.filter((event) => event.type === filter)),
    [events, filter],
  );
  const eventTypes = useMemo(() => [...new Set(events.map((event) => event.type))], [events]);

  return (
    <ToolPage
      title={t.title}
      description={t.description}
      actions={
        <Button icon={<RefreshCw />} busy={loading} onClick={() => void load(true)}>
          {copy.common.refresh}
        </Button>
      }
    >
      <section className="tool-card audit-card">
        <header>
          <div>
            <History aria-hidden="true" />
            <h2 id={listTitleId}>{t.events}</h2>
          </div>
          <select
            aria-label={t.filter}
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}
          >
            <option value="all">{t.all}</option>
            {eventTypes.map((type) => (
              <option value={type} key={type}>
                {t.types[type]}
              </option>
            ))}
          </select>
        </header>
        {loadError !== null ? (
          <InlineNotice kind="error" title={t.loadFailed} detail={describeError(loadError.cause)}>
            {' '}
            <Button variant="ghost" busy={loading} onClick={() => void load(true)}>
              {copy.common.retry}
            </Button>
          </InlineNotice>
        ) : shown.length === 0 && !loading ? (
          <EmptyState title={t.empty.title} description={t.empty.description} />
        ) : (
          <ul className="audit-list" aria-labelledby={listTitleId}>
            {shown.map((event) => (
              <li
                key={event.id}
                className={`audit-row audit-row--${event.type.includes('failed') ? 'danger' : event.type.includes('deleted') || event.type.includes('purged') ? 'warning' : 'normal'}`}
              >
                <span className="audit-row__dot" aria-hidden="true" />
                <strong>{t.types[event.type]}</strong>
                <span className="audit-row__summary">{event.summary}</span>
                <time dateTime={event.occurredAt}>{formatDate(event.occurredAt)}</time>
              </li>
            ))}
          </ul>
        )}
        {hasMore && loadError === null && (
          <footer>
            <Button busy={loading} onClick={() => void load()}>
              {t.loadMore}
            </Button>
          </footer>
        )}
      </section>
    </ToolPage>
  );
}
