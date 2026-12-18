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
  BackupHealthFailureCode,
  BackupHealthSnapshot,
  RestoreDryRunResult,
} from '../../shared/models';
import type { Notify } from '../types';
import { type ManualBackupOutcome, useManualBackup } from '../hooks/useManualBackup';
import {
  describeError,
  describeUnusableAttachment,
  type ErrorDetail,
  formatBytes,
  formatDate,
} from '../utils';
import { BackupRestoreModal } from './BackupRestoreModal';
import { Button, EmptyState, InlineNotice, ToolPage } from './ui';

const BACKUP_FAILURE_COPY: Record<BackupHealthFailureCode, string> = {
  AUTH_FAILED: 'Zugang konnte nicht bestätigt werden',
  AUTH_FACTOR_REQUIRED: 'Ein zusätzlicher Entsperrfaktor fehlt',
  AUTH_RATE_LIMITED: 'Der Zugang ist vorübergehend begrenzt',
  CORRUPT_DATA: 'Das Backup konnte nicht vollständig geprüft werden',
  INVALID_INPUT: 'Die Backup-Anfrage war ungültig',
  LOCKED: 'Kryptris war gesperrt',
  NOT_FOUND: 'Ein benötigtes Backup fehlt',
  CANCELLED: 'Der Vorgang wurde abgebrochen',
  CONFLICT: 'Der Backup-Stand hat sich während des Vorgangs geändert',
  FILE_TOO_LARGE: 'Das Backup überschreitet eine Sicherheitsgrenze',
  UNSUPPORTED_FORMAT: 'Das Backup-Format wird nicht unterstützt',
  UNSAFE_PATH: 'Das Backup-Ziel wurde aus Sicherheitsgründen abgelehnt',
  FEATURE_DISABLED: 'Eine Funktion ist in dieser Version nicht verfügbar',
  INTERNAL: 'Der Backup-Vorgang konnte nicht abgeschlossen werden',
};

function backupDate(value: string | null): string {
  return value === null ? 'Noch nicht vorhanden' : formatDate(value);
}

function backupMode(automatic: boolean): string {
  return automatic ? 'Automatisch' : 'Manuell';
}

function BackupHealthDetails({ health }: { health: BackupHealthSnapshot }) {
  const latest = health.latestBackup;
  return (
    <>
      <InlineNotice
        kind={health.targetReachable ? 'success' : 'warning'}
        title={health.targetReachable ? 'Backup-Ziel erreichbar' : 'Backup-Ziel nicht erreichbar'}
      >
        {health.targetReachable
          ? 'Die zuletzt geprüfte lokale Backup-Ablage ist erreichbar.'
          : 'Richte ein Backup-Ziel ein oder verbinde den gewählten Datenträger erneut.'}
      </InlineNotice>
      {health.sameDriveWarning && (
        <InlineNotice kind="warning" title="Getrennten Speicherort verwenden">
          Das Backup-Ziel liegt auf demselben Laufwerk wie das Profil. Ein separater Datenträger
          schützt besser vor Geräteausfällen.
        </InlineNotice>
      )}
      {health.unreadableBackupCount > 0 && (
        <InlineNotice kind="warning" title="Nicht alle Backups lesbar">
          {health.unreadableBackupCount === 1
            ? 'Ein vorhandenes Backup konnte nicht als gültiges Kryptris-Backup geprüft werden.'
            : `${String(health.unreadableBackupCount)} vorhandene Backups konnten nicht als gültige Kryptris-Backups geprüft werden.`}
        </InlineNotice>
      )}
      <dl className="security-center__metadata" aria-label="Zusammenfassung der Backups">
        <div>
          <dt>Geprüfte Backups</dt>
          <dd>{String(health.backupCount)}</dd>
        </div>
        <div>
          <dt>Gesamtgröße</dt>
          <dd>{formatBytes(health.totalSize)}</dd>
        </div>
        <div>
          <dt>Tägliche Generationen</dt>
          <dd>{String(health.generations.daily)}</dd>
        </div>
        <div>
          <dt>Wöchentliche Generationen</dt>
          <dd>{String(health.generations.weekly)}</dd>
        </div>
        <div>
          <dt>Monatliche Generationen</dt>
          <dd>{String(health.generations.monthly)}</dd>
        </div>
        <div>
          <dt>Letztes erfolgreiches Backup</dt>
          <dd>{backupDate(health.lastSuccessfulBackupAt)}</dd>
        </div>
        <div>
          <dt>Letzter Probelauf</dt>
          <dd>{backupDate(health.lastSemanticVerificationAt)}</dd>
        </div>
      </dl>
      {latest === null ? (
        <InlineNotice kind="info" title="Noch kein Backup geprüft">
          Erstelle ein verschlüsseltes Backup, damit Kryptris den Backup-Stand bewerten kann.
        </InlineNotice>
      ) : (
        <dl className="security-center__metadata" aria-label="Letztes geprüftes Backup">
          <div>
            <dt>Letztes geprüftes Backup</dt>
            <dd>{formatDate(latest.createdAt)}</dd>
          </div>
          <div>
            <dt>Art</dt>
            <dd>{backupMode(latest.automatic)}</dd>
          </div>
          <div>
            <dt>Tresore</dt>
            <dd>{String(latest.vaultCount)}</dd>
          </div>
          <div>
            <dt>Anhänge</dt>
            <dd>{String(latest.attachmentCount)}</dd>
          </div>
          <div>
            <dt>Größe</dt>
            <dd>{formatBytes(latest.size)}</dd>
          </div>
        </dl>
      )}
      {health.lastFailure !== null && (
        <InlineNotice kind="warning" title="Letzter fehlgeschlagener Backup-Vorgang">
          {formatDate(health.lastFailure.occurredAt)} ·{' '}
          {BACKUP_FAILURE_COPY[health.lastFailure.code]}
        </InlineNotice>
      )}
    </>
  );
}

