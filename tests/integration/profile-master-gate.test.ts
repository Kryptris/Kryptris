import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { CryptoService } from '../../src/main/security/crypto-service';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { ProfileService } from '../../src/main/services/profile-service';
import { setLanguage } from '../../src/shared/i18n';

const MASTER_PASSWORD = 'Richtig langes Master-Passwort!';
const NEW_MASTER_PASSWORD = 'Ein neues langes Master-Passwort!';
const PRF_SECRET = Buffer.alloc(32, 42);
const roots: string[] = [];

class CountingDerivation extends KeyDerivationService {
  public calls = 0;
  /** Set by `holdNext`: the next derivation waits for `released`. */
  private hold: { markStarted: () => void; released: Promise<void> } | null = null;

  public constructor() {
    super({
      parameters: {
        algorithm: 'argon2id',
        memorySizeKiB: 64,
        iterations: 1,
        parallelism: 1,
        hashLength: 32,
      },
      allowUnsafeParametersForTests: true,
    });
  }

  public override async derive(...input: Parameters<KeyDerivationService['derive']>) {
    this.calls += 1;
    const hold = this.hold;
    this.hold = null;
    if (hold !== null) {
      hold.markStarted();
      await hold.released;
    }
    return super.derive(...input);
  }

  /** Holds the next derivation until `release()`, so a lock can land while it is pending. */
  public holdNext(): { started: Promise<void>; release: () => void } {
    let markStarted = (): void => undefined;
    let release = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.hold = { markStarted, released };
    return { started, release };
  }
}

/** Records the buffer that left the master-gate unwrap, so its erasure can be observed. */
class RecordingCrypto extends CryptoService {
  public readonly gateKeys: Buffer[] = [];

  public override unwrapKey(...input: Parameters<CryptoService['unwrapKey']>): Buffer {
    const key = super.unwrapKey(...input);
    if (input[2].endsWith(':master-gate')) this.gateKeys.push(key);
    return key;
  }
}

