// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/**
 * ADR 0013: the views render in English without German text. Each commit that moves the texts of
 * a view into the catalogues adds that view here.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { AboutDialog, AboutView } from '../../src/renderer/components/AboutView';
import { AuditView, BackupView } from '../../src/renderer/components/BackupAuditViews';
import { BackupRestoreModal } from '../../src/renderer/components/BackupRestoreModal';
import { BackupSkipQuestion } from '../../src/renderer/components/BackupSkipQuestion';
import {
  DataQualityViews,
  type DataQualityViewsProps,
} from '../../src/renderer/components/DataQualityViews';
import { EntryDetailPanel } from '../../src/renderer/components/EntryDetailPanel';
import { EntryEditor } from '../../src/renderer/components/EntryEditor';
import { ErrorBoundary } from '../../src/renderer/components/ErrorBoundary';
import { HelpView } from '../../src/renderer/components/HelpView';
import { OnboardingModal } from '../../src/renderer/components/OnboardingModal';
import {
  BatchToolbar,
  SavedViewManager,
  ShortcutHelp,
  TagManager,
} from '../../src/renderer/components/ProductivityViews';
import { ReportsView, TemplatesView } from '../../src/renderer/components/ReportsTemplatesViews';
import { SecurityView, type SecurityViewProps } from '../../src/renderer/components/SecurityView';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import {
  ExportView,
  ImportView,
  VaultPackageExportPanel,
} from '../../src/renderer/components/TransferViews';
import { ToolsView } from '../../src/renderer/components/ToolsView';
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
import {
  ENTRY_TYPES,
  type AppState,
  type AuditEvent,
  type BreachListStatusDto,
  type DataQualityReportDto,
  type DisplayField,
  type DuplicateScanDto,
  type EntryDetail,
  type EntrySummary,
  type EntryTemplate,
  type ImportCandidate,
  type ImportPreview,
  type IntegrityReportDto,
  type LocalReport,
  type SavedView,
  type SecurityCenterReportDto,
} from '../../src/shared/models';
import { looksGermanInEnglish } from '../unit/german-text';
import {
  createApi,
  deferred,
  entryDetail,
  entrySummary,
  main,
  mainError,
  unlockedState,
} from './helpers/api';

vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  // The experimental banner, the language choice and the unlock factors are on, as in the
  // e2e-flags build.
  return {
    ...actual,
    BUILD_VARIANT: 'experimental',
    LANGUAGE_CHOICE_AVAILABLE: true,
    KEY_UNLOCK_AVAILABLE: true,
    WINDOWS_HELLO_AVAILABLE: true,
  };
});

// The security-key prompts of Windows: a key without a PIN refuses key unlock, a registration
// answers without the hardware-bound mode.
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(async () => {
    throw new DOMException('engine text', 'ConstraintError');
  }),
  startRegistration: vi.fn(async () => ({ clientExtensionResults: {} })),
}));

const SHOWN_ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext'];

/**
 * Every text a user meets in the page: text nodes and the attributes shown or read out. The
 * language picker is left out: it names every language in that language (ADR 0013). `skip` leaves
 * out further parts of the page.
 */
