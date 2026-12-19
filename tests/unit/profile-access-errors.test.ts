import { Buffer } from 'node:buffer';

import { afterEach, describe, expect, it } from 'vitest';

import { CryptoService } from '../../src/main/security/crypto-service';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { deriveKeyUnlockKek, unwrapForKeyUnlock } from '../../src/main/security/key-unlock-wrap';
import { RecoveryKeyService } from '../../src/main/security/recovery-key';
import { deriveHelloKek, wrapForHello } from '../../src/main/security/windows-hello-wrap';
import { AuthenticationSession } from '../../src/main/services/authentication-session';
import { RecoveryReadinessService } from '../../src/main/services/recovery-readiness-service';
import { TotpService } from '../../src/main/services/totp-service';
import { VaultaError } from '../../src/shared/errors';
import { catalogue, setLanguage, type Language } from '../../src/shared/i18n';
import type { TotpConfiguration } from '../../src/shared/models';

const crypto = new CryptoService();
const key = Buffer.alloc(32, 7);
const aad = Buffer.from('aad');
const totpConfig: TotpConfiguration = {
  secret: 'JBSWY3DPEHPK3PXP',
  issuer: 'Kryptris',
  account: 'Test',
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
};
const keySlot = {
  profileId: '11111111-1111-4111-8111-111111111111',
  keyId: '22222222-2222-4222-8222-222222222222',
  credentialId: 'credential-identifier-1234',
  slotId: '33333333-3333-4333-8333-333333333333',
  epoch: 1,
};

/** The text of what `action` throws or rejects with, in the given language. */
async function errorIn(
  language: Language,
  action: () => unknown,
): Promise<{ code: string; message: string; action: string | null }> {
  setLanguage(language);
  try {
    await action();
  } catch (error) {
    if (!(error instanceof VaultaError)) throw error;
    return { code: error.code, message: error.message, action: error.action };
  }
  throw new Error('Kein Fehler geworfen.');
}

/** A recovery readiness test that is paused for `seconds` from now. */
async function pausedReadiness(seconds: number): Promise<RecoveryReadinessService> {
  let now = 0;
  const service = new RecoveryReadinessService({ now: () => now });
  const fail = () =>
    service.runAttempt(() => Promise.reject(new VaultaError('AUTH_FAILED', 'Fehlversuch.')));
  // The fifth failure pauses for 1 s, every further one doubles it.
  let pause = 0;
  for (let attempt = 1; pause < seconds; attempt += 1) {
    await fail().catch(() => undefined);
    if (attempt >= 5) {
      pause = 2 ** (attempt - 5);
      if (pause < seconds) now += pause * 1_000;
    }
  }
  return service;
}

afterEach(() => {
  setLanguage('de');
});

