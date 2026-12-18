import { useCallback, useEffect, useRef, useState } from 'react';

import { messages } from '../../shared/i18n';
import type { BackupRotation, LocalReminderSettings, VaultaSettings } from '../../shared/models';
import { isSecurityWeakeningSettingsChange } from '../../shared/settings-security';
import type { Notify } from '../types';
import { type ErrorDetail, describeError } from '../utils';

/** A change of some settings; the nested groups change only the fields given. */
export type SettingsPatch = Partial<Omit<VaultaSettings, 'backupRotation' | 'localReminders'>> & {
  backupRotation?: Partial<BackupRotation>;
  localReminders?: Partial<LocalReminderSettings>;
};

export function applySettingsPatch(base: VaultaSettings, patch: SettingsPatch): VaultaSettings {
  return {
    ...base,
    ...patch,
    backupRotation: { ...base.backupRotation, ...patch.backupRotation },
    localReminders: { ...base.localReminders, ...patch.localReminders },
  };
}

/** What a control shows after its last change: saved for a moment, or main's refusal. */
export type ControlStatus = { kind: 'saved' } | { kind: 'error'; error: ErrorDetail };

/** A weakening change waiting for the master password; the control has not moved. */
export interface PendingConfirmation {
  control: string;
  patch: SettingsPatch;
}

interface QueuedChange {
  control: string;
  patch: SettingsPatch;
  masterPassword?: string;
  /** False for a confirmed weakening: its control moves only once main has saved it. */
  optimistic: boolean;
  /** The caller waiting for this change (the password dialog); it shows the refusal itself. */
  settle?: { resolve: () => void; reject: (error: unknown) => void };
}

const SAVED_VISIBLE_MS = 2_000;

/**
 * Settings that apply on every change (rules §4, ODS). `confirmed` is what main last returned.
 * A change shows at once and joins a queue; one update is in flight at a time and each is built
 * on the newest confirmed settings, so a fast second change is neither lost nor undone. A
 * change that weakens protection waits for the master password first; main checks it again.
 */
export function useImmediateSettings({
  initial,
  notify,
  onSaved,
}: {
  initial: VaultaSettings;
  notify: Notify;
  onSaved: (settings: VaultaSettings) => void;
}) {
  const confirmedRef = useRef(initial);
  const queueRef = useRef<QueuedChange[]>([]);
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const timersRef = useRef(new Map<string, number>());
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });
  const [snapshot, setSnapshot] = useState({ confirmed: initial, queue: [] as QueuedChange[] });
  const [statuses, setStatuses] = useState<Record<string, ControlStatus>>({});
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const publish = () =>
    setSnapshot({ confirmed: confirmedRef.current, queue: [...queueRef.current] });

  const setStatus = useCallback((control: string, status: ControlStatus | null) => {
    const timer = timersRef.current.get(control);
    if (timer !== undefined) window.clearTimeout(timer);
    timersRef.current.delete(control);
    setStatuses((current) => {
      const next = { ...current };
      if (status === null) delete next[control];
      else next[control] = status;
      return next;
    });
    if (status?.kind === 'saved') {
      timersRef.current.set(
        control,
        window.setTimeout(() => {
          timersRef.current.delete(control);
          setStatuses((current) => {
            if (current[control]?.kind !== 'saved') return current;
            const next = { ...current };
            delete next[control];
            return next;
          });
        }, SAVED_VISIBLE_MS),
      );
    }
  }, []);

  const pump = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    for (let item = queueRef.current[0]; item !== undefined; item = queueRef.current[0]) {
      try {
        const saved = await window.vaulta.settings.update({
          settings: applySettingsPatch(confirmedRef.current, item.patch),
          ...(item.masterPassword === undefined ? {} : { masterPassword: item.masterPassword }),
        });
        confirmedRef.current = saved;
        queueRef.current.shift();
        publish();
        onSavedRef.current(saved);
        if (mountedRef.current) setStatus(item.control, { kind: 'saved' });
        item.settle?.resolve();
      } catch (error: unknown) {
        queueRef.current.shift();
        publish();
        if (item.settle) item.settle.reject(error);
        else if (mountedRef.current)
          setStatus(item.control, { kind: 'error', error: describeError(error) });
        else notify('error', messages().app.settingSaveFailed, describeError(error));
      }
    }
    runningRef.current = false;
  };

  const optimistic = () =>
    queueRef.current.reduce(
      (settings, item) => (item.optimistic ? applySettingsPatch(settings, item.patch) : settings),
      confirmedRef.current,
    );

  /** One control changed. A weakening change opens the password confirmation instead. */
  const change = (control: string, patch: SettingsPatch) => {
    setStatus(control, null);
    const confirmed = confirmedRef.current;
    const shown = optimistic();
    if (
      isSecurityWeakeningSettingsChange(confirmed, applySettingsPatch(confirmed, patch)) ||
      isSecurityWeakeningSettingsChange(shown, applySettingsPatch(shown, patch))
    ) {
      setConfirmation({ control, patch });
      return;
    }
    queueRef.current.push({ control, patch, optimistic: true });
    publish();
    void pump();
  };

  /** Saves the waiting weakening change; rejects (dialog stays open) when main refuses. */
  const confirmWeakening = (masterPassword: string) =>
    new Promise<void>((resolve, reject) => {
      if (confirmation === null) {
        resolve();
        return;
      }
      queueRef.current.push({
        ...confirmation,
        masterPassword,
        optimistic: false,
        settle: {
          resolve: () => {
            setConfirmation(null);
            resolve();
          },
          reject,
        },
      });
      publish();
      void pump();
    });

  /** Settings main reports from elsewhere (the app state); ignored while changes are pending. */
  const reset = useCallback((settings: VaultaSettings) => {
    if (queueRef.current.length > 0) return;
    confirmedRef.current = settings;
    setSnapshot({ confirmed: settings, queue: [] });
  }, []);

  const value = snapshot.queue.reduce(
    (settings, item) => (item.optimistic ? applySettingsPatch(settings, item.patch) : settings),
    snapshot.confirmed,
  );

  return {
    /** The settings as shown: confirmed plus the changes still on their way. */
    value,
    confirmed: snapshot.confirmed,
    change,
    statusOf: (control: string): ControlStatus | undefined => statuses[control],
    confirmation,
    confirmWeakening,
    cancelWeakening: () => setConfirmation(null),
    reset,
  };
}
