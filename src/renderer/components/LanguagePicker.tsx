import { Globe } from 'lucide-react';
import { useRef, useState } from 'react';

import { catalogue, LANGUAGES, type Language } from '../../shared/i18n';
import type { AppState } from '../../shared/models';
import { applyLanguage, useLanguage } from '../i18n';
import { describeError, type ErrorDetail } from '../utils';

/** "Sprache / Language" in every language, so that a reader of any of them finds the picker. */
function pickerLabel(): string {
  return LANGUAGES.map((language) => catalogue(language).language.label).join(' / ');
}

/**
 * ADR 0013: the language of the interface, as a native select whose options name each language in
 * itself. Main stores the choice before anything here switches; a failure changes nothing.
 */
export function LanguagePicker({
  className,
  ariaDescribedBy,
  onStateChange,
  onSaved,
  onError,
}: {
  className?: string;
  ariaDescribedBy?: string | undefined;
  onStateChange: (state: AppState) => void;
  onSaved?: () => void;
  onError: (error: ErrorDetail) => void;
}) {
  const language = useLanguage();
  // The select stays enabled while main saves: Chromium moves the focus of a control that becomes
  // disabled to <body>, and a keyboard or screen-reader user would lose their place. A change
  // during the save is ignored; the select is controlled, so it shows the language again.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);

  const change = async (next: Language) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const state = await window.vaulta.system.setLanguage({ language: next });
      applyLanguage(next);
      onStateChange(state);
      onSaved?.();
    } catch (caught: unknown) {
      // Main may have stored and switched before a later step failed: follow main, which the
      // tray and the next start follow as well. A failed question keeps the language as it is.
      const current = await window.vaulta.system.getLanguage().catch(() => null);
      if (current === next) {
        applyLanguage(next);
        onSaved?.();
      } else {
        onError(describeError(caught));
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <label className={['language-picker', className].filter(Boolean).join(' ')}>
      <Globe aria-hidden="true" />
      <select
        aria-label={pickerLabel()}
        aria-describedby={ariaDescribedBy}
        value={language}
        aria-busy={busy}
        onChange={(event) => void change(event.currentTarget.value as Language)}
      >
        {LANGUAGES.map((option) => (
          <option key={option} value={option} lang={option}>
            {catalogue(option).meta.endonym}
          </option>
        ))}
      </select>
    </label>
  );
}
