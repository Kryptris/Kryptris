import { startAuthentication } from '@simplewebauthn/browser';
import {
  ArchiveRestore,
  ArrowRight,
  Check,
  CircleAlert,
  Fingerprint,
  Info,
  Printer,
  RotateCcw,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import {
  KEY_UNLOCK_AVAILABLE,
  LANGUAGE_CHOICE_AVAILABLE,
  WINDOWS_HELLO_AVAILABLE,
} from '../../shared/features.generated';
import type { AppState, RecoverySetup, StartupProblem, UnlockResult } from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { type ErrorDetail, describeError, windowsHelloUnavailable } from '../utils';
import {
  Brand,
  Button,
  Field,
  InlineNotice,
  PasswordInput,
  PasswordMeter,
  WindowControls,
} from './ui';
import { AboutDialog } from './AboutView';
import { BackupRestoreModal } from './BackupRestoreModal';
import { LanguagePicker } from './LanguagePicker';

interface AuthScreenProps {
  state: AppState;
  onStateChange: (state: AppState) => void;
  onRefreshState: () => Promise<void>;
  notify: Notify;
}

type UnlockStage = 'password' | 'totp' | 'security-key' | 'key-unlock' | 'hello' | 'recovery';

/** The key derivation normally takes about a second; after this long the user is told why. */
const SLOW_UNLOCK_MS = 5_000;

interface PendingSetup {
  pendingId: string;
  recovery: RecoverySetup;
}

export function AuthScreen({ state, onStateChange, onRefreshState, notify }: AuthScreenProps) {
  const [aboutOpen, setAboutOpen] = useState(false);
  const m = useMessages();
  return (
    <main className="auth-shell">
      <header className="auth-titlebar drag-region">
        <Brand />
        {/* ADR 0013: in the title bar, so every auth screen has it and no card grows. */}
        {LANGUAGE_CHOICE_AVAILABLE && (
          <LanguagePicker
            className="auth-titlebar__language"
            onStateChange={onStateChange}
            onError={(error) => notify('error', m.language.changeFailed, error)}
          />
        )}
        <WindowControls notify={notify} />
      </header>
      <div className="auth-content">
        {state.profileDamaged !== undefined ? (
          <DamagedDataFlow
            problem={state.profileDamaged}
            onStateChange={onStateChange}
            notify={notify}
          />
        ) : state.hasProfile ? (
          <UnlockFlow
            state={state}
            onStateChange={onStateChange}
            onRefreshState={onRefreshState}
            notify={notify}
          />
        ) : (
          <SetupFlow onStateChange={onStateChange} notify={notify} />
        )}
      </div>
      <footer className="auth-footer">
        <span>Version {state.version}</span>
        <span aria-hidden="true">·</span>
        <button type="button" className="link-button" onClick={() => setAboutOpen(true)}>
          Über Kryptris
        </button>
      </footer>
      <AboutDialog open={aboutOpen} version={state.version} onClose={() => setAboutOpen(false)} />
    </main>
  );
}

function SetupFlow({ onStateChange, notify }: Pick<AuthScreenProps, 'onStateChange' | 'notify'>) {
  const m = useMessages();
  // null while untouched: the prefilled name then follows the language (ADR 0013).
  const [typedVaultName, setVaultName] = useState<string | null>(null);
  const vaultName = typedVaultName ?? m.setup.defaultVaultName;
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [enableRecovery, setEnableRecovery] = useState(true);
  const [pending, setPending] = useState<PendingSetup | null>(null);
  const [groupAnswers, setGroupAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);

  useEffect(
    () =>
      window.vaulta.events.onLocked(() => {
        setVaultName(null);
        setPassword('');
        setConfirmation('');
        setEnableRecovery(true);
        setPending(null);
        setGroupAnswers({});
        setBusy(false);
        setError(null);
        setRestoreOpen(false);
      }),
    [],
  );

  const begin = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmation) {
      setError('Die beiden Passwörter stimmen nicht überein.');
      return;
    }
    if (password.length < 12) {
      setError('Verwende mindestens 12 Zeichen für dein Master-Passwort.');
      return;
    }
    setBusy(true);
    try {
      const started = await window.vaulta.setup.begin({
        masterPassword: password,
        vaultName: vaultName.trim(),
        enableRecovery,
      });
      setPassword('');
      setConfirmation('');
      if (started.recovery) {
        setPending({ pendingId: started.pendingId, recovery: started.recovery });
      } else {
        const nextState = await window.vaulta.setup.complete({
          pendingId: started.pendingId,
          confirmation: {},
        });
        onStateChange(nextState);
        notify('success', 'Kryptris ist bereit', 'Dein erster Tresor wurde sicher angelegt.');
      }
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const complete = async (event: FormEvent) => {
    event.preventDefault();
    if (!pending) return;
    const missing = pending.recovery.confirmationIndexes.some(
      (index) => !groupAnswers[String(index)]?.trim(),
    );
    if (missing) {
      setError('Bestätige alle angeforderten Gruppen des Wiederherstellungsschlüssels.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const nextState = await window.vaulta.setup.complete({
        pendingId: pending.pendingId,
        confirmation: groupAnswers,
      });
      onStateChange(nextState);
      notify('success', 'Kryptris ist bereit', 'Wiederherstellungsschlüssel bestätigt.');
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <section className="auth-card auth-card--recovery" aria-labelledby="setup-recovery-title">
        <h1 id="setup-recovery-title">Wiederherstellungsschlüssel sichern</h1>
        <p className="auth-card__lead">
          Dieser Schlüssel ist der einzige zweite Zugang zu deinen Daten. Kryptris speichert ihn
          niemals im Klartext.
        </p>
        <InlineNotice kind="warning" title="Jetzt sicher aufbewahren">
          Drucke den Schlüssel aus oder schreibe ihn vollständig ab. Ein Foto auf demselben Gerät
          ist kein verlässliches Backup.
        </InlineNotice>
        <div className="recovery-key" aria-label="Wiederherstellungsschlüssel">
          {pending.recovery.groups.map((group, index) => (
            <span key={`${group}-${String(index)}`}>
              <small>{String(index + 1).padStart(2, '0')}</small>
              {group}
            </span>
          ))}
        </div>
        <Button type="button" icon={<Printer />} onClick={() => window.print()}>
          Schlüssel drucken
        </Button>
        <form className="stack recovery-confirm" onSubmit={(event) => void complete(event)}>
          <h2>Ausgewählte Gruppen bestätigen</h2>
          <div className="form-grid form-grid--three">
            {pending.recovery.confirmationIndexes.map((index) => (
              <Field label={`Gruppe ${String(index + 1)}`} key={index}>
                <input
                  value={groupAnswers[String(index)] ?? ''}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    const value = event.currentTarget.value.trim().toUpperCase();
                    setGroupAnswers((current) => ({
                      ...current,
                      [String(index)]: value,
                    }));
                  }}
                />
              </Field>
            ))}
          </div>
          {error && <InlineNotice kind="error" detail={error} />}
          <Button type="submit" variant="primary" busy={busy} icon={<Check />}>
            Schlüssel bestätigen und Kryptris öffnen
          </Button>
        </form>
      </section>
    );
  }

  return (
    <section className="auth-card auth-card--setup" aria-labelledby="setup-title">
      <h1 id="setup-title">Dein sicherer, lokaler Tresor</h1>
      <p className="auth-card__lead">
        Richte ein lokales Profil ein. Deine Daten verlassen dieses Gerät nicht.
      </p>
      <form
        className="stack setup-form"
        aria-label="Kryptris-Profil einrichten"
        onSubmit={(event) => void begin(event)}
      >
        <Field label="Name des ersten Tresors">
          <input
            value={vaultName}
            maxLength={64}
            autoFocus
            onChange={(event) => setVaultName(event.currentTarget.value)}
          />
        </Field>
        <div className="setup-form__password">
          <Field
            label="Master-Passwort"
            hint="Mindestens 12 Zeichen. Eine lange Passphrase ist leichter zu merken."
            hintId="setup-master-password-hint"
          >
            <PasswordInput
              value={password}
              autoComplete="new-password"
              ariaLabel="Master-Passwort"
              ariaDescribedBy="setup-master-password-hint"
              onChange={setPassword}
            />
          </Field>
          <PasswordMeter password={password} />
        </div>
        <Field label="Master-Passwort wiederholen">
          <PasswordInput
            value={confirmation}
            autoComplete="new-password"
            ariaLabel="Master-Passwort wiederholen"
            onChange={setConfirmation}
          />
        </Field>
        <label className="check-row">
          <input
            type="checkbox"
            checked={enableRecovery}
            onChange={(event) => setEnableRecovery(event.currentTarget.checked)}
          />
          <span>
            <strong>Wiederherstellungsschlüssel erzeugen</strong>
            <small>Empfohlen. Er wird nur einmal vollständig angezeigt.</small>
          </span>
        </label>
        <p className="setup-form__info">
          <Info aria-hidden="true" />
          Keine Hintertür: Bewahre Master-Passwort und Schlüssel sicher auf.
        </p>
        {error && <InlineNotice kind="error" detail={error} />}
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={!vaultName.trim() || !password || !confirmation}
          icon={<ArrowRight />}
        >
          Profil sicher einrichten
        </Button>
        <p className="auth-alternative">
          Du hast bereits ein verschlüsseltes Backup?{' '}
          <button type="button" className="link-button" onClick={() => setRestoreOpen(true)}>
            Backup wiederherstellen
          </button>
        </p>
      </form>
      <BackupRestoreModal
        open={restoreOpen}
        freshProfile
        notify={notify}
        onClose={() => setRestoreOpen(false)}
        onRestored={onStateChange}
      />
    </section>
  );
}

