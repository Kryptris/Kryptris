import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PasswordStrengthModule from '../../src/main/services/password-strength';

const dialogMock = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: dialogMock,
  nativeImage: { createFromPath: vi.fn() },
}));

/** Counts real strength evaluations without changing their result. */
vi.mock('../../src/main/services/password-strength', async (importOriginal) => {
  const original = await importOriginal<typeof PasswordStrengthModule>();
  return { ...original, evaluatePassword: vi.fn(original.evaluatePassword) };
});

import {
  createDefaultEntryLifecycleMetadata,
  type EntryInput,
  type EntryListQuery,
} from '../../src/shared/models';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import type { EntryViewService } from '../../src/main/services/entry-view-service';
import {
  clearPasswordStrengthMemo,
  evaluatePassword,
} from '../../src/main/services/password-strength';
import { ProfileService } from '../../src/main/services/profile-service';
import { SecurityCheckService } from '../../src/main/services/security-check-service';
import { VaultService } from '../../src/main/services/vault-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Eintragsübersicht-Masterpasswort!123';
const SHARED_PASSWORD = 'Geteiltes-Synthetik-Geheimnis-7!xQ#42';
const roots: string[] = [];
const controllers: VaultaController[] = [];

describe('VaultaController: Eintragsübersicht nach dem Speichern', () => {
  beforeEach(() => {
    vi.mocked(evaluatePassword).mockClear();
  });

  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.dispose();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('bildet Dublettenkandidaten ohne Sicherheits-Scan und ohne Passwortbewertung ab', async () => {
    const duplicate = credential('Doppelter Zugang', SHARED_PASSWORD, 'doppelt@example.invalid');
    const harness = await createHarness([duplicate, duplicate]);

    const scan = await harness.controller.scanDuplicates({
      requestId: '00000000-0000-4000-8000-000000000401',
      vaultId: harness.vaultId,
    });
    const candidate = scan.candidates[0];
    if (candidate === undefined) throw new Error('Es wurde kein Dublettenkandidat gefunden.');
    const description = await harness.controller.describeDuplicateMerge({
      survivor: reference(candidate.left),
      duplicate: reference(candidate.right),
    });

    expect(candidate.left).toMatchObject({
      title: 'Doppelter Zugang',
      subtitle: 'doppelt@example.invalid',
    });
    expect(candidate.right).toMatchObject({
      title: 'Doppelter Zugang',
      subtitle: 'doppelt@example.invalid',
    });
    expect(description.survivor).toMatchObject({
      title: 'Doppelter Zugang',
      subtitle: 'doppelt@example.invalid',
    });
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.scanAsync).not.toHaveBeenCalled();
    expect(evaluatePassword).not.toHaveBeenCalled();
    expect(privateSecurityReports(harness.entryViews).size).toBe(0);
  });

  it('meldet nach dem Anlegen die Wiederverwendung und lässt die Folgeliste im Cache', async () => {
    const harness = await createHarness([
      credential('Bestand A', SHARED_PASSWORD),
      credential('Bestand B', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
    ]);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    vi.mocked(evaluatePassword).mockClear();

    const created = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credential('Neu mit altem Passwort', SHARED_PASSWORD),
    });

    expect(created).toMatchObject({ title: 'Neu mit altem Passwort', securityState: 'critical' });
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    expect(harness.scanAsync.mock.calls[1]?.[0]).toHaveLength(3);
    expect(evaluatePassword).toHaveBeenCalledTimes(3);

    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));

    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    expect(evaluatePassword).toHaveBeenCalledTimes(3);
    expect(listed.find((entry) => entry.id === created.id)).toEqual(created);
    expect(listed.find((entry) => entry.title === 'Bestand A')?.securityState).toBe('critical');
  });

  it('berechnet nach einer Titeländerung den Tresorbericht genau einmal', async () => {
    const harness = await createHarness([
      credential('Bestand A', SHARED_PASSWORD),
      credential('Bestand B', SHARED_PASSWORD),
      credential('Bestand C', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
    ]);
    const before = await harness.controller.listEntries(listQuery(harness.vaultId));
    const target = before.find((entry) => entry.title === 'Bestand A');
    if (target === undefined) throw new Error('Der Bestandseintrag fehlt.');
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    vi.mocked(evaluatePassword).mockClear();

    const updated = await harness.controller.updateEntry({
      vaultId: harness.vaultId,
      entryId: target.id,
      entry: credential('Bestand A umbenannt', SHARED_PASSWORD),
    });

    expect(updated).toMatchObject({
      id: target.id,
      title: 'Bestand A umbenannt',
      securityState: 'critical',
    });
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    expect(evaluatePassword).toHaveBeenCalledTimes(3);

    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));

    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    expect(evaluatePassword).toHaveBeenCalledTimes(3);
    expect(listed.find((entry) => entry.id === target.id)).toEqual(updated);
  });

  it('fasst einen geänderten Papierkorb-Eintrag zusammen, ohne den Tresorbericht zu ersetzen', async () => {
    const harness = await createHarness([
      credential('Aktiv', SHARED_PASSWORD),
      credential('Im Papierkorb', SHARED_PASSWORD),
    ]);
    const before = await harness.controller.listEntries(listQuery(harness.vaultId));
    const trashed = before.find((entry) => entry.title === 'Im Papierkorb');
    if (trashed === undefined) throw new Error('Der Papierkorb-Eintrag fehlt.');
    await harness.vaults.moveEntryToTrash(harness.vaultId, trashed.id);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);

    const updated = await harness.controller.updateEntry({
      vaultId: harness.vaultId,
      entryId: trashed.id,
      entry: credential('Im Papierkorb umbenannt', SHARED_PASSWORD),
    });

    expect(updated).toMatchObject({ title: 'Im Papierkorb umbenannt', securityState: 'good' });
    expect(updated.deletedAt).not.toBeNull();
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    await expect(
      harness.controller.listEntries({ ...listQuery(harness.vaultId), view: 'trash' }),
    ).resolves.toEqual([updated]);
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
  });

  it('bewertet gegen den aktuellen Tresor, wenn vor dem Bericht eine weitere Änderung committet', async () => {
    const harness = await createHarness([
      credential('Bestand', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
    ]);
    harness.audit.record.mockImplementationOnce(async () => {
      await harness.vaults.createEntry(
        harness.vaultId,
        credential('Gleichzeitig angelegt', SHARED_PASSWORD),
      );
    });

    const created = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credential('Neu', SHARED_PASSWORD),
    });

    expect(created).toMatchObject({ title: 'Neu', securityState: 'critical' });
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    expect(harness.scanAsync.mock.calls[0]?.[0]).toHaveLength(3);
    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    expect(listed.find((entry) => entry.id === created.id)).toEqual(created);
  });

  it('gibt nach einer Sperre während des Berichts nichts zurück und behält keinen Bericht', async () => {
    // More entries than one scanner batch, so an unchecked scan would not stop by itself.
    const harness = await createHarness(
      Array.from({ length: 12 }, (_, index) =>
        credential(`Bestand ${index}`, `Synthetik-Geheimnis-${index}!kW#91`),
      ),
    );
    const gate = holdNextScan(harness);

    const pending = harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credential('Vor der Sperre gespeichert', SHARED_PASSWORD),
    });
    await gate.started;
    await harness.controller.lock();
    vi.mocked(evaluatePassword).mockClear();
    gate.release();

    await expect(pending).rejects.toMatchObject({ code: 'LOCKED' });
    // The scan released after the lock must not rate a single password.
    expect(evaluatePassword).not.toHaveBeenCalled();
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    expect(privateSecurityReports(harness.entryViews).size).toBe(0);
    // The save itself was durable before the lock.
    await harness.profile.unlock(MASTER_PASSWORD);
    const stored = await harness.vaults.readVault(harness.vaultId);
    expect(stored.entries.map((entry) => entry.title)).toContain('Vor der Sperre gespeichert');
  });

  it('meldet einen gespeicherten Eintrag nicht als Fehler, wenn der Bericht währenddessen verworfen wird', async () => {
    const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
    const gate = holdNextScan(harness);

    const pending = harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credential('Trotz Invalidierung gespeichert', SHARED_PASSWORD),
    });
    await gate.started;
    harness.entryViews.clearCaches();
    gate.release();

    await expect(pending).resolves.toMatchObject({
      title: 'Trotz Invalidierung gespeichert',
      securityState: 'critical',
    });
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'der Tresorbericht scheitert',
      (harness: Harness) => {
        harness.scanAsync.mockRejectedValueOnce(new Error('Synthetischer Scanner-Fehler'));
      },
    ],
    [
      'der Tresor danach nicht lesbar ist',
      (harness: Harness) => {
        // The audit record is written between the committed save and the summary.
        harness.audit.record.mockImplementationOnce(() => {
          vi.spyOn(harness.vaults, 'readVault').mockRejectedValueOnce(
            new Error('Synthetischer Lesefehler'),
          );
          return Promise.resolve();
        });
      },
    ],
  ])(
    'meldet einen gespeicherten Eintrag nicht als Fehler, wenn %s',
    async (_name, breakSummary) => {
      const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
      breakSummary(harness);

      const created = await harness.controller.createEntry({
        vaultId: harness.vaultId,
        entry: credential('Gespeichert trotz Fehler', SHARED_PASSWORD),
      });

      // Rated on its own: the reuse with the other entry is not known yet.
      expect(created).toMatchObject({ title: 'Gespeichert trotz Fehler', securityState: 'info' });
      const stored = await harness.vaults.readVault(harness.vaultId);
      expect(
        stored.entries.filter((entry) => entry.title === 'Gespeichert trotz Fehler'),
      ).toHaveLength(1);
      const listed = await harness.controller.listEntries(listQuery(harness.vaultId));
      expect(listed.find((entry) => entry.id === created.id)).toEqual({
        ...created,
        securityState: 'critical',
      });
    },
  );
});

