// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/**
 * ADR 0013: the views render in English without German text. Each commit that moves the texts of
 * a view into the catalogues adds that view here.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { ErrorBoundary } from '../../src/renderer/components/ErrorBoundary';
import {
  ActionHint,
  BackButton,
  BuildVariantBanner,
  InlineNotice,
  LoadingState,
  Modal,
  PasswordConfirm,
  PasswordMeter,
  SkeletonRows,
} from '../../src/renderer/components/ui';
import { applyLanguage } from '../../src/renderer/i18n';
import {
  describeError,
  describeUnusableAttachment,
  windowsHelloUnavailable,
} from '../../src/renderer/utils';
import type * as FeaturesModule from '../../src/shared/features.generated';
import { looksGermanInEnglish } from '../unit/german-text';
import { createApi, main, mainError, unlockedState } from './helpers/api';

vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  // The experimental banner and the language choice are on, as in the e2e-flags build.
  return { ...actual, BUILD_VARIANT: 'experimental', LANGUAGE_CHOICE_AVAILABLE: true };
});

const SHOWN_ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext'];

/** Every text a user meets in the page: text nodes and the attributes shown or read out. */
function pageTexts(root: Node = document.body): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (node instanceof Element) {
      for (const name of SHOWN_ATTRIBUTES) {
        const value = node.getAttribute(name);
        if (value) texts.push(value);
      }
    } else if (node.textContent?.trim()) {
      texts.push(node.textContent.trim());
    }
  }
  return texts;
}

function germanTexts(root?: Node): string[] {
  return pageTexts(root).filter(looksGermanInEnglish);
}

function Thrower(): never {
  throw new Error('render failed');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.lang = 'de';
  document.title = 'Kryptris';
});

describe('Englische Oberfläche ohne deutsche Texte', () => {
  it('erkennt deutsche Texte auf derselben Seite', async () => {
    // Guards the check itself: the fatal screen in German must be found.
    const api = createApi(unlockedState);
    vi.mocked(api.system.getState).mockRejectedValue(mainError('The profile file is locked.'));
    window.vaulta = api;
    render(<App />);

    await screen.findByRole('heading', { name: 'Kryptris konnte nicht gestartet werden' });
    expect(germanTexts()).toEqual(
      expect.arrayContaining(['Kryptris konnte nicht gestartet werden', 'Fenstersteuerung']),
    );
  });

  it('Startfehler mit Fenstersteuerung und den Meldungen der Toasts', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    vi.mocked(api.system.getState).mockRejectedValue(
      mainError('The profile file is locked.', 'Close other programs, then try again.'),
    );
    vi.mocked(api.window.close).mockRejectedValue(mainError('The window does not respond.'));
    window.vaulta = api;
    render(<App />);

    await screen.findByRole('heading', { name: 'Kryptris could not be started' });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(
      screen.getByText('What you can do: Close other programs, then try again.'),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close Kryptris' }));
    await screen.findByText('Kryptris could not be closed');
    act(() => {
      main(api).emit('onClipboardCleared');
      main(api).emit('onBackgroundWarning', { message: 'A backup failed.', action: null });
    });
    expect(screen.getByText('Clipboard cleared')).toBeInTheDocument();
    expect(screen.getByText('Background action failed')).toBeInTheDocument();

    expect(germanTexts()).toEqual([]);
  });

  it('Laden', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    vi.mocked(api.system.getState).mockReturnValue(new Promise(() => undefined));
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByText('Loading Kryptris …')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Anzeigefehler im Fenster, in einer Ansicht und in einem Dialog', async () => {
    applyLanguage('en');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = createApi(unlockedState);
    vi.mocked(api.system.lock).mockRejectedValue(mainError('Main does not answer.'));
    window.vaulta = api;
    render(
      <>
        <ErrorBoundary variant="window">
          <Thrower />
        </ErrorBoundary>
        <ErrorBoundary variant="panel">
          <Thrower />
        </ErrorBoundary>
        <ErrorBoundary variant="modal">
          <Thrower />
        </ErrorBoundary>
      </>,
    );

    expect(screen.getAllByRole('heading', { name: 'This view could not be shown.' })).toHaveLength(
      3,
    );
    expect(screen.getByRole('dialog', { name: 'Display error' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Lock' })[0] as HTMLElement);
    expect(await screen.findByText('Kryptris could not be locked')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Bausteine: Dialoge, Passwortfelder, Hinweise und Ladezustände', () => {
    applyLanguage('en');
    function Primitives() {
      return (
        <>
          <BuildVariantBanner />
          <LoadingState />
          <SkeletonRows />
          <BackButton onClick={() => undefined} />
          <PasswordMeter password="correcthorse" />
          <ActionHint action="Try again later." />
          <Modal open title="Dialog" onClose={() => undefined}>
            <p>Body</p>
          </Modal>
          <PasswordConfirm
            open
            title="Confirm with the master password"
            description="Kryptris asks for the master password first."
            onClose={() => undefined}
            onConfirm={async () => undefined}
          />
        </>
      );
    }
    render(<Primitives />);

    expect(screen.getByRole('note')).toHaveTextContent('EXPERIMENTAL – not for real data');
    expect(screen.getByRole('meter', { name: 'Password strength 1 of 4' })).toBeInTheDocument();
    expect(screen.getByLabelText('Master password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show value' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Close dialog' })).toHaveLength(2);
    expect(germanTexts()).toEqual([]);
  });

  it('Fehlertexte des Renderers und Gründe für Windows Hello', () => {
    applyLanguage('en');
    const failures = [
      describeError(new Error('A library text')),
      ...['NotAllowedError', 'AbortError', 'InvalidStateError', 'SecurityError'].map((name) =>
        describeError(new DOMException('engine text', name)),
      ),
      describeError({ name: 'WebAuthnError', code: 'ERROR_AUTHENTICATOR_GENERAL_ERROR' }),
      describeError({
        name: 'WebAuthnError',
        code: 'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT',
      }),
    ];
    const hello = (['too-many-attempts', 'expired', 'remote-session', 'none'] as const).map(
      (paused) =>
        windowsHelloUnavailable({ supported: false, enrolled: true, validUntil: null, paused }),
    );
    const attachments = [
      describeUnusableAttachment({
        kind: 'damaged',
        vaultName: 'Work',
        entryTitle: null,
        fileName: null,
      }),
      describeUnusableAttachment({
        kind: 'missing',
        vaultName: 'Work',
        entryTitle: 'Router',
        fileName: null,
      }),
    ];
    render(
      <>
        {failures.map((failure, index) => (
          <InlineNotice key={index} kind="error" detail={failure} />
        ))}
        {[...hello, ...attachments].map((text) => (
          <p key={text}>{text}</p>
        ))}
      </>,
    );

    expect(screen.getByText('An attachment in the vault “Work” (damaged)')).toBeInTheDocument();
    expect(
      screen.getByText('Attachment – “Router” in the vault “Work” (missing)'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });
});