function pageTexts(root: Node = document.body, skip: readonly string[] = []): string[] {
  const texts: string[] = [];
  const skipped = ['.language-picker', ...skip].join(', ');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if ((node instanceof Element ? node : node.parentElement)?.closest(skipped)) {
      continue;
    }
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

function germanTexts(root?: Node, skip?: readonly string[]): string[] {
  return pageTexts(root, skip).filter(looksGermanInEnglish);
}

function Thrower(): never {
  throw new Error('render failed');
}

/** Field labels come from main (ADR 0013, commit 18), tags and notes from the user. */
const ENGLISH_FIELDS: DisplayField[] = [
  {
    path: 'data.username',
    label: 'Username',
    kind: 'text',
    secret: false,
    value: 'lauri',
    copyable: true,
    openable: false,
  },
  {
    path: 'data.password',
    label: 'Password',
    kind: 'secret',
    secret: true,
    copyable: true,
    openable: false,
  },
  {
    path: 'data.pin',
    label: 'PIN',
    kind: 'secret',
    secret: true,
    empty: true,
    copyable: false,
    openable: false,
  },
  {
    path: 'custom.backup',
    label: 'Backed up',
    kind: 'boolean',
    secret: false,
    value: 'true',
    copyable: false,
    openable: false,
  },
];
const ENGLISH_DETAIL: EntryDetail = {
  ...entryDetail,
  tags: ['development'],
  note: 'Hello ![Logo](logo.png)',
  fields: ENGLISH_FIELDS,
  attachments: [
    {
      id: 'attachment-1',
      name: 'scan.txt',
      mediaType: 'text/plain',
      size: 2048,
      sha256: 'synthetic',
      createdAt: '2026-07-14T02:00:00.000Z',
      previewable: true,
    },
  ],
  lifecycle: {
    rotationIntervalDays: 1,
    nextRotationDate: '2026-08-01',
    rotationExcluded: false,
    twoFactorStatus: 'active',
    expiryReminderDate: '2027-01-31',
  },
  totpConfigured: true,
};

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

  it('Einrichtung mit Wiederherstellungsschlüssel', async () => {
    const api = createApi({ ...unlockedState, hasProfile: false, locked: true });
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    vi.mocked(api.setup.begin).mockResolvedValue({
      pendingId: 'pending-1',
      recovery: {
        displayKey: 'ABCD-EFGH-IJKL-MNOP',
        groups: ['ABCD', 'EFGH', 'IJKL', 'MNOP'],
        confirmationIndexes: [0, 2],
      },
    });
    window.vaulta = api;
    render(<App />);

    await screen.findByRole('heading', { name: 'Your secure, local vault' });
    expect(screen.getByLabelText('Name of the first vault')).toHaveValue('Private');
    expect(
      screen.getByText('At least 12 characters. A long passphrase is easier to remember.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore backup' })).toBeInTheDocument();
    const [password, repeated] = [
      screen.getByLabelText('Master password'),
      screen.getByLabelText('Repeat master password'),
    ] as [HTMLElement, HTMLElement];
    fireEvent.change(password, { target: { value: 'short' } });
    fireEvent.change(repeated, { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set up profile securely' }));
    expect(await screen.findByText('The two passwords do not match.')).toBeInTheDocument();
    fireEvent.change(repeated, { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set up profile securely' }));
    expect(
      await screen.findByText('Use at least 12 characters for your master password.'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    fireEvent.change(password, { target: { value: 'a long master password' } });
    fireEvent.change(repeated, { target: { value: 'a long master password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set up profile securely' }));
    await screen.findByRole('heading', { name: 'Save your recovery key' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm key and open Kryptris' }));
    expect(
      await screen.findByText('Confirm all requested groups of the recovery key.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Group 3')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'About Kryptris' }));
    expect(await screen.findByRole('dialog', { name: 'About Kryptris' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Beschädigte Daten', async () => {
    for (const problem of ['profile', 'interrupted-change'] as const) {
      const api = createApi({ ...unlockedState, locked: true, profileDamaged: problem });
      vi.mocked(api.system.getLanguage).mockResolvedValue('en');
      window.vaulta = api;
      render(<App />);

      await screen.findByRole('heading', {
        name:
          problem === 'profile'
            ? 'The local profile is damaged.'
            : 'An interrupted file change cannot be completed.',
      });
      expect(germanTexts()).toEqual([]);
      cleanup();
    }
  });

  it('Entsperren in allen Schritten', async () => {
    const lockedState: AppState = {
      ...unlockedState,
      locked: true,
      restoreRolledBack: true,
      factorStatus: {
        ...unlockedState.factorStatus,
        keyUnlock: true,
        windowsHello: { supported: true, enrolled: true, validUntil: null, paused: 'none' },
      },
    };
    const api = createApi(lockedState);
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    vi.mocked(api.auth.unlock)
      .mockRejectedValueOnce(
        mainError('The master password is wrong.', 'Check it and try again.', 'AUTH_FAILED'),
      )
      .mockResolvedValueOnce({ status: 'totp-required', pendingId: 'pending-totp' });
    vi.mocked(api.auth.beginKeyUnlock).mockRejectedValue(mainError('No key answered.'));
    vi.mocked(api.auth.unlockWithWindowsHello).mockRejectedValue(
      mainError('Windows Hello did not confirm.'),
    );
    window.vaulta = api;
    render(<App />);

    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(
      screen.getByText(
        'The last restore was undone because the restored data could not be fully checked.',
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Kryptris' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The master password is wrong. What you can do: Check it and try again.',
    );
    expect(germanTexts()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Unlock Kryptris' }));
    await screen.findByRole('heading', { name: 'Enter the additional code' });
    expect(screen.getByLabelText('6- or 8-digit TOTP code')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with a security key' }));
    await screen.findByText('No key answered.');
    expect(screen.getByRole('heading', { name: 'Unlock with a security key' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock with the master password' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with Windows Hello' }));
    await screen.findByText('Windows Hello did not confirm.');
    expect(screen.getByRole('heading', { name: 'Unlock with Windows Hello' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock with the master password' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Use the recovery key' }));
    await screen.findByRole('heading', { name: 'Recover profile' });
    fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'KEY' } });
    fireEvent.change(screen.getByLabelText('New master password'), {
      target: { value: 'short' },
    });
    fireEvent.change(screen.getByLabelText('Repeat new master password'), {
      target: { value: 'short' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Recover and set new password' }));
    expect(
      await screen.findByText('The new master password must contain at least 12 characters.'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Backup wiederherstellen und probeweise prüfen', async () => {
    applyLanguage('en');
    const api = createApi(unlockedState);
    const dryRun = deferred<null>();
    vi.mocked(api.backup.dryRun).mockReturnValue(dryRun.promise);
    window.vaulta = api;
    for (const freshProfile of [false, true]) {
      render(
        <BackupRestoreModal
          open
          freshProfile={freshProfile}
          notify={vi.fn()}
          onClose={() => undefined}
          onRestored={() => undefined}
        />,
      );
      expect(screen.getByRole('dialog', { name: 'Restore encrypted backup' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Recovery key' }));
      fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'KEY' } });
      // The hint is part of the label.
      fireEvent.change(screen.getByLabelText(/^New master password/u), {
        target: { value: 'a long master password' },
      });
      fireEvent.change(screen.getByLabelText('Repeat new master password'), {
        target: { value: 'another master password' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Choose backup and check it' }));
      expect(
        await screen.findByText('The two new master passwords do not match.'),
      ).toBeInTheDocument();
      expect(screen.getByText('At least 12 characters')).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      cleanup();
    }

    render(
      <BackupRestoreModal
        open
        mode="dry-run"
        notify={vi.fn()}
        onClose={() => undefined}
        onRestored={() => undefined}
      />,
    );
    expect(
      screen.getByRole('dialog', { name: 'Check encrypted backup in a dry run' }),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText('Master password of the backup for the dry run'), {
      target: { value: 'the backup password' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Choose backup and check it in a dry run' }),
    );
    const requestId = await vi.waitFor(() => {
      const [call] = vi.mocked(api.backup.dryRun).mock.calls;
      if (call === undefined) throw new Error('The dry run has not started yet.');
      return call[0].requestId;
    });
    act(() => {
      main(api).emit('onLocalJobProgress', {
        job: 'backup-dry-run',
        requestId,
        phase: 'semantisch-pruefen',
        completed: 1,
        total: 2,
      });
    });
    expect(
      screen.getByRole('progressbar', {
        name: 'Backup dry run: Checking profile, vaults, attachments and activity log',
      }),
    ).toHaveAttribute('aria-valuetext', '1 of 2 steps completed');
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel dry run' }));
    await act(async () => {
      dryRun.resolve(null);
      await dryRun.promise;
    });
    expect(
      await screen.findByText('Choosing the file for the backup dry run was cancelled.'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Einführung, unbrauchbare Anhänge und Über Kryptris', () => {
    applyLanguage('en');
    const attachment = {
      kind: 'missing' as const,
      vaultName: 'Work',
      entryTitle: null,
      fileName: null,
    };
    render(
      <>
        <OnboardingModal open onComplete={async () => undefined} />
        <BackupSkipQuestion
          items={[attachment]}
          writing={false}
          onCancel={() => undefined}
          onConfirm={() => undefined}
        />
        <BackupSkipQuestion
          items={[attachment, attachment]}
          writing={false}
          onCancel={() => undefined}
          onConfirm={() => undefined}
        />
        <AboutView version="1.2.3" />
        <AboutDialog open version="1.2.3" onClose={() => undefined} />
      </>,
    );

    expect(screen.getByText('Ctrl + L locks at once and closes secret views.')).toBeInTheDocument();
    expect(
      screen.getByText('One attachment is damaged or missing and cannot be backed up:'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('2 attachments are damaged or missing and cannot be backed up:'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Your data is stored in %APPDATA%\\Kryptris.')).toHaveLength(2);
    for (const button of screen.getAllByRole('button', { name: /^Show / })) {
      fireEvent.click(button);
    }
    // The licence and the notices themselves are English originals; only their frame is checked.
    for (const legal of document.querySelectorAll('.legal-text')) legal.textContent = '';
    expect(germanTexts()).toEqual([]);
  });

  it('Einträge: Details, Bearbeiten und Generator', async () => {
    applyLanguage('en');
    const api = createApi(unlockedState);
    vi.mocked(api.totp.getCode).mockResolvedValue({
      code: '123456',
      period: 30,
      remainingSeconds: 1,
    });
    // The strength label and the crack time come from main (ADR 0013, commit 19).
    vi.mocked(api.generator.generate).mockResolvedValue({
      value: 'generated',
      score: 4,
      label: 'Strong',
      crackTime: 'centuries',
    });
    window.vaulta = api;
    const notify = vi.fn();
    const detailProps = {
      favorite: undefined,
      summary: { ...entrySummary, tags: ['development'], securityState: 'warning' as const },
      state: {
        ...unlockedState,
        vaults: [
          unlockedState.vaults[0]!,
          { ...unlockedState.vaults[0]!, id: 'vault-2', name: 'Work' },
        ],
        settings: { ...unlockedState.settings!, requireMasterForReveal: true },
      },
      loading: false,
      error: null,
      canChoose: true,
      focusMode: false,
      notify,
      onEdit: vi.fn(),
      onToggleFavorite: vi.fn(),
      onMoveToTrash: vi.fn(),
      onRestore: vi.fn(),
      onPurge: vi.fn(async () => undefined),
      folders: [
        { id: 'folder-1', name: 'Bank', color: '#25d2c8', createdAt: '2026-07-14T02:00:00.000Z' },
      ],
      actionBusy: false,
      onRunAction: vi.fn(async () => true),
      onRefresh: vi.fn(),
      onBack: vi.fn(),
      onOpenSecurity: vi.fn(),
    };

    // Nothing chosen, loading, and a failed load.
    const { rerender } = render(<EntryDetailPanel {...detailProps} detail={null} />);
    expect(screen.getByText('Choose an entry')).toBeInTheDocument();
    rerender(<EntryDetailPanel {...detailProps} detail={null} loading />);
    expect(screen.getByText('Decrypting entry …')).toBeInTheDocument();
    rerender(
      <EntryDetailPanel
        {...detailProps}
        detail={null}
        loading
        error={{ message: 'The vault file is locked.', action: null, code: null }}
      />,
    );
    expect(screen.getByText('Entry could not be opened')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // A login with every kind of field, a TOTP code, a note, the lifecycle and an attachment.
    render(<EntryDetailPanel {...detailProps} detail={ENGLISH_DETAIL} />);
    expect(await screen.findByLabelText('1 second left')).toBeInTheDocument();
    expect(screen.getByText('Every day · next on 1 Aug 2026')).toBeInTheDocument();
    expect(screen.getByText('[Image removed: Logo]')).toBeInTheDocument();
    expect(screen.getByTitle('Not stored')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder …' }));
    expect(await screen.findByRole('dialog', { name: 'Move to folder' })).toBeInTheDocument();
    expect(
      screen.getByText('“GitHub” will be moved to the folder you choose.'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    render(<EntryDetailPanel {...detailProps} detail={ENGLISH_DETAIL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show Password' }));
    expect(
      await screen.findByText(
        'Confirm your master password. The value is masked again after 30 seconds.',
      ),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    render(<EntryDetailPanel {...detailProps} detail={ENGLISH_DETAIL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy Password' }));
    fireEvent.click(screen.getByRole('button', { name: 'View scan.txt securely' }));
    expect(await screen.findByRole('dialog', { name: 'scan.txt' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    expect(notify).toHaveBeenCalledWith(
      'success',
      'Password copied',
      'The clipboard is cleared automatically.',
    );
    cleanup();

    // The SSH key export with its typed phrase, the Wi-Fi QR code and an entry in the trash.
    render(<EntryDetailPanel {...detailProps} detail={{ ...ENGLISH_DETAIL, type: 'ssh-key' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prepare export' }));
    const exportDialog = await screen.findByRole('dialog', { name: 'Export private key' });
    fireEvent.change(within(exportDialog).getByLabelText('Type EXPORT PRIVATE KEY to confirm'), {
      target: { value: 'export private key' },
    });
    fireEvent.change(within(exportDialog).getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Export unencrypted' }));
    await vi.waitFor(() =>
      expect(api.entries.exportPrivateKey).toHaveBeenCalledWith(
        expect.objectContaining({ confirmation: 'EXPORT PRIVATE KEY' }),
      ),
    );
    cleanup();
    render(<EntryDetailPanel {...detailProps} detail={{ ...ENGLISH_DETAIL, type: 'wifi' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show QR code' }));
    expect(await screen.findByRole('dialog', { name: 'Wi-Fi QR code' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();
    render(
      <EntryDetailPanel
        {...detailProps}
        detail={{ ...ENGLISH_DETAIL, deletedAt: '2026-07-14T02:00:00.000Z' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(
      await screen.findByRole('dialog', { name: 'Delete entry permanently?' }),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // The editor of every type with every section open, then the generator in both modes.
    for (const type of ENTRY_TYPES) {
      render(
        <EntryEditor
          vaultId="vault-1"
          initialType={type}
          knownFolders={[]}
          notify={notify}
          holdRefresh={() => () => undefined}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
      for (const section of screen.queryAllByRole('button', { expanded: false })) {
        fireEvent.click(section);
      }
      if (type === 'identity') fireEvent.click(screen.getByRole('button', { name: 'Add address' }));
      if (type === 'credential') {
        fireEvent.click(screen.getByRole('checkbox', { name: /^Generate TOTP codes/u }));
        fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
        fireEvent.click(screen.getByRole('button', { name: 'Another website' }));
      }
      expect(germanTexts(), type).toEqual([]);
      if (type === 'credential') {
        expect(
          screen.getByText('The entry is then no longer listed under “Rotation due”.'),
        ).toBeInTheDocument();
        expect(
          screen.getByText(
            'This mark does not check with any provider and does not store a new secret.',
          ),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Give the entry a title.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toBeVisible();
        expect(germanTexts()).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
        fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
        const generator = await screen.findByRole('dialog', {
          name: 'Password and passphrase generator',
        });
        expect(await within(generator).findByText('generated')).toBeInTheDocument();
        fireEvent.click(within(generator).getByRole('button', { name: 'Advanced' }));
        expect(germanTexts()).toEqual([]);
        fireEvent.click(within(generator).getByRole('button', { name: 'Passphrase' }));
        // Passphrases take German words in every language (ADR 0013).
        expect(within(generator).getByLabelText('German words: 5')).toBeInTheDocument();
        expect(germanTexts()).toEqual([]);
      }
      cleanup();
    }
  });

  it('Einstellungen: alle Bereiche, die Faktoren und ihre Dialoge', async () => {
    applyLanguage('en');
    const hello = {
      supported: true,
      enrolled: true,
      validUntil: '2099-01-08T10:00:00.000Z',
      paused: 'none',
    } as const;
    const state: AppState = {
      ...unlockedState,
      platform: 'win32',
      trayAvailable: false,
      settings: {
        ...unlockedState.settings!,
        autoLockSeconds: 0,
        trashRetentionDays: 30,
        automaticBackups: false,
      },
      factorStatus: {
        totpEnabled: true,
        recoveryEnabled: true,
        securityKeys: [
          {
            id: 'key-1',
            name: 'Office key',
            createdAt: '2026-07-14T02:00:00.000Z',
            mode: 'prf',
            directUnlock: true,
          },
          {
            id: 'key-2',
            name: 'Spare key',
            createdAt: '2026-07-15T02:00:00.000Z',
            mode: 'prf',
          },
          {
            id: 'key-3',
            name: 'Old key',
            createdAt: '2026-07-16T02:00:00.000Z',
            mode: 'presence',
          },
        ],
        windowsHello: hello,
      },
    };
    const api = createApi(state);
    vi.mocked(api.system.openErrorLog)
      .mockResolvedValueOnce({ empty: false })
      .mockResolvedValueOnce({ empty: true });
    vi.mocked(api.factors.beginTotp).mockResolvedValue({
      setupId: 'totp-1',
      secret: 'SECRET',
      uri: 'otpauth://totp/Kryptris',
      qrDataUrl: 'data:image/png;base64,AA==',
      // Main's explanation (ADR 0013, commit 18): English here.
      explanation: 'An additional local lock.',
    });
    window.vaulta = api;
    const notify = vi.fn();
    const props = {
      notify,
      onRefreshState: vi.fn(async () => undefined),
      onSettingsSaved: vi.fn(),
    };
    const { rerender } = render(<SettingsView state={state} {...props} />);
    const dialogClosed = async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await act(async () => undefined);
    };

    // Security: the lock, the factors with their keys, key unlock and Windows Hello.
    expect(screen.getByRole('heading', { name: 'Access & factors' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '5 minutes (recommended)' })).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Unlock directly with “Office key”' }),
    ).toBeChecked();
    expect(
      screen.getByText(
        'Windows Hello is valid until 8 Jan 2099, 10:00. Each unlock with the master password starts the 7 days again.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^After 7 days without the master password and after 5 /u),
    ).toBeVisible();
    expect(germanTexts()).toEqual([]);

    // The master password change with both refusals.
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    const change = await screen.findByRole('dialog', { name: 'Change master password' });
    fireEvent.change(within(change).getByLabelText('Current master password'), {
      target: { value: 'current' },
    });
    fireEvent.change(within(change).getByLabelText('New master password'), {
      target: { value: 'short' },
    });
    fireEvent.change(within(change).getByLabelText('Repeat new password'), {
      target: { value: 'other' },
    });
    fireEvent.click(within(change).getByRole('button', { name: 'Change password' }));
    expect(await within(change).findByText('The new passwords do not match.')).toBeVisible();
    fireEvent.change(within(change).getByLabelText('Repeat new password'), {
      target: { value: 'short' },
    });
    fireEvent.click(within(change).getByRole('button', { name: 'Change password' }));
    expect(
      await within(change).findByText('The new password must contain at least 12 characters.'),
    ).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();

    // Removing TOTP and a key, replacing the recovery key up to its groups.
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0] as HTMLElement);
    expect(await screen.findByRole('dialog', { name: 'Remove TOTP access lock?' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Old key' }));
    expect(await screen.findByRole('dialog', { name: 'Remove security key?' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    const rotate = await screen.findByRole('dialog', { name: 'Replace recovery key' });
    fireEvent.change(within(rotate).getByLabelText('Type REPLACE to confirm'), {
      target: { value: 'replace' },
    });
    fireEvent.change(within(rotate).getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    fireEvent.click(within(rotate).getByRole('button', { name: 'Show new key' }));
    const save = await screen.findByRole('dialog', { name: 'Save new recovery key' });
    expect(within(save).getByLabelText('Group 1')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(save).getByRole('button', { name: 'Cancel and keep the old key' }));

    // Registering a key: the prefilled name follows the language; Windows answers without PRF.
    fireEvent.click(screen.getByRole('button', { name: 'Register key' }));
    const register = await screen.findByRole('dialog', { name: 'Register security key' });
    expect(within(register).getByLabelText('Display name')).toHaveValue('My security key');
    fireEvent.change(within(register).getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    vi.mocked(api.factors.completeSecurityKey).mockResolvedValueOnce({
      verified: true,
      mode: 'presence',
      warning: null,
    });
    fireEvent.click(within(register).getByRole('button', { name: 'Start registration' }));
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'warning',
        'Key registered as a presence check only',
        undefined,
      ),
    );
    expect(germanTexts()).toEqual([]);

    // Key unlock for a key without a PIN, then Windows Hello's own setup.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unlock directly with “Spare key”' }));
    const keyUnlock = await screen.findByRole('dialog', { name: 'Set up key unlock' });
    fireEvent.change(within(keyUnlock).getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    fireEvent.click(within(keyUnlock).getByRole('button', { name: 'Set up key unlock' }));
    expect(
      await within(keyUnlock).findByText(
        'The security key has no PIN. Set up a PIN for the key first.',
      ),
    ).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    const notEnrolled = { ...hello, enrolled: false, validUntil: null };
    rerender(
      <SettingsView
        state={{ ...state, factorStatus: { ...state.factorStatus, windowsHello: notEnrolled } }}
        {...props}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Quick unlock with Windows Hello' }));
    expect(await screen.findByRole('dialog', { name: 'Set up Windows Hello' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    cleanup();

    // Without factors: setting up TOTP up to the QR code, creating a recovery key.
    const bare: AppState = {
      ...state,
      factorStatus: { totpEnabled: false, recoveryEnabled: false, securityKeys: [] },
    };
    render(<SettingsView state={bare} {...props} />);
    expect(screen.getByText('No FIDO2/WebAuthn security key set up yet.')).toBeVisible();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Set up' })[0] as HTMLElement);
    const totp = await screen.findByRole('dialog', { name: 'Set up TOTP access lock' });
    fireEvent.change(within(totp).getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    fireEvent.click(within(totp).getByRole('button', { name: 'Confirm' }));
    const connect = await screen.findByRole('dialog', { name: 'Connect TOTP app' });
    expect(within(connect).getByRole('img', { name: 'QR code for the TOTP setup' })).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    fireEvent.click(screen.getAllByRole('button', { name: 'Set up' })[1] as HTMLElement);
    const create = await screen.findByRole('dialog', { name: 'Create recovery key' });
    expect(within(create).getByLabelText('Type CREATE to confirm')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    cleanup();

    // Clipboard and privacy screen, backups with the trash and its confirmation, advanced.
    render(<SettingsView state={state} {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Clipboard & privacy screen' }));
    expect(screen.getByLabelText('Clear clipboard after 30 seconds')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'Backups' }));
    const daily = screen.getByLabelText('Daily versions');
    fireEvent.change(daily, { target: { value: '' } });
    fireEvent.blur(daily);
    expect(await screen.findByText(/^Enter a number\. Allowed: /u)).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Empty trash automatically' }), {
      target: { value: '' },
    });
    expect(await screen.findAllByText('Saved')).not.toHaveLength(0);
    expect(germanTexts()).toEqual([]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Empty trash automatically' }), {
      target: { value: '90' },
    });
    expect(
      await screen.findByText(
        'Entries are permanently deleted 90 days after they are moved to the trash.',
      ),
    ).toBeVisible();
    expect(germanTexts()).toEqual([]);
    await dialogClosed();
    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    expect(
      screen.getByText(
        'Only works together with “Start with Windows” and never opens an unlocked vault.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open log' }));
    expect(await screen.findByText('Folder opened')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Open log' }));
    expect(await screen.findByText('The log is empty.')).toBeVisible();
    expect(germanTexts()).toEqual([]);
  });

  it('Arbeitsbereich: Titelleiste, Navigation, Liste, Schnellzugriff und Verwaltung', async () => {
    const entry = { ...entrySummary, subtitle: 'lauri@example.com', tags: ['development'] };
    const entries: EntrySummary[] = [
      entry,
      { ...entry, id: 'entry-2', title: 'Bank', favorite: false, securityState: 'warning' },
      { ...entry, id: 'entry-3', title: 'Mail', favorite: false, securityState: 'critical' },
    ];
    const vault = unlockedState.vaults[0]!;
    const state: AppState = {
      ...unlockedState,
      vaults: [
        { ...vault, name: 'Private', entryCount: 3, deletedCount: 1 },
        { ...vault, id: 'vault-2', name: 'Work', entryCount: 1, deletedCount: 0 },
        { ...vault, id: 'vault-3', name: 'Old', unavailable: 'missing' },
      ],
    };
    const api = createApi(state);
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.search === 'nothing' ? [] : entries,
    );
    // Field labels and tags come from main and the user: English here.
    vi.mocked(api.entries.getDetail).mockResolvedValue(ENGLISH_DETAIL);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([
      { id: 'folder-1', name: 'Bank', color: '#25d2c8', createdAt: '2026-07-14T02:00:00.000Z' },
    ]);
    vi.mocked(api.productivity.listTags).mockResolvedValue([
      { name: 'development', normalizedName: 'development', usageCount: 1 },
    ]);
    vi.mocked(api.security.scan).mockResolvedValue({
      generatedAt: '2026-07-14T02:00:00.000Z',
      score: 50,
      counts: { good: 1, info: 0, warning: 1, critical: 1 },
      findings: [
        {
          id: 'finding-1',
          entryId: 'entry-3',
          entryTitle: 'Mail',
          kind: 'two-factor-missing',
          severity: 'critical',
          title: 'Two-factor',
          recommendation: 'Turn it on.',
        },
      ],
      networkUsed: false,
    });
    window.vaulta = api;
    render(<App />);

    const list = await screen.findByRole('listbox', { name: 'Vault entries' });
    expect(within(list).getByRole('img', { name: 'Security state: Critical' })).toBeVisible();
    expect(
      await screen.findByRole('button', { name: 'Security, 1 entry needs attention' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Lock now\. Automatic lock in / })).toBeVisible();
    expect(germanTexts()).toEqual([]);

    // The vault picker and the vault manager with its delete question.
    fireEvent.click(screen.getByRole('button', { name: 'Choose active vault' }));
    const options = screen.getByRole('listbox', { name: 'Available vaults' });
    expect(within(options).getByRole('option', { name: /^Private/u })).toHaveTextContent(
      '3 entries · 1 in the trash',
    );
    expect(within(options).getByRole('option', { name: /^Work/u })).toHaveTextContent(
      '1 entry · 0 in the trash',
    );
    expect(screen.getByText('2 available')).toBeInTheDocument();
    expect(within(options).getByRole('option', { name: /^Old/u })).toHaveTextContent(
      'The file of this vault is missing. Restore the vault from a verified backup or open the integrity check under “Security”.',
    );
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Manage vaults' }));
    const manager = await screen.findByRole('dialog', { name: 'Manage vaults' });
    // The vault in use carries a status, not an action.
    expect(within(manager).getByText('Active')).toHaveClass('status-pill');
    fireEvent.click(within(manager).getByRole('button', { name: 'New vault' }));
    expect(within(manager).getByLabelText('Vault name')).toBeInTheDocument();
    fireEvent.click(within(manager).getByRole('button', { name: 'Delete Work' }));
    expect(
      await screen.findByText(
        'The vault “Work” and its cryptographic key will be permanently deleted. This cannot be undone.',
      ),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    window.vaulta = api;
    render(<App />);
    await screen.findByRole('listbox', { name: 'Vault entries' });
    // The type, sort and view menus, then the filters with their chips.
    for (const name of ['Type: All types', 'Change sort order', 'View: All entries']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(await screen.findByRole('menu')).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Filter entries' }));
    const filters = await screen.findByRole('dialog', { name: 'Filter' });
    fireEvent.click(within(filters).getByRole('button', { name: 'Critical' }));
    fireEvent.change(within(filters).getByRole('combobox', { name: 'Folders' }), {
      target: { value: 'folder-1' },
    });
    expect(
      await screen.findByRole('button', { name: 'Remove filter Critical' }),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(filters).getByRole('button', { name: 'Save view …' }));
    expect(await screen.findByRole('dialog', { name: 'Save current view' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    window.vaulta = api;
    render(<App />);
    await screen.findByRole('listbox', { name: 'Vault entries' });
    // The folders of the sidebar and the folder manager.
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
    const folders = await screen.findByRole('dialog', { name: 'Manage folders' });
    expect(within(folders).getByLabelText('Folder name')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    window.vaulta = api;
    render(<App />);
    await screen.findByRole('listbox', { name: 'Vault entries' });
    // The quick switcher: frequent commands, found entries with their copy hints, every command.
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const switcher = await screen.findByRole('dialog', { name: 'Quick access' });
    expect(within(switcher).getByRole('group', { name: 'Commands' })).toBeInTheDocument();
    const search = within(switcher).getByRole('combobox');
    fireEvent.change(search, { target: { value: 'Git' } });
    expect(await within(switcher).findByText('Copy password')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    // A failed copy names the failure with the same words as the entry details.
    vi.mocked(api.entries.copy).mockRejectedValueOnce(mainError('The clipboard is busy.'));
    fireEvent.keyDown(search, { key: 'c', ctrlKey: true });
    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.change(search, { target: { value: '>' } });
    expect(within(switcher).getByText('Ctrl+N')).toBeInTheDocument();
    expect(within(switcher).getByRole('option', { name: 'Backup dry run' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    // The commands are found by their words in either language.
    fireEvent.change(search, { target: { value: '>papierkorb' } });
    expect(within(switcher).getByRole('option', { name: 'Trash' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(await within(switcher).findByText('No results.')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    // The Security and Back up & export pages: their titles and tabs.
    fireEvent.change(search, { target: { value: '>' } });
    fireEvent.click(within(switcher).getByRole('option', { name: 'Back up & export' }));
    expect(await screen.findByRole('tab', { name: 'Vault package' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Security, 1 entry needs attention' }));
    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // Empty lists, a search without results, failed loads, focus mode and no vault at all.
    vi.mocked(api.entries.list).mockResolvedValue([]);
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByText('No entries yet')).toBeInTheDocument();
    for (const [section, title] of [
      ['Favourites', 'No favourites yet'],
      ['Trash', 'The trash is empty'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: section }));
      expect(await screen.findByText(title)).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Search vault' }), {
      target: { value: 'nothing' },
    });
    expect(await screen.findByText('No results for “nothing”')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    vi.mocked(api.entries.list).mockRejectedValue(mainError('The vault file is locked.'));
    vi.mocked(api.vaults.listFolders).mockRejectedValue(mainError('The vault file is locked.'));
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByText('Entries could not be loaded')).toBeInTheDocument();
    expect(await screen.findByText('Folders could not be loaded.')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    const focus = createApi({
      ...state,
      settings: { ...unlockedState.settings!, focusMode: true },
    });
    vi.mocked(focus.system.getLanguage).mockResolvedValue('en');
    window.vaulta = focus;
    render(<App />);
    expect(await screen.findByText('Focus mode is on')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    const empty = createApi({ ...unlockedState, activeVaultId: null, vaults: [] });
    vi.mocked(empty.system.getLanguage).mockResolvedValue('en');
    window.vaulta = empty;
    render(<App />);
    expect(await screen.findByText('No vault yet')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });

  it('Sicherheit: Vorsorgewert, Befunde, vertiefende Prüfungen und ihre Dialoge', async () => {
    applyLanguage('en');
    vi.stubGlobal('crypto', { randomUUID: () => 'request-1' });
    const at = '2026-07-14T02:00:00.000Z';
    // Finding titles and recommendations come from main (ADR 0013, commit 18): English here.
    const finding = {
      vaultId: 'vault-1',
      vaultName: 'Work',
      entryTitle: 'Mail',
      title: 'Weak password',
      recommendation: 'Choose a longer password.',
    };
    const center: SecurityCenterReportDto = {
      generatedAt: at,
      score: 42,
      cards: [
        {
          id: 'credentials',
          severity: 'warning',
          findingCodes: ['credential-findings'],
          count: 7,
          calculatedAt: at,
          action: 'review-credentials',
        },
        {
          id: 'recovery',
          severity: 'warning',
          findingCodes: [],
          count: 0,
          calculatedAt: null,
          action: 'test-recovery',
        },
        {
          id: 'kdf',
          severity: 'good',
          findingCodes: [],
          count: 0,
          calculatedAt: at,
          action: 'none',
        },
      ],
      entryFindings: Array.from({ length: 7 }, (_, index) => ({
        ...finding,
        id: `finding-${String(index)}`,
        entryId: `entry-${String(index)}`,
        kind: 'weak' as const,
        severity: 'warning' as const,
      })),
      networkUsed: false,
    };
    const integrity: IntegrityReportDto = {
      reportId: 'report-1',
      generatedAt: at,
      success: false,
      scannedVaults: 1,
      scannedEntries: 12,
      scannedAttachments: 0,
      findings: [
        { id: 'i-1', code: 'attachment-orphan', severity: 'warning', scope: 'attachment' },
      ],
      networkUsed: false,
    };
    const breach: BreachListStatusDto = {
      state: 'ready',
      sourceLabel: 'Sample list',
      sourceDate: '2026-07-01',
      importedAt: at,
      recordCount: 1200,
      corpusSha256: '0'.repeat(64),
      networkUsed: false,
    };
    const scanCenter = deferred<SecurityCenterReportDto>();
    const props = {
      progressEvents: [],
      notify: vi.fn(),
      onScanCenter: vi.fn(() => scanCenter.promise),
      onGetRecoveryReadiness: vi.fn(async () => ({
        state: 'never-tested' as const,
        lastTestedAt: null,
        lastTestSucceeded: null,
        staleAfterDays: 180 as const,
      })),
      onTestRecoveryReadiness: vi
        .fn<SecurityViewProps['onTestRecoveryReadiness']>()
        .mockRejectedValue(mainError('The recovery key is not correct.')),
      onScanIntegrity: vi.fn(async () => integrity),
      onSaveIntegrityReport: vi.fn(async () => true),
      onGetBreachListStatus: vi.fn(async () => breach),
      onImportBreachList: vi.fn(async () => breach),
      onScanBreachList: vi.fn(async () => ({
        generatedAt: at,
        checkedEntries: 12,
        checkedPasswords: 10,
        findings: [
          {
            ...finding,
            id: 'breach-1',
            entryId: 'entry-1',
            entryUpdatedAt: at,
            code: 'known-breached-password' as const,
            severity: 'critical' as const,
          },
        ],
        networkUsed: false as const,
      })),
      onRemoveBreachList: vi.fn(async () => breach),
      onCancel: vi.fn(async () => true),
      onNavigate: vi.fn(),
      onOpenSettings: vi.fn(),
      onOpenEntry: vi.fn(),
    };
    const view = render(<SecurityView {...props} />);

    // The rating runs: its progress, the loading states and the panels without data yet.
    expect(screen.getByText('Preparing the local security rating …')).toBeInTheDocument();
    view.rerender(
      <SecurityView
        {...props}
        progressEvents={[
          {
            requestId: 'request-1',
            job: 'security-center',
            phase: 'entries',
            completed: 3,
            total: 10,
          },
        ]}
      />,
    );
    expect(screen.getByText('Rating the security areas')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    await act(async () => scanCenter.resolve(center));

    expect(await screen.findByLabelText('Local precaution score 42 out of 100')).toBeVisible();
    expect(screen.getByText('Ready for a local check')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Weak, 7 findings' }));
    expect(screen.getByText('5 of 7 findings shown')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(germanTexts()).toEqual([]);

    // The recovery key test, refused by main.
    fireEvent.click(screen.getByRole('button', { name: 'Test key locally' }));
    const recovery = screen.getByRole('dialog', { name: 'Test recovery key' });
    fireEvent.change(within(recovery).getByLabelText('Recovery key'), {
      target: { value: 'KEY' },
    });
    fireEvent.click(within(recovery).getByRole('button', { name: 'Check key locally' }));
    expect(await within(recovery).findByText('Check failed')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(recovery).getByRole('button', { name: 'Cancel' }));

    // The integrity check with a finding, the breach check with an affected entry.
    fireEvent.click(screen.getAllByRole('button', { name: 'Check integrity' }).at(-1)!);
    expect(await screen.findByText('1 technical finding')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save technical report' }));
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Check locally' }));
    expect(await screen.findByText('1 affected entry')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // The import and remove dialogs of the breach list.
    fireEvent.click(screen.getByRole('button', { name: 'Replace list' }));
    expect(screen.getByRole('dialog', { name: 'Import local breach list' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove list' })[0]!);
    expect(screen.getByRole('dialog', { name: 'Remove local breach list?' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    expect(vi.mocked(props.notify).mock.calls.flat().filter(looksGermanInEnglish)).toEqual([]);
    vi.unstubAllGlobals();
  });
  it('Dubletten und Datenqualität: Prüfungen, Zusammenführen, Papierkorb und Korrekturen', async () => {
    applyLanguage('en');
    vi.stubGlobal('crypto', { randomUUID: () => 'request-1' });
    const at = '2026-07-14T02:00:00.000Z';
    // Titles, subtitles and vault names are user data; field labels and the fix preview come from
    // main (ADR 0013, commit 18): English here.
    const side = (entryId: string, title: string, vaultName?: string) => ({
      vaultId: 'vault-1',
      entryId,
      updatedAt: at,
      title,
      subtitle: '',
      ...(vaultName === undefined ? {} : { vaultName }),
    });
    const scan: DuplicateScanDto = {
      activeEntryCount: 8,
      truncated: true,
      candidates: [
        {
          left: side('entry-1', 'Mail', 'Work'),
          right: side('entry-2', ''),
          type: 'credential',
          confidence: 'likely',
          reasons: ['title', 'credential-username', 'credential-password'],
        },
      ],
    };
    const report: DataQualityReportDto = {
      generatedAt: at,
      vaultId: 'vault-1',
      scannedEntries: 8,
      findings: [
        {
          id: 'finding-1',
          code: 'url-needs-normalization',
          severity: 'warning',
          reference: { kind: 'entry', vaultId: 'vault-1', entryId: 'entry-1', updatedAt: at },
          fixCode: 'normalize-url-https-whitespace',
        },
        {
          id: 'finding-2',
          code: 'saved-view-orphan-reference',
          severity: 'info',
          reference: {
            kind: 'saved-view',
            vaultId: 'vault-1',
            savedViewId: 'view-1',
            updatedAt: at,
          },
          fixCode: null,
        },
      ],
      networkUsed: false,
    };
    const scanDuplicates = deferred<DuplicateScanDto>();
    const props: DataQualityViewsProps = {
      tab: 'duplicates',
      progress: null,
      onScanDuplicates: vi.fn(() => scanDuplicates.promise),
      onDescribeMerge: vi.fn(async () => ({
        survivor: side('entry-1', 'Mail'),
        duplicate: side('entry-2', ''),
        type: 'credential' as const,
        scalarFields: [
          {
            field: 'credential.password',
            label: 'Password',
            secret: true,
            survivorPreview: '••••',
            duplicatePreview: '',
          },
        ],
        collectionFields: [
          {
            field: 'credential.websites',
            label: 'Websites',
            survivorCount: 1,
            duplicateCount: 2,
            supportsUnion: true as const,
          },
        ],
        potentialAttachmentDuplicates: 2,
        duplicateDisposition: 'trash' as const,
      })),
      onMerge: vi.fn(async () => ({
        survivor: side('entry-1', 'Mail'),
        duplicate: side('entry-2', ''),
        copiedAttachments: 1,
        deduplicatedAttachments: 2,
      })),
      onTrashCandidate: vi.fn().mockRejectedValue(mainError('The entry was changed meanwhile.')),
      onScanDataQuality: vi.fn(async () => report),
      onPreviewFix: vi.fn(async () => ({
        token: 'token-1',
        findingId: 'finding-1',
        title: 'Standardise web address',
        description: 'Spaces are removed and HTTPS is added.',
        expiresAt: at,
      })),
      onApplyFix: vi.fn(async () => ({ affectedEntryIds: ['entry-1'], savedViewsChanged: 2 })),
      onCancel: vi.fn(async () => true),
      onOpenFinding: vi.fn(),
    };
    const view = render(<DataQualityViews {...props} />);
    expect(screen.getByText('No duplicate check yet')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // The duplicate check runs, with its progress; then its pair, the trash dialog refused by main.
    fireEvent.click(screen.getByRole('button', { name: 'Check for duplicates' }));
    view.rerender(
      <DataQualityViews
        {...props}
        progress={{
          requestId: 'request-1',
          job: 'duplicates',
          phase: 'matching',
          completed: 3,
          total: 10,
        }}
      />,
    );
    expect(screen.getByText('Checking for duplicates')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    await act(async () => scanDuplicates.resolve(scan));
    expect(await screen.findByText('3 reasons given')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Move to trash' })[1]!);
    const trash = screen.getByRole('dialog', { name: 'Move entry to the trash' });
    fireEvent.click(within(trash).getByRole('button', { name: 'Move to trash' }));
    expect(await within(trash).findByText('Move failed')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(trash).getByRole('button', { name: 'Cancel' }));

    // The merge preview with a secret field, a collection and attachments to verify; the result.
    fireEvent.click(screen.getByRole('button', { name: 'Left as main entry' }));
    const merge = await screen.findByRole('dialog', { name: 'Merge duplicates' });
    expect(within(merge).getByText('2 items')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(merge).getByRole('checkbox'));
    fireEvent.click(within(merge).getByRole('button', { name: 'Merge selection' }));
    expect(await screen.findByText('Entries merged')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // The data quality check with its findings, the fix preview and the applied fix.
    view.rerender(<DataQualityViews {...props} tab="data-quality" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check data quality' }));
    expect(await screen.findByText('Web address can be standardised')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Review fix' }));
    const fix = await screen.findByRole('dialog', { name: 'Standardise web address' });
    expect(germanTexts()).toEqual([]);
    fireEvent.click(within(fix).getByRole('button', { name: 'Confirm preview' }));
    expect(await screen.findByText('Fix applied')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    vi.unstubAllGlobals();
  });
  it('Import, Export und Tresor-Paket mit ihren Bestätigungen', async () => {
    applyLanguage('en');
    const at = '2026-07-14T02:00:00.000Z';
    const state = {
      ...unlockedState,
      vaults: [
        { ...unlockedState.vaults[0]!, name: 'Personal', entryCount: 1 },
        { ...unlockedState.vaults[0]!, id: 'vault-2', name: 'Work', entryCount: 1234 },
      ],
    };
    const api = createApi(state);
    vi.mocked(api.transfer.listMappingProfiles).mockRejectedValueOnce(
      mainError('The mapping file is locked.'),
    );
    let drop: ((file: { token: string }) => void) | null = null;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      drop = listener;
      return () => undefined;
    });
    // Titles, user names and the source name are user data; row warnings and errors come from
    // main (ADR 0013, commit 23): English here.
    const candidate = (index: number): ImportCandidate => ({
      sourceIndex: index,
      title: index === 0 ? '' : `Login ${String(index)}`,
      username: index % 2 === 0 ? '' : 'user',
      website: '',
      type: 'credential',
      duplicateOf: index === 1 ? 'entry-1' : null,
      warnings: index === 2 ? ['The website was shortened.'] : [],
      selected: index !== 3,
    });
    const preview: ImportPreview = {
      token: 'token-1',
      format: 'generic-csv',
      sourceName: 'logins.csv',
      candidates: Array.from({ length: 201 }, (_, index) => candidate(index)),
      errors: [
        { row: 4, message: 'The row has no title.' },
        { row: 4, message: 'The row has no password.' },
      ],
      detectedColumns: ['name', 'secret'],
      mapping: {
        title: 'name',
        username: '',
        password: '',
        url: '',
        note: '',
        folder: '',
        tags: '',
      },
    };
    vi.mocked(api.transfer.previewImport).mockResolvedValueOnce(preview);
    vi.mocked(api.transfer.previewVaultPackage).mockResolvedValueOnce({
      token: 'package-1',
      createdAt: at,
      vaultName: 'Personal',
      color: '#25d2c8',
      entryCount: 12,
      attachmentCount: 1,
      includesAttachments: true,
      nameConflict: true,
    });
    window.vaulta = api;
    const notify = vi.fn();
    const props = {
      vaultId: 'vault-1',
      notify,
      onImported: vi.fn(),
      onOpenDuplicates: vi.fn(),
      onPackageImported: vi.fn(),
    };
    render(<ImportView {...props} />);
    expect(await screen.findByRole('heading', { name: 'Import data' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // The package is checked, then imported under the same name, which must be allowed.
    fireEvent.change(screen.getByLabelText(/^Package export password/u), {
      target: { value: 'a long export password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Choose and check package' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Allow the same vault name/u }));
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Import as new vault' }));
    expect(
      await screen.findByRole('button', { name: 'Choose and check package' }),
    ).toBeInTheDocument();

    // The preview with a password column missing, rows main refused and more rows to show.
    fireEvent.click(screen.getByRole('button', { name: 'Choose a file and check it locally' }));
    expect(await screen.findByText('No column is mapped to the password')).toBeInTheDocument();
    expect(screen.getByText('One row will not be imported')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show 1 more row' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    act(() => drop!({ token: 'drop-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save mapping' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encrypt and import selection' }));
    await vi.waitFor(() => expect(props.onImported).toHaveBeenCalled());
    expect(await screen.findByRole('heading', { name: 'Last import' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // The unencrypted export asks for the English phrase.
    render(<ExportView state={state} notify={notify} />);
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^JSON/u }));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'I understand that the file is unencrypted.' }),
    );
    fireEvent.change(screen.getByLabelText('Type EXPORT to confirm'), {
      target: { value: 'export' },
    });
    fireEvent.change(screen.getByLabelText('Master password'), {
      target: { value: 'a long master password' },
    });
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Choose export destination' }));
    await vi.waitFor(() =>
      expect(api.transfer.export).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'json', confirmation: 'EXPORT' }),
      ),
    );
    cleanup();

    // The vault package export, with passwords that differ.
    render(<VaultPackageExportPanel state={state} notify={notify} />);
    const [password, repeat] = screen.getAllByLabelText(/^(?:Export|Repeat export) password/u);
    fireEvent.change(password!, { target: { value: 'a long export password' } });
    fireEvent.change(repeat!, { target: { value: 'another password' } });
    expect(screen.getByText('The two export passwords do not match.')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Work (1,234 entries)' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    expect(notify.mock.calls.flat().filter(looksGermanInEnglish)).toEqual([]);
    expect(notify).toHaveBeenCalledWith(
      'success',
      'Vault package imported',
      '0 entries and 0 attachments were created and encrypted locally.',
    );
  });

  it('Backup-Seite und Aktivitätsprotokoll mit ihren Meldungen', async () => {
    applyLanguage('en');
    const at = '2026-07-14T02:00:00.000Z';
    const api = createApi(unlockedState);
    vi.mocked(api.backup.getHealth)
      .mockRejectedValueOnce(mainError('The backup folder is locked.'))
      .mockResolvedValue({
        targetReachable: true,
        sameDriveWarning: true,
        backupCount: 8,
        unreadableBackupCount: 2,
        totalSize: 4096,
        generations: { daily: 3, weekly: 2, monthly: 1 },
        latestBackup: {
          createdAt: at,
          size: 1024,
          vaultCount: 2,
          attachmentCount: 4,
          automatic: true,
        },
        lastSuccessfulBackupAt: at,
        lastFailure: { occurredAt: at, code: 'UNSAFE_PATH' },
        lastSemanticVerificationAt: null,
      });
    const items = [
      { kind: 'damaged' as const, vaultName: 'Work', entryTitle: 'Mail', fileName: 'a.txt' },
      { kind: 'missing' as const, vaultName: 'Personal', entryTitle: null, fileName: null },
    ];
    const backup = {
      path: 'D:\\b',
      createdAt: at,
      size: 2048,
      vaultCount: 2,
      attachmentCount: 3,
      automatic: false,
    };
    vi.mocked(api.backup.create).mockResolvedValueOnce({
      status: 'needs-confirmation',
      token: 'token-1',
      items,
    });
    vi.mocked(api.backup.createSkipping).mockResolvedValueOnce({
      ...backup,
      skippedAttachments: items,
    });
    vi.mocked(api.backup.dryRun).mockResolvedValueOnce({
      profileId: 'profile',
      createdAt: at,
      fileCount: 4,
      vaultCount: 2,
      attachmentCount: 1,
      automatic: false,
      verifiedAt: at,
      semanticallyVerified: true,
      missingAttachments: 1,
    });
    window.vaulta = api;
    const notify = vi.fn();
    render(
      <BackupView
        state={unlockedState}
        notify={notify}
        onStateChange={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    expect(
      await screen.findByText('Backup status could not be updated', { selector: 'strong' }),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // The status after a retry, then a backup without the two unusable attachments.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Backup destination reachable')).toBeInTheDocument();
    expect(
      screen.getByText('2 existing backups could not be checked as valid Kryptris backups.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The backup destination was refused for security reasons/u),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Back up without these attachments' }),
    );
    expect(await screen.findByText('Backup created. Not included:')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);

    // A dry run whose backup is missing an attachment.
    fireEvent.click(screen.getByRole('button', { name: 'Start dry run' }));
    fireEvent.change(screen.getByLabelText('Master password of the backup for the dry run'), {
      target: { value: 'the backup password' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Choose backup and check it in a dry run' }),
    );
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'warning',
        'Backup checked in a dry run',
        'Dry run passed – 1 attachment is missing from this backup (skipped when it was created).',
      ),
    );
    expect(notify).toHaveBeenCalledWith(
      'warning',
      'Encrypted backup created',
      '2 attachments are not included.',
    );
    cleanup();

    // The activity log with every event type; the summaries are stored text from main.
    const types: AuditEvent['type'][] = [
      'profile-created',
      'unlocked',
      'unlock-failed',
      'locked',
      'vault-created',
      'vault-updated',
      'vault-deleted',
      'entry-created',
      'entry-updated',
      'entry-moved-to-trash',
      'entry-restored',
      'entry-purged',
      'entry-copied-to-vault',
      'entry-moved-to-vault',
      'entries-merged',
      'data-quality-fixed',
      'trash-auto-purged',
      'attachment-added',
      'attachment-exported',
      'private-key-exported',
      'import-completed',
      'export-completed',
      'backup-created',
      'backup-restored',
      'backup-dry-run-completed',
      'import-mapping-profile-updated',
      'vault-package-exported',
      'vault-package-imported',
      'settings-updated',
      'factor-added',
      'factor-removed',
      'key-unlock-enabled',
      'key-unlock-disabled',
      'unlocked-with-key',
      'windows-hello-enabled',
      'windows-hello-disabled',
      'unlocked-with-windows-hello',
      'recovery-rotated',
      'recovery-used',
      'recovery-readiness-succeeded',
      'recovery-readiness-failed',
      'integrity-check-completed',
      'breach-list-imported',
      'breach-list-removed',
      'browser-credentials-handed-over',
    ];
    const events: AuditEvent[] = Array.from({ length: 100 }, (_, index) => ({
      id: `event-${String(index)}`,
      occurredAt: at,
      type: types[index % types.length]!,
      vaultId: null,
      entryId: null,
      summary: `Event ${String(index)}`,
    }));
    vi.mocked(api.audit.list)
      .mockResolvedValueOnce(events)
      .mockRejectedValueOnce(mainError('The activity log is busy.'))
      .mockRejectedValueOnce(mainError('The activity log is damaged.'));
    render(<AuditView notify={notify} />);
    expect(await screen.findAllByText('Login details handed over to a browser')).not.toHaveLength(
      0,
    );
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'error',
        'Activity log could not be loaded',
        expect.anything(),
      ),
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by event type' }), {
      target: { value: 'unlocked' },
    });
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(
      await screen.findByText('Activity log could not be loaded', { selector: 'strong' }),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    vi.mocked(api.audit.list).mockResolvedValueOnce([]);
    render(<AuditView notify={notify} />);
    expect(await screen.findByText('No events')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    expect(
      notify.mock.calls
        .flat()
        .filter((value) => typeof value === 'string' && looksGermanInEnglish(value)),
    ).toEqual([]);
  });

  it('Werkzeuge, Hilfe, Auswahl, Verwaltung, Tastenkürzel, Bericht und Vorlagen', async () => {
    applyLanguage('en');
    const at = '2026-07-14T02:00:00.000Z';
    // The pages that name other places name them as the navigation does.
    render(<ToolsView onOpen={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Tools' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back up & export: Vault package' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Help & privacy' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();
    render(
      <HelpView
        onOpenSettings={vi.fn()}
        onOpenRecovery={vi.fn()}
        onOpenBackups={vi.fn()}
        onOpenAbout={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        'Open Settings › Security › Access & factors, choose “Set up” or “Replace” for the recovery key, and keep the new key, which is shown only once, separate from this device. Do not share it with anyone.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Create backups under Tools › Back up & export › Backup,/u),
    ).toBeVisible();
    expect(screen.getByText('Ctrl + K')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // The selection bar with its menus and dialogs, in the list and in the trash.
    const vault = unlockedState.vaults[0]!;
    const vaults = [vault, { ...vault, id: 'vault-2', name: 'Work' }];
    const batch = (count: number, trashView: boolean) => (
      <BatchToolbar
        selectedCount={count}
        trashView={trashView}
        folders={[{ id: 'folder-1', name: 'Bank', color: '#25d2c8', createdAt: at }]}
        vaults={vaults}
        activeVaultId={vault.id}
        busy={false}
        visibleCount={5}
        onRun={vi.fn(async () => false)}
        onSelectAll={vi.fn()}
        onClear={vi.fn()}
      />
    );
    render(batch(1, false));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    for (const name of ['Move to folder …', 'More']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(await screen.findByRole('menu')).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Tags …' }));
    expect(
      await screen.findByText('The action applies to exactly 1 selected entry.'),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();
    for (const item of ['Remove tags', 'Copy to vault …', 'Move to vault …']) {
      render(batch(3, false));
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: item }));
      expect(
        await screen.findByText('The action applies to exactly 3 selected entries.'),
      ).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      cleanup();
    }
    render(batch(1234, true));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(
      await screen.findByText('Exactly 1,234 entries will be permanently deleted.'),
    ).toBeInTheDocument();
    // The figure to type stays unformatted, exactly as it must be typed.
    expect(screen.getByLabelText('Enter the number (1234)')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // The managers of saved views and tags, empty and filled, and the shortcut list.
    const view = {
      id: 'view-1',
      vaultId: vault.id,
      name: 'Bank',
      filters: {} as SavedView['filters'],
      order: 0,
      createdAt: at,
      updatedAt: at,
      invalidReferences: { folder: false, tags: [] },
    };
    const managers = { onClose: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() };
    for (const views of [[], [view]]) {
      render(<SavedViewManager open views={views} onReorder={vi.fn()} {...managers} />);
      expect(screen.getByRole('dialog', { name: 'Manage saved views' })).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      cleanup();
    }
    for (const tags of [
      [],
      [
        { name: 'work', normalizedName: 'work', usageCount: 1 },
        { name: 'home', normalizedName: 'home', usageCount: 1234 },
      ],
    ]) {
      render(<TagManager open tags={tags} onMerge={vi.fn()} {...managers} />);
      expect(screen.getByRole('dialog', { name: 'Manage tags' })).toBeInTheDocument();
      expect(germanTexts()).toEqual([]);
      cleanup();
    }
    render(<ShortcutHelp open onClose={vi.fn()} />);
    expect(screen.getByText('Shift/Click')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    cleanup();

    // The report: calculating, filled, without entries and unavailable.
    const report: LocalReport = {
      generatedAt: at,
      vaultCount: 2,
      entryCount: 1234,
      favoriteCount: 1,
      trashCount: 0,
      attachmentCount: 2,
      attachmentBytes: 2048,
      typeCounts: Object.fromEntries(
        ENTRY_TYPES.map((type) => [type, 1]),
      ) as LocalReport['typeCounts'],
      security: {
        generatedAt: at,
        score: 87,
        counts: { good: 1, info: 0, warning: 0, critical: 0 },
        findings: [],
        networkUsed: false,
      },
      oldestEntries: [{ ...entrySummary, title: 'Bank' }],
      networkUsed: false,
    };
    const reportProps = { onEnsureReport: vi.fn(), onRefresh: vi.fn(), onOpenEntry: vi.fn() };
    const reportStates: ReadonlyArray<readonly [LocalReport | null, boolean]> = [
      [null, true],
      [report, false],
      [{ ...report, oldestEntries: [] }, true],
      [null, false],
    ];
    for (const [value, loading] of reportStates) {
      render(<ReportsView report={value} loading={loading} {...reportProps} />);
      expect(germanTexts()).toEqual([]);
      cleanup();
    }

    // Templates: a failed load, the list, the editor, saving and deleting with their messages.
    const template = (id: string, fields: number): EntryTemplate => ({
      id,
      name: `Server ${id}`,
      entryType: 'credential',
      fields: Array.from({ length: fields }, (_, index) => ({
        label: `Field ${String(index)}`,
        type: 'text',
        secret: false,
        defaultValue: '',
      })),
      createdAt: at,
      updatedAt: at,
    });
    const api = createApi(unlockedState);
    vi.mocked(api.templates.list)
      .mockRejectedValueOnce(mainError('The template file is locked.'))
      .mockResolvedValue([template('1', 1), template('2', 3)]);
    vi.mocked(api.templates.save)
      .mockResolvedValueOnce(template('3', 0))
      .mockRejectedValueOnce(mainError('The template file is locked.'));
    vi.mocked(api.templates.delete)
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(mainError('The template file is locked.'));
    window.vaulta = api;
    const notify = vi.fn();
    render(<TemplatesView notify={notify} onUseTemplate={vi.fn()} />);
    expect(
      await screen.findByText('Templates could not be loaded', { selector: 'strong' }),
    ).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Logins · 1 field')).toBeInTheDocument();
    expect(screen.getByText('Logins · 3 fields')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'New template' }));
      const editor = await screen.findByRole('dialog', { name: 'Create template' });
      fireEvent.click(within(editor).getByRole('button', { name: 'Add field' }));
      fireEvent.change(within(editor).getByLabelText('Template name'), {
        target: { value: 'Server' },
      });
      expect(germanTexts()).toEqual([]);
      fireEvent.click(within(editor).getByRole('button', { name: 'Save template' }));
      await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(attempt + 1));
    }
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    expect(await screen.findByRole('dialog', { name: 'Edit template' })).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    for (const name of ['Delete Server 1', 'Delete Server 2']) {
      fireEvent.click(await screen.findByRole('button', { name }));
    }
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(4));
    expect(notify).toHaveBeenNthCalledWith(1, 'success', 'Template saved', 'Server 3');
    expect(notify).toHaveBeenNthCalledWith(
      2,
      'error',
      'Template could not be saved',
      expect.anything(),
    );
    expect(notify).toHaveBeenNthCalledWith(3, 'success', 'Template deleted', 'Server 1');
    expect(notify).toHaveBeenNthCalledWith(
      4,
      'error',
      'Template could not be deleted',
      expect.anything(),
    );
    cleanup();

    vi.mocked(api.templates.list).mockResolvedValue([]);
    render(<TemplatesView notify={notify} onUseTemplate={vi.fn()} />);
    expect(await screen.findByText('No templates yet')).toBeInTheDocument();
    expect(germanTexts()).toEqual([]);
  });
});
