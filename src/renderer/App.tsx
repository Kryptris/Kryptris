import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { BROWSER_BRIDGE_AVAILABLE } from '../shared/features.generated';
import { AuthScreen } from './components/AuthScreen';
import { BrowserPairingDialog } from './components/BrowserPairingDialog';
import { OnboardingModal } from './components/OnboardingModal';
import { ActionHint, Button, FramelessShell, LoadingState, ToastRegion } from './components/ui';
import { VaultWorkspace } from './components/VaultWorkspace';
import { useToasts, useVaultaState } from './hooks/useVaulta';
import { useMessages } from './i18n';
import { describeError } from './utils';

export function App() {
  const m = useMessages();
  const { state, applyState, refreshState, patchSettings, fatalError } = useVaultaState();
  const { messages, notify, dismiss, hold } = useToasts();

  useEffect(() => {
    if (state?.settings?.reducedMotion) {
      document.documentElement.dataset.reducedMotion = 'true';
    } else {
      delete document.documentElement.dataset.reducedMotion;
    }
    return () => {
      delete document.documentElement.dataset.reducedMotion;
    };
  }, [state?.settings?.reducedMotion]);

  // ADR 0011: a password change, a factor change, a package import or the switch ends Windows
  // Hello in main, also while another view is open. The pushed state says so; the user learns of
  // it once, here. A lock in between is no such change.
  const helloEnrolled =
    state === null || state.locked ? null : (state.factorStatus.windowsHello?.enrolled ?? null);
  const shownHelloEnrolled = useRef(helloEnrolled);
  const helloDisabled = m.windowsHello.disabled;
  useEffect(() => {
    if (shownHelloEnrolled.current === true && helloEnrolled === false) {
      notify('info', helloDisabled.title, helloDisabled.message);
    }
    shownHelloEnrolled.current = helloEnrolled;
  }, [helloEnrolled, helloDisabled, notify]);

  const toasts = <ToastRegion messages={messages} onDismiss={dismiss} onHoldChange={hold} />;

  if (fatalError) {
    return (
      <>
        <FramelessShell notify={notify}>
          <main className="fatal-screen">
            <span className="fatal-screen__icon" aria-hidden="true">
              <AlertTriangle />
            </span>
            <h1>{m.app.startFailed}</h1>
            <p>{fatalError.message}</p>
            <ActionHint action={fatalError.action} />
            <Button icon={<RotateCcw />} variant="primary" onClick={() => window.location.reload()}>
              {m.common.retry}
            </Button>
          </main>
        </FramelessShell>
        {toasts}
      </>
    );
  }

  if (!state) {
    return (
      <>
        <FramelessShell notify={notify}>
          <main className="frameless-shell__center">
            <LoadingState />
          </main>
        </FramelessShell>
        {toasts}
      </>
    );
  }

  const completeOnboarding = async () => {
    if (!state.settings) return;
    try {
      const settings = await window.vaulta.settings.update({
        settings: { ...state.settings, onboardingCompleted: true },
      });
      patchSettings(settings);
    } catch (error: unknown) {
      notify('error', m.app.onboardingFailed, describeError(error));
      throw error;
    }
  };

  return (
    <>
      {!state.hasProfile || state.locked ? (
        <AuthScreen
          state={state}
          onStateChange={applyState}
          onRefreshState={refreshState}
          notify={notify}
        />
      ) : (
        <VaultWorkspace
          state={state}
          onStateChange={applyState}
          onRefreshState={refreshState}
          onSettingsSaved={patchSettings}
          notify={notify}
        />
      )}
      <OnboardingModal
        open={state.hasProfile && !state.locked && state.settings?.onboardingCompleted === false}
        onComplete={completeOnboarding}
      />
      {BROWSER_BRIDGE_AVAILABLE && state.hasProfile && !state.locked && (
        <BrowserPairingDialog notify={notify} />
      )}
      {toasts}
    </>
  );
}
