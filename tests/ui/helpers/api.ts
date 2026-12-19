/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * The one bridge mock for renderer tests: createApi builds a window.vaulta that answers like main,
 * keeps a revisioned store and lets a test act as main through main(api).
 */

import { vi } from 'vitest';

import type { IpcErrorObject, VaultaErrorCode } from '../../../src/shared/errors';
import type { VaultaApi } from '../../../src/shared/ipc';
import {
  DEFAULT_SETTINGS,
  type AppState,
  type BrowserBridgeStatusDto,
  type EntryDetail,
  type EntrySummary,
  type SecurityCenterCardId,
  type VaultChangeKind,
  type VaultSummary,
} from '../../../src/shared/models';

export const SECURITY_CENTER_CARD_IDS: SecurityCenterCardId[] = [
  'credentials',
  'data-quality',
  'factors',
  'backup',
  'recovery',
  'kdf',
  'integrity',
  'breach-list',
];

export const EXISTING_PROFILE_SETTINGS = { ...DEFAULT_SETTINGS, onboardingCompleted: true };

export const unlockedState: AppState = {
  hasProfile: true,
  locked: false,
  activeVaultId: 'vault-1',
  vaults: [
    {
      id: 'vault-1',
      name: 'Privat',
      color: '#25d2c8',
      entryCount: 1,
      deletedCount: 0,
      updatedAt: '2026-07-14T02:00:00.000Z',
    },
  ],
  factorStatus: { totpEnabled: false, securityKeys: [], recoveryEnabled: true },
  settings: EXISTING_PROFILE_SETTINGS,
  autoLockAt: '2099-01-01T00:05:00.000Z',
  version: '1.0.0',
  platform: 'win32',
  trayAvailable: true,
};

export const entrySummary: EntrySummary = {
  id: 'entry-1',
  vaultId: 'vault-1',
  type: 'credential',
  title: 'GitHub',
  subtitle: 'lauri@example.de',
  favorite: true,
  tags: ['Entwicklung'],
  folderId: null,
  securityState: 'good',
  updatedAt: '2026-07-14T02:00:00.000Z',
  lastUsedAt: null,
  deletedAt: null,
};

export const entryDetail: EntryDetail = {
  id: 'entry-1',
  vaultId: 'vault-1',
  type: 'credential',
  title: 'GitHub',
  favorite: true,
  tags: ['Entwicklung'],
  folderId: null,
  note: '',
  fields: [
    {
      path: 'data.password',
      label: 'Passwort',
      kind: 'secret',
      secret: true,
      copyable: true,
      openable: false,
    },
  ],
  attachments: [],
  lifecycle: {
    rotationIntervalDays: null,
    nextRotationDate: null,
    rotationExcluded: false,
    twoFactorStatus: 'unknown',
    expiryReminderDate: null,
  },
  totpConfigured: false,
  createdAt: '2026-07-14T02:00:00.000Z',
  updatedAt: '2026-07-14T02:00:00.000Z',
  deletedAt: null,
};

/** The browser bridge switched off, registrable, with nothing connected (ADR 0012). */
export const DISABLED_BROWSER_BRIDGE: BrowserBridgeStatusDto = {
  enabled: false,
  listening: false,
  registration: 'unregistered',
  blocker: null,
  pairings: [],
  handovers: [],
  pairingRequest: null,
};

type EventName = keyof VaultaApi['events'];
type EventListener<Name extends EventName> = Parameters<VaultaApi['events'][Name]>[0];

/** What a test can make the mocked main process do besides answering calls. */
interface MainControl {
  /** Hands an event to every listener that is subscribed to it, as webContents.send does. */
  emit<Name extends EventName>(name: Name, ...payload: Parameters<EventListener<Name>>): void;
  /** Announces a commit with the next revision, for example one no renderer call caused. */
  vaultChanged(vaultId?: string, kind?: VaultChangeKind): void;
  /**
   * Where the event of a call listed in COMMITS arrives: before the reply of that call (default)
   * or after it. Main guarantees neither order. After the reply means in a later task, so a test
   * with faked timers has to run them.
   */
  announceAfterReply: boolean;
}

