import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppState, VaultaSettings } from '../../shared/models';
import type { Notify, ToastMessage } from '../types';
import { describeError, type ErrorDetail } from '../utils';

export function useVaultaState() {
  const [state, setState] = useState<AppState | null>(null);
  const [fatalError, setFatalError] = useState<ErrorDetail | null>(null);
  // Moves with every state main pushes or returns, with the lock and with every pull. A pulled
  // snapshot is used only if it did not move while the request was on the way.
  const signal = useRef(0);

  /** A whole snapshot from main: a push, or what setup, recovery and restore return. */
  const applyState = useCallback((next: AppState) => {
    signal.current += 1;
    setState(next);
  }, []);

  /** Resolves with main's snapshot, or with null if something newer arrived meanwhile. */
  const pullState = useCallback(async (): Promise<AppState | null> => {
    const requested = (signal.current += 1);
    const next = await window.vaulta.system.getState();
    return signal.current === requested ? next : null;
  }, []);

  const refreshState = useCallback(async () => {
    const next = await pullState();
    if (next) setState(next);
  }, [pullState]);

  /** The reply of a settings save. It never brings back the rest of an older state. */
  const patchSettings = useCallback((settings: VaultaSettings) => {
    setState((current) => (current && !current.locked ? { ...current, settings } : current));
  }, []);

  useEffect(() => {
    let active = true;
    void pullState()
      .then((next) => {
        if (active && next) setState(next);
      })
      .catch((error: unknown) => {
        if (active) setFatalError(describeError(error));
      });

    const removeLocked = window.vaulta.events.onLocked(() => {
      signal.current += 1;
      // ADR-0004: nothing of the ended session stays in the renderer, also before main's
      // locked state arrives.
      setState((current) =>
        current
          ? {
              ...current,
              locked: true,
              activeVaultId: null,
              vaults: [],
              settings: null,
              autoLockAt: null,
            }
          : current,
      );
    });
    const removeChanged = window.vaulta.events.onStateChanged(applyState);

    return () => {
      active = false;
      removeLocked();
      removeChanged();
    };
  }, [applyState, pullState]);

  return { state, applyState, refreshState, patchSettings, fatalError };
}

const MAX_TOASTS = 4;

/** Room for one more toast: the oldest success or info goes first, an error or warning last. */
function withRoomForOne(messages: ToastMessage[]): ToastMessage[] {
  if (messages.length < MAX_TOASTS) return messages;
  const transient = messages.findIndex(
    (message) => message.kind === 'success' || message.kind === 'info',
  );
  const dropped = transient === -1 ? 0 : transient;
  return messages.filter((_message, index) => index !== dropped);
}

export function useToasts() {
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setMessages((current) => current.filter((message) => message.id !== id));
  }, []);

  const notify: Notify = useCallback((kind, title, detail) => {
    const id = nextId.current++;
    const message = typeof detail === 'string' ? detail : detail?.message;
    const action = typeof detail === 'string' ? null : (detail?.action ?? null);
    const next: ToastMessage = {
      id,
      kind,
      title,
      ...(message ? { message } : {}),
      ...(action ? { action } : {}),
    };
    setMessages((current) => [...withRoomForOne(current), next]);
    // An error or warning stays until the user closes it.
    if (kind === 'success' || kind === 'info') {
      window.setTimeout(() => {
        setMessages((current) => current.filter((item) => item.id !== id));
      }, 4200);
    }
  }, []);

  // A message can name an entry or a vault of the session that ended.
  useEffect(
    () =>
      window.vaulta.events.onLocked(() => {
        setMessages([]);
      }),
    [],
  );

  useEffect(
    () =>
      window.vaulta.events.onClipboardCleared(() => {
        notify('info', 'Zwischenablage geleert', 'Der von Kryptris kopierte Wert wurde entfernt.');
      }),
    [notify],
  );

  useEffect(
    () =>
      window.vaulta.events.onBackgroundWarning((warning) => {
        notify('warning', 'Hintergrundaktion fehlgeschlagen', { ...warning, code: null });
      }),
    [notify],
  );

  return { messages, notify, dismiss };
}
