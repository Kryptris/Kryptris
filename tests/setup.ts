import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

import { setLanguage } from '../src/shared/i18n';

// The language is process state (ADR 0013): a test that switches it must not leak English.
afterEach(() => {
  setLanguage('de');
});