/** An action asked for from outside the page (Strg+K); each request object runs once. */
export interface BackupRequest {
  action: 'create' | 'restore' | 'dry-run';
}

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
  const [lastBackup, setLastBackup] = useState<ManualBackupOutcome | null>(null);
  const manualBackup = useManualBackup();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<BackupHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<ErrorDetail | null>(null);
  const [healthLiveMessage, setHealthLiveMessage] = useState('Backup-Status wird geladen.');
  const healthRequestRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The request alone; state changes only once it has answered. loadHealth shows the loading
  // state first, the initial state does so for the first request.
  const requestHealth = useCallback(
    (refresh: boolean): Promise<void> => {
      if (healthRequestRef.current) return Promise.resolve();
      healthRequestRef.current = true;
      return window.vaulta.backup
        .getHealth({ requestId: crypto.randomUUID(), refresh })
        .then(
          (next) => {
            if (!mountedRef.current) return;
            setHealth(next);
            setHealthError(null);
            setHealthLiveMessage('Backup-Status wurde aktualisiert.');
          },
          (error: unknown) => {
            if (!mountedRef.current) return;
            const detail = describeError(error, 'Prüfe das Backup-Ziel und versuche es erneut.');
            setHealthError(detail);
            setHealthLiveMessage('Backup-Status konnte nicht aktualisiert werden.');
            notify('error', 'Backup-Status konnte nicht aktualisiert werden', detail);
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
        setHealthLiveMessage(
          refresh ? 'Backup-Status wird aktualisiert.' : 'Backup-Status wird geladen.',
        );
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
          'Verschlüsseltes Backup erstellt',
          left === 0
            ? 'Der Backup-Status wird aktualisiert.'
            : `${left === 1 ? '1 Anhang ist' : `${String(left)} Anhänge sind`} nicht enthalten.`,
        );
        void loadHealth(true);
      }
    } catch (error: unknown) {
      notify(
        'error',
        'Backup fehlgeschlagen',
        describeError(error, 'Prüfe das Backup-Ziel und versuche es erneut.'),
      );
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
        <p>Sichere alle Tresore und Anhänge in einem integritätsgeschützten nativen Format.</p>
        <Button
          variant="primary"
          icon={<DatabaseBackup />}
          busy={busy}
          onClick={() => void createBackup()}
        >
          Backup jetzt erstellen
        </Button>
      </header>
      <div className="dashboard-grid dashboard-grid--two">
        <section className="tool-card backup-destination">
          <header>
            <div>
              <FolderOpen />
              <h2>Backup-Ziel</h2>
            </div>
          </header>
          <div className="path-display">
            <FolderOpen />
            <span>{state.settings?.backupFolder ?? 'Bei jedem Backup auswählen'}</span>
          </div>
          <Button onClick={onOpenSettings}>In den Einstellungen ändern</Button>
          <InlineNotice kind="info">
            Ein getrennt aufbewahrter USB-Datenträger schützt auch bei Ausfall der internen
            Festplatte.
          </InlineNotice>
        </section>
        <section className="tool-card">
          <header>
            <div>
              <CalendarClock />
              <h2>Rotation</h2>
            </div>
          </header>
          <div className="rotation-stats">
            <div>
              <strong>{String(rotation.daily)}</strong>
              <span>tägliche</span>
            </div>
            <div>
              <strong>{String(rotation.weekly)}</strong>
              <span>wöchentliche</span>
            </div>
            <div>
              <strong>{String(rotation.monthly)}</strong>
              <span>monatliche</span>
            </div>
          </div>
          <p className="muted-copy">
            Automatische Backups: {state.settings?.automaticBackups ? 'Aktiv' : 'Inaktiv'}. Ändern
            unter Einstellungen › Backups.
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
              <h2 id="backup-health-title">Backup-Status</h2>
              <p>Lokale, pfadfreie Übersicht über Backups und Probeläufe.</p>
            </div>
          </div>
          <Button icon={<RefreshCw />} busy={healthLoading} onClick={() => void loadHealth(true)}>
            Aktualisieren
          </Button>
        </header>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {healthLiveMessage}
        </p>
        {healthError !== null && (
          <InlineNotice
            kind="error"
            title="Backup-Status konnte nicht aktualisiert werden"
            detail={healthError}
          >
            {' '}
            <Button variant="ghost" busy={healthLoading} onClick={() => void loadHealth(true)}>
              Erneut versuchen
            </Button>
          </InlineNotice>
        )}
        {health !== null ? (
          <BackupHealthDetails health={health} />
        ) : (
          healthError === null && (
            <InlineNotice kind="info">Backup-Status wird lokal geladen.</InlineNotice>
          )
        )}
      </section>
      {lastBackup && (
        <section className="tool-card last-backup">
          <header>
            <div>
              <Check />
              <h2>Letztes Backup dieser Sitzung</h2>
            </div>
          </header>
          <div className="backup-facts">
            <span>
              <strong>{formatDate(lastBackup.backup.createdAt)}</strong>Zeitpunkt
            </span>
            <span>
              <strong>{formatBytes(lastBackup.backup.size)}</strong>Größe
            </span>
            <span>
              <strong>{String(lastBackup.backup.vaultCount)}</strong>Tresore
            </span>
            <span>
              <strong>{String(lastBackup.backup.attachmentCount)}</strong>Anhänge
            </span>
          </div>
          {lastBackup.skipped.length > 0 && (
            <InlineNotice kind="warning" title="Backup erstellt. Nicht enthalten:">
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
              <h2>Backup probeweise prüfen</h2>
              <p>Prüft ein ausgewähltes Backup vollständig, ohne Daten wiederherzustellen.</p>
            </div>
          </div>
          <Button icon={<ShieldCheck />} onClick={() => setDryRunOpen(true)}>
            Probelauf starten
          </Button>
        </header>
        <InlineNotice kind="info">
          Der Probelauf verwendet einen getrennten temporären Bereich und verwirft ihn nach
          Abschluss oder Abbruch. Der aktuelle Profilstand bleibt unverändert.
        </InlineNotice>
      </section>
      <section className="tool-card restore-card">
        <header>
          <div>
            <ArchiveRestore />
            <div>
              <h2>Backup wiederherstellen</h2>
              <p>Das Backup wird vollständig geprüft, bevor bestehende Tresore ersetzt werden.</p>
            </div>
          </div>
          <Button icon={<RotateCcw />} onClick={() => setRestoreOpen(true)}>
            Wiederherstellungsassistent
          </Button>
        </header>
        <InlineNotice kind="warning">
          Erstelle vor dem Wiederherstellen bei Bedarf selbst ein Backup des aktuellen Stands.
          Kryptris übernimmt niemals ein Backup mit ungültiger Version oder Integritätsprüfung.
        </InlineNotice>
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
            notify(
              'warning',
              'Backup probeweise geprüft',
              `Probelauf bestanden – ${missing === 1 ? '1 Anhang fehlt' : `${String(missing)} Anhänge fehlen`} in diesem Backup (beim Erstellen übersprungen).`,
            );
          } else {
            notify(
              'success',
              'Backup probeweise geprüft',
              `${String(result.vaultCount)} Tresor${result.vaultCount === 1 ? '' : 'e'} und ${String(result.attachmentCount)} ${result.attachmentCount === 1 ? 'Anhang' : 'Anhänge'} wurden lokal verifiziert.`,
            );
          }
          void loadHealth(true);
        }}
      />
      {manualBackup.dialog}
    </section>
  );
}

const AUDIT_LABELS: Record<AuditEvent['type'], string> = {
  'profile-created': 'Profil erstellt',
  unlocked: 'Entsperrt',
  'unlock-failed': 'Entsperren fehlgeschlagen',
  locked: 'Gesperrt',
  'vault-created': 'Tresor erstellt',
  'vault-updated': 'Tresor geändert',
  'vault-deleted': 'Tresor gelöscht',
  'entry-created': 'Eintrag erstellt',
  'entry-updated': 'Eintrag geändert',
  'entry-moved-to-trash': 'In Papierkorb verschoben',
  'entry-restored': 'Eintrag wiederhergestellt',
  'entry-purged': 'Eintrag endgültig gelöscht',
  'entry-copied-to-vault': 'In anderen Tresor kopiert',
  'entry-moved-to-vault': 'In anderen Tresor verschoben',
  'entries-merged': 'Dubletten zusammengeführt',
  'data-quality-fixed': 'Datenqualität korrigiert',
  'trash-auto-purged': 'Papierkorb automatisch geleert',
  'attachment-added': 'Anhang hinzugefügt',
  'attachment-exported': 'Anhang exportiert',
  'private-key-exported': 'Privaten Schlüssel exportiert',
  'import-completed': 'Import abgeschlossen',
  'export-completed': 'Export abgeschlossen',
  'backup-created': 'Backup erstellt',
  'backup-restored': 'Backup wiederhergestellt',
  'backup-dry-run-completed': 'Backup probeweise geprüft',
  'import-mapping-profile-updated': 'Import-Feldzuordnung aktualisiert',
  'vault-package-exported': 'Verschlüsseltes Tresor-Paket exportiert',
  'vault-package-imported': 'Verschlüsseltes Tresor-Paket importiert',
  'settings-updated': 'Einstellungen geändert',
  'factor-added': 'Faktor hinzugefügt',
  'factor-removed': 'Faktor entfernt',
  'key-unlock-enabled': 'Direktentsperrung eingerichtet',
  'key-unlock-disabled': 'Direktentsperrung entfernt',
  'unlocked-with-key': 'Mit Sicherheitsschlüssel entsperrt',
  'windows-hello-enabled': 'Windows Hello eingerichtet',
  'windows-hello-disabled': 'Windows Hello entfernt',
  'unlocked-with-windows-hello': 'Mit Windows Hello entsperrt',
  'recovery-rotated': 'Wiederherstellungsschlüssel ersetzt',
  'recovery-used': 'Wiederherstellung verwendet',
  'recovery-readiness-succeeded': 'Recovery-Bereitschaft bestätigt',
  'recovery-readiness-failed': 'Recovery-Bereitschaft nicht bestätigt',
  'integrity-check-completed': 'Integritätsprüfung abgeschlossen',
  'breach-list-imported': 'Datenleckliste importiert',
  'breach-list-removed': 'Datenleckliste entfernt',
  'browser-credentials-handed-over': 'Anmeldedaten für Browser freigegeben',
};

export function AuditView({ notify }: { notify: Notify }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [filter, setFilter] = useState<'all' | AuditEvent['type']>('all');
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  // A protocol that cannot be read (damaged file) is shown in place of the list.
  const [loadError, setLoadError] = useState<ErrorDetail | null>(null);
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
      if (reset) setLoadError(describeError(error));
      else notify('error', 'Protokoll konnte nicht geladen werden', describeError(error));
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
        if (active) setLoadError(describeError(error));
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
      title="Aktivitätsprotokoll"
      description="Sicherheitsrelevante Ereignisse ohne Passwörter, Feldwerte oder Schlüsselmaterial."
      actions={
        <Button icon={<RefreshCw />} busy={loading} onClick={() => void load(true)}>
          Aktualisieren
        </Button>
      }
    >
      <section className="tool-card audit-card">
        <header>
          <div>
            <History aria-hidden="true" />
            <h2 id={listTitleId}>Ereignisse</h2>
          </div>
          <select
            aria-label="Ereignistyp filtern"
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}
          >
            <option value="all">Alle Ereignisse</option>
            {eventTypes.map((type) => (
              <option value={type} key={type}>
                {AUDIT_LABELS[type]}
              </option>
            ))}
          </select>
        </header>
        {loadError !== null ? (
          <InlineNotice
            kind="error"
            title="Protokoll konnte nicht geladen werden"
            detail={loadError}
          >
            {' '}
            <Button variant="ghost" busy={loading} onClick={() => void load(true)}>
              Erneut versuchen
            </Button>
          </InlineNotice>
        ) : shown.length === 0 && !loading ? (
          <EmptyState
            title="Keine Ereignisse"
            description="Für diesen Filter liegen keine protokollierten Aktivitäten vor."
          />
        ) : (
          <ul className="audit-list" aria-labelledby={listTitleId}>
            {shown.map((event) => (
              <li
                key={event.id}
                className={`audit-row audit-row--${event.type.includes('failed') ? 'danger' : event.type.includes('deleted') || event.type.includes('purged') ? 'warning' : 'normal'}`}
              >
                <span className="audit-row__dot" aria-hidden="true" />
                <strong>{AUDIT_LABELS[event.type]}</strong>
                <span className="audit-row__summary">{event.summary}</span>
                <time dateTime={event.occurredAt}>{formatDate(event.occurredAt)}</time>
              </li>
            ))}
          </ul>
        )}
        {hasMore && loadError === null && (
          <footer>
            <Button busy={loading} onClick={() => void load()}>
              Weitere laden
            </Button>
          </footer>
        )}
      </section>
    </ToolPage>
  );
}
