import { EyeOff, KeyRound, LockKeyhole } from 'lucide-react';
import { useState } from 'react';

import { useMessages } from '../i18n';
import { Button, InlineNotice, Modal } from './ui';

export function OnboardingModal({
  open,
  onComplete,
}: {
  open: boolean;
  onComplete: () => Promise<void>;
}) {
  const m = useMessages();
  const [busy, setBusy] = useState(false);

  const complete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onComplete();
    } catch {
      // App reports the protected settings-write error; keep this modal open for a retry.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={m.onboarding.title}
      description={m.onboarding.description}
      size="medium"
      onClose={() => void complete()}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={() => void complete()}>
            {m.onboarding.skip}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void complete()}>
            {m.onboarding.start}
          </Button>
        </>
      }
    >
      <ol className="onboarding-steps">
        <li>
          <LockKeyhole aria-hidden="true" />
          <span>
            <strong>{m.onboarding.lockTitle}</strong>
            <small>{m.onboarding.lockHint(`${m.keys.ctrl} + L`)}</small>
          </span>
        </li>
        <li>
          <KeyRound aria-hidden="true" />
          <span>
            <strong>{m.onboarding.recoveryTitle}</strong>
            <small>{m.onboarding.recoveryHint}</small>
          </span>
        </li>
        <li>
          <EyeOff aria-hidden="true" />
          <span>
            <strong>{m.onboarding.privacyTitle}</strong>
            <small>{m.onboarding.privacyHint}</small>
          </span>
        </li>
      </ol>
      <InlineNotice kind="info">
        {m.onboarding.later(m.nav.tools, m.nav.help, m.nav.settings, m.settingsTabs.privacy)}
      </InlineNotice>
    </Modal>
  );
}
