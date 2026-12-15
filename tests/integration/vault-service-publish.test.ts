import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createDefaultEntryLifecycleMetadata,
  type EntryInput,
  type VaultDocument,
} from '../../src/shared/models';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { AttachmentService } from '../../src/main/services/attachment-service';
import { EntryTransactionService } from '../../src/main/services/entry-transaction-service';
import { ProfileService } from '../../src/main/services/profile-service';
import { VaultService, type VaultCommit } from '../../src/main/services/vault-service';
import { MultiFileTransactionService } from '../../src/main/storage/multi-file-transaction';

const MASTER_PASSWORD = 'Synthetisches-Veröffentlichungs-Masterpasswort!123';
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('VaultService: Veröffentlichung geschriebener Tresordokumente', () => {
  it('setzt den entschlüsselten Cache nur beim Lesen und im einen Veröffentlichungsschritt', async () => {
    const source = await readFile(
      path.resolve(__dirname, '../../src/main/services/vault-service.ts'),
      'utf8',
    );

    // The read-through fill in readVault and publishCommitted.
    expect(source.split('documentCache.set(')).toHaveLength(3);
  });

  it('meldet jeden Schreibweg genau einmal, nachdem das Dokument im Cache steht', async () => {
    const harness = await createHarness();
    const cachedAtCommit: boolean[] = [];
    harness.onCommitted.mockImplementation((commit: VaultCommit) => {
      cachedAtCommit.push(cache(harness.vaults).has(commit.vaultId));
    });

    const created = await harness.vaults.createVault('Zweiter Tresor', '#14b8a6');
    const entry = await harness.vaults.createEntry(harness.vaultId, credential('Bestand'));
    await harness.vaults.mutateVault(
      harness.vaultId,
      (document) => {
        const stored = document.entries.find((candidate) => candidate.id === entry.id);
        if (stored !== undefined) stored.lastUsedAt = new Date().toISOString();
      },
      'usage',
    );
    const document = await harness.vaults.readVault(created.id);
    await harness.vaults.replaceVault({ ...document, name: 'Umbenannt' });
    harness.vaults.installCommittedDocuments([
      await harness.vaults.readVault(harness.vaultId),
      await harness.vaults.readVault(created.id),
    ]);

    expect(harness.onCommitted.mock.calls.map(([commit]) => commit)).toEqual([
      { vaultId: created.id, kind: 'content' },
      // Folders and tags are as before these writes.
      { vaultId: harness.vaultId, kind: 'entries' },
      { vaultId: harness.vaultId, kind: 'usage' },
      { vaultId: created.id, kind: 'entries' },
      { vaultId: harness.vaultId, kind: 'entries' },
      { vaultId: created.id, kind: 'entries' },
    ]);
    expect(cachedAtCommit).toEqual([true, true, true, true, true, true]);
  });

  it('übernimmt übergebene Dokumente ohne zweite Kopie und schützt den Cache vor Aufrufern', async () => {
    const harness = await createHarness();
    const created = await harness.vaults.createVault('Zweiter Tresor', '#14b8a6');
    created.name = 'Vom Aufrufer geändert';
    const entry = await harness.vaults.createEntry(harness.vaultId, credential('Bestand'));
    const returned = await harness.vaults.mutateVault(harness.vaultId, (document) =>
      document.entries.find((candidate) => candidate.id === entry.id),
    );
    if (returned !== undefined) returned.title = 'Vom Aufrufer geändert';
    const replacement = await harness.vaults.readVault(harness.vaultId);
    await harness.vaults.replaceVault(replacement);
    replacement.entries.length = 0;

    expect((await harness.vaults.readVault(created.id)).name).toBe('Zweiter Tresor');
    const stored = (await harness.vaults.readVault(harness.vaultId)).entries;
    expect(stored.map((candidate) => candidate.title)).toEqual(['Bestand']);

    const handedOver = await harness.vaults.readVault(harness.vaultId);
    harness.vaults.installCommittedDocuments([handedOver]);
    expect(cache(harness.vaults).get(harness.vaultId)).toBe(handedOver);
  });

  it('meldet weder Lesen noch das Löschen eines Tresors', async () => {
    const harness = await createHarness();
    const second = await harness.vaults.createVault('Zweiter Tresor', '#14b8a6');
    harness.vaults.clearCachedDocuments();
    harness.onCommitted.mockClear();

    await harness.vaults.readVault(harness.vaultId);
    await harness.vaults.listVaults();
    await harness.vaults.deleteVault(second.id);

    expect(harness.onCommitted).not.toHaveBeenCalled();
  });

  it('behält nach einer Sperre während des Schreibens kein entschlüsseltes Dokument', async () => {
    const harness = await createHarness();
    const entry = await harness.vaults.createEntry(harness.vaultId, credential('Bestand'));
    const write = holdNextWrite(harness.vaults);

    const pending = harness.vaults.toggleFavorite(harness.vaultId, entry.id);
    await write.reached;
    lock(harness);
    write.release();

    await expect(pending).resolves.toBe(true);
    expect(cache(harness.vaults).size).toBe(0);
    // The write itself was durable.
    await harness.profile.unlock(MASTER_PASSWORD);
    const stored = await harness.vaults.readVault(harness.vaultId);
    expect(stored.entries.find((candidate) => candidate.id === entry.id)?.favorite).toBe(true);
  });

  it('behält und meldet nichts, wenn eine Transaktion erst nach der Sperre abschließt', async () => {
    const harness = await createHarness();
    const entry = await harness.vaults.createEntry(harness.vaultId, credential('Bestand'));
    const multiFile = new MultiFileTransactionService({ rootDir: harness.root });
    const execute = multiFile.execute.bind(multiFile);
    // The files are committed; the lock lands before the transaction returns.
    vi.spyOn(multiFile, 'execute').mockImplementation(async (...args) => {
      const result = await execute(...args);
      lock(harness);
      return result;
    });
    const transactions = new EntryTransactionService({
      rootDir: harness.root,
      vaultService: harness.vaults,
      attachmentService: new AttachmentService({
        rootDir: harness.root,
        vaultService: harness.vaults,
      }),
      transactions: multiFile,
    });
    harness.onCommitted.mockClear();

    await transactions.purge(harness.vaultId, (document) => {
      document.entries = document.entries.filter((candidate) => candidate.id !== entry.id);
      return { affected: 1, entryIds: [entry.id], purgedAttachmentIds: [] };
    });

    expect(cache(harness.vaults).size).toBe(0);
    expect(harness.onCommitted).not.toHaveBeenCalled();
    await harness.profile.unlock(MASTER_PASSWORD);
    await expect(harness.vaults.readVault(harness.vaultId)).resolves.toMatchObject({
      entries: [],
    });
  });

  it('meldet Schreibvorgänge der neuen Sitzung, wenn ein alter über Sperre und Entsperren hinweg läuft', async () => {
    const harness = await createHarness();
    const second = await harness.vaults.createVault('Zweiter Tresor', '#14b8a6');
    const old = await harness.vaults.createEntry(harness.vaultId, credential('Alte Sitzung'));
    const sameVault = await harness.vaults.createEntry(harness.vaultId, credential('Neu, gleich'));
    const otherVault = await harness.vaults.createEntry(second.id, credential('Neu, anders'));
    const write = holdNextWrite(harness.vaults);

    const oldWrite = harness.vaults.toggleFavorite(harness.vaultId, old.id);
    await write.reached;
    lock(harness);
    await harness.profile.unlock(MASTER_PASSWORD);
    // The new session reads the vault before the old write lands.
    const before = await harness.vaults.readVault(harness.vaultId);
    expect(before.entries.find((candidate) => candidate.id === old.id)?.favorite).toBe(false);
    harness.onCommitted.mockClear();

    await harness.vaults.toggleFavorite(second.id, otherVault.id);
    // Queued behind the old write of the same vault.
    const newSameVault = harness.vaults.toggleFavorite(harness.vaultId, sameVault.id);
    write.release();
    await oldWrite;
    // The old write neither left its own document nor the earlier read behind.
    expect(cache(harness.vaults).has(harness.vaultId)).toBe(false);
    await newSameVault;

    expect(harness.onCommitted.mock.calls.map(([commit]) => commit)).toEqual([
      { vaultId: second.id, kind: 'entries' },
      // The old session's write is not compared with the new session's documents.
      { vaultId: harness.vaultId, kind: 'content' },
      { vaultId: harness.vaultId, kind: 'entries' },
    ]);
    const after = await harness.vaults.readVault(harness.vaultId);
    expect(after.entries.find((candidate) => candidate.id === old.id)?.favorite).toBe(true);
    expect(after.entries.find((candidate) => candidate.id === sameVault.id)?.favorite).toBe(true);
    expect(cache(harness.vaults).get(harness.vaultId)).toEqual(after);
  });
});