const mainControls = new WeakMap<VaultaApi, MainControl>();

export function main(api: VaultaApi): MainControl {
  const control = mainControls.get(api);
  if (!control) throw new Error('Diese API stammt nicht aus createApi.');
  return control;
}

/** A rejection as the preload hands it over: a plain object with main's code and action. */
export function mainError(
  message: string,
  action: string | null = null,
  code: VaultaErrorCode = 'INTERNAL',
): IpcErrorObject {
  return { name: 'KryptrisError', code, message, action };
}

/** A bridge call that stays pending until the test settles it. */
export function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

interface Commit {
  kind: VaultChangeKind;
  /** The vault that was written, where it is not `vaultId` of the input or the active vault. */
  vault?: (input: never, result: never) => string;
}

const CONTENT: Commit = { kind: 'content' };
const USAGE: Commit = { kind: 'usage' };
const VIEWS: Commit = { kind: 'views' };

// The calls whose write main announces with a vault-changed event, as its commit choke point and
// the three saved-view writes do.
const COMMITS: Record<string, Commit> = {
  'vaults.create': { kind: 'content', vault: (_input, result: VaultSummary) => result.id },
  'vaults.update': { kind: 'content', vault: (input: { id: string }) => input.id },
  'vaults.createFolder': CONTENT,
  'vaults.updateFolder': CONTENT,
  'vaults.deleteFolder': CONTENT,
  'entries.create': CONTENT,
  'entries.update': CONTENT,
  'entries.moveToTrash': CONTENT,
  'entries.restore': CONTENT,
  'entries.purge': CONTENT,
  'entries.toggleFavorite': CONTENT,
  'entries.reveal': USAGE,
  'entries.copy': USAGE,
  'entries.exportPrivateKey': USAGE,
  'attachments.add': CONTENT,
  'attachments.remove': CONTENT,
  'totp.copy': USAGE,
  'transfer.executeImport': CONTENT,
  'transfer.importVaultPackage': {
    kind: 'content',
    vault: (_input, result: { vaultId: string }) => result.vaultId,
  },
  'productivity.batch': CONTENT,
  'productivity.saveSavedView': VIEWS,
  'productivity.reorderSavedViews': VIEWS,
  'productivity.deleteSavedView': VIEWS,
  'productivity.renameTag': CONTENT,
  'productivity.mergeTags': CONTENT,
  'productivity.deleteTag': CONTENT,
  'quality.mergeDuplicates': CONTENT,
  'quality.applyDataQualityFix': CONTENT,
};

/** Main writes nothing, and announces nothing, when a call changed no entry. */
function changedNothing(result: unknown): boolean {
  // A cancelled file dialog, or a tag no entry carries.
  if (result === null || result === 0) return true;
  if (typeof result !== 'object') return false;
  const counts = result as { affected?: number; imported?: number };
  return counts.affected === 0 || counts.imported === 0;
}

