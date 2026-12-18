import { useCallback, useEffect, useRef, useState } from 'react';

import { LANGUAGE_CHOICE_AVAILABLE } from '../../shared/features.generated';
import { messages, type Language } from '../../shared/i18n';
import type { AppState, VaultaSettings } from '../../shared/models';
import { applyLanguage } from '../i18n';
import type { Notify, ToastMessage } from '../types';
import { describeError, type ErrorDetail } from '../utils';

/**
 * ADR 0013: the language comes before any state, so that the loading text and the fatal screen
 * already use it. If main cannot answer, the page stays German.
 */
async function loadLanguage(): Promise<void> {
  let language: Language = 'de';
  try {
    language = await window.vaulta.system.getLanguage();
  } catch {
    // German, as before the language choice.
  }
  applyLanguage(language);
}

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
    // Without the language choice the page is German and asks for the state at once, as before.
    void (LANGUAGE_CHOICE_AVAILABLE ? loadLanguage().then(pullState) : pullState())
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

const MAX_TOASTS = 3;

/** The texts of the toasts raised here; useToasts has its own `messages`, the toast list. */
const appTexts = () => messages().app;

/** How long a toast stays on its own; null: until the user closes it. */
function toastDuration(message: ToastMessage): number | null {
  // An error, a warning or a message from main stays until the user closes it.
  if (message.kind === 'error' || message.kind === 'warning' || message.persistent) return null;
  if (message.actionButton) return 8000;
  return message.kind === 'success' ? 4000 : 6000;
}

/** Room for one more toast: the oldest success or info goes first, an error or warning last. */
function withRoomForOne(messages: ToastMessage[]): ToastMessage[] {
  if (messages.length < MAX_TOASTS) return messages;
  const transient = messages.findIndex(
    (message) => (message.kind === 'success' || message.kind === 'info') && !message.persistent,
  );
  const dropped = transient === -1 ? 0 : transient;
  return messages.filter((_message, index) => index !== dropped);
}

function sameToast(a: ToastMessage, b: ToastMessage): boolean {
  return (
    a.kind === b.kind &&
    a.title === b.title &&
    a.message === b.message &&
    a.action === b.action &&
    a.actionButton?.label === b.actionButton?.label &&
    // Two undo toasts with the same text undo different things: each keeps its own.
    a.actionButton?.run === b.actionButton?.run
  );
}

interface ToastTimer {
  handle: number | null;
  remaining: number;
  startedAt: number;
}

export function useToasts() {
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  // The list as last committed: notify decides on it synchronously, also twice in one tick.
  const shown = useRef<ToastMessage[]>([]);
  const timers = useRef(new Map<number, ToastTimer>());
  const held = useRef(false);
  const nextId = useRef(1);

  const commit = useCallback((next: ToastMessage[]) => {
    for (const [id, timer] of timers.current) {
      if (next.some((message) => message.id === id)) continue;
      if (timer.handle !== null) window.clearTimeout(timer.handle);
      timers.current.delete(id);
    }
    shown.current = next;
    setMessages(next);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      commit(shown.current.filter((message) => message.id !== id));
    },
    [commit],
  );

  const start = useCallback(
    (id: number, remaining: number) => {
      const handle = window.setTimeout(() => dismiss(id), remaining);
      timers.current.set(id, { handle, remaining, startedAt: Date.now() });
    },
    [dismiss],
  );

  /** Holds every timer while the pointer rests on a toast or focus is inside one. */
  const hold = useCallback(
    (next: boolean) => {
      if (held.current === next) return;
      held.current = next;
      for (const [id, timer] of [...timers.current]) {
        if (next && timer.handle !== null) {
          window.clearTimeout(timer.handle);
          const remaining = Math.max(0, timer.remaining - (Date.now() - timer.startedAt));
          timers.current.set(id, { handle: null, remaining, startedAt: 0 });
        } else if (!next && timer.handle === null) {
          start(id, timer.remaining);
        }
      }
    },
    [start],
  );

  const notify: Notify = useCallback(
    (kind, title, detail, options) => {
      const message = typeof detail === 'string' ? detail : detail?.message;
      const action = typeof detail === 'string' ? null : (detail?.action ?? null);
      const next: ToastMessage = {
        id: nextId.current,
        kind,
        title,
        ...(message ? { message } : {}),
        ...(action ? { action } : {}),
        ...(options?.action ? { actionButton: options.action } : {}),
        ...(options?.persistent ? { persistent: true as const } : {}),
      };
      // The same message twice (e.g. one warning pushed twice) is shown once.
      if (shown.current.some((current) => sameToast(current, next))) return;
      nextId.current += 1;
      commit([...withRoomForOne(shown.current), next]);
      const duration = toastDuration(next);
      if (duration === null) return;
      if (held.current)
        timers.current.set(next.id, { handle: null, remaining: duration, startedAt: 0 });
      else start(next.id, duration);
    },
    [commit, start],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) {
        if (timer.handle !== null) window.clearTimeout(timer.handle);
      }
      pending.clear();
    };
  }, []);

  // A message can name an entry or a vault of the session that ended.
  useEffect(
    () =>
      window.vaulta.events.onLocked(() => {
        commit([]);
      }),
    [commit],
  );

  useEffect(
    () =>
      window.vaulta.events.onClipboardCleared(() => {
        const { title, message } = appTexts().clipboardCleared;
        notify('info', title, message);
      }),
    [notify],
  );

  useEffect(
    () =>
      window.vaulta.events.onBackgroundWarning((warning) => {
        // A calm hint from main (ADR-0009) is shown once only: it waits for the user, too.
        notify(
          warning.tone ?? 'warning',
          warning.title ?? appTexts().backgroundActionFailed,
          { message: warning.message, action: warning.action, code: null },
          { persistent: true },
        );
      }),
    [notify],
  );

  return { messages, notify, dismiss, hold };
}
