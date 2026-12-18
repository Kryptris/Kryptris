import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { Check, FileText, Fingerprint, CircleAlert, Plus, ScanFace, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';

import {
  KEY_UNLOCK_AVAILABLE,
  LANGUAGE_CHOICE_AVAILABLE,
  WINDOWS_HELLO_AVAILABLE,
} from '../../shared/features.generated';
import { formatNumber } from '../../shared/i18n/format';
import {
  DEFAULT_SETTINGS,
  type AppState,
  type FactorStatus,
  type KeyUnlockEnrolmentStarted,
  type RecoveryRotationStarted,
  type VaultaSettings,
  type WindowsHelloStatus,
} from '../../shared/models';
import { SETTINGS_RANGES } from '../../shared/settings-ranges';
import {
  type ControlStatus,
  type SettingsPatch,
  useImmediateSettings,
} from '../hooks/useImmediateSettings';
import {
  SETTINGS_TAB_LABELS,
  SETTINGS_TAB_ORDER,
  settingsSectionId,
  type SettingsSection,
  type SettingsTab,
} from '../settings-tabs';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import {
  type ErrorDetail,
  describeError,
  formatDate,
  refreshAfterWrite,
  runDetached,
  windowsHelloUnavailable,
} from '../utils';
import {
  ActionHint,
  Button,
  Field,
  IconButton,
  InlineNotice,
  LoadingState,
  Modal,
  PasswordConfirm,
  PasswordInput,
} from './ui';
import { LanguagePicker } from './LanguagePicker';

export type { SettingsTab };

/** A place asked for from outside the page (Strg+K, links); each request object is shown once. */
export interface SettingsRequest {
  tab: SettingsTab;
  /** A section on the tab to scroll to. */
  section?: SettingsSection;
  changePassword?: boolean;
}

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
  onStateChange,
  initialTab = 'security',
  request = null,
}: {
  state: AppState;
  notify: Notify;
  onRefreshState: () => Promise<void>;
  onSettingsSaved: (settings: VaultaSettings) => void;
  /** Takes the state a language switch returns (ADR 0013); main pushes it as well. */
  onStateChange?: (state: AppState) => void;
  initialTab?: SettingsTab;
  request?: SettingsRequest | null;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const settings = useImmediateSettings({
    initial: state.settings ?? DEFAULT_SETTINGS,
    notify,
    onSaved: onSettingsSaved,
  });
  const { reset: resetSettings } = settings;
  const [factors, setFactors] = useState<FactorStatus>(state.factorStatus);
  // Main pushes a new status also for writes made elsewhere (a password change ends Windows
  // Hello, ADR 0011); it replaces the copy while rendering, not in an effect.
  const [shownFactorStatus, setShownFactorStatus] = useState(state.factorStatus);
  if (shownFactorStatus !== state.factorStatus) {
    setShownFactorStatus(state.factorStatus);
    setFactors(state.factorStatus);
  }
  const [loading, setLoading] = useState(!state.settings);
  const [busy, setBusy] = useState(false);
  const [trashRetentionToConfirm, setTrashRetentionToConfirm] = useState<number | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [totpPasswordOpen, setTotpPasswordOpen] = useState(false);
  const [totpRemoveOpen, setTotpRemoveOpen] = useState(false);
  const [totpSetup, setTotpSetup] = useState<TotpSetup | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [keySetupOpen, setKeySetupOpen] = useState(false);
  const [keyRemoveId, setKeyRemoveId] = useState<string | null>(null);
  const [keyUnlockKeyId, setKeyUnlockKeyId] = useState<string | null>(null);
  const [disablingKeyUnlock, setDisablingKeyUnlock] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [windowsHelloSetupOpen, setWindowsHelloSetupOpen] = useState(false);
  const [disablingWindowsHello, setDisablingWindowsHello] = useState(false);
  const [recoveryPasswordOpen, setRecoveryPasswordOpen] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryRotationStarted | null>(null);
  const tabRefs = useRef(new Map<SettingsTab, HTMLButtonElement>());
  const windows = state.platform === 'win32';

  // A new initialTab or request switches the tab while rendering, not in an effect.
  const [shownInitialTab, setShownInitialTab] = useState(initialTab);
  if (shownInitialTab !== initialTab) {
    setShownInitialTab(initialTab);
    setTab(initialTab);
  }

  const [handledRequest, setHandledRequest] = useState<SettingsRequest | null>(null);
  if (request !== null && handledRequest !== request) {
    setHandledRequest(request);
    setTab(request.tab);
    if (request.changePassword === true) setChangePasswordOpen(true);
  }

  // Each request scrolls to its section once, as soon as the settings have loaded.
  const scrolledRequest = useRef<SettingsRequest | null>(null);
  useEffect(() => {
    const section = handledRequest?.section;
    if (!section || loading || scrolledRequest.current === handledRequest) return;
    scrolledRequest.current = handledRequest;
    document.getElementById(settingsSectionId(section))?.scrollIntoView?.({ block: 'start' });
  }, [handledRequest, tab, loading]);

  useEffect(() => {
    if (state.settings) {
      resetSettings(state.settings);
      return;
    }
    let active = true;
    void window.vaulta.settings
      .get()
      .then((loaded) => {
        if (active) resetSettings(loaded);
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
  }, [notify, resetSettings, state.settings]);

  /** After a factor write. Never rejects: a failure only warns, the write itself is done. */
  const refreshFactors = () =>
    refreshAfterWrite(async () => {
      setFactors(await window.vaulta.factors.status());
      await onRefreshState();
    }, notify);

  const bind: SettingsBinding = {
    settings: settings.value,
    change: settings.change,
    statusOf: settings.statusOf,
  };

  const selectTab = (next: SettingsTab, focus = false) => {
    setTab(next);
    if (focus) window.setTimeout(() => tabRefs.current.get(next)?.focus(), 0);
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = SETTINGS_TAB_ORDER.indexOf(tab);
    const nextIndex =
      event.key === 'ArrowRight'
        ? (currentIndex + 1) % SETTINGS_TAB_ORDER.length
        : event.key === 'ArrowLeft'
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
      <section className="tool-page settings-view">
        <LoadingState label="Einstellungen laden …" />
      </section>
    );

  return (
    <section className="tool-page tool-page--tabbed settings-view" aria-labelledby="settings-title">
      <header className="tool-page__header">
        <div className="tool-page__heading">
          <h1 id="settings-title">Einstellungen</h1>
          <p>Jede Änderung gilt sofort und wird lokal auf diesem Gerät gespeichert.</p>
        </div>
      </header>
      <div>
        <nav className="page-tabs" role="tablist" aria-label="Einstellungsbereiche">
          {SETTINGS_TAB_ORDER.map((value) => (
            <SettingsTabButton
              key={value}
              value={value}
              current={tab}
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
                {...bind}
                windows={windows}
                onChangePassword={() => setChangePasswordOpen(true)}
              />
              <FactorsSettings
                factors={factors}
                onAddTotp={() => setTotpPasswordOpen(true)}
                onRemoveTotp={() => setTotpRemoveOpen(true)}
                onAddKey={() => setKeySetupOpen(true)}
                onRemoveKey={setKeyRemoveId}
                onEnableKeyUnlock={setKeyUnlockKeyId}
                onDisableKeyUnlock={(keyId) => {
                  if (disablingKeyUnlock.has(keyId)) return;
                  setDisablingKeyUnlock((current) => new Set(current).add(keyId));
                  runDetached(
                    async () => {
                      try {
                        await window.vaulta.factors.disableKeyUnlock({ keyId });
                        notify('success', 'Direktentsperrung ausgeschaltet');
                        await refreshFactors();
                      } finally {
                        setDisablingKeyUnlock((current) => {
                          const next = new Set(current);
                          next.delete(keyId);
                          return next;
                        });
                      }
                    },
                    notify,
                    'Direktentsperrung konnte nicht ausgeschaltet werden',
                  );
                }}
                disablingKeyUnlock={disablingKeyUnlock}
                onEnableWindowsHello={() => setWindowsHelloSetupOpen(true)}
                onDisableWindowsHello={() => {
                  if (disablingWindowsHello) return;
                  setDisablingWindowsHello(true);
                  runDetached(
                    async () => {
                      try {
                        // The App says "Windows Hello ausgeschaltet" for every way it ends.
                        await window.vaulta.factors.disableWindowsHello();
                        await refreshFactors();
                      } finally {
                        setDisablingWindowsHello(false);
                      }
                    },
                    notify,
                    'Windows Hello konnte nicht ausgeschaltet werden',
                  );
                }}
                disablingWindowsHello={disablingWindowsHello}
                onRotateRecovery={() => setRecoveryPasswordOpen(true)}
              />
            </>
          )}
          {tab === 'privacy' && <PrivacySettings {...bind} windows={windows} notify={notify} />}
          {tab === 'backup' && (
            <BackupSettings
              {...bind}
              notify={notify}
              onEnableTrashRetention={setTrashRetentionToConfirm}
            />
          )}
          {tab === 'advanced' && (
            <AdvancedSettings
              {...bind}
              windows={windows}
              trayAvailable={state.trayAvailable}
              onStateChange={onStateChange}
            />
          )}
        </div>
      </div>

      <PasswordConfirm
        open={settings.confirmation !== null}
        title="Sicherheitseinstellungen abschwächen?"
        description="Bestätige dein Master-Passwort, bevor Schutzfristen verlängert oder Schutzfunktionen deaktiviert werden."
        confirmationLabel="Änderung übernehmen"
        onClose={settings.cancelWeakening}
        onConfirm={settings.confirmWeakening}
      />
      <TrashRetentionConfirm
        days={trashRetentionToConfirm}
        automaticBackups={settings.value.automaticBackups}
        onClose={() => setTrashRetentionToConfirm(null)}
        onConfirm={(days) => {
          setTrashRetentionToConfirm(null);
          settings.change('trashRetentionDays', { trashRetentionDays: days });
        }}
      />
      <ChangeMasterPassword
        open={changePasswordOpen}
        notify={notify}
        onClose={() => setChangePasswordOpen(false)}
        onChanged={refreshFactors}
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
      <KeyUnlockSetup
        key={keyUnlockKeyId ?? 'no-key-unlock'}
        keyId={keyUnlockKeyId}
        onClose={() => setKeyUnlockKeyId(null)}
        onComplete={async () => {
          setKeyUnlockKeyId(null);
          notify('success', 'Direktentsperrung eingerichtet');
          await refreshFactors();
        }}
      />
      <WindowsHelloSetup
        key={windowsHelloSetupOpen ? 'windows-hello-open' : 'windows-hello-closed'}
        open={windowsHelloSetupOpen}
        onClose={() => setWindowsHelloSetupOpen(false)}
        onComplete={async () => {
          setWindowsHelloSetupOpen(false);
          notify('success', 'Windows Hello eingerichtet');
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
  label,
  onSelect,
  onKeyDown,
  tabRef,
}: {
  value: SettingsTab;
  current: SettingsTab;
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
      <span>{label}</span>
    </button>
  );
}

type SettingsBinding = {
  settings: VaultaSettings;
  /** Applies one control's change at once (or asks for the master password first). */
  change: (control: string, patch: SettingsPatch) => void;
  statusOf: (control: string) => ControlStatus | undefined;
};

const MIB = 1024 * 1024;

function SecuritySettings({
  settings,
  change,
  statusOf,
  windows,
  onChangePassword,
}: SettingsBinding & { windows: boolean; onChangePassword: () => void }) {
  const autoLockId = useId();
  return (
    <section className="settings-section">
      <header>
        <div>
          <h2>Automatische Sperre</h2>
          <p>
            Aktive Schlüssel werden beim Sperren soweit technisch möglich aus dem Speicher entfernt.
          </p>
        </div>
      </header>
      <div className="settings-field">
        <Field label="Sperren nach Inaktivität">
          <select
            value={settings.autoLockSeconds}
            aria-describedby={describedBy(autoLockId, statusOf('autoLockSeconds'))}
            onChange={(event) =>
              change('autoLockSeconds', { autoLockSeconds: Number(event.currentTarget.value) })
            }
          >
            <option value={0}>Sofort beim Verlassen der App</option>
            <option value={60}>1 Minute</option>
            <option value={300}>5 Minuten (empfohlen)</option>
            <option value={600}>10 Minuten</option>
            <option value={900}>15 Minuten</option>
            <option value={1800}>30 Minuten</option>
          </select>
        </Field>
        <ControlFeedback id={autoLockId} status={statusOf('autoLockSeconds')} />
      </div>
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
          status={statusOf('lockOnMinimize')}
          onChange={(value) => change('lockOnMinimize', { lockOnMinimize: value })}
        />
        {windows && (
          <Toggle
            label="Bei Windows-Sitzungssperre sperren"
            description="Reagiert auf Benutzerwechsel und Win + L."
            checked={settings.lockOnSystemLock}
            status={statusOf('lockOnSystemLock')}
            onChange={(value) => change('lockOnSystemLock', { lockOnSystemLock: value })}
          />
        )}
        <Toggle
          label="Bei Standby und Laptopdeckel sperren"
          description="Schützt Schlüssel bei Suspend-Ereignissen."
          checked={settings.lockOnSuspend}
          status={statusOf('lockOnSuspend')}
          onChange={(value) => change('lockOnSuspend', { lockOnSuspend: value })}
        />
        <Toggle
          label="Master-Passwort zum Anzeigen verlangen"
          description="Kopieren bleibt möglich, ohne den Wert anzuzeigen."
          checked={settings.requireMasterForReveal}
          status={statusOf('requireMasterForReveal')}
          onChange={(value) => change('requireMasterForReveal', { requireMasterForReveal: value })}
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
  statusOf,
  windows,
  notify,
}: SettingsBinding & { windows: boolean; notify: Notify }) {
  return (
    <>
      <section className="settings-section">
        <header>
          <div>
            <h2>Zwischenablage</h2>
            <p>
              Kryptris löscht nur Inhalte, die es selbst gesetzt hat und die noch unverändert
              vorliegen.
            </p>
          </div>
        </header>
        <ClipboardSlider
          value={settings.clipboardClearSeconds}
          status={statusOf('clipboardClearSeconds')}
          onCommit={(value) => change('clipboardClearSeconds', { clipboardClearSeconds: value })}
        />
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
              status={statusOf('contentProtection')}
              onChange={(value) => change('contentProtection', { contentProtection: value })}
            />
          )}
          <Toggle
            label="Fokusmodus"
            description="Blendet Listensubtitel, Tags und Vorschau-Aktionen aus. Dies ist kein kryptografischer Schutz."
            checked={settings.focusMode}
            status={statusOf('focusMode')}
            onChange={(value) => change('focusMode', { focusMode: value })}
          />
          <Toggle
            label="Reduzierte Bewegung"
            description="Deaktiviert nicht notwendige Übergänge und Animationen auch dann, wenn das System keine Präferenz meldet."
            checked={settings.reducedMotion}
            status={statusOf('reducedMotion')}
            onChange={(value) => change('reducedMotion', { reducedMotion: value })}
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
  statusOf,
  notify,
  onEnableTrashRetention,
}: SettingsBinding & {
  notify: Notify;
  /** Turning the automatic emptying on asks for an acknowledgement first. */
  onEnableTrashRetention: (days: number) => void;
}) {
  const folderId = useId();
  const trashId = useId();
  const choose = async () => {
    try {
      // Saved as soon as the folder dialog returns one; cancelling it changes nothing.
      const folder = await window.vaulta.backup.chooseFolder();
      if (folder) change('backupFolder', { backupFolder: folder });
    } catch (error: unknown) {
      notify('error', 'Ordner konnte nicht gewählt werden', describeError(error));
    }
  };
  return (
    <section className="settings-section">
      <header>
        <div>
          <h2>Automatische Backups</h2>
          <p>Native Backups bleiben vollständig verschlüsselt.</p>
        </div>
      </header>
      <div className="settings-toggle-list">
        <Toggle
          label="Automatische Backups aktivieren"
          description="Sichert nach relevanten Änderungen in den gewählten Ordner."
          checked={settings.automaticBackups}
          status={statusOf('automaticBackups')}
          onChange={(value) => change('automaticBackups', { automaticBackups: value })}
        />
      </div>
      <div className="settings-field">
        <div className="settings-action-row">
          <div>
            <strong>Zielordner</strong>
            <p>{settings.backupFolder ?? 'Noch kein Ordner gewählt'}</p>
          </div>
          <Button
            aria-describedby={describedBy(folderId, statusOf('backupFolder'))}
            onClick={() => void choose()}
          >
            Ordner wählen
          </Button>
        </div>
        <ControlFeedback id={folderId} status={statusOf('backupFolder')} />
      </div>
      <div className="form-grid form-grid--three">
        <NumberSetting
          label="Tägliche Stände"
          value={settings.backupRotation.daily}
          range={SETTINGS_RANGES.backupRotationDaily}
          status={statusOf('backupRotation.daily')}
          onCommit={(value) => change('backupRotation.daily', { backupRotation: { daily: value } })}
        />
        <NumberSetting
          label="Wöchentliche Stände"
          value={settings.backupRotation.weekly}
          range={SETTINGS_RANGES.backupRotationWeekly}
          status={statusOf('backupRotation.weekly')}
          onCommit={(value) =>
            change('backupRotation.weekly', { backupRotation: { weekly: value } })
          }
        />
        <NumberSetting
          label="Monatliche Stände"
          value={settings.backupRotation.monthly}
          range={SETTINGS_RANGES.backupRotationMonthly}
          status={statusOf('backupRotation.monthly')}
          onCommit={(value) =>
            change('backupRotation.monthly', { backupRotation: { monthly: value } })
          }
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
        <div className="settings-field">
          <Field
            label="Papierkorb automatisch leeren"
            hint="Die Frist beginnt mit dem Verschieben eines Eintrags in den Papierkorb."
            hintId="trash-retention-hint"
          >
            <select
              value={settings.trashRetentionDays ?? ''}
              aria-label="Papierkorb automatisch leeren"
              aria-describedby={`trash-retention-hint ${describedBy(trashId, statusOf('trashRetentionDays')) ?? ''}`.trim()}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === '') change('trashRetentionDays', { trashRetentionDays: null });
                else if (settings.trashRetentionDays === null)
                  onEnableTrashRetention(Number(value));
                else change('trashRetentionDays', { trashRetentionDays: Number(value) });
              }}
            >
              <option value="">Nie automatisch löschen (Standard)</option>
              <option value="30">Nach 30 Tagen</option>
              <option value="90">Nach 90 Tagen</option>
              <option value="180">Nach 180 Tagen</option>
              <option value="365">Nach 365 Tagen</option>
            </select>
          </Field>
          <ControlFeedback id={trashId} status={statusOf('trashRetentionDays')} />
        </div>
        {settings.trashRetentionDays !== null && (
          <TrashRetentionWarnings automaticBackups={settings.automaticBackups} />
        )}
      </div>
    </section>
  );
}

