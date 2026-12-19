import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import {
  Check,
  FileText,
  Fingerprint,
  CircleAlert,
  Globe,
  Plus,
  ScanFace,
  Trash2,
} from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import {
  BROWSER_BRIDGE_AVAILABLE,
  KEY_UNLOCK_AVAILABLE,
  LANGUAGE_CHOICE_AVAILABLE,
  WINDOWS_HELLO_AVAILABLE,
} from '../../shared/features.generated';
import { messages } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/format';
import {
  DEFAULT_SETTINGS,
  MASTER_PASSWORD_MIN_LENGTH,
  WINDOWS_HELLO_MAX_ATTEMPTS,
  WINDOWS_HELLO_VALIDITY_DAYS,
  type AppState,
  type BrowserBridgeStatusDto,
  type BrowserPairingDto,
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
  const m = useMessages();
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
        notify('error', messages().settings.loadFailed, describeError(error)),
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
        <LoadingState label={m.settings.loading} />
      </section>
    );

  return (
    <section className="tool-page tool-page--tabbed settings-view" aria-labelledby="settings-title">
      <header className="tool-page__header">
        <div className="tool-page__heading">
          <h1 id="settings-title">{m.settings.title}</h1>
          <p>{m.settings.lead}</p>
        </div>
      </header>
      <div>
        <nav className="page-tabs" role="tablist" aria-label={m.settings.tabsLabel}>
          {SETTINGS_TAB_ORDER.map((value) => (
            <SettingsTabButton
              key={value}
              value={value}
              current={tab}
              label={m.settingsTabs[value]}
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
                        notify('success', m.settings.keyUnlock.disabled);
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
                    m.settings.keyUnlock.disableFailed,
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
                    m.settings.windowsHello.disableFailed,
                  );
                }}
                disablingWindowsHello={disablingWindowsHello}
                onRotateRecovery={() => setRecoveryPasswordOpen(true)}
              />
              {BROWSER_BRIDGE_AVAILABLE && <BrowserBridgeSettings notify={notify} />}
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
        title={m.settings.weaken.title}
        description={m.settings.weaken.description}
        confirmationLabel={m.settings.weaken.confirm}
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
        title={m.settings.totp.setUpTitle}
        description={m.settings.totp.setUpDescription}
        onClose={() => setTotpPasswordOpen(false)}
        onConfirm={async (masterPassword) => {
          try {
            setTotpSetup(await window.vaulta.factors.beginTotp({ masterPassword }));
            setTotpPasswordOpen(false);
          } catch (error: unknown) {
            notify('error', m.settings.totp.setUpFailed, describeError(error));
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
            notify('error', m.settings.totp.codeFailed, describeError(error));
            return;
          } finally {
            setBusy(false);
          }
          setTotpSetup(null);
          setTotpCode('');
          notify('success', m.settings.totp.enabled);
          await refreshFactors();
        }}
      />
      <PasswordConfirm
        open={totpRemoveOpen}
        title={m.settings.totp.removeTitle}
        description={m.settings.totp.removeDescription}
        danger
        confirmationLabel={m.settings.totp.removeConfirm}
        onClose={() => setTotpRemoveOpen(false)}
        onConfirm={async (masterPassword) => {
          try {
            await window.vaulta.factors.removeTotp({ masterPassword });
          } catch (error: unknown) {
            notify('error', m.settings.totp.removeFailed, describeError(error));
            return;
          }
          setTotpRemoveOpen(false);
          notify('success', m.settings.totp.removed);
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
          notify('success', m.settings.keyUnlock.enabled);
          await refreshFactors();
        }}
      />
      <WindowsHelloSetup
        key={windowsHelloSetupOpen ? 'windows-hello-open' : 'windows-hello-closed'}
        open={windowsHelloSetupOpen}
        onClose={() => setWindowsHelloSetupOpen(false)}
        onComplete={async () => {
          setWindowsHelloSetupOpen(false);
          notify('success', m.settings.windowsHello.enabled);
          await refreshFactors();
        }}
      />
      <PasswordConfirm
        open={Boolean(keyRemoveId)}
        title={m.settings.securityKey.removeTitle}
        description={m.settings.securityKey.removeDescription}
        danger
        confirmationLabel={m.settings.securityKey.removeConfirm}
        onClose={() => setKeyRemoveId(null)}
        onConfirm={async (masterPassword) => {
          if (!keyRemoveId) return;
          try {
            await window.vaulta.factors.removeSecurityKey({ id: keyRemoveId, masterPassword });
          } catch (error: unknown) {
            notify('error', m.settings.securityKey.removeFailed, describeError(error));
            return;
          }
          setKeyRemoveId(null);
          notify('success', m.settings.securityKey.removed);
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
            notify('error', m.settings.recovery.prepareFailed, describeError(error));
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
            notify('error', m.settings.recovery.confirmFailed, describeError(error));
            return;
          }
          setRecovery(null);
          notify('success', m.settings.recovery.activated);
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
  const m = useMessages();
  const text = m.settings.autoLock;
  const autoLockId = useId();
  return (
    <section className="settings-section">
      <header>
        <div>
          <h2>{text.title}</h2>
          <p>{text.description}</p>
        </div>
      </header>
      <div className="settings-field">
        <Field label={text.label}>
          <select
            value={settings.autoLockSeconds}
            aria-describedby={describedBy(autoLockId, statusOf('autoLockSeconds'))}
            onChange={(event) =>
              change('autoLockSeconds', { autoLockSeconds: Number(event.currentTarget.value) })
            }
          >
            <option value={0}>{text.immediately}</option>
            <option value={60}>{text.minutes(1)}</option>
            <option value={300}>{text.recommended(text.minutes(5))}</option>
            <option value={600}>{text.minutes(10)}</option>
            <option value={900}>{text.minutes(15)}</option>
            <option value={1800}>{text.minutes(30)}</option>
          </select>
        </Field>
        <ControlFeedback id={autoLockId} status={statusOf('autoLockSeconds')} />
      </div>
      {settings.autoLockSeconds === 0 && (
        <InlineNotice kind="info">{text.immediatelyNotice}</InlineNotice>
      )}
      <div className="settings-toggle-list">
        <Toggle
          label={text.onMinimize.label}
          description={text.onMinimize.description}
          checked={settings.lockOnMinimize}
          status={statusOf('lockOnMinimize')}
          onChange={(value) => change('lockOnMinimize', { lockOnMinimize: value })}
        />
        {windows && (
          <Toggle
            label={text.onSystemLock.label}
            description={text.onSystemLock.description}
            checked={settings.lockOnSystemLock}
            status={statusOf('lockOnSystemLock')}
            onChange={(value) => change('lockOnSystemLock', { lockOnSystemLock: value })}
          />
        )}
        <Toggle
          label={text.onSuspend.label}
          description={text.onSuspend.description}
          checked={settings.lockOnSuspend}
          status={statusOf('lockOnSuspend')}
          onChange={(value) => change('lockOnSuspend', { lockOnSuspend: value })}
        />
        <Toggle
          label={text.revealNeedsMasterPassword.label}
          description={text.revealNeedsMasterPassword.description}
          checked={settings.requireMasterForReveal}
          status={statusOf('requireMasterForReveal')}
          onChange={(value) => change('requireMasterForReveal', { requireMasterForReveal: value })}
        />
      </div>
      <div className="settings-action-row">
        <div>
          <strong>{m.settings.changePassword.title}</strong>
          <p>{m.settings.changePassword.summary}</p>
        </div>
        <Button onClick={onChangePassword}>{m.settings.changePassword.open}</Button>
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
  const m = useMessages();
  const text = m.settings.privacy;
  return (
    <>
      <section className="settings-section">
        <header>
          <div>
            <h2>{m.settings.clipboard.title}</h2>
            <p>{m.settings.clipboard.description}</p>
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
              m.workspace.clipboardClearFailed,
            )
          }
        >
          {m.settings.clipboard.clearNow}
        </Button>
      </section>
      <section className="settings-section">
        <header>
          <div>
            <h2>{text.title}</h2>
            <p>{text.description}</p>
          </div>
        </header>
        <div className="settings-toggle-list">
          {windows && (
            <Toggle
              label={text.contentProtection.label}
              description={text.contentProtection.description}
              checked={settings.contentProtection}
              status={statusOf('contentProtection')}
              onChange={(value) => change('contentProtection', { contentProtection: value })}
            />
          )}
          <Toggle
            label={text.focusMode.label}
            description={text.focusMode.description}
            checked={settings.focusMode}
            status={statusOf('focusMode')}
            onChange={(value) => change('focusMode', { focusMode: value })}
          />
          <Toggle
            label={text.reducedMotion.label}
            description={text.reducedMotion.description}
            checked={settings.reducedMotion}
            status={statusOf('reducedMotion')}
            onChange={(value) => change('reducedMotion', { reducedMotion: value })}
          />
        </div>
        <InlineNotice kind="warning" title={text.warningTitle}>
          {text.warning}
        </InlineNotice>
      </section>
    </>
  );
}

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
  const m = useMessages();
  const text = m.settings.backup;
  const trash = m.settings.trash;
  const folderId = useId();
  const trashId = useId();
  const choose = async () => {
    try {
      // Saved as soon as the folder dialog returns one; cancelling it changes nothing.
      const folder = await window.vaulta.backup.chooseFolder();
      if (folder) change('backupFolder', { backupFolder: folder });
    } catch (error: unknown) {
      notify('error', text.chooseFailed, describeError(error));
    }
  };
  return (
    <section className="settings-section">
      <header>
        <div>
          <h2>{text.title}</h2>
          <p>{text.description}</p>
        </div>
      </header>
      <div className="settings-toggle-list">
        <Toggle
          label={text.enable.label}
          description={text.enable.description}
          checked={settings.automaticBackups}
          status={statusOf('automaticBackups')}
          onChange={(value) => change('automaticBackups', { automaticBackups: value })}
        />
      </div>
      <div className="settings-field">
        <div className="settings-action-row">
          <div>
            <strong>{text.folder}</strong>
            <p>{settings.backupFolder ?? text.noFolder}</p>
          </div>
          <Button
            aria-describedby={describedBy(folderId, statusOf('backupFolder'))}
            onClick={() => void choose()}
          >
            {text.chooseFolder}
          </Button>
        </div>
        <ControlFeedback id={folderId} status={statusOf('backupFolder')} />
      </div>
      <div className="form-grid form-grid--three">
        <NumberSetting
          label={text.daily}
          value={settings.backupRotation.daily}
          range={SETTINGS_RANGES.backupRotationDaily}
          status={statusOf('backupRotation.daily')}
          onCommit={(value) => change('backupRotation.daily', { backupRotation: { daily: value } })}
        />
        <NumberSetting
          label={text.weekly}
          value={settings.backupRotation.weekly}
          range={SETTINGS_RANGES.backupRotationWeekly}
          status={statusOf('backupRotation.weekly')}
          onCommit={(value) =>
            change('backupRotation.weekly', { backupRotation: { weekly: value } })
          }
        />
        <NumberSetting
          label={text.monthly}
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
          <h3>{trash.title}</h3>
          <p>{trash.description}</p>
        </div>
        <div className="settings-field">
          <Field label={trash.label} hint={trash.hint} hintId="trash-retention-hint">
            <select
              value={settings.trashRetentionDays ?? ''}
              aria-label={trash.label}
              aria-describedby={`trash-retention-hint ${describedBy(trashId, statusOf('trashRetentionDays')) ?? ''}`.trim()}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === '') change('trashRetentionDays', { trashRetentionDays: null });
                else if (settings.trashRetentionDays === null)
                  onEnableTrashRetention(Number(value));
                else change('trashRetentionDays', { trashRetentionDays: Number(value) });
              }}
            >
              <option value="">{trash.never}</option>
              <option value="30">{trash.afterDays(30)}</option>
              <option value="90">{trash.afterDays(90)}</option>
              <option value="180">{trash.afterDays(180)}</option>
              <option value="365">{trash.afterDays(365)}</option>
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
  const text = useMessages().settings.trash;
  return (
    <>
      <InlineNotice kind="warning" title={text.finalTitle}>
        {text.final}
      </InlineNotice>
      {!automaticBackups && (
        <InlineNotice kind="warning" title={text.noAutomaticBackupsTitle}>
          {text.noAutomaticBackups}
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
  const m = useMessages();
  const [acknowledged, setAcknowledged] = useState(false);
  const close = () => {
    setAcknowledged(false);
    onClose();
  };
  return (
    <Modal
      open={days !== null}
      title={m.settings.trash.confirmTitle}
      description={m.settings.trash.confirmDescription(days ?? 0)}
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
          <span>{m.settings.trash.acknowledge}</span>
        </label>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={close}>
            {m.common.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!acknowledged}
            onClick={() => {
              setAcknowledged(false);
              if (days !== null) onConfirm(days);
            }}
          >
            {m.settings.trash.confirm}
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
  const m = useMessages();
  const text = m.settings.factors;
  const keyUnlockText = m.settings.keyUnlock;
  const keyUnlock = KEY_UNLOCK_AVAILABLE && factors.securityKeys.some((key) => key.mode === 'prf');
  return (
    <section
      className="settings-section"
      id={settingsSectionId('factors')}
      aria-labelledby="settings-factors-title"
    >
      <header>
        <div>
          <h2 id="settings-factors-title">{text.title}</h2>
          <p>{text.description}</p>
        </div>
      </header>
      <div className="factor-list">
        <article>
          <div>
            <strong>{text.totp}</strong>
            <p>{text.totpDescription}</p>
          </div>
          <em className={`status-pill ${factors.totpEnabled ? 'status-pill--good' : ''}`}>
            {factors.totpEnabled ? text.active : text.inactive}
          </em>
          <Button
            variant={factors.totpEnabled ? 'danger-ghost' : 'secondary'}
            onClick={factors.totpEnabled ? onRemoveTotp : onAddTotp}
          >
            {factors.totpEnabled ? text.remove : text.setUp}
          </Button>
        </article>
        <article>
          <div>
            <strong>{m.common.recoveryKey}</strong>
            <p>{text.recoveryDescription}</p>
          </div>
          <em className={`status-pill ${factors.recoveryEnabled ? 'status-pill--good' : ''}`}>
            {factors.recoveryEnabled ? text.active : text.notSetUp}
          </em>
          <Button onClick={onRotateRecovery}>
            {factors.recoveryEnabled ? text.replace : text.setUp}
          </Button>
        </article>
      </div>
      <div className="subsection-heading">
        <div>
          <h3>{text.securityKeys}</h3>
          <p>{text.securityKeysAdvice}</p>
        </div>
        <Button icon={<Plus />} onClick={onAddKey}>
          {text.registerKey}
        </Button>
      </div>
      {factors.securityKeys.length === 0 ? (
        <InlineNotice kind="info">{text.noKeys}</InlineNotice>
      ) : (
        <div className="security-key-list">
          {factors.securityKeys.map((key) => (
            <article key={key.id}>
              <Fingerprint />
              <div>
                <strong>{key.name}</strong>
                <small>{text.registered(formatDate(key.createdAt))}</small>
              </div>
              <em
                className={`status-pill ${key.mode === 'prf' ? 'status-pill--good' : 'status-pill--warning'}`}
              >
                {key.mode === 'prf' ? text.prfMode : text.presenceOnly}
              </em>
              <IconButton label={m.common.removeItem(key.name)} onClick={() => onRemoveKey(key.id)}>
                <Trash2 />
              </IconButton>
              {KEY_UNLOCK_AVAILABLE && key.mode === 'prf' && (
                <div className="security-key-direct">
                  <Toggle
                    label={keyUnlockText.toggle}
                    accessibleLabel={keyUnlockText.toggleFor(key.name)}
                    description={keyUnlockText.description}
                    disabledReason={
                      disablingKeyUnlock.has(key.id) ? keyUnlockText.disabling : undefined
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
        <InlineNotice kind="warning" title={keyUnlockText.reachTitle}>
          {keyUnlockText.reach} {keyUnlockText.copies}
        </InlineNotice>
      )}
      <InlineNotice kind="warning">{text.presenceWarning(text.presenceOnly)}</InlineNotice>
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
  const text = useMessages().settings.windowsHello;
  const unavailable = windowsHelloUnavailable(status);
  return (
    <>
      <div className="subsection-heading">
        <div>
          <h3>Windows Hello</h3>
          <p>{text.lead}</p>
        </div>
      </div>
      <div className="settings-toggle-list">
        <Toggle
          label={text.toggle}
          description={text.description}
          disabledReason={
            disabling
              ? text.disabling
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
            text.validUntil(formatDate(status.validUntil ?? ''), WINDOWS_HELLO_VALIDITY_DAYS)}
        </InlineNotice>
      )}
      <InlineNotice kind="warning" title={text.reachTitle}>
        {text.pin} {text.reach}
      </InlineNotice>
      <InlineNotice kind="info">
        {text.limits(WINDOWS_HELLO_VALIDITY_DAYS, WINDOWS_HELLO_MAX_ATTEMPTS)} {text.ends}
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
  const m = useMessages();
  const text = m.settings.windowsHello;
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
      title={text.setUp}
      description={text.description}
      onClose={busy ? () => undefined : onClose}
    >
      <form className="stack" onSubmit={(event) => void enrol(event)}>
        <InlineNotice kind="warning">
          {text.pin} {text.reach}
        </InlineNotice>
        <Field label={m.common.masterPassword}>
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">{text.tpm}</InlineNotice>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<ScanFace />}
            busy={busy}
            disabled={!password}
          >
            {text.setUp}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * „Browser-Anbindung (Chrome und Edge)“ (ADR 0012): the switch, why this copy cannot use it, the
 * stale registration and „Verbundene Browser“ with the handovers since the unlock. Only in builds
 * with BROWSER_BRIDGE_AVAILABLE; main answers FEATURE_DISABLED otherwise.
 */
function BrowserBridgeSettings({ notify }: { notify: Notify }) {
  const m = useMessages();
  const text = m.browserBridge;
  const [status, setStatus] = useState<BrowserBridgeStatusDto | null>(null);
  const [loadError, setLoadError] = useState<ErrorDetail | null>(null);
  const [switching, setSwitching] = useState(false);
  const [enableOpen, setEnableOpen] = useState(false);
  const [staleOpen, setStaleOpen] = useState(false);
  const [pendingPairings, setPendingPairings] = useState<ReadonlySet<string>>(() => new Set());
  // Only the newest read or write is shown; an older answer that arrives late is dropped.
  const sequence = useRef(0);

  const show = useCallback((next: BrowserBridgeStatusDto) => {
    sequence.current += 1;
    setStatus(next);
    setLoadError(null);
  }, []);

  const read = useCallback(() => {
    sequence.current += 1;
    const current = sequence.current;
    window.vaulta.browser.status().then(
      (next) => {
        if (sequence.current !== current) return;
        setStatus(next);
        setLoadError(null);
      },
      (error: unknown) => {
        if (sequence.current === current) setLoadError(describeError(error));
      },
    );
  }, []);

  useEffect(() => {
    read();
    const remove = window.vaulta.events.onBrowserBridgeChanged(read);
    return () => {
      // A read still running must not set the state of a page that is gone.
      sequence.current += 1;
      remove();
    };
  }, [read]);

  const switchOff = () => {
    if (switching) return;
    setSwitching(true);
    runDetached(
      async () => {
        try {
          show(await window.vaulta.browser.setEnabled({ enabled: false }));
          notify('success', text.disabled);
        } finally {
          setSwitching(false);
        }
      },
      notify,
      text.failed,
    );
  };

  const onPairing = (
    pairing: BrowserPairingDto,
    call: (input: { pairingId: string }) => Promise<BrowserBridgeStatusDto>,
    done: string,
  ) => {
    if (pendingPairings.has(pairing.pairingId)) return;
    setPendingPairings((current) => new Set(current).add(pairing.pairingId));
    runDetached(
      async () => {
        try {
          show(await call({ pairingId: pairing.pairingId }));
          notify('success', done);
        } finally {
          setPendingPairings((current) => {
            const next = new Set(current);
            next.delete(pairing.pairingId);
            return next;
          });
        }
      },
      notify,
      text.failed,
    );
  };

  const blocked = status?.blocker == null ? undefined : text.blocked[status.blocker];
  return (
    <section className="settings-section" aria-labelledby="settings-browser-bridge-title">
      <header>
        <div>
          <h2 id="settings-browser-bridge-title">{text.title}</h2>
          <p>{text.description}</p>
        </div>
      </header>
      {status === null ? (
        loadError === null ? (
          <LoadingState />
        ) : (
          <InlineNotice kind="error" title={text.loadFailed} detail={loadError} />
        )
      ) : (
        <>
          <div className="settings-toggle-list">
            <Toggle
              label={text.toggle}
              description={text.toggleDescription}
              disabledReason={
                switching ? text.busy : !status.enabled && blocked ? blocked : undefined
              }
              checked={status.enabled}
              onChange={(enabled) => (enabled ? setEnableOpen(true) : switchOff())}
            />
          </div>
          {status.enabled && blocked !== undefined && (
            <InlineNotice kind="warning">{blocked}</InlineNotice>
          )}
          {status.enabled && status.registration === 'stale' && (
            <InlineNotice kind="warning" title={text.stale.title}>
              {text.stale.message}{' '}
              <Button type="button" variant="secondary" onClick={() => setStaleOpen(true)}>
                {text.stale.review}
              </Button>
            </InlineNotice>
          )}
          {status.enabled && (
            <InlineNotice kind={status.listening ? 'info' : 'warning'}>
              {status.listening ? text.listening : text.notListening} {text.disableNote}
            </InlineNotice>
          )}
          {status.enabled && (
            <BrowserBridgeConnections
              status={status}
              pending={pendingPairings}
              onDisconnect={(pairing) =>
                onPairing(
                  pairing,
                  (input) => window.vaulta.browser.revoke(input),
                  text.connected.disconnected(pairing.browserName),
                )
              }
              onReactivate={(pairing) =>
                onPairing(
                  pairing,
                  (input) => window.vaulta.browser.resume(input),
                  text.connected.reactivated(pairing.browserName),
                )
              }
            />
          )}
        </>
      )}
      <PasswordConfirm
        open={enableOpen}
        title={text.enable.title}
        description={text.enable.description}
        confirmationLabel={text.enable.confirm}
        onClose={() => setEnableOpen(false)}
        onConfirm={async (masterPassword) => {
          // A wrong password or a blocker stays visible in the dialog.
          show(await window.vaulta.browser.setEnabled({ enabled: true, masterPassword }));
          setEnableOpen(false);
          notify('success', text.enabled);
        }}
      />
      <BrowserReregistrationConfirm
        open={staleOpen}
        onClose={() => setStaleOpen(false)}
        onConfirmed={(next) => {
          show(next);
          setStaleOpen(false);
          notify('success', text.stale.done);
        }}
      />
    </section>
  );
}

/** „Verbundene Browser“ and „Letzte Übergaben“; the hosts are in main's memory only. */
function BrowserBridgeConnections({
  status,
  pending,
  onDisconnect,
  onReactivate,
}: {
  status: BrowserBridgeStatusDto;
  pending: ReadonlySet<string>;
  onDisconnect: (pairing: BrowserPairingDto) => void;
  onReactivate: (pairing: BrowserPairingDto) => void;
}) {
  const text = useMessages().browserBridge.connected;
  return (
    <>
      <div className="subsection-heading">
        <div>
          <h3>{text.title}</h3>
        </div>
      </div>
      {status.pairings.length === 0 ? (
        <InlineNotice kind="info">{text.empty}</InlineNotice>
      ) : (
        <ul className="browser-pairing-list" aria-label={text.title}>
          {status.pairings.map((pairing) => (
            <li key={pairing.pairingId}>
              <Globe aria-hidden="true" />
              <div>
                <strong>{pairing.browserName}</strong>
                <small>{text.pairedAt(formatDate(pairing.createdAt))}</small>
                {pairing.lastUsedAt !== null && (
                  <small>{text.lastUsedAt(formatDate(pairing.lastUsedAt))}</small>
                )}
                {pairing.paused && <small>{text.pausedNote}</small>}
              </div>
              {pairing.paused ? (
                <em className="status-pill status-pill--warning">{text.paused}</em>
              ) : (
                <span />
              )}
              <div className="browser-pairing-list__actions">
                {pairing.paused && (
                  <Button
                    type="button"
                    aria-label={text.reactivateLabel(pairing.browserName)}
                    disabled={pending.has(pairing.pairingId)}
                    onClick={() => onReactivate(pairing)}
                  >
                    {text.reactivate}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="danger-ghost"
                  aria-label={text.disconnectLabel(pairing.browserName)}
                  disabled={pending.has(pairing.pairingId)}
                  onClick={() => onDisconnect(pairing)}
                >
                  {text.disconnect}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="subsection-heading">
        <div>
          <h3>{text.handoversTitle}</h3>
          <p>{text.handoversNote}</p>
        </div>
      </div>
      {status.handovers.length === 0 ? (
        <InlineNotice kind="info">{text.handoversEmpty}</InlineNotice>
      ) : (
        <ul className="browser-handover-list" aria-label={text.handoversTitle}>
          {status.handovers.map((handover) => (
            <li key={`${handover.at}-${handover.pairingId}-${handover.host}`}>
              {text.handover(formatDate(handover.at), handover.browserName, handover.host)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Chrome and Edge start the relay of another Kryptris (ADR 0012, „Registrierung“). The keys are
 * replaced only after this explicit confirmation.
 */
function BrowserReregistrationConfirm({
  open,
  onClose,
  onConfirmed,
}: {
  open: boolean;
  onClose: () => void;
  onConfirmed: (status: BrowserBridgeStatusDto) => void;
}) {
  const m = useMessages();
  const text = m.browserBridge.stale;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorDetail | null>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await window.vaulta.browser.confirmReregistration();
      setBusy(false);
      onConfirmed(next);
    } catch (caught: unknown) {
      setBusy(false);
      setError(describeError(caught));
    }
  };
  return (
    <Modal
      open={open}
      title={text.confirmTitle}
      description={text.confirmDescription}
      onClose={close}
    >
      <div className="stack">
        <InlineNotice kind="warning">{text.message}</InlineNotice>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>
            {m.common.cancel}
          </Button>
          <Button type="button" variant="danger" busy={busy} onClick={() => void confirm()}>
            {text.confirm}
          </Button>
        </div>
      </div>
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
  const m = useMessages();
  const text = m.settings.window;
  const reminders = m.settings.reminders;
  const storage = m.settings.storage;
  return (
    <>
      {/* First on the tab: support asks for it, and it should not hide below the fold. */}
      <ErrorLogSettings />
      {LANGUAGE_CHOICE_AVAILABLE && <LanguageSettings onStateChange={onStateChange} />}
      {windows && (
        <section className="settings-section">
          <header>
            <div>
              <h2>{text.title}</h2>
              <p>{text.description}</p>
            </div>
          </header>
          <div className="settings-toggle-list">
            <Toggle
              label={text.minimizeToTray.label}
              description={text.minimizeToTray.description}
              checked={settings.minimizeToTray}
              disabledReason={trayAvailable ? undefined : text.noTray}
              status={statusOf('minimizeToTray')}
              onChange={(value) => change('minimizeToTray', { minimizeToTray: value })}
            />
            <Toggle
              label={text.closeToTray.label}
              description={text.closeToTray.description}
              checked={settings.closeToTray}
              disabledReason={trayAvailable ? undefined : text.noTray}
              status={statusOf('closeToTray')}
              onChange={(value) => change('closeToTray', { closeToTray: value })}
            />
            <Toggle
              label={text.startWithWindows.label}
              description={text.startWithWindows.description}
              checked={settings.startWithWindows}
              status={statusOf('startWithWindows')}
              onChange={(value) => change('startWithWindows', { startWithWindows: value })}
            />
            <Toggle
              label={text.startMinimized.label}
              description={text.startMinimized.description(text.startWithWindows.label)}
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
            <h2>{reminders.title}</h2>
            <p>{reminders.description}</p>
          </div>
        </header>
        <div className="settings-toggle-list">
          <Toggle
            label={reminders.rotation.label}
            description={reminders.rotation.description}
            checked={settings.localReminders.rotation}
            status={statusOf('localReminders.rotation')}
            onChange={(value) =>
              change('localReminders.rotation', { localReminders: { rotation: value } })
            }
          />
          <Toggle
            label={reminders.expiry.label}
            description={reminders.expiry.description}
            checked={settings.localReminders.expiry}
            status={statusOf('localReminders.expiry')}
            onChange={(value) =>
              change('localReminders.expiry', { localReminders: { expiry: value } })
            }
          />
          <Toggle
            label={reminders.backup.label}
            description={reminders.backup.description}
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
            <h2>{storage.title}</h2>
            <p>{storage.description}</p>
          </div>
        </header>
        <div className="form-grid form-grid--three">
          <NumberSetting
            label={storage.attachmentLimit}
            value={Math.round(settings.attachmentMaxBytes / MIB)}
            range={{
              min: SETTINGS_RANGES.attachmentMaxBytes.min / MIB,
              max: SETTINGS_RANGES.attachmentMaxBytes.max / MIB,
            }}
            status={statusOf('attachmentMaxBytes')}
            onCommit={(value) => change('attachmentMaxBytes', { attachmentMaxBytes: value * MIB })}
          />
          <NumberSetting
            label={storage.maxEvents}
            value={settings.auditMaxEvents}
            range={SETTINGS_RANGES.auditMaxEvents}
            status={statusOf('auditMaxEvents')}
            onCommit={(value) => change('auditMaxEvents', { auditMaxEvents: value })}
          />
          <NumberSetting
            label={storage.retentionDays}
            value={settings.auditRetentionDays}
            range={SETTINGS_RANGES.auditRetentionDays}
            status={statusOf('auditRetentionDays')}
            onCommit={(value) => change('auditRetentionDays', { auditRetentionDays: value })}
          />
        </div>
        <InlineNotice kind="info">{storage.notice}</InlineNotice>
      </section>
    </>
  );
}

function ErrorLogSettings() {
  const m = useMessages();
  const text = m.settings.errorLog;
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
            <h2>{text.title}</h2>
            <p>{text.description}</p>
          </div>
        </div>
        <Button icon={<FileText />} busy={busy} onClick={() => void openLog()}>
          {text.open}
        </Button>
      </div>
      {result === 'opened' && (
        <InlineNotice kind="success">{m.workspace.errorLogOpened}</InlineNotice>
      )}
      {result === 'empty' && <InlineNotice kind="info">{m.workspace.errorLogEmpty}</InlineNotice>}
      {typeof result === 'object' && result !== null && (
        <InlineNotice kind="error" title={m.workspace.errorLogFailed} detail={result} />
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
  const m = useMessages();
  return (
    <span className="control-saved" role="status">
      {status?.kind === 'saved' && (
        <>
          <Check aria-hidden="true" />
          {m.settings.saved}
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
  const m = useMessages();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const allowed = m.settings.allowed(formatNumber(range.min), formatNumber(range.max));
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
        error={invalid ? (empty ? m.settings.enterNumber(allowed) : allowed) : undefined}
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
  const m = useMessages();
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
      <Field label={m.settings.clipboard.clearAfter(shown)}>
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
  const m = useMessages();
  const text = m.settings.changePassword;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmation) {
      setError(m.unlock.recovery.passwordsDiffer);
      return;
    }
    if (newPassword.length < MASTER_PASSWORD_MIN_LENGTH) {
      setError(text.tooShort(MASTER_PASSWORD_MIN_LENGTH));
      return;
    }
    setBusy(true);
    try {
      await window.vaulta.auth.changeMasterPassword({ currentPassword, newPassword });
      notify('success', text.changed);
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
    <Modal open={open} title={text.title} description={text.description} onClose={onClose}>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <Field label={text.current}>
          <PasswordInput
            value={currentPassword}
            autoComplete="current-password"
            onChange={setCurrentPassword}
          />
        </Field>
        <Field label={m.unlock.recovery.newPassword}>
          <PasswordInput
            value={newPassword}
            autoComplete="new-password"
            onChange={setNewPassword}
          />
        </Field>
        <Field label={text.repeat}>
          <PasswordInput
            value={confirmation}
            autoComplete="new-password"
            onChange={setConfirmation}
          />
        </Field>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={!currentPassword || !newPassword || !confirmation}
          >
            {text.open}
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
  const text = useMessages().settings.totp;
  return (
    <Modal
      open={Boolean(setup)}
      title={text.connectTitle}
      description={text.connectDescription}
      onClose={onClose}
    >
      {setup && (
        <div className="stack totp-setup">
          <img src={setup.qrDataUrl} alt={text.qrAlt} />
          <Field label={text.setupKey}>
            <code>{setup.secret}</code>
          </Field>
          <InlineNotice kind="warning">{setup.explanation}</InlineNotice>
          <Field label={text.currentCode}>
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
            {text.confirm}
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
  const m = useMessages();
  const text = m.settings.securityKey;
  // null while untouched: the prefilled name then follows the language (ADR 0013).
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? text.defaultName;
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
        notify('error', text.failed, text.notConfirmed);
        return;
      }
      notify(
        completed.mode === 'prf' ? 'success' : 'warning',
        completed.mode === 'prf' ? text.registeredPrf : text.registeredPresence,
        completed.warning ?? undefined,
      );
      setPassword('');
      await onComplete();
    } catch (error: unknown) {
      notify('error', text.failed, describeError(error));
    } finally {
      saltBytes?.fill(0);
      resultBytes?.fill(0);
      setBusy(false);
    }
  };
  return (
    <Modal open={open} title={text.title} description={text.description} onClose={onClose}>
      <form className="stack" onSubmit={(event) => void register(event)}>
        <Field label={text.name}>
          <input value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field>
        <Field label={m.common.masterPassword}>
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">{text.prompt}</InlineNotice>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<Fingerprint />}
            busy={busy}
            disabled={!name.trim() || !password}
          >
            {text.start}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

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
  const m = useMessages();
  const text = m.settings.keyUnlock;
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
          ? { message: text.withoutPin, action: null, code: null }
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
      title={text.setUp}
      description={text.description}
      onClose={onClose}
    >
      <form className="stack" onSubmit={(event) => void enrol(event)}>
        <InlineNotice kind="warning">
          {text.reach} {text.copies}
        </InlineNotice>
        <Field label={m.common.masterPassword}>
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <InlineNotice kind="info">{text.prompt}</InlineNotice>
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<Fingerprint />}
            busy={busy}
            disabled={!password}
          >
            {text.setUp}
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
  const m = useMessages();
  const text = m.settings.recovery;
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const phrase = replacing ? text.replacePhrase : text.createPhrase;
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
      title={replacing ? text.replaceTitle : text.createTitle}
      description={text.description}
      onClose={close}
    >
      <form className="stack" onSubmit={(event) => void submit(event)}>
        {replacing && (
          <InlineNotice kind="warning" title={text.oldStaysTitle}>
            {text.oldStays}
          </InlineNotice>
        )}
        <Field label={text.typePhrase(phrase)}>
          <input
            value={confirmation}
            autoComplete="off"
            onChange={(event) => setConfirmation(event.currentTarget.value.toUpperCase())}
          />
        </Field>
        <Field label={m.common.masterPassword}>
          <PasswordInput value={password} autoComplete="current-password" onChange={setPassword} />
        </Field>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" onClick={close}>
            {m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={confirmation !== phrase || !password}
          >
            {replacing ? text.showNewKey : text.createKey}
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
  const m = useMessages();
  const text = m.settings.recovery;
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
      title={text.saveTitle}
      description={text.saveDescription}
      size="large"
      onClose={onClose}
    >
      {recovery && (
        <div className="stack">
          <InlineNotice kind="warning">{text.keepHint}</InlineNotice>
          <div className="recovery-key">
            {recovery.groups.map((group, index) => (
              <span key={`${group}-${String(index)}`}>
                <small>{String(index + 1).padStart(2, '0')}</small>
                {group}
              </span>
            ))}
          </div>
          <div className="recovery-confirm">
            <h3>{m.setup.recovery.confirmTitle}</h3>
            <div className="form-grid form-grid--three">
              {recovery.confirmationIndexes.map((index) => (
                <Field label={m.setup.recovery.group(index + 1)} key={index}>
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
              {text.keepOld}
            </Button>
            <Button
              variant="primary"
              icon={<Check />}
              busy={busy}
              disabled={missing}
              onClick={() => void complete()}
            >
              {text.activate}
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