/** Startup found local data it cannot open; a verified backup is the only way back. */
function DamagedDataFlow({
  problem,
  onStateChange,
  notify,
}: Pick<AuthScreenProps, 'onStateChange' | 'notify'> & { problem: StartupProblem }) {
  const [restoreOpen, setRestoreOpen] = useState(false);
  return (
    <section className="auth-card auth-card--unlock" aria-labelledby="damaged-title">
      <h1 id="damaged-title">
        {problem === 'profile'
          ? 'Das lokale Profil ist beschädigt.'
          : 'Eine unterbrochene Dateiänderung lässt sich nicht abschließen.'}
      </h1>
      <p className="auth-card__lead">
        Kryptris kann deine Daten so nicht öffnen. Ein geprüftes Backup ersetzt die lokalen Daten
        vollständig.
      </p>
      <div className="stack">
        <Button
          type="button"
          variant="primary"
          icon={<ArchiveRestore />}
          onClick={() => setRestoreOpen(true)}
        >
          Backup wiederherstellen
        </Button>
        <InlineNotice kind="info">
          Kryptris hat nichts gelöscht oder überschrieben. Ohne Backup: Kopiere den
          Kryptris-Datenordner an einen sicheren Ort, bevor du etwas daran änderst.
        </InlineNotice>
      </div>
      <BackupRestoreModal
        open={restoreOpen}
        notify={notify}
        onClose={() => setRestoreOpen(false)}
        onRestored={onStateChange}
      />
    </section>
  );
}

