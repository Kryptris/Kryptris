// @vitest-environment jsdom
/** Stage 7-0: a test build says on every screen that it is not for real data. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AboutView } from '../../src/renderer/components/AboutView';
import { BuildVariantBanner } from '../../src/renderer/components/ui';

const build = vi.hoisted(() => ({ experimental: false }));
vi.mock('../../src/shared/features.generated', () => ({
  // Getters: the mocked module is evaluated once, the cases switch the variant.
  get BUILD_VARIANT() {
    return build.experimental ? 'experimental' : 'release';
  },
  get DATA_DIR_NAME() {
    return build.experimental ? 'Kryptris-Experimentell' : 'Kryptris';
  },
  get PRODUCT_NAME() {
    return build.experimental ? 'Kryptris Experimentell' : 'Kryptris';
  },
}));

afterEach(() => {
  cleanup();
  build.experimental = false;
  document.title = 'Kryptris';
});

describe('Kennzeichnung experimenteller Testbuilds', () => {
  it('zeigt im Release-Build kein Banner und lässt den Fenstertitel', () => {
    document.title = 'Kryptris';
    const { container } = render(<BuildVariantBanner />);
    expect(container).toBeEmptyDOMElement();
    expect(document.title).toBe('Kryptris');
  });

  it('zeigt im experimentellen Build das Banner und den Namen im Fenstertitel', () => {
    build.experimental = true;
    document.title = 'Kryptris';
    render(<BuildVariantBanner />);
    const banner = screen.getByRole('note');
    expect(banner).toHaveTextContent('EXPERIMENTELL – nicht für echte Daten');
    expect(banner).toHaveClass('build-variant-banner');
    // index.html sets "Kryptris"; Electron shows the page title in the taskbar and Alt+Tab.
    expect(document.title).toBe('Kryptris Experimentell');
  });

  it('nennt in „Über Kryptris“ den Datenordner der Variante', () => {
    build.experimental = true;
    const { container } = render(<AboutView version="2.0.0" />);
    expect(container).toHaveTextContent('Deine Daten liegen in %APPDATA%\\Kryptris-Experimentell.');
  });
});