describe('Fehler von Profil und Zugang in der Sprache beim Werfen', () => {
  it('meldet beschädigte und veränderte verschlüsselte Daten', async () => {
    const envelope = crypto.encrypt(Buffer.from('geheim'), key, aad);
    const tampered = { ...envelope, tag: Buffer.alloc(16).toString('base64') };

    expect(await errorIn('de', () => crypto.decrypt(tampered, key, aad))).toEqual({
      code: 'CORRUPT_DATA',
      message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
      action: 'Verwende ein geprüftes Backup, falls der Fehler bestehen bleibt.',
    });
    expect(await errorIn('en', () => crypto.decrypt(tampered, key, aad))).toEqual({
      code: 'CORRUPT_DATA',
      message: 'The encrypted data has been altered or is damaged.',
      action: 'Use a verified backup if the error persists.',
    });
    const broken = { ...envelope, nonce: '%%%%' };
    expect((await errorIn('de', () => crypto.decrypt(broken, key, aad))).message).toBe(
      'Die verschlüsselten Daten sind beschädigt.',
    );
    expect((await errorIn('en', () => crypto.decrypt(broken, key, aad))).message).toBe(
      'The encrypted data is damaged.',
    );
    expect((await errorIn('en', () => crypto.randomBytes(0))).message).toBe(
      'The requested length of random data is invalid.',
    );
  });

  it('nennt den Mindestspeicher von Argon2id aus der Konstante', async () => {
    const tooSmall = () =>
      new KeyDerivationService({
        parameters: {
          algorithm: 'argon2id',
          memorySizeKiB: 64,
          iterations: 1,
          parallelism: 1,
          hashLength: 32,
        },
      });
    expect((await errorIn('de', tooSmall)).message).toBe(
      'Produktive Argon2id-Parameter müssen mindestens 256 MiB Speicher verwenden.',
    );
    expect((await errorIn('en', tooSmall)).message).toBe(
      'Argon2id parameters for real use need at least 256 MiB of memory.',
    );

    const calibration = new KeyDerivationService({
      calibrationProbe: () => Promise.reject(new Error('zu wenig Speicher')),
    });
    expect(await errorIn('de', () => calibration.calibrate())).toEqual({
      code: 'AUTH_FAILED',
      message:
        'Das Gerät konnte die sichere Argon2id-Kalibrierung mit 256 MiB nicht zuverlässig ausführen.',
      action: 'Schließe speicherintensive Programme und versuche die Einrichtung erneut.',
    });
    expect(await errorIn('en', () => calibration.calibrate())).toEqual({
      code: 'AUTH_FAILED',
      message: 'This device could not reliably run the secure Argon2id calibration with 256 MiB.',
      action: 'Close programs that use a lot of memory and try the setup again.',
    });
  });

  it('nennt zu viele zu invalidierende Metadatenbereiche', () => {
    expect(catalogue('de').errors.profile.tooManyNamespaces.message).toBe(
      'Zu viele geschützte Metadatenbereiche sollen invalidiert werden.',
    );
    expect(catalogue('en').errors.profile.tooManyNamespaces.message).toBe(
      'Too many protected metadata areas were requested for invalidation.',
    );
  });

  it('nennt den ungültigen Argon2id-Parameter als ganzen Satz', async () => {
    const service = new KeyDerivationService({
      parameters: {
        algorithm: 'argon2id',
        memorySizeKiB: 64,
        iterations: 1,
        parallelism: 1,
        hashLength: 32,
      },
      allowUnsafeParametersForTests: true,
    });
    const invalid =
      (change: { memorySizeKiB?: number; iterations?: number; parallelism?: number }) => () =>
        service.validateParameters({ ...service.parameters, ...change });

    expect((await errorIn('de', invalid({ memorySizeKiB: 4 }))).message).toBe(
      'Der Argon2id-Speicherbedarf ist ungültig.',
    );
    expect((await errorIn('de', invalid({ iterations: 0 }))).message).toBe(
      'Die Argon2id-Iterationszahl ist ungültig.',
    );
    expect((await errorIn('de', invalid({ parallelism: 0 }))).message).toBe(
      'Die Argon2id-Parallelität ist ungültig.',
    );
    expect((await errorIn('en', invalid({ memorySizeKiB: 4 }))).message).toBe(
      'The Argon2id memory size is invalid.',
    );
    expect((await errorIn('en', invalid({ iterations: 0 }))).message).toBe(
      'The Argon2id iteration count is invalid.',
    );
    expect((await errorIn('en', invalid({ parallelism: 0 }))).message).toBe(
      'The Argon2id parallelism is invalid.',
    );
    expect((await errorIn('en', () => service.derive('', Buffer.alloc(16)))).message).toBe(
      'The master password must not be empty.',
    );
  });

  it('weist einen ungültigen Wiederherstellungsschlüssel ab', async () => {
    const recovery = new RecoveryKeyService(crypto);
    expect(await errorIn('de', () => recovery.parse('KEIN-SCHLUESSEL'))).toEqual({
      code: 'AUTH_FAILED',
      message: 'Der Wiederherstellungsschlüssel ist ungültig.',
      action: null,
    });
    expect(await errorIn('en', () => recovery.parse('KEIN-SCHLUESSEL'))).toEqual({
      code: 'AUTH_FAILED',
      message: 'The recovery key is invalid.',
      action: null,
    });
  });

  it('meldet die Zustände der Entsperrsitzung', async () => {
    const session = new AuthenticationSession();
    expect((await errorIn('de', () => session.requireAuthenticated(true))).message).toBe(
      'Kryptris ist gesperrt.',
    );
    expect((await errorIn('en', () => session.requireAuthenticated(true))).message).toBe(
      'Kryptris is locked.',
    );
    session.begin();
    expect((await errorIn('de', () => session.begin())).message).toBe(
      'Eine Entsperrung wird bereits ausgeführt.',
    );
    expect((await errorIn('en', () => session.begin())).message).toBe(
      'An unlock is already in progress.',
    );
    expect((await errorIn('en', () => session.assertChallenge('fremd'))).message).toBe(
      'The security prompt is no longer active.',
    );
  });

  it('nennt die Wartezeit der Recovery-Tests mit echter Einzahl und Mehrzahl', async () => {
    const oneSecond = await pausedReadiness(1);
    const attempt = () => oneSecond.runAttempt(() => Promise.resolve('frei'));
    // Plan 5.1: German said "1 Sekunden" here before.
    expect(await errorIn('de', attempt)).toEqual({
      code: 'AUTH_RATE_LIMITED',
      message: 'Zu viele fehlgeschlagene Recovery-Tests. Warte noch 1 Sekunde.',
      action: null,
    });
    expect((await errorIn('en', attempt)).message).toBe(
      'Too many failed recovery readiness tests. Wait 1 more second.',
    );

    const fourSeconds = await pausedReadiness(4);
    const later = () => fourSeconds.runAttempt(() => Promise.resolve('frei'));
    expect((await errorIn('de', later)).message).toBe(
      'Zu viele fehlgeschlagene Recovery-Tests. Warte noch 4 Sekunden.',
    );
    expect((await errorIn('en', later)).message).toBe(
      'Too many failed recovery readiness tests. Wait 4 more seconds.',
    );
  });

  it('nennt die Grenzen eines TOTP-Links aus den Konstanten', async () => {
    const totp = new TotpService();
    const digits = () =>
      totp.parseOtpAuthUri('otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP&digits=7');
    expect((await errorIn('de', digits)).message).toBe('TOTP-Codes müssen 6 oder 8 Stellen haben.');
    expect((await errorIn('en', digits)).message).toBe('TOTP codes must have 6 or 8 digits.');
    const period = () => totp.getCode({ ...totpConfig, period: 301 });
    expect((await errorIn('de', period)).message).toBe(
      'Die TOTP-Periode muss zwischen 5 und 300 Sekunden liegen.',
    );
    expect((await errorIn('en', period)).message).toBe(
      'The TOTP period must be between 5 and 300 seconds.',
    );
    const link = () => totp.parseOtpAuthUri('https://example.invalid/');
    expect((await errorIn('de', link)).message).toBe(
      'Nur TOTP-Links im otpauth-Format werden unterstützt.',
    );
    expect((await errorIn('en', link)).message).toBe(
      'Only TOTP links in the otpauth format are supported.',
    );
  });

  it('meldet abgelehnte Wraps von Direktentsperrung und Windows Hello', async () => {
    const kek = deriveKeyUnlockKek(Buffer.alloc(32, 1), Buffer.alloc(32, 2), keySlot);
    const foreign = crypto.encrypt(Buffer.alloc(32, 3), Buffer.alloc(32, 9), aad);
    const unwrap = () => unwrapForKeyUnlock(crypto, kek, foreign, keySlot);
    expect((await errorIn('de', unwrap)).message).toBe(
      'Der Sicherheitsschlüssel wurde nicht bestätigt.',
    );
    expect((await errorIn('en', unwrap)).message).toBe('The security key was not confirmed.');
    const shortPrf = () => deriveKeyUnlockKek(Buffer.alloc(16), Buffer.alloc(32), keySlot);
    expect((await errorIn('en', shortPrf)).message).toBe('The PRF result has the wrong length.');

    const hello = { ...keySlot, passwordAccessDigest: 'a'.repeat(64) };
    const noSignature = () => deriveHelloKek(Buffer.alloc(0), Buffer.alloc(32), hello);
    expect((await errorIn('de', noSignature)).message).toBe(
      'Windows Hello hat die Entsperrung nicht bestätigt.',
    );
    expect((await errorIn('en', noSignature)).message).toBe(
      'Windows Hello did not confirm the unlock.',
    );
    const shortKey = () => wrapForHello(crypto, key, Buffer.alloc(16), hello);
    expect((await errorIn('en', shortKey)).message).toBe('Windows Hello could not be set up.');
  });
});