describe('VaultaController: Passwortstärke-Memo', () => {
  // Counts the evaluations that actually reach zxcvbn, past the memo.
  const evaluate = Reflect.get(ZxcvbnFactory.prototype, 'check');
  const check = vi.spyOn(ZxcvbnFactory.prototype, 'check');

  beforeEach(() => {
    clearPasswordStrengthMemo();
    check.mockClear();
  });

  afterEach(async () => {
    check.mockReset();
    for (const controller of controllers.splice(0)) controller.dispose();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('bewertet nach einer Metadatenänderung kein Passwort erneut', async () => {
    const harness = await createHarness([
      credential('Bestand A', SHARED_PASSWORD),
      credential('Bestand B', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
      credential('Bestand C', 'Weiteres-Synthetik-Geheimnis-5!pT#27'),
    ]);
    const before = await harness.controller.listEntries(listQuery(harness.vaultId));
    const target = before.find((entry) => entry.title === 'Bestand A');
    if (target === undefined) throw new Error('Der Bestandseintrag fehlt.');
    expect(check).toHaveBeenCalledTimes(3);

    await harness.controller.updateEntry({
      vaultId: harness.vaultId,
      entryId: target.id,
      entry: { ...credential('Bestand A', SHARED_PASSWORD), favorite: true },
    });
    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));

    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledTimes(3);
    expect(listed.map((entry) => entry.securityState)).toEqual(
      before.map((entry) => entry.securityState),
    );
  });

  it.each([
    ['beim Sperren', (controller: VaultaController) => controller.lock()],
    ['beim Beenden', (controller: VaultaController) => Promise.resolve(controller.dispose())],
  ])('verwirft das Memo %s', async (_name, leave) => {
    const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    expect(check).toHaveBeenCalledTimes(2);

    await leave(harness.controller);

    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('sperrt eine Sitzung wieder, die sich vor die Wiederherstellung geschoben hat', async () => {
    const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
    dialogMock.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: ['synthetisch.vaulta-backup'],
    });
    dialogMock.showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false });
    const restoreBackup = vi.fn(() => {
      // Nothing may be authenticated while the profile on disk is replaced.
      expect(authentication.getState()).toBe('locked');
      return Promise.resolve();
    });
    Reflect.set(harness.controller, 'backups', {
      inspectBackup: () => Promise.resolve(),
      restoreBackup,
    });
    const authentication = Reflect.get(harness.controller, 'authentication') as {
      begin(): number;
      complete(profileUnlocked: boolean, epoch: number): void;
      getState(): string;
    };
    // Holds the state broadcast of the lock that precedes the restore.
    let announceLock: () => void = () => undefined;
    const lockBroadcast = new Promise<void>((resolve) => {
      announceLock = resolve;
    });
    let releaseBroadcast: () => void = () => undefined;
    const broadcastReleased = new Promise<void>((resolve) => {
      releaseBroadcast = resolve;
    });
    const emitState = vi
      .fn(() => Promise.resolve({}))
      .mockImplementationOnce(async () => {
        announceLock();
        await broadcastReleased;
        return {};
      });
    Reflect.set(harness.controller, 'emitState', emitState);

    const restore = harness.controller.restoreBackup({
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    await lockBroadcast;
    // Stand-in for controller.unlock(): the same queue and the same gate transitions.
    const operations = Reflect.get(harness.controller, 'authenticationOperations') as {
      run<T>(operation: () => Promise<T>): Promise<T>;
    };
    await operations.run(async () => {
      const epoch = authentication.begin();
      await harness.profile.unlock(MASTER_PASSWORD);
      authentication.complete(true, epoch);
    });
    await harness.controller.listEntries(listQuery(harness.vaultId));
    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    expect(check).toHaveBeenCalledTimes(2);
    releaseBroadcast();
    await restore;

    expect(restoreBackup).toHaveBeenCalledTimes(1);
    expect(authentication.getState()).toBe('locked');
    expect(harness.profile.isUnlocked()).toBe(false);
    expect(privateSecurityReports(harness.entryViews).size).toBe(0);
    expect((Reflect.get(harness.vaults, 'documentCache') as Map<string, unknown>).size).toBe(0);
    evaluatePassword(SHARED_PASSWORD, ['Bestand']);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['Sicherheitscheck', (harness: Harness) => harness.controller.scanSecurity()],
    [
      'Sicherheitscheck eines Tresors',
      (harness: Harness) => harness.controller.scanSecurity(harness.vaultId),
    ],
    ['Bericht', (harness: Harness) => harness.controller.generateReport()],
    [
      'Speichern',
      (harness: Harness) =>
        harness.controller.createEntry({
          vaultId: harness.vaultId,
          entry: credential('Während des Speicherns gesperrt', SHARED_PASSWORD),
        }),
    ],
  ])('bewertet nach einer Sperre im laufenden %s nichts mehr', async (_name, start) => {
    const harness = await createHarness(
      Array.from({ length: 12 }, (_, index) =>
        credential(`Bestand ${index}`, `Synthetik-Geheimnis-${index}!kW#91`),
      ),
    );
    // The scanner yields after ten entries; the lock lands in exactly that gap.
    check.mockImplementation(function (this: ZxcvbnFactory, ...args) {
      if (check.mock.calls.length === 10) setImmediate(() => void harness.controller.lock());
      return evaluate.apply(this, args);
    });

    await expect(start(harness)).rejects.toMatchObject({ code: 'LOCKED' });

    expect(check).toHaveBeenCalledTimes(10);
  });
});

describe('VaultaController: Sicherheitscheck eines Tresors', () => {
  beforeEach(() => {
    clearPasswordStrengthMemo();
    vi.mocked(evaluatePassword).mockClear();
  });

  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.dispose();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('teilt sich mit der gleichzeitigen und der folgenden Liste einen Scan', async () => {
    const harness = await createHarness([
      credential('Zebra', SHARED_PASSWORD),
      credential('Ärger', SHARED_PASSWORD),
      credential('apfel', 'passwort'),
      credential('Eigen', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
      credential('Im Papierkorb', 'passwort'),
    ]);
    const stored = await harness.vaults.readVault(harness.vaultId);
    const trashed = stored.entries.find((entry) => entry.title === 'Im Papierkorb');
    if (trashed === undefined) throw new Error('Der Papierkorb-Eintrag fehlt.');
    await harness.vaults.moveEntryToTrash(harness.vaultId, trashed.id);
    const independentScan = vi.spyOn(controllerScanner(harness.controller), 'scanAsync');
    const startedAt = Date.now();

    const [report, listed] = await Promise.all([
      harness.controller.scanSecurity(harness.vaultId),
      harness.controller.listEntries(listQuery(harness.vaultId)),
    ]);
    const repeated = await harness.controller.scanSecurity(harness.vaultId);
    await harness.controller.listEntries(listQuery(harness.vaultId));

    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    expect(independentScan).not.toHaveBeenCalled();
    expect(evaluatePassword).toHaveBeenCalledTimes(4);
    // The same result as the independent scan of the active entries that it replaces.
    const document = await harness.vaults.readVault(harness.vaultId);
    const independent = await new SecurityCheckService().scanAsync(
      document.entries.filter((entry) => entry.deletedAt === null),
    );
    expect({ ...report, generatedAt: independent.generatedAt }).toEqual(independent);
    expect(report.counts).toEqual({ good: 0, info: 4, warning: 0, critical: 3 });
    expect(Date.parse(report.generatedAt)).toBeGreaterThanOrEqual(startedAt);
    expect(Date.parse(report.generatedAt)).toBeLessThanOrEqual(Date.now());
    expect(repeated).toEqual(report);
    expect(listed.map((entry) => [entry.title, entry.securityState])).toEqual([
      ['apfel', 'critical'],
      ['Ärger', 'critical'],
      ['Eigen', 'info'],
      ['Zebra', 'critical'],
    ]);
  });

  it('bricht mit der gleichzeitigen Liste am nächsten Eintrag ab, wenn der Tresor gesperrt wird', async () => {
    const harness = await createHarness(
      Array.from({ length: 25 }, (_, index) =>
        credential(`Bestand ${index}`, `Synthetik-Geheimnis-${index}!kW#91`),
      ),
    );
    const real = harness.scanAsync.getMockImplementation();
    if (real === undefined) throw new Error('Der Scanner ist nicht instrumentiert.');
    // The scanner yields after ten entries; the lock lands in exactly that gap.
    harness.scanAsync.mockImplementationOnce((entries, options) =>
      real(entries, { ...options, yieldControl: () => harness.controller.lock() }),
    );

    await Promise.all([
      expect(harness.controller.scanSecurity(harness.vaultId)).rejects.toMatchObject({
        code: 'LOCKED',
      }),
      expect(harness.controller.listEntries(listQuery(harness.vaultId))).rejects.toMatchObject({
        code: 'LOCKED',
      }),
    ]);

    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
    expect(evaluatePassword).toHaveBeenCalledTimes(10);
    expect(privateSecurityReports(harness.entryViews).size).toBe(0);
  });

  it('zeigt in einer über Nacht entsperrten Sitzung, was inzwischen fällig wurde', async () => {
    const harness = await createHarness([
      credential('Bestand', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
    ]);
    const first = await harness.controller.scanSecurity(harness.vaultId);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(first.findings.map(({ kind }) => kind)).not.toContain('old');

    const later = new Date(Date.now() + 400 * 24 * 60 * 60 * 1_000);
    Reflect.set(harness.entryViews, 'now', () => later);
    const second = await harness.controller.scanSecurity(harness.vaultId);
    await harness.controller.listEntries(listQuery(harness.vaultId));

    expect(second.generatedAt).toBe(later.toISOString());
    expect(second.findings.map(({ kind }) => kind)).toContain('old');
    // The list of the new day is served by that second scan as well.
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
  });

  it('prüft den aktuellen Tresor erneut, wenn der Bericht währenddessen verworfen wird', async () => {
    const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
    const gate = holdNextScan(harness);

    const pending = harness.controller.scanSecurity(harness.vaultId);
    await gate.started;
    await harness.vaults.createEntry(harness.vaultId, credential('Währenddessen', SHARED_PASSWORD));
    harness.entryViews.clearCaches();
    gate.release();

    const report = await pending;
    expect(report.findings.filter((finding) => finding.kind === 'reused')).toHaveLength(2);
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
    await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
  });
});

describe('VaultaController: Eintragsliste während einer tresorweiten Änderung', () => {
  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.dispose();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('baut die Liste aus dem aktuellen Tresor neu auf, statt sie abzulehnen', async () => {
    const harness = await createHarness([
      credential('Schon Favorit', SHARED_PASSWORD),
      credential('Wird Favorit', 'Eigenes-Synthetik-Geheimnis-3!kW#91'),
    ]);
    const stored = await harness.vaults.readVault(harness.vaultId);
    const [first, second] = stored.entries;
    if (first === undefined || second === undefined) throw new Error('Die Einträge fehlen.');
    await harness.vaults.toggleFavorite(harness.vaultId, first.id);
    const gate = holdNextScan(harness);

    const pending = harness.controller.listEntries({
      ...listQuery(harness.vaultId),
      view: 'favorites',
    });
    await gate.started;
    // What a batch, a merge or the trash sweep does: commit, then drop the shared report.
    await harness.vaults.toggleFavorite(harness.vaultId, second.id);
    harness.entryViews.clearCaches();
    gate.release();

    const listed = await pending;
    expect(listed.map((entry) => entry.title)).toEqual(['Schon Favorit', 'Wird Favorit']);
    expect(harness.scanAsync).toHaveBeenCalledTimes(2);
  });

  it('lehnt die Liste weiterhin ab, wenn während des Neuaufbaus gesperrt wird', async () => {
    const harness = await createHarness([credential('Bestand', SHARED_PASSWORD)]);
    const gate = holdNextScan(harness);

    const pending = harness.controller.listEntries(listQuery(harness.vaultId));
    await gate.started;
    harness.entryViews.clearCaches();
    await harness.controller.lock();
    gate.release();

    await expect(pending).rejects.toMatchObject({ code: 'LOCKED' });
    // Nothing is read or scanned again for a session that has ended.
    expect(harness.scanAsync).toHaveBeenCalledTimes(1);
  });
});

type ScanAsync = SecurityCheckService['scanAsync'];

interface Harness {
  controller: VaultaController;
  profile: ProfileService;
  vaults: VaultService;
  vaultId: string;
  entryViews: EntryViewService;
  audit: { record: ReturnType<typeof vi.fn<() => Promise<void>>> };
  scan: ReturnType<typeof vi.fn<SecurityCheckService['scan']>>;
  scanAsync: ReturnType<typeof vi.fn<ScanAsync>>;
}

/**
 * Real profile, vault storage, entry views and scanner; only the audit log and
 * the state broadcast are stubbed, as in the controller unit suites.
 */
async function createHarness(entries: EntryInput[]): Promise<Harness> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaulta-entry-summary-'));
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
  // Every mutation gets its own timestamp, so each one is a new report revision.
  const startedAt = Date.now() - 3_600_000;
  let tick = 0;
  const vaults = new VaultService({
    rootDir: root,
    profileService: profile,
    now: () => new Date(startedAt + (tick += 1) * 1_000),
  });
  const vault = await vaults.createVault('Synthetischer Tresor', '#14b8a6');
  for (const entry of entries) await vaults.createEntry(vault.id, entry);

  const controller = new VaultaController({
    rootDir: root,
    version: 'test',
    getWindow: () =>
      ({
        isDestroyed: () => false,
        setContentProtection: vi.fn(),
        webContents: { send: vi.fn() },
      }) as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
  });
  controllers.push(controller);
  const audit = { record: vi.fn<() => Promise<void>>(() => Promise.resolve()) };
  Reflect.set(controller, 'profile', profile);
  Reflect.set(controller, 'vaults', vaults);
  Reflect.set(controller, 'audit', audit);
  Reflect.set(
    controller,
    'emitState',
    vi.fn(() => Promise.resolve({})),
  );
  const authentication = Reflect.get(controller, 'authentication') as {
    begin(): number;
    complete(profileUnlocked: boolean, epoch: number): void;
  };
  authentication.complete(true, authentication.begin());

  const entryViews = Reflect.get(controller, 'entryViews') as EntryViewService;
  const scanner = Reflect.get(entryViews, 'security') as SecurityCheckService;
  const scan = vi.fn<SecurityCheckService['scan']>(scanner.scan.bind(scanner));
  const scanAsync = vi.fn<ScanAsync>(scanner.scanAsync.bind(scanner));
  scanner.scan = scan;
  scanner.scanAsync = scanAsync;

  return { controller, profile, vaults, vaultId: vault.id, entryViews, audit, scan, scanAsync };
}

/** Parks the next whole-vault scan after it started until the test releases it. */
function holdNextScan(harness: Harness): { started: Promise<void>; release: () => void } {
  const real = harness.scanAsync.getMockImplementation();
  if (real === undefined) throw new Error('Der Scanner ist nicht instrumentiert.');
  let announceStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    announceStarted = resolve;
  });
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.scanAsync.mockImplementationOnce(async (...args: Parameters<ScanAsync>) => {
    announceStarted();
    await released;
    return real(...args);
  });
  return { started, release };
}

function credential(
  title: string,
  password: string,
  username = 'synthetik@example.invalid',
): EntryInput {
  return {
    title,
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    data: {
      type: 'credential',
      value: { username, password, websites: ['https://example.invalid'], appNames: [] },
    },
    lifecycle: createDefaultEntryLifecycleMetadata(),
  };
}

function reference(side: { vaultId: string; entryId: string; updatedAt: string }) {
  return { vaultId: side.vaultId, entryId: side.entryId, updatedAt: side.updatedAt };
}

function listQuery(vaultId: string): EntryListQuery {
  return {
    vaultId,
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
  };
}

/** The scanner the controller uses for scans that are not bound to one vault's list. */
function controllerScanner(controller: VaultaController): SecurityCheckService {
  return Reflect.get(controller, 'security') as SecurityCheckService;
}

function privateSecurityReports(entryViews: EntryViewService): Map<string, unknown> {
  return Reflect.get(entryViews, 'securityReports') as Map<string, unknown>;
}
