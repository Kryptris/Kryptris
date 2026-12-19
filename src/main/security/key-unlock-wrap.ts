import { hkdfSync } from 'node:crypto';

import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import { AES_256_KEY_BYTES, type AesGcmEnvelope, type CryptoService } from './crypto-service';

/** Everything a direct-unlock slot is bound to (ADR 0011). */
export interface KeyUnlockSlotBinding {
  profileId: string;
  keyId: string;
  credentialId: string;
  slotId: string;
  epoch: number;
}

const KEK_INFO = 'kryptris/key-unlock/v1';
const WRAP_AAD = 'kryptris/key-unlock-wrap/v1';

/**
 * kek = HKDF-SHA256(directPrf, salt = directSalt, info = 'kryptris/key-unlock/v1|profileId|keyId|
 * slotId'). The info string is exactly the one in ADR 0011, without CryptoService's 'vaulta:'
 * prefix. The caller erases the result.
 */
export function deriveKeyUnlockKek(
  directPrf: Buffer,
  directSalt: Buffer,
  binding: KeyUnlockSlotBinding,
): Buffer {
  if (directPrf.length !== 32 || directSalt.length !== 32) {
    throw VaultaError.from('INVALID_INPUT', messages().errors.factors.prfLength);
  }
  const info = [KEK_INFO, binding.profileId, binding.keyId, binding.slotId].join('|');
  return Buffer.from(hkdfSync('sha256', directPrf, directSalt, Buffer.from(info, 'utf8'), 32));
}

export function keyUnlockWrapAad(binding: KeyUnlockSlotBinding): Buffer {
  return Buffer.from(
    [
      WRAP_AAD,
      binding.profileId,
      binding.keyId,
      binding.credentialId,
      binding.slotId,
      String(binding.epoch),
    ].join('|'),
    'utf8',
  );
}

/** Wraps the gate key, followed by the key's PRF secret when the profile requires a PRF key. */
export function wrapForKeyUnlock(
  crypto: CryptoService,
  kek: Buffer,
  gateKey: Buffer,
  additionalSecret: Buffer | null,
  binding: KeyUnlockSlotBinding,
): AesGcmEnvelope {
  const plaintext = Buffer.concat(
    additionalSecret === null ? [gateKey] : [gateKey, additionalSecret],
  );
  try {
    return crypto.encrypt(plaintext, kek, keyUnlockWrapAad(binding));
  } finally {
    crypto.erase(plaintext);
  }
}

/** Opens a slot. A wrong PRF output, a changed binding or a changed envelope is AUTH_FAILED. */
export function unwrapForKeyUnlock(
  crypto: CryptoService,
  kek: Buffer,
  envelope: AesGcmEnvelope,
  binding: KeyUnlockSlotBinding,
): { gateKey: Buffer; additionalSecret: Buffer | null } {
  let plaintext: Buffer;
  try {
    plaintext = crypto.decrypt(envelope, kek, keyUnlockWrapAad(binding));
  } catch (error) {
    throw VaultaError.from('AUTH_FAILED', messages().errors.factors.keyNotConfirmed, {
      cause: error,
    });
  }
  try {
    if (plaintext.length !== AES_256_KEY_BYTES && plaintext.length !== 2 * AES_256_KEY_BYTES) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.factors.keyNotConfirmed);
    }
    return {
      gateKey: Buffer.from(plaintext.subarray(0, AES_256_KEY_BYTES)),
      additionalSecret:
        plaintext.length === AES_256_KEY_BYTES
          ? null
          : Buffer.from(plaintext.subarray(AES_256_KEY_BYTES)),
    };
  } finally {
    crypto.erase(plaintext);
  }
}