async function setupProfile(options: { prf?: boolean } = {}) {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-master-gate-'));
  roots.push(rootDir);
  const keyDerivation = new CountingDerivation();
  const crypto = new RecordingCrypto();
  const profile = new ProfileService({ rootDir, keyDerivation, crypto });
  const pending = await profile.beginSetup(MASTER_PASSWORD, false);
  await profile.completeSetup(pending.pendingId, {});
  await profile.setPublicFactorData({ marker: 'oeffentlich' });
  if (options.prf === true) {
    await profile.addAdditionalKeyWrap({
      keyId: 'key-1',
      secret: Buffer.from(PRF_SECRET),
      requireForUnlock: true,
    });
  }
  profile.lock();
  keyDerivation.calls = 0;
  crypto.gateKeys.length = 0;
  return { profile, keyDerivation, crypto, profilePath: path.join(rootDir, 'profile.json') };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('ProfileService.openMasterGate', () => {
  it('leitet einmal ab, liefert die geprüften Faktordaten und entsperrt ohne zweite Ableitung', async () => {
    const { profile, keyDerivation } = await setupProfile();

    const gate = await profile.openMasterGate(MASTER_PASSWORD);
    expect(keyDerivation.calls).toBe(1);
    expect(gate.publicFactorData).toEqual({ marker: 'oeffentlich' });
    expect(profile.isUnlocked()).toBe(false);

    await gate.unlock();
    gate.close();

    expect(keyDerivation.calls).toBe(1);
    expect(profile.isUnlocked()).toBe(true);
    await expect(profile.getPublicFactorData()).resolves.toEqual({ marker: 'oeffentlich' });
  });

  it('bleibt mit unlock() bei einer Ableitung und nullt den entpackten Gate-Schlüssel', async () => {
    const { profile, keyDerivation, crypto } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    expect(keyDerivation.calls).toBe(1);
    expect(profile.isUnlocked()).toBe(true);
    expect(crypto.gateKeys).toHaveLength(1);
    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    await expect(profile.getPublicFactorData()).resolves.toEqual({ marker: 'oeffentlich' });
  });

  it('nullt den Gate-Schlüssel auch, wenn unlock() am fehlenden Zusatzfaktor scheitert', async () => {
    const { profile, crypto } = await setupProfile({ prf: true });
    await expect(profile.unlock(MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
    });
    expect(crypto.gateKeys).toHaveLength(1);
    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    expect(profile.isUnlocked()).toBe(false);
  });

  it('weist ein falsches Master-Passwort nach einer Ableitung ohne Handle ab', async () => {
    const { profile, keyDerivation, crypto } = await setupProfile();
    await expect(profile.openMasterGate('Falsches Master-Passwort!!')).rejects.toMatchObject({
      name: 'VaultaError',
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    expect(keyDerivation.calls).toBe(1);
    expect(crypto.gateKeys).toEqual([]);
    expect(profile.isUnlocked()).toBe(false);
  });

  it('nullt den gehaltenen Gate-Schlüssel bei close() und verweigert danach das Entsperren', async () => {
    const { profile, crypto } = await setupProfile();
    const gate = await profile.openMasterGate(MASTER_PASSWORD);
    expect(crypto.gateKeys).toHaveLength(1);
    expect(crypto.gateKeys[0]?.some((byte) => byte !== 0)).toBe(true);

    gate.close();
    gate.close();

    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    await expect(gate.unlock()).rejects.toMatchObject({ code: 'LOCKED' });
    expect(profile.isUnlocked()).toBe(false);
  });

  it('entsperrt nicht, wenn close() während des Header-Lesens eintrifft', async () => {
    const { profile } = await setupProfile();
    const gate = await profile.openMasterGate(MASTER_PASSWORD);

    const unlocking = gate.unlock();
    gate.close();

    await expect(unlocking).rejects.toMatchObject({ code: 'LOCKED' });
    expect(profile.isUnlocked()).toBe(false);
  });

  it('nullt den Gate-Schlüssel auch nach erfolgreichem Entsperren, ohne die Sitzung zu beenden', async () => {
    const { profile, crypto } = await setupProfile();
    const gate = await profile.openMasterGate(MASTER_PASSWORD);
    await gate.unlock();
    gate.close();
    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    await expect(profile.getPublicFactorData()).resolves.toEqual({ marker: 'oeffentlich' });
  });

  it('verlangt bei einem PRF-Profil das Zusatzgeheimnis und leitet dafür nicht erneut ab', async () => {
    const { profile, keyDerivation } = await setupProfile({ prf: true });
    const gate = await profile.openMasterGate(MASTER_PASSWORD);

    await expect(gate.unlock()).rejects.toMatchObject({ code: 'AUTH_FACTOR_REQUIRED' });
    await expect(
      gate.unlock({ keyId: 'key-1', secret: Buffer.alloc(32, 1) }),
    ).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Der zusätzliche Entsperrfaktor ist ungültig.',
    });
    await expect(
      gate.unlock({ keyId: 'unbekannt', secret: Buffer.from(PRF_SECRET) }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(profile.isUnlocked()).toBe(false);

    await gate.unlock({ keyId: 'key-1', secret: Buffer.from(PRF_SECRET) });
    gate.close();
    expect(profile.isUnlocked()).toBe(true);
    expect(keyDerivation.calls).toBe(1);
  });

  it('meldet Master-Passwort, Zusatzfaktor und Manipulation in der Sprache beim Werfen', async () => {
    const { profile, profilePath } = await setupProfile({ prf: true });
    setLanguage('en');
    await expect(profile.openMasterGate('Falsches Master-Passwort!!')).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'The master password is incorrect.',
    });
    const gate = await profile.openMasterGate(MASTER_PASSWORD);
    await expect(gate.unlock()).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
      message: 'A registered security key is required to unlock.',
    });
    await expect(
      gate.unlock({ keyId: 'key-1', secret: Buffer.alloc(32, 1) }),
    ).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'The additional unlock factor is invalid.',
    });
    gate.close();
    setLanguage('de');
    const german = await profile.openMasterGate(MASTER_PASSWORD);
    await expect(german.unlock()).rejects.toMatchObject({
      code: 'AUTH_FACTOR_REQUIRED',
      message: 'Zum Entsperren ist ein registrierter Sicherheitsschlüssel erforderlich.',
    });
    german.close();

    await tamperPublicFactorData(profilePath);
    setLanguage('en');
    await expect(profile.openMasterGate(MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'The public factor data has been altered.',
    });
    setLanguage('de');
    await expect(profile.openMasterGate(MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die öffentlichen Faktordaten wurden verändert.',
    });
  });

  it('liest den Text einer abgelehnten Gate-Prüfung erst beim Werfen, auch nach einem Sprachwechsel', async () => {
    const { profile, profilePath } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    const gateKey = await profile.withMasterGateKey((key) => Buffer.from(key));
    profile.lock();
    const gate = await profile.openMasterGateWithKey(gateKey, () => undefined);
    await tamperPublicFactorData(profilePath);
    try {
      setLanguage('en');
      await expect(gate.unlock()).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'The security key does not match this profile.',
      });
      setLanguage('de');
      await expect(gate.unlock()).rejects.toMatchObject({
        code: 'AUTH_FAILED',
        message: 'Der Sicherheitsschlüssel passt nicht zu diesem Profil.',
      });
    } finally {
      setLanguage('de');
      gate.close();
    }
  });

  it('erkennt beim Öffnen manipulierte Faktordaten und gibt keinen Schlüssel heraus', async () => {
    const { profile, crypto, profilePath } = await setupProfile();
    await tamperPublicFactorData(profilePath);

    await expect(profile.openMasterGate(MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
    });
    expect(crypto.gateKeys).toHaveLength(1);
    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    expect(profile.isUnlocked()).toBe(false);
  });

  it('prüft die Faktordaten beim späteren Entsperren erneut gegen die aktuelle Datei', async () => {
    const { profile, profilePath } = await setupProfile();
    const gate = await profile.openMasterGate(MASTER_PASSWORD);
    await tamperPublicFactorData(profilePath);

    await expect(gate.unlock()).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
    gate.close();
    expect(profile.isUnlocked()).toBe(false);
  });
});