export function createApi(state: AppState): VaultaApi {
  const listeners = new Map<EventName, Set<(...payload: never[]) => void>>();
  const subscribe = <Name extends EventName>(name: Name) =>
    vi.fn((listener: EventListener<Name>) => {
      const subscribed = listeners.get(name) ?? new Set();
      listeners.set(name, subscribed);
      subscribed.add(listener);
      return () => {
        subscribed.delete(listener);
      };
    }) as VaultaApi['events'][Name];
  let revision = 0;
  const control: MainControl = {
    emit: (name, ...payload) => {
      for (const listener of [...(listeners.get(name) ?? [])]) listener(...(payload as never[]));
    },
    vaultChanged: (vaultId = state.activeVaultId ?? 'vault-1', kind = 'content') => {
      revision += 1;
      control.emit('onVaultChanged', { vaultId, revision, kind });
    },
    announceAfterReply: false,
  };
  const api: VaultaApi = {
    system: {
      getState: vi.fn(async () => state),
      lock: vi.fn(async () => undefined),
      clearClipboard: vi.fn(async () => true),
      openErrorLog: vi.fn(async () => ({ empty: false })),
      // German: the tests run in German (ADR 0013); a case that needs English says so.
      getLanguage: vi.fn(async () => 'de' as const),
      setLanguage: vi.fn(async () => state),
    },
    setup: {
      begin: vi.fn(async () => ({ pendingId: 'pending-1', recovery: null })),
      complete: vi.fn(async () => unlockedState),
    },
    auth: {
      unlock: vi.fn(async () => ({ status: 'unlocked' as const })),
      completeTotp: vi.fn(async () => ({ status: 'unlocked' as const })),
      cancelTotp: vi.fn(async () => undefined),
      completeSecurityKey: vi.fn(async () => ({ verified: true, unlocked: true })),
      cancelSecurityKey: vi.fn(async () => undefined),
      beginKeyUnlock: vi.fn(async () => ({
        challengeId: 'key-unlock-1',
        options: { challenge: 'AA', allowCredentials: [] },
        prfSalts: {},
      })),
      completeKeyUnlock: vi.fn(async () => ({ verified: true, unlocked: true })),
      unlockWithWindowsHello: vi.fn(async () => ({ status: 'unlocked' as const })),
      recover: vi.fn(async () => unlockedState),
      changeMasterPassword: vi.fn(async () => undefined),
    },
    vaults: {
      list: vi.fn(async () => state.vaults),
      create: vi.fn(async ({ name, color }) => ({
        id: 'vault-2',
        name,
        color,
        entryCount: 0,
        deletedCount: 0,
        updatedAt: '2026-07-14T02:00:00.000Z',
      })),
      update: vi.fn(async ({ id, name, color }) => ({
        id,
        name,
        color,
        entryCount: 0,
        deletedCount: 0,
        updatedAt: '2026-07-14T02:00:00.000Z',
      })),
      delete: vi.fn(async () => undefined),
      select: vi.fn(async () => undefined),
      listFolders: vi.fn(async () => []),
      createFolder: vi.fn(async ({ name, color }) => ({
        id: 'folder-1',
        name,
        color,
        createdAt: '2026-07-14T02:00:00.000Z',
      })),
      updateFolder: vi.fn(async ({ id, name, color }) => ({
        id,
        name,
        color,
        createdAt: '2026-07-14T02:00:00.000Z',
      })),
      deleteFolder: vi.fn(async () => undefined),
    },
    entries: {
      list: vi.fn(async () => [entrySummary]),
      getDetail: vi.fn(async () => entryDetail),
      getEditModel: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      create: vi.fn(async () => entrySummary),
      update: vi.fn(async () => entrySummary),
      moveToTrash: vi.fn(async () => undefined),
      restore: vi.fn(async () => undefined),
      purge: vi.fn(async () => undefined),
      toggleFavorite: vi.fn(async () => false),
      reveal: vi.fn(async () => 'nicht-protokolliertes-geheimnis'),
      copy: vi.fn(async () => undefined),
      exportPrivateKey: vi.fn(async () => true),
      wifiQr: vi.fn(async () => 'data:image/png;base64,AA=='),
    },
    attachments: {
      add: vi.fn(async () => null),
      remove: vi.fn(async () => undefined),
      export: vi.fn(async () => true),
      preview: vi.fn(async () => ({ kind: 'text' as const, mediaType: 'text/plain', data: '' })),
    },
    generator: {
      generate: vi.fn(async () => ({
        value: 'generated',
        score: 4,
        label: 'Stark',
        crackTime: 'sehr lange',
      })),
    },
    totp: {
      getCode: vi.fn(async () => {
        throw new Error('Kein TOTP');
      }),
      copy: vi.fn(async () => undefined),
      importQr: vi.fn(async () => null),
    },
    security: {
      scan: vi.fn(async () => ({
        generatedAt: '2026-07-14T02:00:00.000Z',
        score: 100,
        counts: { good: 1, info: 0, warning: 0, critical: 0 },
        findings: [],
        networkUsed: false as const,
      })),
      scanCenter: vi.fn(async () => ({
        generatedAt: '2026-07-14T02:00:00.000Z',
        score: 100,
        cards: SECURITY_CENTER_CARD_IDS.map((id) => ({
          id,
          severity: 'good' as const,
          findingCodes: [],
          count: 0,
          calculatedAt: '2026-07-14T02:00:00.000Z',
          action: 'none' as const,
        })),
        entryFindings: [],
        networkUsed: false as const,
      })),
      getRecoveryReadiness: vi.fn(async () => ({
        state: 'ready' as const,
        lastTestedAt: '2026-07-14T02:00:00.000Z',
        lastTestSucceeded: true,
        staleAfterDays: 180,
      })),
      testRecoveryReadiness: vi.fn(async () => ({
        state: 'ready' as const,
        lastTestedAt: '2026-07-14T02:00:00.000Z',
        lastTestSucceeded: true,
        staleAfterDays: 180,
      })),
      scanIntegrity: vi.fn(async () => ({
        reportId: 'integrity-report-1',
        generatedAt: '2026-07-14T02:00:00.000Z',
        success: true,
        scannedVaults: 1,
        scannedEntries: 1,
        scannedAttachments: 0,
        findings: [],
        networkUsed: false as const,
      })),
      saveIntegrityReport: vi.fn(async () => true),
      getBreachListStatus: vi.fn(async () => ({
        state: 'not-configured' as const,
        sourceLabel: null,
        sourceDate: null,
        importedAt: null,
        recordCount: 0,
        corpusSha256: null,
        networkUsed: false as const,
      })),
      importBreachList: vi.fn(async () => null),
      scanBreachList: vi.fn(async () => ({
        generatedAt: '2026-07-14T02:00:00.000Z',
        checkedEntries: 0,
        checkedPasswords: 0,
        findings: [],
        networkUsed: false as const,
      })),
      removeBreachList: vi.fn(async () => ({
        state: 'not-configured' as const,
        sourceLabel: null,
        sourceDate: null,
        importedAt: null,
        recordCount: 0,
        corpusSha256: null,
        networkUsed: false as const,
      })),
    },
    backup: {
      create: vi.fn(async () => null),
      createSkipping: vi.fn(() => Promise.reject(new Error('Keine offene Rückfrage.'))),
      getHealth: vi.fn(async () => ({
        targetReachable: false,
        sameDriveWarning: false,
        backupCount: 0,
        unreadableBackupCount: 0,
        totalSize: 0,
        generations: { daily: 0, weekly: 0, monthly: 0 },
        latestBackup: null,
        lastSuccessfulBackupAt: null,
        lastFailure: null,
        lastSemanticVerificationAt: null,
      })),
      dryRun: vi.fn(async () => null),
      restore: vi.fn(async () => null),
      chooseFolder: vi.fn(async () => null),
    },
    transfer: {
      previewImport: vi.fn(async () => null),
      previewDroppedImport: vi.fn(async () => null),
      onDroppedImport: vi.fn(() => vi.fn()),
      remapImport: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      executeImport: vi.fn(async () => ({
        imported: 0,
        skipped: 0,
        summary: { newEntries: 0, skippedEntries: 0, duplicates: 0, warnings: 0, invalidRows: 0 },
        entryIds: [],
      })),
      listMappingProfiles: vi.fn(async () => []),
      saveMappingProfile: vi.fn(async ({ id, name, mapping }) => ({
        id: id ?? 'mapping-profile-1',
        name,
        mapping,
        updatedAt: '2026-07-14T02:00:00.000Z',
      })),
      removeMappingProfile: vi.fn(async () => true),
      exportVaultPackage: vi.fn(async () => null),
      previewVaultPackage: vi.fn(async () => null),
      importVaultPackage: vi.fn(async () => ({
        vaultId: '00000000-0000-4000-8000-000000000711',
        vaultName: 'Anonymisierter Ziel-Tresor',
        entryCount: 0,
        attachmentCount: 0,
      })),
      export: vi.fn(async () => null),
    },
    audit: { list: vi.fn(async () => []) },
    settings: {
      get: vi.fn(async () => EXISTING_PROFILE_SETTINGS),
      update: vi.fn(async ({ settings }) => settings),
    },
    browser: {
      status: vi.fn(async () => ({ ...DISABLED_BROWSER_BRIDGE })),
      setEnabled: vi.fn(async ({ enabled }) => ({ ...DISABLED_BROWSER_BRIDGE, enabled })),
      confirmReregistration: vi.fn(async () => ({ ...DISABLED_BROWSER_BRIDGE })),
      revoke: vi.fn(async () => ({ ...DISABLED_BROWSER_BRIDGE })),
      resume: vi.fn(async () => ({ ...DISABLED_BROWSER_BRIDGE })),
      answerPairing: vi.fn(async () => undefined),
    },
    factors: {
      status: vi.fn(async () => state.factorStatus),
      beginTotp: vi.fn(async () => ({
        setupId: 'totp-1',
        secret: 'SECRET',
        uri: 'otpauth://totp/Vaulta',
        qrDataUrl: 'data:image/png;base64,AA==',
        explanation: 'Lokale Zusatzsperre',
      })),
      completeTotp: vi.fn(async () => undefined),
      removeTotp: vi.fn(async () => undefined),
      beginSecurityKey: vi.fn(async () => ({ challengeId: 'key-1', options: {}, prfSalt: 'AA' })),
      completeSecurityKey: vi.fn(async () => ({
        verified: true,
        mode: 'prf' as const,
        warning: null,
      })),
      removeSecurityKey: vi.fn(async () => undefined),
      beginKeyUnlock: vi.fn(async () => ({
        enrolmentId: 'key-unlock-enrolment-1',
        first: { options: { challenge: 'AA', allowCredentials: [] }, prfSalt: 'AA' },
        second: { options: { challenge: 'AQ', allowCredentials: [] }, prfSalt: 'AQ' },
      })),
      completeKeyUnlock: vi.fn(async () => undefined),
      disableKeyUnlock: vi.fn(async () => undefined),
      enableWindowsHello: vi.fn(async () => undefined),
      disableWindowsHello: vi.fn(async () => undefined),
      rotateRecovery: vi.fn(async () => ({
        pendingId: 'recovery-rotation-1',
        recovery: {
          displayKey: 'AAAA-BBBB',
          groups: ['AAAA', 'BBBB'],
          confirmationIndexes: [0],
        },
      })),
      completeRecoveryRotation: vi.fn(async () => undefined),
    },
    templates: {
      list: vi.fn(async () => []),
      save: vi.fn(async (template) => ({
        ...template,
        id: template.id ?? 'template-1',
        createdAt: '2026-07-14T02:00:00.000Z',
        updatedAt: '2026-07-14T02:00:00.000Z',
      })),
      delete: vi.fn(async () => undefined),
    },
    reports: {
      generate: vi.fn(async () => ({
        generatedAt: '2026-07-14T02:00:00.000Z',
        vaultCount: 1,
        entryCount: 1,
        favoriteCount: 1,
        trashCount: 0,
        attachmentCount: 0,
        attachmentBytes: 0,
        typeCounts: {
          credential: 1,
          'secure-note': 0,
          'credit-card': 0,
          identity: 0,
          wifi: 0,
          'software-license': 0,
          'ssh-key': 0,
          file: 0,
          custom: 0,
        },
        security: {
          generatedAt: '2026-07-14T02:00:00.000Z',
          score: 100,
          counts: { good: 1, info: 0, warning: 0, critical: 0 },
          findings: [],
          networkUsed: false as const,
        },
        oldestEntries: [],
        networkUsed: false as const,
      })),
    },
    productivity: {
      batch: vi.fn(async ({ entryIds }) => ({ affected: entryIds.length, entryIds })),
      listSavedViews: vi.fn(async () => []),
      saveSavedView: vi.fn(async ({ id, vaultId, name, filters }) => ({
        id: id ?? 'saved-view-1',
        vaultId,
        name,
        filters,
        order: 0,
        createdAt: '2026-07-14T02:00:00.000Z',
        updatedAt: '2026-07-14T02:00:00.000Z',
        invalidReferences: { folder: false, tags: [] },
      })),
      reorderSavedViews: vi.fn(async () => []),
      deleteSavedView: vi.fn(async () => undefined),
      listTags: vi.fn(async () => []),
      renameTag: vi.fn(async () => 0),
      mergeTags: vi.fn(async () => 0),
      deleteTag: vi.fn(async () => 0),
    },
    quality: {
      scanDuplicates: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      describeDuplicateMerge: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      mergeDuplicates: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      scanDataQuality: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      previewDataQualityFix: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      applyDataQualityFix: vi.fn(async () => {
        throw new Error('In diesem Test nicht verwendet');
      }),
      cancelJob: vi.fn(async () => false),
    },
    window: {
      minimize: vi.fn(async () => undefined),
      toggleMaximize: vi.fn(async () => true),
      close: vi.fn(async () => undefined),
    },
    events: {
      onLocked: subscribe('onLocked'),
      onStateChanged: subscribe('onStateChanged'),
      onVaultChanged: subscribe('onVaultChanged'),
      onAutoLockDeadlineChanged: subscribe('onAutoLockDeadlineChanged'),
      onClipboardCleared: subscribe('onClipboardCleared'),
      onBackgroundWarning: subscribe('onBackgroundWarning'),
      onLocalJobProgress: subscribe('onLocalJobProgress'),
      onBrowserPairingRequest: subscribe('onBrowserPairingRequest'),
      onBrowserBridgeChanged: subscribe('onBrowserBridgeChanged'),
    },
  };
  // The mocks stay plain vi.fn, so a test can replace their implementation. The announcement is
  // put around them: after the call succeeded and, unless the test asks otherwise, before its
  // result reaches the renderer.
  for (const [path, commit] of Object.entries(COMMITS)) {
    const [namespace, method] = path.split('.') as [keyof VaultaApi, string];
    const group = api[namespace] as unknown as Record<string, (...args: unknown[]) => unknown>;
    const mock = group[method];
    if (!mock) throw new Error(`COMMITS nennt einen unbekannten Aufruf: ${path}`);
    group[method] = new Proxy(mock, {
      apply: (target, thisArg, args: unknown[]) =>
        Promise.resolve(Reflect.apply(target, thisArg, args)).then((result) => {
          if (changedNothing(result)) return result;
          const input = args[0] as { vaultId?: string } | undefined;
          const vaultId = commit.vault?.(input as never, result as never) ?? input?.vaultId;
          const announce = () => control.vaultChanged(vaultId, commit.kind);
          if (control.announceAfterReply) setTimeout(announce, 0);
          else announce();
          return result;
        }),
    });
  }
  mainControls.set(api, control);
  return api;
}

/** How often the renderer has called main, over all request channels. */
export function countBridgeCalls(api: VaultaApi): number {
  let calls = 0;
  for (const [name, group] of Object.entries(api) as [string, Record<string, unknown>][]) {
    if (name === 'events') continue;
    for (const method of Object.values(group)) {
      if (vi.isMockFunction(method)) calls += method.mock.calls.length;
    }
  }
  return calls;
}
