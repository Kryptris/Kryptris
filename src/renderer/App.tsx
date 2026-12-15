import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useEffect } from 'react';

import { AuthScreen } from './components/AuthScreen';
import { OnboardingModal } from './components/OnboardingModal';
import { ActionHint, Button, FramelessShell, LoadingState, ToastRegion } from './components/ui';
import { VaultWorkspace } from './components/VaultWorkspace';
import { useToasts, useVaultaState } from './hooks/useVaulta';
import { describeError } from './utils';

export function App() {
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

  const toasts = <ToastRegion messages={messages} onDismiss={dismiss} onHoldChange={hold} />;

  if (fatalError) {
    return (
      <>
        <FramelessShell notify={notify}>
          <main className="fatal-screen">
            <span className="fatal-screen__icon" aria-hidden="true">
              <AlertTriangle />
            </span>
            <h1>Kryptris konnte nicht gestartet werden</h1>
            <p>{fatalError.message}</p>
            <ActionHint action={fatalError.action} />
            <Button icon={<RotateCcw />} variant="primary" onClick={() => window.location.reload()}>
              Erneut versuchen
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
      notify('error', 'Einführung konnte nicht abgeschlossen werden', describeError(error));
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
      {toasts}
    </>
  );
}
