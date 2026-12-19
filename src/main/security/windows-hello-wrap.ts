import { constants, createPublicKey, hkdfSync, verify } from 'node:crypto';

import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import { AES_256_KEY_BYTES, type AesGcmEnvelope, type CryptoService } from './crypto-service';

/** Everything the Windows Hello wrap is bound to (ADR 0011). */
export interface WindowsHelloBinding {
  profileId: string;
  slotId: string;
  epoch: number;
  /** SHA-256 hex of the header's password fields (`ProfileService.passwordAccessDigest`). */
  passwordAccessDigest: string;
}

export const HELLO_CHALLENGE_BYTES = 32;
const KEK_INFO = 'kryptris/windows-hello/v1';
const WRAP_AAD = 'kryptris/windows-hello-wrap/v1';
const MIN_RSA_BITS = 2048;

/**
 * True when `signature` is an RSASSA-PKCS1-v1_5 signature with SHA-256 over `challenge` by the RSA
 * key `spki` (at least 2048 bits). PSS or anything else is false: the kek needs a deterministic
 * signature (ADR 0011, enrolment step 5).
 */
export function verifyHelloSignature(spki: Buffer, challenge: Buffer, signature: Buffer): boolean {
  try {
    const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'rsa') return false;
    if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < MIN_RSA_BITS) return false;
    return verify('sha256', challenge, { key, padding: constants.RSA_PKCS1_PADDING }, signature);
  } catch {
    return false;
  }
}

/**
 * kek = HKDF-SHA256(IKM = signature, salt = challenge, info = 'kryptris/windows-hello/v1|' +
 * profileId + '|' + slotId), exactly as in ADR 0011. The caller erases the result.
 */
export function deriveHelloKek(
  signature: Buffer,
  challenge: Buffer,
  binding: Pick<WindowsHelloBinding, 'profileId' | 'slotId'>,
): Buffer {
  if (signature.length === 0 || challenge.length !== HELLO_CHALLENGE_BYTES) {
    throw VaultaError.from('AUTH_FAILED', messages().errors.windowsHello.notConfirmed);
  }
  const info = [KEK_INFO, binding.profileId, binding.slotId].join('|');
  return Buffer.from(
    hkdfSync('sha256', signature, challenge, Buffer.from(info, 'utf8'), AES_256_KEY_BYTES),
  );
}

/** 'kryptris/windows-hello-wrap/v1|' + profileId + '|' + slotId + '|' + epoch + '|' + digest. */
export function helloWrapAad(binding: WindowsHelloBinding): Buffer {
  return Buffer.from(
    [
      WRAP_AAD,
      binding.profileId,
      binding.slotId,
      String(binding.epoch),
      binding.passwordAccessDigest,
    ].join('|'),
    'utf8',
  );
}

/** Wraps the master gate key only; a PRF key's secret is never part of it. */
export function wrapForHello(
  crypto: CryptoService,
  kek: Buffer,
  gateKey: Buffer,
  binding: WindowsHelloBinding,
): AesGcmEnvelope {
  if (gateKey.length !== AES_256_KEY_BYTES) {
    throw VaultaError.from('INTERNAL', messages().errors.windowsHello.setupFailed);
  }
  return crypto.encrypt(gateKey, kek, helloWrapAad(binding));
}

/** Opens the device file's wrap; a wrong signature, binding or envelope is AUTH_FAILED. */
export function unwrapForHello(
  crypto: CryptoService,
  kek: Buffer,
  envelope: AesGcmEnvelope,
  binding: WindowsHelloBinding,
): Buffer {
  let gateKey: Buffer;
  try {
    gateKey = crypto.decrypt(envelope, kek, helloWrapAad(binding));
  } catch (error) {
    throw VaultaError.from('AUTH_FAILED', messages().errors.windowsHello.notConfirmed, {
      cause: error,
    });
  }
  if (gateKey.length !== AES_256_KEY_BYTES) {
    crypto.erase(gateKey);
    throw VaultaError.from('AUTH_FAILED', messages().errors.windowsHello.notConfirmed);
  }
  return gateKey;
}
