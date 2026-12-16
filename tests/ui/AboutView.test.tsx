// @vitest-environment jsdom
/**
 * Über Kryptris (stage 6): version, licence and third-party notices, reachable before and after
 * the unlock, offline and without IPC. The texts are part of the renderer bundle.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import type { AppState } from '../../src/shared/models';
import { countBridgeCalls, createApi, unlockedState } from './helpers/api';
import { goTo, openTool, runCommand } from './helpers/navigation';
import LICENSE from '../../LICENSE?raw';
import NOTICES from '../../THIRD_PARTY_NOTICES.txt?raw';

const lockedState: AppState = { ...unlockedState, locked: true };
const freshState: AppState = { ...unlockedState, hasProfile: false, locked: true, vaults: [] };

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A legal text: one plain text node in a <pre>, never markup or links. */
function expectPlainText(element: HTMLElement, text: string): void {
  expect(element.tagName).toBe('PRE');
  expect(element).toHaveAttribute('tabindex', '0');
  expect(element.childNodes).toHaveLength(1);
  expect(element.firstChild?.nodeType).toBe(Node.TEXT_NODE);
  expect(element.querySelector('*')).toBeNull();
  expect(element.textContent).toBe(text);
}

/** The copy of spec 5, the same before and after the unlock. */
function expectAboutCopy(container: HTMLElement): void {
  const text = container.textContent ?? '';
  expect(text).toContain('Kryptris 1.0.0');
  expect(text).toContain('Lokaler Passwort-Manager für Windows, der vollständig offline arbeitet.');
  expect(text).toContain('Copyright © 2026 Kryptris contributors');
  expect(text).toContain('Deine Daten liegen in %APPDATA%\\Kryptris.');
  expect(text).toContain('GNU General Public License');
  expect(text).toContain('OHNE JEDE GEWÄHRLEISTUNG');
  expect(text).toContain('Rechtsverbindlich ist allein der englische Originaltext.');
  expect(text).toContain('github.com/Kryptris/Kryptris unter dem Tag v1.0.0.');
  expect(text).toContain('OpenSubtitles 2024 über OPUS (ODC-BY)');
  expect(text).toContain('LICENSES.chromium.html');
  expect(text).toContain('LICENSE.electron.txt');
  expect(within(container).queryByRole('link')).toBeNull();
  expect(container.querySelector('a, iframe, img')).toBeNull();
}

describe('Über Kryptris', () => {
  it.each([
    ['mit Profil', lockedState],
    ['ohne Profil', freshState],
  ])(
    'öffnet sich vor dem Entsperren aus der Fußzeile (%s), ohne main zu fragen',
    async (_, state) => {
      const api = createApi(state);
      window.vaulta = api;
      render(<App />);

      const footer = await waitFor(() => {
        const found = document.querySelector<HTMLElement>('.auth-footer');
        if (!found) throw new Error('Fußzeile fehlt');
        return found;
      });
      expect(footer.textContent).toMatch(/^Version 1\.0\.0·Über Kryptris$/u);
      const before = countBridgeCalls(api);

      fireEvent.click(within(footer).getByRole('button', { name: 'Über Kryptris' }));
      const dialog = await screen.findByRole('dialog', { name: 'Über Kryptris' });
      expectAboutCopy(dialog);

      fireEvent.click(within(dialog).getByRole('button', { name: 'Lizenztext anzeigen' }));
      expectPlainText(await within(dialog).findByLabelText('Lizenztext'), LICENSE);
      expect(dialog.textContent).toContain('Version 3, 29 June 2007');

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hinweise anzeigen' }));
      expectPlainText(
        await within(dialog).findByLabelText('Hinweise zu Komponenten Dritter'),
        NOTICES,
      );
      expect(countBridgeCalls(api)).toBe(before);

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    },
  );

  it('steht unter Werkzeuge › Protokoll & Hilfe und zeigt die Hinweise als Text', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    await goTo('Werkzeuge');
    const tools = await screen.findByRole('region', { name: 'Werkzeuge' });
    const group = within(tools).getByRole('region', { name: 'Protokoll & Hilfe' });
    expect(
      within(group).getByText('Version, Lizenz und Hinweise zu verwendeten Komponenten.'),
    ).toBeInTheDocument();
    const before = countBridgeCalls(api);

    await openTool('Über Kryptris');
    const page = await screen.findByRole('region', { name: 'Über Kryptris' });
    expect(within(page).getByRole('heading', { level: 1, name: 'Über Kryptris' })).toBeVisible();
    expectAboutCopy(page);
    const navigation = document.querySelector<HTMLElement>('aside.sidebar')!;
    expect(within(navigation).getByRole('button', { name: 'Werkzeuge' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const show = within(page).getByRole('button', { name: 'Hinweise anzeigen' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(show);
    const notices = await within(page).findByLabelText('Hinweise zu Komponenten Dritter');
    expectPlainText(notices, NOTICES);
    expect(notices.textContent).toContain('@zxcvbn-ts/core@');
    expect(notices.textContent).toContain('react@');
    const hide = within(page).getByRole('button', { name: 'Hinweise ausblenden' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(hide).toHaveAttribute('aria-controls', notices.id);

    fireEvent.click(hide);
    expect(within(page).queryByLabelText('Hinweise zu Komponenten Dritter')).toBeNull();
    expect(countBridgeCalls(api)).toBe(before);
  });

  it('ist über den Schnellzugriff erreichbar', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    await runCommand('Über Kryptris');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Über Kryptris' }),
    ).toBeInTheDocument();
  });

  it('ist am Ende von Hilfe & Datenschutz verlinkt', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    await openTool('Hilfe & Datenschutz');
    const help = await screen.findByRole('region', { name: 'Hilfe & Datenschutz' });
    const buttons = within(help).getAllByRole('button');
    expect(buttons.at(-1)).toHaveAccessibleName('Über Kryptris');
    fireEvent.click(buttons.at(-1)!);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Über Kryptris' }),
    ).toBeInTheDocument();
  });
});
