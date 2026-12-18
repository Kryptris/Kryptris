// Readers of profile.json while a background write replaces it (windows-2025 CI: getState()
// failed with "Es wurde noch kein Kryptris-Profil eingerichtet." during a backup-health write).
//
// AtomicFileWriter replaces a file in two renames: profile.json -> profile.json.previous, then
// the temporary file -> profile.json (ADR-0003). In between the file is missing; on Windows that
// can last up to two seconds while retryTransient waits for a scanner to release the new file.
// The hooks below only choose the interleaving: holding the second rename stands in for that
// back-off. Every file operation is the real one.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as FsPromises from 'node:fs/promises';

type FsHook = (operation: string, args: readonly unknown[]) => Promise<void> | void;

const fsHooks = vi.hoisted(() => ({
  before: null as FsHook | null,
  after: null as FsHook | null,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof FsPromises>();
  const hooked =
    <A extends unknown[], R>(operation: string, run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      await fsHooks.before?.(operation, args);
      const result = await run(...args);
      await fsHooks.after?.(operation, args);
      return result;
    };
  const access = hooked('access', original.access);
  const rename = hooked('rename', original.rename);
  return { ...original, access, rename, default: { ...original, access, rename } };
});

import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { ProfileService } from '../../src/main/services/profile-service';
import { AtomicFileWriter } from '../../src/main/storage/atomic-file';

const MASTER_PASSWORD = 'Richtig langes Master-Passwort!';
/**
 * How long a reader paused inside its read waits for the writer's first rename. Without the
 * replace lock that rename follows the writer's beforeReplace hook within a few file operations;
 * with the lock it never comes while the reader holds the file, and this only ends the wait.
 */
const WRITER_GRACE_MS = 250;
const roots: string[] = [];

afterEach(async () => {
  fsHooks.before = null;
  fsHooks.after = null;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function settled(promise: Promise<unknown>): Promise<void> {
  await promise.then(
    () => undefined,
    () => undefined,
  );
}

async function unlockedProfile(writerReachedReplace: Deferred) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaulta-replace-readers-'));
  roots.push(root);
  const profile = new ProfileService({
    rootDir: root,
    atomicWriter: new AtomicFileWriter({
      beforeReplace: (_temporaryPath, targetPath) => {
        if (path.basename(targetPath) === 'profile.json') writerReachedReplace.resolve();
      },
    }),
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
  await profile.setProtectedMetadata('wert', 'alt');
  const profilePath = path.join(root, 'profile.json');
  return { profile, profilePath, previousPath: `${profilePath}.previous` };
}

const isTemporaryOf = (file: unknown, target: string): boolean =>
  typeof file === 'string' &&
  path.dirname(file) === path.dirname(target) &&
  path.basename(file).startsWith(`.${path.basename(target)}.vaulta-tmp-`);

/**
 * Pauses `read` right after it found profile.json and before it reads it, starts a background
 * write and lets the write run as far as it can, then lets the reader go on.
 */
async function readWhileWriting<T>(read: (profile: ProfileService) => Promise<T>) {
  const writerReachedReplace = deferred();
  const harness = await unlockedProfile(writerReachedReplace);
  const readerFoundFile = deferred();
  const releaseReader = deferred();
  const movedAside = deferred();
  let readerDone: Promise<unknown> = Promise.resolve();
  let pauseNextAccess = true;
  fsHooks.after = async (operation, args) => {
    if (operation === 'access' && args[0] === harness.profilePath && pauseNextAccess) {
      pauseNextAccess = false;
      readerFoundFile.resolve();
      await releaseReader.promise;
    }
    if (operation === 'rename' && args[0] === harness.profilePath) movedAside.resolve();
  };
  fsHooks.before = async (operation, args) => {
    // The new generation goes in only once the reader is finished: Windows' retry back-off.
    if (operation === 'rename' && isTemporaryOf(args[0], harness.profilePath)) {
      await settled(readerDone);
    }
  };

  const reading = read(harness.profile);
  readerDone = reading;
  await readerFoundFile.promise;
  const writing = harness.profile.setProtectedMetadata('wert', 'neu');
  await Promise.race([
    movedAside.promise,
    writerReachedReplace.promise.then(async () => delay(WRITER_GRACE_MS)),
  ]);
  releaseReader.resolve();
  const outcome = await reading.then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error }),
  );
  await writing;
  fsHooks.before = null;
  fsHooks.after = null;
  return { ...outcome, profile: harness.profile };
}

describe('profile.json, während ein Hintergrund-Schreibvorgang sie ersetzt', () => {
  it('liest den öffentlichen Header statt „kein Profil eingerichtet“', async () => {
    const result = await readWhileWriting(async (profile) => profile.readPublicHeader());

    expect(result.error).toBeNull();
    expect(result.value).toMatchObject({ profileId: expect.any(String) as string });
    expect(await result.profile.getProtectedMetadata('wert')).toBe('neu');
  });

  it('meldet das Profil weiterhin als vorhanden', async () => {
    const result = await readWhileWriting(async (profile) => profile.hasProfile());

    expect(result.error).toBeNull();
    expect(result.value).toBe(true);
    expect(await result.profile.getProtectedMetadata('wert')).toBe('neu');
  });

  it('setzt keinen vorherigen Stand über einen gerade gespeicherten Wert zurück', async () => {
    const harness = await unlockedProfile(deferred());
    const betweenRenames = deferred();
    const readerRestoring = deferred();
    const installed = deferred();
    fsHooks.before = async (operation, args) => {
      if (operation === 'rename' && isTemporaryOf(args[0], harness.profilePath)) {
        // profile.json is missing now. Without the lock a reader takes that for an interrupted
        // write and starts moving profile.json.previous back; with it, the reader waits.
        betweenRenames.resolve();
        await Promise.race([readerRestoring.promise, delay(WRITER_GRACE_MS)]);
      }
      if (
        operation === 'rename' &&
        args[0] === harness.previousPath &&
        args[1] === harness.profilePath
      ) {
        readerRestoring.resolve();
        await installed.promise;
      }
    };
    fsHooks.after = (operation, args) => {
      if (operation === 'rename' && isTemporaryOf(args[0], harness.profilePath)) {
        installed.resolve();
      }
    };

    const writing = harness.profile.setProtectedMetadata('wert', 'neu');
    await betweenRenames.promise;
    const reading = harness.profile.hasProfile();

    await expect(writing).resolves.toBeUndefined();
    await expect(reading).resolves.toBe(true);
    fsHooks.before = null;
    fsHooks.after = null;
    expect(await harness.profile.getProtectedMetadata('wert')).toBe('neu');
  });
});
