import { Globe } from 'lucide-react';
import { useState } from 'react';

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
  const [busy, setBusy] = useState(false);

  const change = async (next: Language) => {
    setBusy(true);
    try {
      const state = await window.vaulta.system.setLanguage({ language: next });
      applyLanguage(next);
      onStateChange(state);
      onSaved?.();
    } catch (caught: unknown) {
      onError(describeError(caught));
    } finally {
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
        disabled={busy}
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