function UnlockFlow({ state, onStateChange, onRefreshState, notify }: AuthScreenProps) {
  const [stage, setStage] = useState<UnlockStage>('password');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  // The main process holds the opened gate for the code step; the password is not needed again.
  const [totpPendingId, setTotpPendingId] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState('');
  const [securityResult, setSecurityResult] = useState<UnlockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  // The refused password keeps a danger border until the next input.
  const [passwordRefused, setPasswordRefused] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [slowUnlock, setSlowUnlock] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  // Damaged local data does not open with any password; a backup is the way back.
  const damaged = typeof error === 'object' && error?.code === 'CORRUPT_DATA';
  // Locked, main only says whether any key opens Kryptris directly (ADR 0011).
  const keyUnlockOffered = KEY_UNLOCK_AVAILABLE && state.factorStatus.keyUnlock === true;
  // Windows Hello on this PC (ADR 0011); a pause is said before a prompt would count an attempt.
  const hello = WINDOWS_HELLO_AVAILABLE ? state.factorStatus.windowsHello : undefined;
  const helloOffered = hello?.enrolled === true;
  const helloPause = hello === undefined ? null : windowsHelloUnavailable(hello);
  // Only the two pauses that just the master password ends block the button. A remote session can
  // be over by now: main refuses it before counting an attempt, and the click refreshes the state.
  const helloBlocked = helloPause !== null && hello?.paused !== 'remote-session';
  // Set before the first await, so that a second click in the same frame sends nothing.
  const helloRunning = useRef(false);
  // The clicked button leaves with the password stage; focus follows into the new stage.
  const promptStageRef = useRef<HTMLDivElement>(null);

  // Whether Windows Hello is available can change while the lock screen is shown (Hello set up
  // in Windows, a remote session ended): coming back to the window asks main again.
  useEffect(() => {
    if (!helloOffered || busy) return;
    const refresh = () => void onRefreshState().catch(() => undefined);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [helloOffered, busy, onRefreshState]);

  // In a prompt stage: the stage itself while the prompt is open, then its first usable button,
  // as the password field keeps the focus after a refused password.
  useEffect(() => {
    if (stage !== 'hello' && stage !== 'key-unlock') return;
    const container = promptStageRef.current;
    if (container === null) return;
    if (busy) container.focus();
    else container.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [stage, busy]);

  /** Runs an unlock call and says so when its key derivation takes longer than usual. */
  const whileDeriving = async <Result,>(call: () => Promise<Result>): Promise<Result> => {
    const timer = window.setTimeout(() => setSlowUnlock(true), SLOW_UNLOCK_MS);
    try {
      return await call();
    } finally {
      window.clearTimeout(timer);
      setSlowUnlock(false);
    }
  };

  const refreshState = async () => {
    await onRefreshState();
    setPassword('');
    setTotpCode('');
  };

  const handleUnlockResult = async (result: UnlockResult) => {
    if (result.status === 'unlocked') {
      await refreshState();
      notify('success', 'Tresor entsperrt');
      return;
    }
    if (result.status === 'totp-required') {
      setTotpPendingId(result.pendingId ?? null);
      setPassword('');
      setStage('totp');
      return;
    }
    setSecurityResult(result);
    setStage('security-key');
    await authenticateSecurityKey(result);
  };

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await whileDeriving(() =>
        window.vaulta.auth.unlock({ masterPassword: password }),
      );
      await handleUnlockResult(result);
    } catch (caught: unknown) {
      setError(describeError(caught));
      setPasswordRefused(true);
      // The field keeps the focus with its content selected, ready to be typed over.
      passwordRef.current?.focus();
      passwordRef.current?.select();
    } finally {
      setBusy(false);
    }
  };

  const leaveTotp = () => {
    // Main erases the held gate key now; for a step that has already ended this changes nothing.
    if (totpPendingId !== null) {
      void window.vaulta.auth.cancelTotp({ pendingId: totpPendingId }).catch(() => undefined);
    }
    setTotpPendingId(null);
    setTotpCode('');
    setStage('password');
  };

  const verifyTotp = async (event: FormEvent) => {
    event.preventDefault();
    if (totpPendingId === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.vaulta.auth.completeTotp({
        pendingId: totpPendingId,
        totpCode: totpCode.replace(/\s/gu, ''),
      });
      setTotpPendingId(null);
      await handleUnlockResult(result);
    } catch (caught: unknown) {
      const detail = describeError(caught);
      setError(detail);
      setTotpCode('');
      // A wrong code or the wait after too many attempts keeps the code step; anything else
      // (expired, too many wrong codes) needs the master password again.
      if (detail.code !== 'AUTH_FACTOR_REQUIRED' && detail.code !== 'AUTH_RATE_LIMITED') {
        leaveTotp();
      }
    } finally {
      setBusy(false);
    }
  };

  const authenticateSecurityKey = async (result = securityResult) => {
    if (!result?.securityKeyOptions || !result.challengeId) return;
    setBusy(true);
    setError(null);
    let saltBytes: Uint8Array | null = null;
    let resultBytes: Uint8Array | null = null;
    const challengeId = result.challengeId;
    const fail = async (detail: ErrorDetail) => {
      await window.vaulta.auth.cancelSecurityKey({ challengeId }).catch(() => undefined);
      setSecurityResult(null);
      setPassword('');
      setTotpCode('');
      setStage('password');
      setError(detail);
    };
    try {
      const payload = result.securityKeyOptions;
      let options: unknown = payload;
      if (isRecord(payload) && 'options' in payload) {
        options = payload.options;
        if (typeof payload.prfSalt === 'string') {
          saltBytes = decodeBase64Url(payload.prfSalt);
          options = addPrfExtension(options, saltBytes.slice().buffer);
        }
      }
      const response = await startAuthentication({
        optionsJSON: options as never,
      });
      const extracted = extractPrfResult(response);
      let prfResult: string | undefined;
      if (typeof extracted === 'string') {
        prfResult = extracted;
      } else if (extracted) {
        resultBytes = new Uint8Array(extracted);
        prfResult = encodeBase64Url(resultBytes);
      }
      const input = prfResult
        ? { challengeId: result.challengeId, response, prfResult }
        : { challengeId: result.challengeId, response };
      const verified = await window.vaulta.auth.completeSecurityKey(input);
      if (!verified.verified || !verified.unlocked) {
        await fail({
          message: 'Der Sicherheitsschlüssel konnte nicht bestätigt werden.',
          action: null,
          code: null,
        });
        return;
      }
      await refreshState();
      notify('success', 'Sicherheitsschlüssel bestätigt');
    } catch (caught: unknown) {
      await fail(describeError(caught));
    } finally {
      saltBytes?.fill(0);
      resultBytes?.fill(0);
      setBusy(false);
    }
  };

  /** Direct unlock (ADR 0011): key touch and key PIN, no master password and no code. */
  const unlockWithKey = async () => {
    setStage('key-unlock');
    setPassword('');
    setPasswordRefused(false);
    setBusy(true);
    setError(null);
    let challengeId: string | null = null;
    let resultBytes: Uint8Array | null = null;
    try {
      const challenge = await window.vaulta.auth.beginKeyUnlock();
      challengeId = challenge.challengeId;
      const options = addKeyUnlockPrf(challenge.options, challenge.prfSalts);
      const response = await startAuthentication({ optionsJSON: options as never });
      const extracted = extractPrfResult(response);
      let prfResult: string | undefined;
      if (typeof extracted === 'string') {
        prfResult = extracted;
      } else if (extracted) {
        resultBytes = new Uint8Array(extracted);
        prfResult = encodeBase64Url(resultBytes);
      }
      // Main answers with the unlocked session or a refusal; either way the challenge is over.
      const pending = challengeId;
      challengeId = null;
      await window.vaulta.auth.completeKeyUnlock(
        prfResult
          ? { challengeId: pending, response, prfResult }
          : { challengeId: pending, response },
      );
      await refreshState();
      notify('success', 'Tresor entsperrt');
    } catch (caught: unknown) {
      // A prompt the user closed leaves the challenge waiting in main; it ends here.
      if (challengeId !== null) {
        await window.vaulta.auth.cancelSecurityKey({ challengeId }).catch(() => undefined);
      }
      setError(describeError(caught));
    } finally {
      resultBytes?.fill(0);
      setBusy(false);
    }
  };

  /**
   * Windows Hello replaces only the master password: the code step and the security key follow as
   * after the password. Main brings the window to the front before the prompt.
   */
  const unlockWithHello = async () => {
    if (helloRunning.current) return;
    helloRunning.current = true;
    setStage('hello');
    setPassword('');
    setPasswordRefused(false);
    setBusy(true);
    setError(null);
    try {
      const result = await window.vaulta.auth.unlockWithWindowsHello();
      await handleUnlockResult(result);
    } catch (caught: unknown) {
      setError(describeError(caught));
      // The attempt counted (or the enrolment ended): the button shows the new state.
      await onRefreshState().catch(() => undefined);
    } finally {
      helloRunning.current = false;
      setBusy(false);
    }
  };

  const cancelSecurityKey = async () => {
    const challengeId = securityResult?.challengeId;
    if (challengeId !== undefined) {
      await window.vaulta.auth.cancelSecurityKey({ challengeId }).catch(() => undefined);
    }
    setSecurityResult(null);
    setPassword('');
    setTotpCode('');
    setError(null);
    setStage('password');
  };

  const recover = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== newPasswordConfirmation) {
      setError('Die neuen Passwörter stimmen nicht überein.');
      return;
    }
    if (newPassword.length < 12) {
      setError('Das neue Master-Passwort muss mindestens 12 Zeichen enthalten.');
      return;
    }
    setBusy(true);
    try {
      const nextState = await window.vaulta.auth.recover({
        recoveryKey: recoveryKey.trim(),
        newMasterPassword: newPassword,
      });
      onStateChange(nextState);
      notify(
        'warning',
        'Wiederherstellung abgeschlossen',
        'Richte zusätzliche Faktoren erneut ein.',
      );
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-card auth-card--unlock" aria-labelledby="unlock-title">
      <h1 id="unlock-title">
        {stage === 'password' && 'Willkommen zurück'}
        {stage === 'totp' && 'Zusätzlichen Code eingeben'}
        {stage === 'security-key' && 'Sicherheitsschlüssel verwenden'}
        {stage === 'key-unlock' && 'Mit Sicherheitsschlüssel entsperren'}
        {stage === 'hello' && 'Mit Windows Hello entsperren'}
        {stage === 'recovery' && 'Profil wiederherstellen'}
      </h1>
      <p className="auth-card__lead">
        {stage === 'password' && 'Entsperre Kryptris mit deinem Master-Passwort.'}
        {stage === 'totp' && 'Öffne deine TOTP-App und bestätige den aktuellen Code.'}
        {stage === 'security-key' &&
          'Verbinde deinen registrierten Schlüssel und bestätige die Windows-Abfrage.'}
        {stage === 'key-unlock' &&
          'Verbinde deinen Sicherheitsschlüssel und bestätige mit seiner PIN (oder seinem Fingerabdruck) und einer Berührung. Das Master-Passwort brauchst du dafür nicht.'}
        {stage === 'hello' &&
          'Bestätige die Abfrage von Windows Hello mit Gesicht, Fingerabdruck oder deiner Windows-PIN. Einen eingerichteten Authenticator-Code oder Sicherheitsschlüssel fragt Kryptris danach weiter ab.'}
        {stage === 'recovery' &&
          'Der Wiederherstellungsschlüssel ersetzt das bisherige Master-Passwort und entfernt zusätzliche Faktoren.'}
      </p>

      {stage === 'password' && (
        <form className="stack" onSubmit={(event) => void unlock(event)}>
          {state.restoreRolledBack === true && (
            <InlineNotice kind="warning">
              Die letzte Wiederherstellung wurde zurückgenommen, weil die wiederhergestellten Daten
              nicht vollständig geprüft werden konnten.
            </InlineNotice>
          )}
          <Field label="Master-Passwort" className={passwordRefused ? 'field--error' : ''}>
            <PasswordInput
              value={password}
              autoFocus
              autoComplete="current-password"
              inputRef={passwordRef}
              invalid={passwordRefused}
              ariaDescribedBy={error ? 'unlock-error' : undefined}
              onChange={(value) => {
                setPassword(value);
                setPasswordRefused(false);
              }}
            />
          </Field>
          {/* Reserved, so that a message never moves the card or its buttons. */}
          <div className="auth-error-line">
            {error && (
              <p role="alert" id="unlock-error">
                <CircleAlert aria-hidden="true" />
                <span>
                  {typeof error === 'string' ? error : error.message}
                  {typeof error === 'object' && error.action && (
                    <> Was du tun kannst: {error.action}</>
                  )}
                </span>
              </p>
            )}
          </div>
          <Button type="submit" variant="primary" busy={busy} disabled={!password}>
            {busy ? 'Wird entsperrt …' : 'Kryptris entsperren'}
          </Button>
          {slowUnlock && (
            <InlineNotice kind="info">
              Die Schlüsselableitung dauert länger als üblich …
            </InlineNotice>
          )}
          {keyUnlockOffered && (
            <Button
              type="button"
              variant="secondary"
              icon={<Fingerprint />}
              disabled={busy}
              onClick={() => void unlockWithKey()}
            >
              Mit Sicherheitsschlüssel entsperren
            </Button>
          )}
          {helloOffered && (
            <>
              <Button
                type="button"
                variant="secondary"
                icon={<ScanFace />}
                disabled={busy || helloBlocked}
                aria-describedby={helloPause === null ? undefined : 'hello-pause'}
                onClick={() => void unlockWithHello()}
              >
                Mit Windows Hello entsperren
              </Button>
              {helloPause !== null && (
                <p className="auth-card__hint" id="hello-pause">
                  {helloPause}
                </p>
              )}
            </>
          )}
          {state.factorStatus.recoveryEnabled && (
            <Button type="button" variant="ghost" onClick={() => setStage('recovery')}>
              Wiederherstellungsschlüssel verwenden
            </Button>
          )}
          <Button
            type="button"
            variant={damaged ? 'secondary' : 'ghost'}
            icon={<ArchiveRestore />}
            onClick={() => setRestoreOpen(true)}
          >
            Backup wiederherstellen
          </Button>
        </form>
      )}

      {stage === 'totp' && (
        <form className="stack" onSubmit={(event) => void verifyTotp(event)}>
          <Field label="6- oder 8-stelliger TOTP-Code">
            <input
              className="totp-input"
              inputMode="numeric"
              pattern="[0-9 ]*"
              autoComplete="one-time-code"
              autoFocus
              maxLength={9}
              value={totpCode}
              onChange={(event) => setTotpCode(event.currentTarget.value.replace(/[^0-9 ]/gu, ''))}
            />
          </Field>
          <InlineNotice kind="info" title="Lokale Zusatzsperre">
            TOTP schützt vor beiläufigem Zugriff, ist bei einer vollständigen Gerätekopie aber kein
            gleichwertiger kryptografischer Faktor.
          </InlineNotice>
          {error && <InlineNotice kind="error" detail={error} />}
          <Button type="submit" variant="primary" busy={busy} disabled={totpCode.length < 6}>
            Code bestätigen
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError(null);
              leaveTotp();
            }}
          >
            Zurück
          </Button>
        </form>
      )}

      {stage === 'security-key' && (
        <div className="stack">
          <div className="security-key-illustration" aria-hidden="true">
            <Fingerprint />
            <span />
            <ShieldCheck />
          </div>
          {error && <InlineNotice kind="error" detail={error} />}
          <Button
            type="button"
            variant="primary"
            busy={busy}
            icon={<RotateCcw />}
            onClick={() => void authenticateSecurityKey()}
          >
            Erneut versuchen
          </Button>
          <Button type="button" variant="ghost" onClick={() => void cancelSecurityKey()}>
            Zurück
          </Button>
        </div>
      )}

      {stage === 'key-unlock' && (
        <div className="stack auth-card__prompt-stage" ref={promptStageRef} tabIndex={-1}>
          <div className="security-key-illustration" aria-hidden="true">
            <Fingerprint />
            <span />
            <ShieldCheck />
          </div>
          {error && <InlineNotice kind="error" detail={error} />}
          <Button
            type="button"
            variant="primary"
            busy={busy}
            icon={<RotateCcw />}
            onClick={() => void unlockWithKey()}
          >
            Erneut versuchen
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError(null);
              setStage('password');
            }}
          >
            Mit Master-Passwort entsperren
          </Button>
        </div>
      )}

      {stage === 'hello' && (
        <div className="stack auth-card__prompt-stage" ref={promptStageRef} tabIndex={-1}>
          <div className="security-key-illustration" aria-hidden="true">
            <ScanFace />
            <span />
            <ShieldCheck />
          </div>
          {error && <InlineNotice kind="error" detail={error} />}
          {helloPause !== null && <InlineNotice kind="info">{helloPause}</InlineNotice>}
          <Button
            type="button"
            variant="primary"
            busy={busy}
            disabled={helloBlocked || hello?.enrolled !== true}
            icon={<RotateCcw />}
            onClick={() => void unlockWithHello()}
          >
            Erneut versuchen
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setError(null);
              setStage('password');
            }}
          >
            Mit Master-Passwort entsperren
          </Button>
        </div>
      )}

      {stage === 'recovery' && (
        <form className="stack" onSubmit={(event) => void recover(event)}>
          <InlineNotice kind="warning" title="Sicherheitsfaktoren werden zurückgesetzt">
            Nach erfolgreicher Wiederherstellung musst du TOTP und Sicherheitsschlüssel erneut
            einrichten.
          </InlineNotice>
          <Field label="Wiederherstellungsschlüssel">
            <textarea
              rows={3}
              value={recoveryKey}
              spellCheck={false}
              autoFocus
              onChange={(event) => setRecoveryKey(event.currentTarget.value.toUpperCase())}
            />
          </Field>
          <Field label="Neues Master-Passwort">
            <PasswordInput
              value={newPassword}
              autoComplete="new-password"
              onChange={setNewPassword}
            />
          </Field>
          <Field label="Neues Master-Passwort wiederholen">
            <PasswordInput
              value={newPasswordConfirmation}
              autoComplete="new-password"
              onChange={setNewPasswordConfirmation}
            />
          </Field>
          {error && <InlineNotice kind="error" detail={error} />}
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={!recoveryKey || !newPassword || !newPasswordConfirmation}
          >
            Wiederherstellen und neues Passwort setzen
          </Button>
          <Button type="button" variant="ghost" onClick={() => setStage('password')}>
            Zurück zur Anmeldung
          </Button>
        </form>
      )}
      <BackupRestoreModal
        open={restoreOpen}
        notify={notify}
        onClose={() => setRestoreOpen(false)}
        onRestored={(restored) => {
          setError(null);
          onStateChange(restored);
        }}
      />
    </section>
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

/**
 * Each slot has its own PRF input (public, like the header it comes from). With one slot `eval`
 * suffices; with several the key that answers picks its own through `evalByCredential`.
 */
function addKeyUnlockPrf(options: unknown, prfSalts: Record<string, string>): unknown {
  if (!isRecord(options)) throw new Error('Ungültige WebAuthn-Optionen.');
  const inputs = Object.entries(prfSalts).map(
    ([credentialId, salt]) => [credentialId, { first: decodeBase64Url(salt).buffer }] as const,
  );
  const [only] = inputs;
  const prf =
    inputs.length === 1 && only !== undefined
      ? { eval: only[1] }
      : { evalByCredential: Object.fromEntries(inputs) };
  const extensions = isRecord(options.extensions) ? options.extensions : {};
  return { ...options, extensions: { ...extensions, prf } };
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