function TrashRetentionWarnings({ automaticBackups }: { automaticBackups: boolean }) {
  return (
    <>
      <InlineNotice kind="warning" title="Endgültige Löschung benötigt ein vorhandenes Backup">
        Nach Ablauf der Frist werden betroffene Einträge endgültig gelöscht. Eine Wiederherstellung
        ist danach nur aus einem zuvor erstellten, gültigen verschlüsselten Backup möglich. Prüfe
        Backup-Ziel und Backup-Stand, bevor du diese Regel aktivierst.
      </InlineNotice>
      {!automaticBackups && (
        <InlineNotice kind="warning" title="Automatische Backups sind nicht aktiv">
          Kryptris erstellt mit dieser Einstellung kein automatisches Backup vor dem Leeren.
          Erstelle selbst regelmäßig ein verschlüsseltes Backup oder aktiviere automatische Backups.
        </InlineNotice>
      )}
    </>
  );
}

/** Turning the automatic emptying on: applied only after the acknowledgement. */
function TrashRetentionConfirm({
  days,
  automaticBackups,
  onClose,
  onConfirm,
}: {
  days: number | null;
  automaticBackups: boolean;
  onClose: () => void;
  onConfirm: (days: number) => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const close = () => {
    setAcknowledged(false);
    onClose();
  };
  return (
    <Modal
      open={days !== null}
      title="Papierkorb automatisch leeren?"
      description={`Einträge werden ${String(days)} Tage nach dem Verschieben in den Papierkorb endgültig gelöscht.`}
      onClose={close}
    >
      <div className="stack">
        <TrashRetentionWarnings automaticBackups={automaticBackups} />
        <label className="retention-confirmation">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.currentTarget.checked)}
          />
          <span>
            Ich habe verstanden, dass abgelaufene Papierkorb-Einträge endgültig gelöscht werden und
            danach nur aus einem vorhandenen Backup wiederhergestellt werden können.
          </span>
        </label>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={close}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            disabled={!acknowledged}
            onClick={() => {
              setAcknowledged(false);
              if (days !== null) onConfirm(days);
            }}
          >
            Automatisch leeren
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function FactorsSettings({
  factors,
  onAddTotp,
  onRemoveTotp,
  onAddKey,
  onRemoveKey,
  onEnableKeyUnlock,
  onDisableKeyUnlock,
  disablingKeyUnlock,
  onEnableWindowsHello,
  onDisableWindowsHello,
  disablingWindowsHello,
  onRotateRecovery,
}: {
  factors: FactorStatus;
  onAddTotp: () => void;
  onRemoveTotp: () => void;
  onAddKey: () => void;
  onRemoveKey: (id: string) => void;
  onEnableKeyUnlock: (keyId: string) => void;
  onDisableKeyUnlock: (keyId: string) => void;
  /** Keys whose switch-off is running; their switch waits so that a second click sends nothing. */
  disablingKeyUnlock: ReadonlySet<string>;
  onEnableWindowsHello: () => void;
  onDisableWindowsHello: () => void;
  /** The switch-off is running; the switch waits so that a second click sends nothing. */
  disablingWindowsHello: boolean;
  onRotateRecovery: () => void;
}) {
  const keyUnlock = KEY_UNLOCK_AVAILABLE && factors.securityKeys.some((key) => key.mode === 'prf');
  return (
    <section
      className="settings-section"
      id={settingsSectionId('factors')}
      aria-labelledby="settings-factors-title"
    >
      <header>
        <div>
          <h2 id="settings-factors-title">Zugang & Faktoren</h2>
          <p>
            Ein kompatibler PRF-Sicherheitsschlüssel ist stärker als die rein lokale TOTP-Sperre.
          </p>
        </div>
      </header>
      <div className="factor-list">
        <article>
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
            variant={factors.totpEnabled ? 'danger-ghost' : 'secondary'}
            onClick={factors.totpEnabled ? onRemoveTotp : onAddTotp}
          >
            {factors.totpEnabled ? 'Entfernen' : 'Einrichten'}
          </Button>
        </article>
        <article>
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
              {KEY_UNLOCK_AVAILABLE && key.mode === 'prf' && (
                <div className="security-key-direct">
                  <Toggle
                    label="Mit diesem Schlüssel direkt entsperren"
                    accessibleLabel={`Mit „${key.name}“ direkt entsperren`}
                    description={KEY_UNLOCK_DESCRIPTION}
                    disabledReason={
                      disablingKeyUnlock.has(key.id)
                        ? 'Die Direktentsperrung wird ausgeschaltet …'
                        : undefined
                    }
                    checked={key.directUnlock === true}
                    onChange={(enabled) =>
                      enabled ? onEnableKeyUnlock(key.id) : onDisableKeyUnlock(key.id)
                    }
                  />
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {keyUnlock && (
        <InlineNotice kind="warning" title="Was die Direktentsperrung freigibt">
          {KEY_UNLOCK_REACH} {KEY_UNLOCK_COPIES}
        </InlineNotice>
      )}
      <InlineNotice kind="warning">
        Ein Schlüssel im Modus „Nur Anwesenheitsprüfung“ ist sichtbar schwächer und bindet keinen
        hardwarebasierten Geheimwert in die Entschlüsselung ein.
      </InlineNotice>
      {WINDOWS_HELLO_AVAILABLE && factors.windowsHello !== undefined && (
        <WindowsHelloSettings
          status={factors.windowsHello}
          disabling={disablingWindowsHello}
          onEnable={onEnableWindowsHello}
          onDisable={onDisableWindowsHello}
        />
      )}
    </section>
  );
}

// ADR 0011, "Die Windows-PIN", "Ehrliche Einordnung" and "Wann Windows Hello ungültig wird"; each
// sentence describes what Kryptris does, checked against the main process.
const WINDOWS_HELLO_DESCRIPTION =
  'Eine Windows-Hello-Geste (Gesicht, Fingerabdruck oder Windows-PIN) ersetzt beim Entsperren das Master-Passwort. Gilt nur auf diesem PC und in diesem Windows-Konto.';
const WINDOWS_HELLO_PIN =
  'Wichtig: Windows Hello erlaubt immer auch deine Windows-PIN – wer sie kennt und an diesem PC in deinem Windows-Konto angemeldet ist, kann Kryptris entsperren, sofern weder Authenticator-Code noch Sicherheitsschlüssel eingerichtet sind. Beide bleiben mit Windows Hello erforderlich; wir empfehlen, mindestens eines davon vor Windows Hello einzurichten.';
const WINDOWS_HELLO_LIMITS =
  'Nach 7 Tagen ohne Master-Passwort und nach 5 Versuchen ohne Erfolg pausiert Windows Hello bis zum nächsten Entsperren mit dem Master-Passwort. Über Remotedesktop ist Windows Hello gesperrt. Für Backups, auf anderen PCs und für die Wiederherstellung hilft Windows Hello nicht.';
const WINDOWS_HELLO_ENDS =
  'Ein neues Master-Passwort, die Wiederherstellung mit dem Wiederherstellungsschlüssel, ein wiederhergestelltes Backup, ein importiertes Tresor-Paket und das Hinzufügen oder Entfernen von Authenticator-Code oder Sicherheitsschlüssel schalten Windows Hello aus; danach kannst du es neu einrichten.';
const WINDOWS_HELLO_REACH =
  'Wer die Schnellentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.';

/** The Windows Hello part of "Zugang & Faktoren" (ADR 0011): one switch for this PC. */
function WindowsHelloSettings({
  status,
  disabling,
  onEnable,
  onDisable,
}: {
  status: WindowsHelloStatus;
  disabling: boolean;
  onEnable: () => void;
  onDisable: () => void;
}) {
  const unavailable = windowsHelloUnavailable(status);
  return (
    <>
      <div className="subsection-heading">
        <div>
          <h3>Windows Hello</h3>
          <p>Schnell entsperren auf diesem PC, ohne das Master-Passwort einzutippen.</p>
        </div>
      </div>
      <div className="settings-toggle-list">
        <Toggle
          label="Schnell entsperren mit Windows Hello"
          description={WINDOWS_HELLO_DESCRIPTION}
          disabledReason={
            disabling
              ? 'Windows Hello wird ausgeschaltet …'
              : !status.enrolled && !status.supported
                ? (unavailable ?? undefined)
                : undefined
          }
          checked={status.enrolled}
          onChange={(enabled) => (enabled ? onEnable() : onDisable())}
        />
      </div>
      {status.enrolled && (
        <InlineNotice kind={unavailable === null ? 'info' : 'warning'}>
          {unavailable ??
            `Windows Hello gilt bis ${formatDate(status.validUntil ?? '')}. Jedes Entsperren mit dem Master-Passwort setzt die 7 Tage neu.`}
        </InlineNotice>
      )}
      <InlineNotice kind="warning" title="Was Windows Hello freigibt">
        {WINDOWS_HELLO_PIN} {WINDOWS_HELLO_REACH}
      </InlineNotice>
      <InlineNotice kind="info">
        {WINDOWS_HELLO_LIMITS} {WINDOWS_HELLO_ENDS}
      </InlineNotice>
    </>
  );
}

/**
 * Enrolling Windows Hello (ADR 0011): the master password again, then the Windows Hello prompt.
 * Turning it off needs neither and happens with the switch.
 */
function WindowsHelloSetup({
  open,
  onClose,
  onComplete,
}: {
  open: boolean;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorDetail | null>(null);
  // Set before the first await, so that a second submit in the same frame sends nothing.
  const running = useRef(false);
  const enrol = async (event: FormEvent) => {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      // Main brings this window to the front before Windows shows its prompt.
      await window.vaulta.factors.enableWindowsHello({ masterPassword: password });
      setPassword('');
    } catch (caught: unknown) {
      setError(describeError(caught));
      return;
    } finally {
      running.current = false;
      setBusy(false);
    }
    await onComplete();
  };
  return (
    <Modal
      open={open}
      title="Windows Hello einrichten"
      description={WINDOWS_HELLO_DESCRIPTION}
      onClose={busy ? () => undefined : onClose}
    >
      <form className="stack" onSubmit={(event) => void enrol(event)}>
        <InlineNotice kind="warning">
          {WINDOWS_HELLO_PIN} {WINDOWS_HELLO_REACH}
        </InlineNotice>
        <Field label="Master-Passwort">
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">
          Windows fragt danach ein- oder zweimal nach Windows Hello. Kryptris richtet Windows Hello
          nur ein, wenn Windows den Schlüssel nachweisbar in einem Sicherheitschip (TPM) ablegt.
        </InlineNotice>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<ScanFace />}
            busy={busy}
            disabled={!password}
          >
            Windows Hello einrichten
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdvancedSettings({
  settings,
  change,
  statusOf,
  windows,
  trayAvailable,
  onStateChange,
}: SettingsBinding & {
  windows: boolean;
  trayAvailable: boolean;
  onStateChange: ((state: AppState) => void) | undefined;
}) {
  return (
    <>
      {/* First on the tab: support asks for it, and it should not hide below the fold. */}
      <ErrorLogSettings />
      {LANGUAGE_CHOICE_AVAILABLE && <LanguageSettings onStateChange={onStateChange} />}
      {windows && (
        <section className="settings-section">
          <header>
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
              status={statusOf('minimizeToTray')}
              onChange={(value) => change('minimizeToTray', { minimizeToTray: value })}
            />
            <Toggle
              label="Beim Schließen in den Infobereich ausblenden"
              description="Beenden bleibt über das Kryptris-Menü im Infobereich möglich."
              checked={settings.closeToTray}
              disabledReason={trayAvailable ? undefined : NO_TRAY_REASON}
              status={statusOf('closeToTray')}
              onChange={(value) => change('closeToTray', { closeToTray: value })}
            />
            <Toggle
              label="Mit Windows starten"
              description="Startet Kryptris lokal mit deiner Windows-Sitzung. Der Tresor bleibt gesperrt."
              checked={settings.startWithWindows}
              status={statusOf('startWithWindows')}
              onChange={(value) => change('startWithWindows', { startWithWindows: value })}
            />
            <Toggle
              label="Beim Windows-Start minimiert öffnen"
              description="Wirkt nur zusammen mit „Mit Windows starten“ und öffnet nie einen entsperrten Tresor."
              checked={settings.startMinimized}
              status={statusOf('startMinimized')}
              onChange={(value) => change('startMinimized', { startMinimized: value })}
            />
          </div>
        </section>
      )}
      <section className="settings-section">
        <header>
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
            status={statusOf('localReminders.rotation')}
            onChange={(value) =>
              change('localReminders.rotation', { localReminders: { rotation: value } })
            }
          />
          <Toggle
            label="An Ablaufdaten erinnern"
            description="Zeigt einen allgemeinen lokalen Hinweis für hinterlegte Ablaufdaten."
            checked={settings.localReminders.expiry}
            status={statusOf('localReminders.expiry')}
            onChange={(value) =>
              change('localReminders.expiry', { localReminders: { expiry: value } })
            }
          />
          <Toggle
            label="An Backup-Prüfungen erinnern"
            description="Erinnert lokal an eine fällige Backup-Prüfung ohne Tresor- oder Pfadangaben."
            checked={settings.localReminders.backup}
            status={statusOf('localReminders.backup')}
            onChange={(value) =>
              change('localReminders.backup', { localReminders: { backup: value } })
            }
          />
        </div>
      </section>
      <section className="settings-section">
        <header>
          <div>
            <h2>Speicher & Protokoll</h2>
            <p>Grenzen für lokale Anhänge und das verschlüsselte Aktivitätsprotokoll.</p>
          </div>
        </header>
        <div className="form-grid form-grid--three">
          <NumberSetting
            label="Anhangslimit (MB)"
            value={Math.round(settings.attachmentMaxBytes / MIB)}
            range={{
              min: SETTINGS_RANGES.attachmentMaxBytes.min / MIB,
              max: SETTINGS_RANGES.attachmentMaxBytes.max / MIB,
            }}
            status={statusOf('attachmentMaxBytes')}
            onCommit={(value) => change('attachmentMaxBytes', { attachmentMaxBytes: value * MIB })}
          />
          <NumberSetting
            label="Max. Ereignisse"
            value={settings.auditMaxEvents}
            range={SETTINGS_RANGES.auditMaxEvents}
            status={statusOf('auditMaxEvents')}
            onCommit={(value) => change('auditMaxEvents', { auditMaxEvents: value })}
          />
          <NumberSetting
            label="Aufbewahrung (Tage)"
            value={settings.auditRetentionDays}
            range={SETTINGS_RANGES.auditRetentionDays}
            status={statusOf('auditRetentionDays')}
            onCommit={(value) => change('auditRetentionDays', { auditRetentionDays: value })}
          />
        </div>
        <InlineNotice kind="info">
          Fachliche Metadaten, Suchindex, Aktivitätsprotokoll und Anhangsnamen bleiben
          verschlüsselt. Diagnoseprotokolle enthalten keine Tresorinhalte.
        </InlineNotice>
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
    <section className="settings-section">
      <div className="subsection-heading">
        <div>
          <div>
            <h2>Fehlerprotokoll</h2>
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
    </section>
  );
}

/**
 * ADR 0013: outside the vault settings; the choice lies in the folder of the session and is
 * written at once, also before the next unlock. Shown on every platform.
 */
function LanguageSettings({
  onStateChange,
}: {
  onStateChange: ((state: AppState) => void) | undefined;
}) {
  const m = useMessages();
  const id = useId();
  const [status, setStatus] = useState<ControlStatus | undefined>(undefined);
  return (
    <section className="settings-section">
      <div className="subsection-heading">
        <div>
          <div>
            <h2 id={`${id}-title`}>{m.language.label}</h2>
            <p id={`${id}-description`}>{m.language.settingsDescription}</p>
            <p>{m.language.restartNote}</p>
          </div>
        </div>
        <LanguagePicker
          ariaDescribedBy={describedBy(id, status) ?? `${id}-description`}
          onStateChange={(state) => onStateChange?.(state)}
          onSaved={() => setStatus({ kind: 'saved' })}
          onError={(error) => setStatus({ kind: 'error', error })}
        />
      </div>
      <ControlFeedback id={id} status={status} />
    </section>
  );
}

/** The id of a control's refusal, while it shows one, for the control's aria-describedby. */
function describedBy(id: string, status: ControlStatus | undefined): string | undefined {
  return status?.kind === 'error' ? `${id}-error` : undefined;
}

/** Next to a control: „Gespeichert“ for a moment, or main's refusal until the next change. */
function ControlFeedback({ id, status }: { id: string; status: ControlStatus | undefined }) {
  return (
    <>
      <SavedNote status={status} />
      {status?.kind === 'error' && <ControlError id={`${id}-error`} error={status.error} />}
    </>
  );
}

function SavedNote({ status }: { status: ControlStatus | undefined }) {
  return (
    <span className="control-saved" role="status">
      {status?.kind === 'saved' && (
        <>
          <Check aria-hidden="true" />
          Gespeichert
        </>
      )}
    </span>
  );
}

function ControlError({ id, error }: { id: string; error: ErrorDetail }) {
  return (
    <div className="control-error" role="alert" id={id}>
      <CircleAlert aria-hidden="true" />
      <div>
        <span>{error.message}</span>
        <ActionHint action={error.action} />
      </div>
    </div>
  );
}

function Toggle({
  label,
  accessibleLabel,
  description,
  checked,
  disabledReason,
  status,
  onChange,
}: {
  label: string;
  /** Replaces the visible label as the accessible name, e.g. to name the key of a row. */
  accessibleLabel?: string | undefined;
  description: string;
  checked: boolean;
  /** Shown instead of the description while the option cannot be used. */
  disabledReason?: string | undefined;
  status?: ControlStatus | undefined;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="toggle-item">
      <label className="toggle-row">
        <span>
          <strong id={`${id}-label`}>{label}</strong>
          <small id={`${id}-description`}>{disabledReason ?? description}</small>
        </span>
        <span className="toggle-row__control">
          <SavedNote status={status} />
          <span className="switch">
            <input
              type="checkbox"
              checked={checked}
              disabled={disabledReason !== undefined}
              aria-label={accessibleLabel}
              aria-labelledby={accessibleLabel === undefined ? `${id}-label` : undefined}
              aria-describedby={[`${id}-description`, describedBy(id, status)]
                .filter(Boolean)
                .join(' ')}
              onChange={(event) => onChange(event.currentTarget.checked)}
            />
            <i />
          </span>
        </span>
      </label>
      {status?.kind === 'error' && <ControlError id={`${id}-error`} error={status.error} />}
    </div>
  );
}

/**
 * A number applied on blur or Enter. A value outside the range (or no value) stays in the
 * field with the allowed range below it and is never sent.
 */
function NumberSetting({
  label,
  value,
  range,
  status,
  onCommit,
}: {
  label: string;
  value: number;
  range: { min: number; max: number };
  status: ControlStatus | undefined;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const allowed = `Erlaubt: ${formatNumber(range.min)}–${formatNumber(range.max)}`;
  const empty = text !== null && text.trim() === '';

  const commit = () => {
    if (text === null) return;
    const number = Number(text.trim());
    if (empty || !Number.isInteger(number) || number < range.min || number > range.max) {
      setInvalid(true);
      return;
    }
    setText(null);
    setInvalid(false);
    if (number !== value) onCommit(number);
  };

  return (
    <div className="settings-field">
      <Field
        label={label}
        error={invalid ? (empty ? `Gib eine Zahl ein. ${allowed}` : allowed) : undefined}
        errorId={`${id}-range`}
      >
        <input
          type="number"
          inputMode="numeric"
          min={range.min}
          max={range.max}
          value={text ?? String(value)}
          aria-invalid={invalid || undefined}
          aria-describedby={
            [invalid ? `${id}-range` : undefined, describedBy(id, status)]
              .filter(Boolean)
              .join(' ') || undefined
          }
          onChange={(event) => {
            setText(event.currentTarget.value);
            setInvalid(false);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            commit();
          }}
        />
      </Field>
      <ControlFeedback id={id} status={status} />
    </div>
  );
}

/** The clearing delay; applied when the gesture ends (pointer up, key up or leaving it). */
function ClipboardSlider({
  value,
  status,
  onCommit,
}: {
  value: number;
  status: ControlStatus | undefined;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? value;
  const commit = () => {
    if (moving === null) return;
    setMoving(null);
    if (moving !== value) onCommit(moving);
  };
  return (
    <div className="settings-field">
      <Field label={`Zwischenablage nach ${String(shown)} Sekunden leeren`}>
        <input
          type="range"
          min={5}
          max={120}
          step={5}
          value={shown}
          aria-describedby={describedBy(id, status)}
          onChange={(event) => setMoving(Number(event.currentTarget.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </Field>
      <ControlFeedback id={id} status={status} />
    </div>
  );
}

function ChangeMasterPassword({
  open,
  notify,
  onClose,
  onChanged,
}: {
  open: boolean;
  notify: Notify;
  onClose: () => void;
  /** The change ends Windows Hello (ADR 0011); the factor status follows. */
  onChanged: () => Promise<void>;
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
      return;
    } finally {
      setBusy(false);
    }
    await onChanged();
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

const KEY_UNLOCK_DESCRIPTION =
  'Dieser Sicherheitsschlüssel entsperrt Kryptris zusammen mit seiner eigenen PIN (oder seinem Fingerabdruck) ohne Master-Passwort – auf jedem PC, auf dem dieses Profil oder ein Backup davon liegt. Bewahre den Schlüssel sicher auf. Das Master-Passwort funktioniert weiterhin.';
// ADR 0011, "Ehrliche Einordnung" and "Wann ein Slot ungültig wird".
const KEY_UNLOCK_REACH =
  'Wer die Direktentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.';
const KEY_UNLOCK_COPIES =
  'Ausschalten oder Entfernen des Schlüssels wirkt nur auf das aktuelle Profil: Kopien des Datenordners aus der Zeit davor öffnen sich weiter mit Schlüssel und PIN.';
const KEY_WITHOUT_PIN =
  'Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.';

/** One assertion of the enrolment, with UV and PRF; the PRF output's bytes land in `outputs`. */
async function assertKeyWithPrf(
  step: KeyUnlockEnrolmentStarted['first'],
  outputs: Uint8Array[],
): Promise<{ response: unknown; prfResult?: string }> {
  const options = addPrfExtension(step.options, decodeBase64Url(step.prfSalt).slice().buffer);
  const response = await startAuthentication({ optionsJSON: options as never });
  const extracted = extractPrfResult(response);
  if (typeof extracted === 'string') return { response, prfResult: extracted };
  if (extracted === null) return { response };
  const bytes = new Uint8Array(extracted);
  outputs.push(bytes);
  return { response, prfResult: encodeBase64Url(bytes) };
}

/**
 * Enabling direct unlock (ADR 0011): the master password again, then two touches of the key with
 * its PIN. Turning it off needs neither and happens in the list.
 */
function KeyUnlockSetup({
  keyId,
  onClose,
  onComplete,
}: {
  keyId: string | null;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorDetail | null>(null);
  const enrol = async (event: FormEvent) => {
    event.preventDefault();
    if (keyId === null) return;
    setBusy(true);
    setError(null);
    const outputs: Uint8Array[] = [];
    try {
      const begun = await window.vaulta.factors.beginKeyUnlock({ keyId, masterPassword: password });
      setPassword('');
      const first = await assertKeyWithPrf(begun.first, outputs);
      const second = await assertKeyWithPrf(begun.second, outputs);
      await window.vaulta.factors.completeKeyUnlock({
        enrolmentId: begun.enrolmentId,
        first,
        second,
      });
    } catch (caught: unknown) {
      // Windows refuses a request that requires the PIN of a key without one.
      setError(
        isRecord(caught) && caught.name === 'ConstraintError'
          ? { message: KEY_WITHOUT_PIN, action: null, code: null }
          : describeError(caught),
      );
      return;
    } finally {
      for (const bytes of outputs) bytes.fill(0);
      setBusy(false);
    }
    await onComplete();
  };
  return (
    <Modal
      open={keyId !== null}
      title="Direktentsperrung einrichten"
      description={KEY_UNLOCK_DESCRIPTION}
      onClose={onClose}
    >
      <form className="stack" onSubmit={(event) => void enrol(event)}>
        <InlineNotice kind="warning">
          {KEY_UNLOCK_REACH} {KEY_UNLOCK_COPIES}
        </InlineNotice>
        <Field label="Master-Passwort">
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">
          Windows fragt danach zweimal nach dem Schlüssel: Berühre ihn jedes Mal und gib seine PIN
          ein. Ein späterer Wechsel des Master-Passworts lässt die Direktentsperrung bestehen.
        </InlineNotice>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<Fingerprint />}
            busy={busy}
            disabled={!password}
          >
            Direktentsperrung einrichten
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
