import { startRegistration } from '@simplewebauthn/browser';
import {
  AppWindow,
  ArchiveRestore,
  BellRing,
  Check,
  Clipboard,
  EyeOff,
  FileText,
  Fingerprint,
  HardDrive,
  KeyRound,
  LockKeyhole,
  Plus,
  Save,
  Settings,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import {
  DEFAULT_SETTINGS,
  type AppState,
  type BackupRotation,
  type FactorStatus,
  type LocalReminderSettings,
  type RecoveryRotationStarted,
  type VaultaSettings,
} from '../../shared/models';
import { isSecurityWeakeningSettingsChange } from '../../shared/settings-security';
import {
  SETTINGS_TAB_LABELS,
  SETTINGS_TAB_ORDER,
  settingsSectionId,
  type SettingsSection,
  type SettingsTab,
} from '../settings-tabs';
import type { Notify } from '../types';
import {
  type ErrorDetail,
  describeError,
  formatDate,
  refreshAfterWrite,
  runDetached,
} from '../utils';
import {
  Button,
  Field,
  IconButton,
  InlineNotice,
  LoadingState,
  Modal,
  PasswordConfirm,
  PasswordInput,
} from './ui';

export type { SettingsTab };

/** A place asked for from outside the page (Strg+K, links); each request object is shown once. */
export interface SettingsRequest {
  tab: SettingsTab;
  /** A section on the tab to scroll to. */
  section?: SettingsSection;
  changePassword?: boolean;
}

/** A change of some settings; the nested groups change only the fields given. */
type SettingsPatch = Partial<Omit<VaultaSettings, 'backupRotation' | 'localReminders'>> & {
  backupRotation?: Partial<BackupRotation>;
  localReminders?: Partial<LocalReminderSettings>;
};

function applySettingsPatch(base: VaultaSettings, patch: SettingsPatch): VaultaSettings {
  return {
    ...base,
    ...patch,
    backupRotation: { ...base.backupRotation, ...patch.backupRotation },
    localReminders: { ...base.localReminders, ...patch.localReminders },
  };
}

const TAB_ICONS: Record<SettingsTab, React.ReactNode> = {
  security: <LockKeyhole />,
  privacy: <EyeOff />,
  backup: <ArchiveRestore />,
  advanced: <HardDrive />,
};

interface TotpSetup {
  setupId: string;
  secret: string;
  uri: string;
  qrDataUrl: string;
  explanation: string;
}

export function SettingsView({
  state,
  notify,
  onRefreshState,
  onSettingsSaved,
  initialTab = 'security',
  request = null,
}: {
  state: AppState;
  notify: Notify;
  onRefreshState: () => Promise<void>;
  onSettingsSaved: (settings: VaultaSettings) => void;
  initialTab?: SettingsTab;
  request?: SettingsRequest | null;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [scrollTarget, setScrollTarget] = useState<SettingsSection | null>(null);
  const [draft, setDraft] = useState<VaultaSettings>(state.settings ?? DEFAULT_SETTINGS);
  const [savedSettings, setSavedSettings] = useState<VaultaSettings>(
    state.settings ?? DEFAULT_SETTINGS,
  );
  const [factors, setFactors] = useState<FactorStatus>(state.factorStatus);
  const [loading, setLoading] = useState(!state.settings);
  const [busy, setBusy] = useState(false);
  const [settingsPasswordOpen, setSettingsPasswordOpen] = useState(false);
  const [trashRetentionAcknowledged, setTrashRetentionAcknowledged] = useState(false);
  const [trashRetentionConfirmationError, setTrashRetentionConfirmationError] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [totpPasswordOpen, setTotpPasswordOpen] = useState(false);
  const [totpRemoveOpen, setTotpRemoveOpen] = useState(false);
  const [totpSetup, setTotpSetup] = useState<TotpSetup | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [keySetupOpen, setKeySetupOpen] = useState(false);
  const [keyRemoveId, setKeyRemoveId] = useState<string | null>(null);
  const [recoveryPasswordOpen, setRecoveryPasswordOpen] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryRotationStarted | null>(null);
  const tabRefs = useRef(new Map<SettingsTab, HTMLButtonElement>());
  const windows = state.platform === 'win32';

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handledRequest = useRef<SettingsRequest | null>(null);
  useEffect(() => {
    if (request === null || handledRequest.current === request) return;
    handledRequest.current = request;
    setTab(request.tab);
    setScrollTarget(request.section ?? null);
    if (request.changePassword === true) setChangePasswordOpen(true);
  }, [request]);

  useEffect(() => {
    if (scrollTarget === null || loading) return;
    document.getElementById(settingsSectionId(scrollTarget))?.scrollIntoView?.({ block: 'start' });
    setScrollTarget(null);
  }, [scrollTarget, tab, loading]);

  useEffect(() => {
    if (state.settings) {
      setDraft(state.settings);
      setSavedSettings(state.settings);
      setTrashRetentionAcknowledged(false);
      setTrashRetentionConfirmationError(false);
      return;
    }
    let active = true;
    void window.vaulta.settings
      .get()
      .then((settings) => {
        if (active) {
          setDraft(settings);
          setSavedSettings(settings);
          setTrashRetentionAcknowledged(false);
          setTrashRetentionConfirmationError(false);
        }
      })
      .catch((error: unknown) =>
        notify('error', 'Einstellungen konnten nicht geladen werden', describeError(error)),
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [notify, state.settings]);

  /** After a factor write. Never rejects: a failure only warns, the write itself is done. */
  const refreshFactors = () =>
    refreshAfterWrite(async () => {
      setFactors(await window.vaulta.factors.status());
      await onRefreshState();
    }, notify);

  const change = (patch: SettingsPatch) =>
    setDraft((current) => applySettingsPatch(current, patch));

  const save = async (masterPassword?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const settings = await window.vaulta.settings.update({
        settings: draft,
        ...(masterPassword === undefined ? {} : { masterPassword }),
      });
      setDraft(settings);
      setSavedSettings(settings);
      setTrashRetentionAcknowledged(false);
      setTrashRetentionConfirmationError(false);
      onSettingsSaved(settings);
      notify('success', 'Einstellungen gespeichert');
      return true;
    } catch (error: unknown) {
      notify('error', 'Einstellungen konnten nicht gespeichert werden', describeError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const requestSave = () => {
    const enablesTrashRetention =
      savedSettings.trashRetentionDays === null && draft.trashRetentionDays !== null;
    if (enablesTrashRetention && !trashRetentionAcknowledged) {
      setTab('backup');
      setTrashRetentionConfirmationError(true);
      return;
    }
    if (isSecurityWeakeningSettingsChange(savedSettings, draft)) {
      setSettingsPasswordOpen(true);
      return;
    }
    void save();
  };

  const selectTab = (next: SettingsTab, focus = false) => {
    setTab(next);
    if (focus) window.setTimeout(() => tabRefs.current.get(next)?.focus(), 0);
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = SETTINGS_TAB_ORDER.indexOf(tab);
    const nextIndex =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? (currentIndex + 1) % SETTINGS_TAB_ORDER.length
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? (currentIndex - 1 + SETTINGS_TAB_ORDER.length) % SETTINGS_TAB_ORDER.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? SETTINGS_TAB_ORDER.length - 1
              : null;
    if (nextIndex === null) return;
    event.preventDefault();
    selectTab(SETTINGS_TAB_ORDER[nextIndex]!, true);
  };

  if (loading)
    return (
      <section className="tool-view">
        <LoadingState label="Einstellungen laden …" />
      </section>
    );

  return (
    <section className="tool-view settings-view" aria-labelledby="settings-title">
      <header className="tool-view__header">
        <div>
          <span className="tool-view__icon">
            <Settings />
          </span>
          <div>
            <h1 id="settings-title">Einstellungen</h1>
            <p>Sperrverhalten, Zwischenablage, Backups und zusätzliche Faktoren verwalten.</p>
          </div>
        </div>
        <Button variant="primary" icon={<Save />} busy={busy} onClick={requestSave}>
          Speichern
        </Button>
      </header>
      <div className="settings-layout">
        <nav
          className="settings-tabs"
          role="tablist"
          aria-label="Einstellungsbereiche"
          aria-orientation="vertical"
        >
          {SETTINGS_TAB_ORDER.map((value) => (
            <SettingsTabButton
              key={value}
              value={value}
              current={tab}
              icon={TAB_ICONS[value]}
              label={SETTINGS_TAB_LABELS[value]}
              onSelect={selectTab}
              onKeyDown={handleTabKeyDown}
              tabRef={tabRefs}
            />
          ))}
        </nav>
        <div
          className="settings-content"
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
        >
          {tab === 'security' && (
            <>
              <SecuritySettings
                settings={draft}
                change={change}
                windows={windows}
                onChangePassword={() => setChangePasswordOpen(true)}
              />
              <FactorsSettings
                factors={factors}
                onAddTotp={() => setTotpPasswordOpen(true)}
                onRemoveTotp={() => setTotpRemoveOpen(true)}
                onAddKey={() => setKeySetupOpen(true)}
                onRemoveKey={setKeyRemoveId}
                onRotateRecovery={() => setRecoveryPasswordOpen(true)}
              />
            </>
          )}
          {tab === 'privacy' && (
            <PrivacySettings settings={draft} change={change} windows={windows} notify={notify} />
          )}
          {tab === 'backup' && (
            <BackupSettings
              settings={draft}
              change={change}
              notify={notify}
              confirmationRequired={
                savedSettings.trashRetentionDays === null && draft.trashRetentionDays !== null
              }
              retentionAcknowledged={trashRetentionAcknowledged}
              confirmationError={trashRetentionConfirmationError}
              onRetentionAcknowledged={(acknowledged) => {
                setTrashRetentionAcknowledged(acknowledged);
                if (acknowledged) setTrashRetentionConfirmationError(false);
              }}
              onRetentionChange={() => {
                setTrashRetentionAcknowledged(false);
                setTrashRetentionConfirmationError(false);
              }}
            />
          )}
          {tab === 'advanced' && (
            <AdvancedSettings
              settings={draft}
              change={change}
              windows={windows}
              trayAvailable={state.trayAvailable}
            />
          )}
        </div>
      </div>

      <PasswordConfirm
        open={settingsPasswordOpen}
        title="Sicherheitseinstellungen abschwächen?"
        description="Bestätige dein Master-Passwort, bevor Schutzfristen verlängert oder Schutzfunktionen deaktiviert werden."
        confirmationLabel="Einstellungen speichern"
        busy={busy}
        onClose={() => setSettingsPasswordOpen(false)}
        onConfirm={async (masterPassword) => {
          if (await save(masterPassword)) setSettingsPasswordOpen(false);
        }}
      />
      <ChangeMasterPassword
        open={changePasswordOpen}
        notify={notify}
        onClose={() => setChangePasswordOpen(false)}
      />
      <PasswordConfirm
        open={totpPasswordOpen}
        title="TOTP-Zugangssperre einrichten"
        description="Bestätige dein Master-Passwort. TOTP ist eine lokale Zusatzsperre, kein gleichwertiger kryptografischer Faktor."
        onClose={() => setTotpPasswordOpen(false)}
        onConfirm={async (masterPassword) => {
          try {
            setTotpSetup(await window.vaulta.factors.beginTotp({ masterPassword }));
            setTotpPasswordOpen(false);
          } catch (error: unknown) {
            notify('error', 'TOTP-Einrichtung fehlgeschlagen', describeError(error));
          }
        }}
      />
      <TotpSetupModal
        setup={totpSetup}
        code={totpCode}
        busy={busy}
        onCodeChange={setTotpCode}
        onClose={() => {
          setTotpSetup(null);
          setTotpCode('');
        }}
        onComplete={async () => {
          if (!totpSetup) return;
          setBusy(true);
          try {
            await window.vaulta.factors.completeTotp({
              setupId: totpSetup.setupId,
              code: totpCode.replace(/\s/gu, ''),
            });
          } catch (error: unknown) {
            notify('error', 'Code konnte nicht bestätigt werden', describeError(error));
            return;
          } finally {
            setBusy(false);
          }
          setTotpSetup(null);
          setTotpCode('');
          notify('success', 'TOTP-Zugangssperre aktiviert');
          await refreshFactors();
        }}
      />
      <PasswordConfirm
        open={totpRemoveOpen}
        title="TOTP-Zugangssperre entfernen?"
        description="Danach genügt wieder der verbleibende konfigurierte Zugang. Die Änderung wird protokolliert."
        danger
        confirmationLabel="TOTP entfernen"
        onClose={() => setTotpRemoveOpen(false)}
        onConfirm={async (masterPassword) => {
          try {
            await window.vaulta.factors.removeTotp({ masterPassword });
          } catch (error: unknown) {
            notify('error', 'TOTP konnte nicht entfernt werden', describeError(error));
            return;
          }
          setTotpRemoveOpen(false);
          notify('success', 'TOTP entfernt');
          await refreshFactors();
        }}
      />
      <SecurityKeySetup
        open={keySetupOpen}
        notify={notify}
        onClose={() => setKeySetupOpen(false)}
        onComplete={async () => {
          setKeySetupOpen(false);
          await refreshFactors();
        }}
      />
      <PasswordConfirm
        open={Boolean(keyRemoveId)}
        title="Sicherheitsschlüssel entfernen?"
        description="Stelle vorher sicher, dass mindestens ein anderer gültiger Zugang oder Wiederherstellungsschlüssel verfügbar ist."
        danger
        confirmationLabel="Schlüssel entfernen"
        onClose={() => setKeyRemoveId(null)}
        onConfirm={async (masterPassword) => {
          if (!keyRemoveId) return;
          try {
            await window.vaulta.factors.removeSecurityKey({ id: keyRemoveId, masterPassword });
          } catch (error: unknown) {
            notify('error', 'Schlüssel konnte nicht entfernt werden', describeError(error));
            return;
          }
          setKeyRemoveId(null);
          notify('success', 'Sicherheitsschlüssel entfernt');
          await refreshFactors();
        }}
      />
      <RecoveryRotateDialog
        open={recoveryPasswordOpen}
        replacing={factors.recoveryEnabled}
        onClose={() => setRecoveryPasswordOpen(false)}
        onConfirm={async (masterPassword) => {
          try {
            setRecovery(await window.vaulta.factors.rotateRecovery({ masterPassword }));
            setRecoveryPasswordOpen(false);
          } catch (error: unknown) {
            notify('error', 'Schlüssel konnte nicht vorbereitet werden', describeError(error));
          }
        }}
      />
      <RecoveryKeyModal
        key={recovery?.pendingId ?? 'no-recovery'}
        started={recovery}
        onClose={() => setRecovery(null)}
        onComplete={async (confirmation) => {
          if (!recovery) return;
          try {
            await window.vaulta.factors.completeRecoveryRotation({
              pendingId: recovery.pendingId,
              confirmation,
            });
          } catch (error: unknown) {
            notify('error', 'Gruppenbestätigung fehlgeschlagen', describeError(error));
            return;
          }
          setRecovery(null);
          notify('success', 'Neuer Wiederherstellungsschlüssel aktiviert');
          await refreshFactors();
        }}
      />
    </section>
  );
}

function SettingsTabButton({
  value,
  current,
  icon,
  label,
  onSelect,
  onKeyDown,
  tabRef,
}: {
  value: SettingsTab;
  current: SettingsTab;
  icon: React.ReactNode;
  label: string;
  onSelect: (value: SettingsTab, focus?: boolean) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  tabRef: React.MutableRefObject<Map<SettingsTab, HTMLButtonElement>>;
}) {
  return (
    <button
      type="button"
      ref={(element) => {
        if (element) tabRef.current.set(value, element);
        else tabRef.current.delete(value);
      }}
      id={`settings-tab-${value}`}
      role="tab"
      className={current === value ? 'is-active' : ''}
      aria-selected={current === value}
      aria-controls={`settings-panel-${value}`}
      tabIndex={current === value ? 0 : -1}
      onClick={() => onSelect(value)}
      onKeyDown={onKeyDown}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

type SettingsProps = {
  settings: VaultaSettings;
  change: (patch: SettingsPatch) => void;
};

function SecuritySettings({
  settings,
  change,
  windows,
  onChangePassword,
}: SettingsProps & { windows: boolean; onChangePassword: () => void }) {
  return (
    <section className="settings-section">
      <header>
        <LockKeyhole />
        <div>
          <h2>Automatische Sperre</h2>
          <p>
            Aktive Schlüssel werden beim Sperren soweit technisch möglich aus dem Speicher entfernt.
          </p>
        </div>
      </header>
      <Field label="Sperren nach Inaktivität">
        <select
          value={settings.autoLockSeconds}
          onChange={(event) => change({ autoLockSeconds: Number(event.currentTarget.value) })}
        >
          <option value={0}>Sofort beim Verlassen der App</option>
          <option value={60}>1 Minute</option>
          <option value={300}>5 Minuten (empfohlen)</option>
          <option value={600}>10 Minuten</option>
          <option value={900}>15 Minuten</option>
          <option value={1800}>30 Minuten</option>
        </select>
      </Field>
      {settings.autoLockSeconds === 0 && (
        <InlineNotice kind="info">
          „Sofort“ sperrt Kryptris, sobald die App verlassen oder minimiert wird. Während du aktiv
          in Kryptris arbeitest, bleibt der Tresor geöffnet.
        </InlineNotice>
      )}
      <div className="settings-toggle-list">
        <Toggle
          label="Beim Minimieren sperren"
          description="Empfohlen bei gemeinsam genutzten Geräten."
          checked={settings.lockOnMinimize}
          onChange={(value) => change({ lockOnMinimize: value })}
        />
        {windows && (
          <Toggle
            label="Bei Windows-Sitzungssperre sperren"
            description="Reagiert auf Benutzerwechsel und Win + L."
            checked={settings.lockOnSystemLock}
            onChange={(value) => change({ lockOnSystemLock: value })}
          />
        )}
        <Toggle
          label="Bei Standby und Laptopdeckel sperren"
          description="Schützt Schlüssel bei Suspend-Ereignissen."
          checked={settings.lockOnSuspend}
          onChange={(value) => change({ lockOnSuspend: value })}
        />
        <Toggle
          label="Master-Passwort zum Anzeigen verlangen"
          description="Kopieren bleibt möglich, ohne den Wert anzuzeigen."
          checked={settings.requireMasterForReveal}
          onChange={(value) => change({ requireMasterForReveal: value })}
        />
      </div>
      <div className="settings-action-row">
        <div>
          <strong>Master-Passwort ändern</strong>
          <p>Nur der Profil-Hauptschlüssel wird neu verschlüsselt.</p>
        </div>
        <Button onClick={onChangePassword}>Passwort ändern</Button>
      </div>
    </section>
  );
}

function PrivacySettings({
  settings,
  change,
  windows,
  notify,
}: SettingsProps & { windows: boolean; notify: Notify }) {
  return (
    <>
      <section className="settings-section">
        <header>
          <Clipboard />
          <div>
            <h2>Zwischenablage</h2>
            <p>
              Kryptris löscht nur Inhalte, die es selbst gesetzt hat und die noch unverändert
              vorliegen.
            </p>
          </div>
        </header>
        <Field
          label={`Zwischenablage nach ${String(settings.clipboardClearSeconds)} Sekunden leeren`}
        >
          <input
            type="range"
            min={5}
            max={120}
            step={5}
            value={settings.clipboardClearSeconds}
            onChange={(event) =>
              change({ clipboardClearSeconds: Number(event.currentTarget.value) })
            }
          />
        </Field>
        <Button
          icon={<Trash2 />}
          onClick={() =>
            runDetached(
              () => window.vaulta.system.clearClipboard(),
              notify,
              'Zwischenablage konnte nicht geleert werden',
            )
          }
        >
          Jetzt leeren
        </Button>
      </section>
      <section className="settings-section">
        <header>
          <EyeOff />
          <div>
            <h2>Sichtschutz</h2>
            <p>Lege fest, welche Inhalte und Bewegungen auf dem Bildschirm sichtbar sind.</p>
          </div>
        </header>
        <div className="settings-toggle-list">
          {windows && (
            <Toggle
              label="Windows-Inhaltsschutz"
              description="Erschwert viele Bildschirmaufnahmen, kann sie aber nicht vollständig verhindern."
              checked={settings.contentProtection}
              onChange={(value) => change({ contentProtection: value })}
            />
          )}
          <Toggle
            label="Fokusmodus"
            description="Blendet Listensubtitel, Tags und Vorschau-Aktionen aus. Dies ist kein kryptografischer Schutz."
            checked={settings.focusMode}
            onChange={(value) => change({ focusMode: value })}
          />
          <Toggle
            label="Reduzierte Bewegung"
            description="Deaktiviert nicht notwendige Übergänge und Animationen auch dann, wenn das System keine Präferenz meldet."
            checked={settings.reducedMotion}
            onChange={(value) => change({ reducedMotion: value })}
          />
        </div>
        <InlineNotice kind="warning" title="Sichtbarkeit ist kein kryptografischer Schutz">
          Schadsoftware mit Benutzer- oder Administratorrechten, Kameras und ein manipuliertes
          Betriebssystem können Inhaltsschutz und Fokusmodus umgehen. Sperre Kryptris bei jeder
          Abwesenheit.
        </InlineNotice>
      </section>
    </>
  );
}

const NO_TRAY_REASON =
  'Nicht verfügbar: Kryptris konnte kein Symbol im Infobereich anlegen. Ein verborgenes Fenster ließe sich sonst nicht wieder öffnen.';

function BackupSettings({
  settings,
  change,
  notify,
  confirmationRequired,
  retentionAcknowledged,
  confirmationError,
  onRetentionAcknowledged,
  onRetentionChange,
}: SettingsProps & {
  notify: Notify;
  confirmationRequired: boolean;
  retentionAcknowledged: boolean;
  confirmationError: boolean;
  onRetentionAcknowledged: (acknowledged: boolean) => void;
  onRetentionChange: () => void;
}) {
  const retentionConfirmationRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (confirmationError) retentionConfirmationRef.current?.focus();
  }, [confirmationError]);

  const choose = async () => {
    try {
      const folder = await window.vaulta.backup.chooseFolder();
      if (folder) change({ backupFolder: folder });
    } catch (error: unknown) {
      notify('error', 'Ordner konnte nicht gewählt werden', describeError(error));
    }
  };
  return (
    <section className="settings-section">
      <header>
        <ArchiveRestore />
        <div>
          <h2>Automatische Backups</h2>
          <p>Native Backups bleiben vollständig verschlüsselt.</p>
        </div>
      </header>
      <Toggle
        label="Automatische Backups aktivieren"
        description="Sichert nach relevanten Änderungen in den gewählten Ordner."
        checked={settings.automaticBackups}
        onChange={(value) => change({ automaticBackups: value })}
      />
      <div className="settings-action-row">
        <div>
          <strong>Zielordner</strong>
          <p>{settings.backupFolder ?? 'Noch kein Ordner gewählt'}</p>
        </div>
        <Button onClick={() => void choose()}>Ordner wählen</Button>
      </div>
      <div className="form-grid form-grid--three">
        <NumberSetting
          label="Tägliche Stände"
          value={settings.backupRotation.daily}
          onChange={(value) => change({ backupRotation: { daily: value } })}
        />
        <NumberSetting
          label="Wöchentliche Stände"
          value={settings.backupRotation.weekly}
          onChange={(value) => change({ backupRotation: { weekly: value } })}
        />
        <NumberSetting
          label="Monatliche Stände"
          value={settings.backupRotation.monthly}
          onChange={(value) => change({ backupRotation: { monthly: value } })}
        />
      </div>
      <div className="settings-subsection">
        <div>
          <h3>Papierkorb-Aufbewahrung</h3>
          <p>
            Kryptris leert den Papierkorb standardmäßig nie automatisch. Die Prüfung läuft nur,
            solange das Profil entsperrt ist.
          </p>
        </div>
        <Field
          label="Papierkorb automatisch leeren"
          hint="Die Frist beginnt mit dem Verschieben eines Eintrags in den Papierkorb."
          hintId="trash-retention-hint"
        >
          <select
            value={settings.trashRetentionDays ?? ''}
            aria-label="Papierkorb automatisch leeren"
            aria-describedby="trash-retention-hint"
            onChange={(event) => {
              const value = event.currentTarget.value;
              change({ trashRetentionDays: value === '' ? null : Number(value) });
              onRetentionChange();
            }}
          >
            <option value="">Nie automatisch löschen (Standard)</option>
            <option value="30">Nach 30 Tagen</option>
            <option value="90">Nach 90 Tagen</option>
            <option value="180">Nach 180 Tagen</option>
            <option value="365">Nach 365 Tagen</option>
          </select>
        </Field>
        {settings.trashRetentionDays !== null && (
          <InlineNotice kind="warning" title="Endgültige Löschung benötigt ein vorhandenes Backup">
            Nach Ablauf der Frist werden betroffene Einträge endgültig gelöscht. Eine
            Wiederherstellung ist danach nur aus einem zuvor erstellten, gültigen verschlüsselten
            Backup möglich. Prüfe Backup-Ziel und Backup-Stand, bevor du diese Regel aktivierst.
          </InlineNotice>
        )}
        {settings.trashRetentionDays !== null && !settings.automaticBackups && (
          <InlineNotice kind="warning" title="Automatische Backups sind nicht aktiv">
            Kryptris erstellt mit dieser Einstellung kein automatisches Backup vor dem Leeren.
            Erstelle selbst regelmäßig ein verschlüsseltes Backup oder aktiviere automatische
            Backups.
          </InlineNotice>
        )}
        {confirmationRequired && (
          <label className="retention-confirmation">
            <input
              ref={retentionConfirmationRef}
              type="checkbox"
              checked={retentionAcknowledged}
              aria-describedby="trash-retention-confirmation-description"
              aria-invalid={confirmationError || undefined}
              onChange={(event) => onRetentionAcknowledged(event.currentTarget.checked)}
            />
            <span id="trash-retention-confirmation-description">
              Ich habe verstanden, dass abgelaufene Papierkorb-Einträge endgültig gelöscht werden
              und danach nur aus einem vorhandenen Backup wiederhergestellt werden können.
            </span>
          </label>
        )}
        {confirmationError && (
          <InlineNotice kind="error" title="Bestätigung erforderlich">
            Bestätige die Auswirkung und Backup-Abhängigkeit, bevor du die automatische
            Papierkorb-Aufbewahrung speicherst.
          </InlineNotice>
        )}
      </div>
    </section>
  );
}

function FactorsSettings({
  factors,
  onAddTotp,
  onRemoveTotp,
  onAddKey,
  onRemoveKey,
  onRotateRecovery,
}: {
  factors: FactorStatus;
  onAddTotp: () => void;
  onRemoveTotp: () => void;
  onAddKey: () => void;
  onRemoveKey: (id: string) => void;
  onRotateRecovery: () => void;
}) {
  return (
    <section
      className="settings-section"
      id={settingsSectionId('factors')}
      aria-labelledby="settings-factors-title"
    >
      <header>
        <Fingerprint />
        <div>
          <h2 id="settings-factors-title">Zugang & Faktoren</h2>
          <p>
            Ein kompatibler PRF-Sicherheitsschlüssel ist stärker als die rein lokale TOTP-Sperre.
          </p>
        </div>
      </header>
      <div className="factor-list">
        <article>
          <span>
            <Smartphone />
          </span>
          <div>
            <strong>TOTP-App</strong>
            <p>
              Lokale Zusatzsperre; kein Schutz gegen eine vollständige, kontrollierte Gerätekopie.
            </p>
          </div>
          <em className={`status-pill ${factors.totpEnabled ? 'status-pill--good' : ''}`}>
            {factors.totpEnabled ? 'Aktiv' : 'Inaktiv'}
          </em>
          <Button
            variant={factors.totpEnabled ? 'danger' : 'secondary'}
            onClick={factors.totpEnabled ? onRemoveTotp : onAddTotp}
          >
            {factors.totpEnabled ? 'Entfernen' : 'Einrichten'}
          </Button>
        </article>
        <article>
          <span>
            <KeyRound />
          </span>
          <div>
            <strong>Wiederherstellungsschlüssel</strong>
            <p>Separater kryptografischer Zugang. Sicher und getrennt aufbewahren.</p>
          </div>
          <em className={`status-pill ${factors.recoveryEnabled ? 'status-pill--good' : ''}`}>
            {factors.recoveryEnabled ? 'Aktiv' : 'Nicht eingerichtet'}
          </em>
          <Button onClick={onRotateRecovery}>
            {factors.recoveryEnabled ? 'Ersetzen' : 'Einrichten'}
          </Button>
        </article>
      </div>
      <div className="subsection-heading">
        <div>
          <h3>Sicherheitsschlüssel</h3>
          <p>Registriere idealerweise mindestens zwei Schlüssel.</p>
        </div>
        <Button icon={<Plus />} onClick={onAddKey}>
          Schlüssel registrieren
        </Button>
      </div>
      {factors.securityKeys.length === 0 ? (
        <InlineNotice kind="info">
          Noch kein FIDO2-/WebAuthn-Sicherheitsschlüssel eingerichtet.
        </InlineNotice>
      ) : (
        <div className="security-key-list">
          {factors.securityKeys.map((key) => (
            <article key={key.id}>
              <Fingerprint />
              <div>
                <strong>{key.name}</strong>
                <small>Registriert {formatDate(key.createdAt)}</small>
              </div>
              <em
                className={`status-pill ${key.mode === 'prf' ? 'status-pill--good' : 'status-pill--warning'}`}
              >
                {key.mode === 'prf' ? 'Kryptografischer PRF-Modus' : 'Nur Anwesenheitsprüfung'}
              </em>
              <IconButton label={`${key.name} entfernen`} onClick={() => onRemoveKey(key.id)}>
                <Trash2 />
              </IconButton>
            </article>
          ))}
        </div>
      )}
      <InlineNotice kind="warning">
        Ein Schlüssel im Modus „Nur Anwesenheitsprüfung“ ist sichtbar schwächer und bindet keinen
        hardwarebasierten Geheimwert in die Entschlüsselung ein.
      </InlineNotice>
    </section>
  );
}

function AdvancedSettings({
  settings,
  change,
  windows,
  trayAvailable,
}: SettingsProps & { windows: boolean; trayAvailable: boolean }) {
  return (
    <>
      {windows && (
        <section className="settings-section">
          <header>
            <AppWindow />
            <div>
              <h2>Fenster & Windows-Start</h2>
              <p>Lege fest, wie Kryptris im Infobereich bleibt und mit Windows startet.</p>
            </div>
          </header>
          <div className="settings-toggle-list">
            <Toggle
              label="Beim Minimieren in den Infobereich ausblenden"
              description="Das Fenster wird verborgen; die Sitzung bleibt nur gemäß deiner Sperrregel geöffnet."
              checked={settings.minimizeToTray}
              disabledReason={trayAvailable ? undefined : NO_TRAY_REASON}
              onChange={(value) => change({ minimizeToTray: value })}
            />
            <Toggle
              label="Beim Schließen in den Infobereich ausblenden"
              description="Beenden bleibt über das Kryptris-Menü im Infobereich möglich."
              checked={settings.closeToTray}
              disabledReason={trayAvailable ? undefined : NO_TRAY_REASON}
              onChange={(value) => change({ closeToTray: value })}
            />
            <Toggle
              label="Mit Windows starten"
              description="Startet Kryptris lokal mit deiner Windows-Sitzung. Der Tresor bleibt gesperrt."
              checked={settings.startWithWindows}
              onChange={(value) => change({ startWithWindows: value })}
            />
            <Toggle
              label="Beim Windows-Start minimiert öffnen"
              description="Wirkt nur zusammen mit „Mit Windows starten“ und öffnet nie einen entsperrten Tresor."
              checked={settings.startMinimized}
              onChange={(value) => change({ startMinimized: value })}
            />
          </div>
        </section>
      )}
      <section className="settings-section">
        <header>
          <BellRing />
          <div>
            <h2>Lokale Erinnerungen</h2>
            <p>
              Hinweise werden nur auf diesem Gerät nach dem Entsperren erzeugt und enthalten keine
              Geheimwerte.
            </p>
          </div>
        </header>
        <div className="settings-toggle-list">
          <Toggle
            label="An Passwortrotation erinnern"
            description="Zeigt einen allgemeinen lokalen Hinweis für fällige Rotationstermine."
            checked={settings.localReminders.rotation}
            onChange={(value) => change({ localReminders: { rotation: value } })}
          />
          <Toggle
            label="An Ablaufdaten erinnern"
            description="Zeigt einen allgemeinen lokalen Hinweis für hinterlegte Ablaufdaten."
            checked={settings.localReminders.expiry}
            onChange={(value) => change({ localReminders: { expiry: value } })}
          />
          <Toggle
            label="An Backup-Prüfungen erinnern"
            description="Erinnert lokal an eine fällige Backup-Prüfung ohne Tresor- oder Pfadangaben."
            checked={settings.localReminders.backup}
            onChange={(value) => change({ localReminders: { backup: value } })}
          />
        </div>
      </section>
      <section className="settings-section">
        <header>
          <HardDrive />
          <div>
            <h2>Speicher & Protokoll</h2>
            <p>Grenzen für lokale Anhänge und das verschlüsselte Aktivitätsprotokoll.</p>
          </div>
        </header>
        <div className="form-grid form-grid--three">
          <NumberSetting
            label="Anhangslimit (MB)"
            value={Math.round(settings.attachmentMaxBytes / 1024 / 1024)}
            onChange={(value) => change({ attachmentMaxBytes: value * 1024 * 1024 })}
          />
          <NumberSetting
            label="Max. Ereignisse"
            value={settings.auditMaxEvents}
            max={50000}
            onChange={(value) => change({ auditMaxEvents: value })}
          />
          <NumberSetting
            label="Aufbewahrung (Tage)"
            value={settings.auditRetentionDays}
            max={3650}
            onChange={(value) => change({ auditRetentionDays: value })}
          />
        </div>
        <InlineNotice kind="info">
          Fachliche Metadaten, Suchindex, Aktivitätsprotokoll und Anhangsnamen bleiben
          verschlüsselt. Diagnoseprotokolle enthalten keine Tresorinhalte.
        </InlineNotice>
        <ErrorLogSettings />
      </section>
    </>
  );
}

function ErrorLogSettings() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'opened' | 'empty' | ErrorDetail | null>(null);
  const openLog = async () => {
    setBusy(true);
    setResult(null);
    try {
      const { empty } = await window.vaulta.system.openErrorLog();
      setResult(empty ? 'empty' : 'opened');
    } catch (caught: unknown) {
      setResult(describeError(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="settings-subsection">
      <div className="subsection-heading">
        <div>
          <FileText aria-hidden="true" />
          <div>
            <h3>Fehlerprotokoll</h3>
            <p>
              Technische Fehler ohne Inhalte (keine Einträge, Titel, Pfade oder Passwörter). Die
              Datei bleibt auf diesem Gerät und wird nie gesendet.
            </p>
          </div>
        </div>
        <Button icon={<FileText />} busy={busy} onClick={() => void openLog()}>
          Protokoll öffnen
        </Button>
      </div>
      {result === 'opened' && <InlineNotice kind="success">Ordner geöffnet</InlineNotice>}
      {result === 'empty' && <InlineNotice kind="info">Das Protokoll ist leer.</InlineNotice>}
      {typeof result === 'object' && result !== null && (
        <InlineNotice kind="error" title="Protokoll konnte nicht geöffnet werden" detail={result} />
      )}
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  disabledReason,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  /** Shown instead of the description while the option cannot be used. */
  disabledReason?: string | undefined;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>
        <strong>{label}</strong>
        <small>{disabledReason ?? description}</small>
      </span>
      <span className="switch">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabledReason !== undefined}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <i />
      </span>
    </label>
  );
}

function NumberSetting({
  label,
  value,
  min = 0,
  max = 1000,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </Field>
  );
}

function ChangeMasterPassword({
  open,
  notify,
  onClose,
}: {
  open: boolean;
  notify: Notify;
  onClose: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmation) {
      setError('Die neuen Passwörter stimmen nicht überein.');
      return;
    }
    if (newPassword.length < 12) {
      setError('Das neue Passwort muss mindestens 12 Zeichen enthalten.');
      return;
    }
    setBusy(true);
    try {
      await window.vaulta.auth.changeMasterPassword({ currentPassword, newPassword });
      notify('success', 'Master-Passwort geändert');
      onClose();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      title="Master-Passwort ändern"
      description="Der Profil-Hauptschlüssel wird mit dem neuen Passwort neu verschlüsselt; Tresorinhalte müssen nicht komplett neu geschrieben werden."
      onClose={onClose}
    >
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <Field label="Aktuelles Master-Passwort">
          <PasswordInput
            value={currentPassword}
            autoComplete="current-password"
            onChange={setCurrentPassword}
          />
        </Field>
        <Field label="Neues Master-Passwort">
          <PasswordInput
            value={newPassword}
            autoComplete="new-password"
            onChange={setNewPassword}
          />
        </Field>
        <Field label="Neues Passwort wiederholen">
          <PasswordInput
            value={confirmation}
            autoComplete="new-password"
            onChange={setConfirmation}
          />
        </Field>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={!currentPassword || !newPassword || !confirmation}
          >
            Passwort ändern
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function TotpSetupModal({
  setup,
  code,
  busy,
  onCodeChange,
  onClose,
  onComplete,
}: {
  setup: TotpSetup | null;
  code: string;
  busy: boolean;
  onCodeChange: (value: string) => void;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  return (
    <Modal
      open={Boolean(setup)}
      title="TOTP-App verbinden"
      description="Scanne den QR-Code ausschließlich mit deiner gewünschten Authenticator-App."
      onClose={onClose}
    >
      {setup && (
        <div className="stack totp-setup">
          <img src={setup.qrDataUrl} alt="QR-Code für TOTP-Einrichtung" />
          <Field label="Alternativer Einrichtungsschlüssel">
            <code>{setup.secret}</code>
          </Field>
          <InlineNotice kind="warning">{setup.explanation}</InlineNotice>
          <Field label="Aktuellen Code zur Bestätigung">
            <input
              className="totp-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => onCodeChange(event.currentTarget.value.replace(/\D/gu, ''))}
            />
          </Field>
          <Button
            variant="primary"
            busy={busy}
            disabled={code.length < 6}
            onClick={() => void onComplete()}
          >
            TOTP bestätigen
          </Button>
        </div>
      )}
    </Modal>
  );
}

function SecurityKeySetup({
  open,
  notify,
  onClose,
  onComplete,
}: {
  open: boolean;
  notify: Notify;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [name, setName] = useState('Mein Sicherheitsschlüssel');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const register = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    let saltBytes: Uint8Array | null = null;
    let resultBytes: Uint8Array | null = null;
    try {
      const begun = await window.vaulta.factors.beginSecurityKey({
        name: name.trim(),
        masterPassword: password,
      });
      saltBytes = decodeBase64Url(begun.prfSalt);
      const prfSaltBuffer = saltBytes.slice().buffer;
      const options = addPrfExtension(begun.options, prfSaltBuffer);
      const response = await startRegistration({ optionsJSON: options as never });
      const extracted = extractPrfResult(response);
      let prfResult: string | undefined;
      if (typeof extracted === 'string') prfResult = extracted;
      else if (extracted) {
        resultBytes = new Uint8Array(extracted);
        prfResult = encodeBase64Url(resultBytes);
      }
      const input = prfResult
        ? { challengeId: begun.challengeId, response, prfResult }
        : { challengeId: begun.challengeId, response };
      const completed = await window.vaulta.factors.completeSecurityKey(input);
      if (!completed.verified) {
        notify(
          'error',
          'Registrierung fehlgeschlagen',
          'Die WebAuthn-Antwort wurde nicht bestätigt.',
        );
        return;
      }
      notify(
        completed.mode === 'prf' ? 'success' : 'warning',
        completed.mode === 'prf'
          ? 'Sicherheitsschlüssel kryptografisch registriert'
          : 'Schlüssel nur als Anwesenheitsprüfung registriert',
        completed.warning ?? undefined,
      );
      setPassword('');
      await onComplete();
    } catch (error: unknown) {
      notify('error', 'Registrierung fehlgeschlagen', describeError(error));
    } finally {
      saltBytes?.fill(0);
      resultBytes?.fill(0);
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      title="Sicherheitsschlüssel registrieren"
      description="Kryptris versucht den hardwaregebundenen PRF-/hmac-secret-Modus zu verwenden."
      onClose={onClose}
    >
      <form className="stack" onSubmit={(event) => void register(event)}>
        <Field label="Anzeigename">
          <input value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field>
        <Field label="Master-Passwort">
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">
          Windows öffnet nach dem Start eine native WebAuthn-Abfrage. Berühre oder entsperre dort
          deinen Schlüssel.
        </InlineNotice>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<Fingerprint />}
            busy={busy}
            disabled={!name.trim() || !password}
          >
            Registrierung starten
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RecoveryRotateDialog({
  open,
  replacing,
  onClose,
  onConfirm,
}: {
  open: boolean;
  replacing: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const phrase = replacing ? 'ERSETZEN' : 'ERSTELLEN';
  const close = () => {
    setPassword('');
    setConfirmation('');
    onClose();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await onConfirm(password);
      setPassword('');
      setConfirmation('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      title={
        replacing ? 'Wiederherstellungsschlüssel ersetzen' : 'Wiederherstellungsschlüssel erstellen'
      }
      description="Nach dem Master-Passwort wird der neue Schlüssel einmal angezeigt. Aktiviert wird er erst nach einer zweiten Gruppenbestätigung."
      onClose={close}
    >
      <form className="stack" onSubmit={(event) => void submit(event)}>
        {replacing && (
          <InlineNotice kind="warning" title="Der bisherige Schlüssel bleibt vorerst gültig">
            Erst die anschließende korrekte Gruppenbestätigung aktiviert den neuen Schlüssel und
            macht den alten ungültig.
          </InlineNotice>
        )}
        <Field label={`Zur Bestätigung ${phrase} eingeben`}>
          <input
            value={confirmation}
            autoComplete="off"
            onChange={(event) => setConfirmation(event.currentTarget.value.toUpperCase())}
          />
        </Field>
        <Field label="Master-Passwort">
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={close}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={confirmation !== phrase || !password}
          >
            {replacing ? 'Neuen Schlüssel anzeigen' : 'Schlüssel erstellen'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RecoveryKeyModal({
  started,
  onClose,
  onComplete,
}: {
  started: RecoveryRotationStarted | null;
  onClose: () => void;
  onComplete: (confirmation: Record<string, string>) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const recovery = started?.recovery ?? null;
  const complete = async () => {
    if (!recovery) return;
    setBusy(true);
    try {
      await onComplete(answers);
    } finally {
      setBusy(false);
    }
  };
  const missing =
    recovery?.confirmationIndexes.some((index) => !answers[String(index)]?.trim()) ?? true;
  return (
    <Modal
      open={Boolean(started)}
      title="Neuen Wiederherstellungsschlüssel sichern"
      description="Der alte Schlüssel bleibt gültig, bis du die ausgewählten Gruppen korrekt bestätigst."
      size="large"
      onClose={onClose}
    >
      {recovery && (
        <div className="stack">
          <InlineNotice kind="warning">
            Drucke den Schlüssel aus oder schreibe ihn vollständig ab und verwahre ihn getrennt vom
            Gerät. Nach erfolgreicher Bestätigung wird der alte Schlüssel ungültig.
          </InlineNotice>
          <div className="recovery-key">
            {recovery.groups.map((group, index) => (
              <span key={`${group}-${String(index)}`}>
                <small>{String(index + 1).padStart(2, '0')}</small>
                {group}
              </span>
            ))}
          </div>
          <div className="recovery-confirm">
            <h3>Ausgewählte Gruppen bestätigen</h3>
            <div className="form-grid form-grid--three">
              {recovery.confirmationIndexes.map((index) => (
                <Field label={`Gruppe ${String(index + 1)}`} key={index}>
                  <input
                    value={answers[String(index)] ?? ''}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setAnswers((current) => ({
                        ...current,
                        [String(index)]: value.trim().toUpperCase(),
                      }));
                    }}
                  />
                </Field>
              ))}
            </div>
          </div>
          <div className="modal__inline-actions">
            <Button variant="ghost" onClick={onClose}>
              Abbrechen und alten Schlüssel behalten
            </Button>
            <Button
              variant="primary"
              icon={<Check />}
              busy={busy}
              disabled={missing}
              onClick={() => void complete()}
            >
              Gruppen bestätigen und aktivieren
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function addPrfExtension(options: unknown, first: ArrayBuffer): unknown {
  if (!isRecord(options)) throw new Error('Ungültige WebAuthn-Optionen.');
  const extensions = isRecord(options.extensions) ? options.extensions : {};
  return { ...options, extensions: { ...extensions, prf: { eval: { first } } } };
}
function extractPrfResult(response: unknown): string | ArrayBuffer | null {
  if (!isRecord(response) || !isRecord(response.clientExtensionResults)) return null;
  const prf = response.clientExtensionResults.prf;
  if (!isRecord(prf) || !isRecord(prf.results)) return null;
  const first = prf.results.first;
  return typeof first === 'string' || first instanceof ArrayBuffer ? first : null;
}
function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return window.btoa(binary).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/gu, '');
}
