import { KeyRound, LockKeyhole } from 'lucide-react';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import { messages } from '../../shared/i18n';
import {
  MASTER_PASSWORD_MIN_LENGTH,
  type AppState,
  type LocalJobProgressEvent,
  type RestoreDryRunResult,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { type ErrorDetail, describeError } from '../utils';
import { Button, Field, InlineNotice, Modal, PasswordInput } from './ui';

interface BackupRestoreModalProps {
  open: boolean;
  freshProfile?: boolean;
  mode?: 'restore' | 'dry-run';
  notify: Notify;
  onClose: () => void;
  onRestored: (state: AppState) => void;
  onDryRunCompleted?: (result: RestoreDryRunResult) => void;
}

export function BackupRestoreModal({
  open,
  freshProfile = false,
  mode = 'restore',
  notify,
  onClose,
  onRestored,
  onDryRunCompleted,
}: BackupRestoreModalProps) {
  const m = useMessages();
  const isDryRun = mode === 'dry-run';
  const [credentialType, setCredentialType] = useState<'master' | 'recovery'>('master');
  const [credential, setCredential] = useState('');
  const [newMasterPassword, setNewMasterPassword] = useState('');
  const [newMasterPasswordConfirmation, setNewMasterPasswordConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [dryRunProgress, setDryRunProgress] = useState<LocalJobProgressEvent | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const activeRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeRequestId === null) return;
    return window.vaulta.events.onLocalJobProgress((event) => {
      if (event.job !== 'backup-dry-run' || event.requestId !== activeRequestId) return;
      setDryRunProgress(event);
      setLiveMessage(dryRunProgressCopy(event));
    });
  }, [activeRequestId]);

  useEffect(
    () => () => {
      const requestId = activeRequestIdRef.current;
      if (requestId !== null) {
        void window.vaulta.quality.cancelJob({ requestId }).catch(() => undefined);
      }
    },
    [],
  );

  const clearForm = () => {
    setCredential('');
    setNewMasterPassword('');
    setNewMasterPasswordConfirmation('');
    setError(null);
    setDryRunProgress(null);
    setLiveMessage('');
  };

  const cancelDryRun = async () => {
    const requestId = activeRequestIdRef.current;
    if (requestId === null || cancelling) return;
    setCancelling(true);
    setLiveMessage(m.restore.dryRun.cancelling);
    try {
      const accepted = await window.vaulta.quality.cancelJob({ requestId });
      setLiveMessage(accepted ? m.restore.dryRun.cancelRequested : m.restore.dryRun.alreadyEnded);
    } catch (caught: unknown) {
      setError(describeError(caught, m.restore.dryRun.cancelFailed));
      setLiveMessage(m.restore.dryRun.cancelFailedShort);
      setCancelling(false);
    }
  };

  const close = () => {
    if (busy) {
      if (isDryRun) void cancelDryRun();
      return;
    }
    clearForm();
    onClose();
  };

  const restore = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (credentialType === 'recovery' && newMasterPassword !== newMasterPasswordConfirmation) {
      setError(m.restore.passwordsDiffer);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const restored = await window.vaulta.backup.restore({
        credential: { type: credentialType, value: credential },
        ...(credentialType === 'recovery' ? { newMasterPassword } : {}),
      });
      if (restored) {
        onRestored(restored);
        notify(
          'success',
          m.restore.restoredTitle,
          credentialType === 'master'
            ? m.restore.restoredWithMasterPassword
            : m.restore.restoredWithRecoveryKey,
        );
        setNewMasterPassword('');
        setNewMasterPasswordConfirmation('');
        onClose();
      }
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
      setCredential('');
    }
  };

  const dryRun = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !credential || activeRequestIdRef.current !== null) return;
    const requestId = crypto.randomUUID();
    activeRequestIdRef.current = requestId;
    setActiveRequestId(requestId);
    setBusy(true);
    setCancelling(false);
    setError(null);
    setDryRunProgress(null);
    setLiveMessage(m.restore.dryRun.started);
    try {
      const result = await window.vaulta.backup.dryRun({
        requestId,
        credential: { type: credentialType, value: credential },
      });
      if (result !== null) {
        onDryRunCompleted?.(result);
        clearForm();
        onClose();
      } else {
        setLiveMessage(m.restore.dryRun.pickerCancelled);
      }
    } catch (caught: unknown) {
      setError(describeError(caught, m.restore.dryRun.failed));
      setLiveMessage(m.restore.dryRun.failedShort);
    } finally {
      activeRequestIdRef.current = null;
      setActiveRequestId(null);
      setBusy(false);
      setCancelling(false);
      setDryRunProgress(null);
      setCredential('');
    }
  };

  const progressText = cancelling
    ? m.restore.progress.cancelling
    : dryRunProgress === null
      ? m.restore.progress.preparing
      : dryRunProgressCopy(dryRunProgress);
  const progressTotal = Math.max(1, dryRunProgress?.total ?? 2);
  const progressCompleted = Math.min(progressTotal, Math.max(0, dryRunProgress?.completed ?? 0));

  return (
    <Modal
      open={open}
      title={isDryRun ? m.restore.dryRunTitle : m.restore.title}
      description={
        isDryRun
          ? m.restore.dryRunDescription
          : freshProfile
            ? m.restore.freshDescription
            : m.restore.description
      }
      onClose={close}
    >
      <form
        className="stack"
        onSubmit={(event) => void (isDryRun ? dryRun(event) : restore(event))}
      >
        <div className="segmented-control">
          <button
            type="button"
            className={credentialType === 'master' ? 'is-active' : ''}
            onClick={() => setCredentialType('master')}
          >
            <LockKeyhole />
            {m.common.masterPassword}
          </button>
          <button
            type="button"
            className={credentialType === 'recovery' ? 'is-active' : ''}
            onClick={() => setCredentialType('recovery')}
          >
            <KeyRound />
            {m.common.recoveryKey}
          </button>
        </div>
        <Field
          label={
            credentialType === 'master'
              ? isDryRun
                ? m.restore.dryRunBackupPassword
                : m.restore.backupPassword
              : m.common.recoveryKey
          }
        >
          {credentialType === 'master' ? (
            <PasswordInput
              value={credential}
              autoComplete="current-password"
              onChange={setCredential}
            />
          ) : (
            <textarea
              rows={3}
              value={credential}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setCredential(event.currentTarget.value.toUpperCase())}
            />
          )}
        </Field>
        {!isDryRun && credentialType === 'recovery' && (
          <>
            <Field
              label={m.unlock.recovery.newPassword}
              hint={m.restore.newPasswordHint(MASTER_PASSWORD_MIN_LENGTH)}
            >
              <PasswordInput
                value={newMasterPassword}
                autoComplete="new-password"
                onChange={setNewMasterPassword}
              />
            </Field>
            <Field label={m.unlock.recovery.repeatNewPassword}>
              <PasswordInput
                value={newMasterPasswordConfirmation}
                autoComplete="new-password"
                onChange={setNewMasterPasswordConfirmation}
              />
            </Field>
          </>
        )}
        <InlineNotice kind="info">
          {isDryRun ? m.restore.dryRunNotice : m.restore.notice}
        </InlineNotice>
        {isDryRun && busy && (
          <section className="backup-dry-run-progress" aria-label={m.restore.progress.label}>
            <div>
              <strong>{m.restore.progress.running}</strong>
              <span>{progressText}</span>
            </div>
            <progress
              max={progressTotal}
              value={progressCompleted}
              aria-label={m.restore.progress.bar(progressText)}
              aria-valuetext={m.restore.progress.steps(progressCompleted, progressTotal)}
            />
          </section>
        )}
        {isDryRun && (
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            {liveMessage}
          </p>
        )}
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button
            type="button"
            variant="ghost"
            busy={isDryRun && cancelling}
            disabled={busy && !isDryRun}
            onClick={() => {
              if (isDryRun && busy) {
                void cancelDryRun();
                return;
              }
              close();
            }}
          >
            {isDryRun && busy ? m.restore.cancelDryRun : m.common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={busy}
            disabled={
              !credential ||
              (!isDryRun &&
                credentialType === 'recovery' &&
                (newMasterPassword.length < MASTER_PASSWORD_MIN_LENGTH ||
                  !newMasterPasswordConfirmation))
            }
          >
            {isDryRun ? m.restore.dryRunSubmit : m.restore.submit}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Called while rendering and from the progress event; reads the language when it runs. */
function dryRunProgressCopy(progress: LocalJobProgressEvent): string {
  const copy = messages().restore.progress;
  const phases: Readonly<Record<string, string>> = copy.phases;
  return phases[progress.phase] ?? copy.unknownPhase;
}