describe('ProfileService.openMasterGate nach einer Passwortänderung', () => {
  it.each([
    ['reinem Master-Passwort', false],
    ['PRF-Sicherheitsschlüssel', true],
  ])('entsperrt bei %s nicht mit einem Gate des alten Passworts', async (_label, prf) => {
    const { profile, keyDerivation, profilePath } = await setupProfile({ prf });
    const additionalKey = () =>
      prf ? { keyId: 'key-1', secret: Buffer.from(PRF_SECRET) } : undefined;
    const gate = await profile.openMasterGate(MASTER_PASSWORD);

    // Another service on the same profile commits a password change while the gate is held.
    const other = new ProfileService({
      rootDir: path.dirname(profilePath),
      keyDerivation: new CountingDerivation(),
    });
    await other.unlock(MASTER_PASSWORD, additionalKey());
    await other.changeMasterPassword(MASTER_PASSWORD, NEW_MASTER_PASSWORD);
    other.lock();

    await expect(gate.unlock(additionalKey())).rejects.toMatchObject({
      name: 'VaultaError',
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    gate.close();
    expect(profile.isUnlocked()).toBe(false);
    expect(keyDerivation.calls).toBe(1);

    await expect(profile.openMasterGate(MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    const current = await profile.openMasterGate(NEW_MASTER_PASSWORD);
    await current.unlock(additionalKey());
    current.close();
    expect(profile.isUnlocked()).toBe(true);
  });
});

describe('ProfileService.changeMasterPassword', () => {
  it('nullt den entpackten Gate-Schlüssel, wenn das Profil während der Ableitung gesperrt wird', async () => {
    const { profile, keyDerivation, crypto, profilePath } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    keyDerivation.calls = 0;
    crypto.gateKeys.length = 0;
    const before = await readFile(profilePath);
    const derivation = keyDerivation.holdNext();

    const changing = profile.changeMasterPassword(MASTER_PASSWORD, NEW_MASTER_PASSWORD);
    const outcome = expect(changing).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Kryptris ist gesperrt.',
    });
    await derivation.started;
    profile.lock();
    derivation.release();
    await outcome;

    // Only the current password was derived; the new one never was.
    expect(keyDerivation.calls).toBe(1);
    expect(crypto.gateKeys).toHaveLength(1);
    expect(crypto.gateKeys[0]?.every((byte) => byte === 0)).toBe(true);
    expect(profile.isUnlocked()).toBe(false);
    expect((await readFile(profilePath)).equals(before)).toBe(true);
    await profile.unlock(MASTER_PASSWORD);
    expect(profile.isUnlocked()).toBe(true);
  });

  it('bricht die Änderung ab, wenn das Profil während der Ableitung des neuen Passworts gesperrt wird', async () => {
    const { profile, keyDerivation, crypto, profilePath } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    keyDerivation.calls = 0;
    crypto.gateKeys.length = 0;
    const copyActiveKey = vi.spyOn(
      profile as unknown as { copyActiveKey: (key: Buffer | null) => Buffer },
      'copyActiveKey',
    );
    const before = await readFile(profilePath);
    const currentPassword = keyDerivation.holdNext();

    const changing = profile.changeMasterPassword(MASTER_PASSWORD, NEW_MASTER_PASSWORD);
    const outcome = expect(changing).rejects.toMatchObject({
      code: 'LOCKED',
      message: 'Kryptris ist gesperrt.',
    });
    await currentPassword.started;
    const newPassword = keyDerivation.holdNext();
    currentPassword.release();
    await newPassword.started;

    // While the new password is derived, no copy of the gate key exists outside the session.
    const copies = [
      ...crypto.gateKeys,
      ...copyActiveKey.mock.results.map((result) => result.value as Buffer),
    ];
    expect(copies).toHaveLength(2);
    expect(copies.every((key) => key.every((byte) => byte === 0))).toBe(true);
    profile.lock();
    newPassword.release();
    await outcome;

    expect(keyDerivation.calls).toBe(2);
    expect(profile.isUnlocked()).toBe(false);
    expect((await readFile(profilePath)).equals(before)).toBe(true);
    await expect(profile.unlock(NEW_MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await profile.unlock(MASTER_PASSWORD);
    expect(profile.isUnlocked()).toBe(true);
  });

  it('hinterlässt nach einer gelungenen Änderung keine Kopie des Gate-Schlüssels', async () => {
    const { profile, crypto } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    crypto.gateKeys.length = 0;
    const copyActiveKey = vi.spyOn(
      profile as unknown as { copyActiveKey: (key: Buffer | null) => Buffer },
      'copyActiveKey',
    );

    await profile.changeMasterPassword(MASTER_PASSWORD, NEW_MASTER_PASSWORD);

    // The unwrapped key of the current password, the copy compared with it and the copy rewrapped.
    const copies = [
      ...crypto.gateKeys,
      ...copyActiveKey.mock.results.map((result) => result.value as Buffer),
    ];
    expect(copies).toHaveLength(3);
    expect(copies.every((key) => key.every((byte) => byte === 0))).toBe(true);
    expect(profile.isUnlocked()).toBe(true);
    profile.lock();
    await expect(profile.unlock(MASTER_PASSWORD)).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    await profile.unlock(NEW_MASTER_PASSWORD);
    expect(profile.isUnlocked()).toBe(true);
  });

  it('schreibt nichts, wenn die Sitzung nach der Ableitung des neuen Passworts nicht mehr gilt', async () => {
    const { profile, keyDerivation, profilePath } = await setupProfile();
    await profile.unlock(MASTER_PASSWORD);
    keyDerivation.calls = 0;
    const before = await readFile(profilePath);
    const sessionEnded = new Error('Sitzung beendet');

    await expect(
      profile.changeMasterPassword(MASTER_PASSWORD, NEW_MASTER_PASSWORD, () => {
        // Both passwords have been derived by the time the session is checked.
        expect(keyDerivation.calls).toBe(2);
        throw sessionEnded;
      }),
    ).rejects.toBe(sessionEnded);

    expect((await readFile(profilePath)).equals(before)).toBe(true);
    profile.lock();
    await expect(profile.unlock(NEW_MASTER_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await profile.unlock(MASTER_PASSWORD);
    expect(profile.isUnlocked()).toBe(true);
  });
});

async function tamperPublicFactorData(profilePath: string): Promise<void> {
  const header = JSON.parse(await readFile(profilePath, 'utf8')) as {
    publicFactorData: { payload: string };
  };
  header.publicFactorData.payload = Buffer.from(
    JSON.stringify({ marker: 'manipuliert' }),
    'utf8',
  ).toString('base64');
  await writeFile(profilePath, JSON.stringify(header, null, 2));
}