interface Harness {
  root: string;
  profile: ProfileService;
  vaults: VaultService;
  vaultId: string;
  onCommitted: ReturnType<typeof vi.fn<(commit: VaultCommit) => void>>;
}

async function createHarness(): Promise<Harness> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-vault-publish-'));
  roots.push(root);
  const profile = new ProfileService({
    rootDir: root,
    keyDerivation: new KeyDerivationService({
      parameters: {
        algorithm: 'argon2id',
        memorySizeKiB: 64,
        iterations: 1,
        parallelism: 1,
        hashLength: 32,
      },
      allowUnsafeParametersForTests: true,
    }),
  });
  const pending = await profile.beginSetup(MASTER_PASSWORD, false);
  await profile.completeSetup(pending.pendingId, {});
  const onCommitted = vi.fn<(commit: VaultCommit) => void>();
  const vaults = new VaultService({ rootDir: root, profileService: profile, onCommitted });
  const vault = await vaults.createVault('Synthetischer Tresor', '#14b8a6');
  onCommitted.mockClear();
  return { root, profile, vaults, vaultId: vault.id, onCommitted };
}

/** What VaultaController.lock() does to the storage services, in the same order. */
function lock(harness: Harness): void {
  harness.vaults.clearCachedDocuments();
  harness.profile.lock();
}

type WriteVault = (document: VaultDocument, key: Buffer) => Promise<void>;

/** Parks the next vault file write after its key was derived until the test releases it. */
function holdNextWrite(vaults: VaultService): { reached: Promise<void>; release: () => void } {
  const real = (Reflect.get(vaults, 'writeVaultWithKey') as WriteVault).bind(vaults);
  let announceReached: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    announceReached = resolve;
  });
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  Reflect.set(vaults, 'writeVaultWithKey', async (...args: Parameters<WriteVault>) => {
    Reflect.deleteProperty(vaults, 'writeVaultWithKey');
    announceReached();
    await released;
    return real(...args);
  });
  return { reached, release };
}

function cache(vaults: VaultService): Map<string, VaultDocument> {
  return Reflect.get(vaults, 'documentCache') as Map<string, VaultDocument>;
}

function credential(title: string): EntryInput {
  return {
    title,
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    data: {
      type: 'credential',
      value: {
        username: 'synthetik@example.invalid',
        password: 'Eigenes-Synthetik-Geheimnis-3!kW#91',
        websites: ['https://example.invalid'],
        appNames: [],
      },
    },
    lifecycle: createDefaultEntryLifecycleMetadata(),
  };
}
