import { Buffer } from 'node:buffer';
import { hkdfSync } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CryptoService } from '../../src/main/security/crypto-service';
import {
  deriveKeyUnlockKek,
  keyUnlockWrapAad,
  unwrapForKeyUnlock,
  wrapForKeyUnlock,
  type KeyUnlockSlotBinding,
} from '../../src/main/security/key-unlock-wrap';

const crypto = new CryptoService();
const binding: KeyUnlockSlotBinding = {
  profileId: '11111111-1111-4111-8111-111111111111',
  keyId: '22222222-2222-4222-8222-222222222222',
  credentialId: 'credential-identifier-1234',
  slotId: '33333333-3333-4333-8333-333333333333',
  epoch: 1,
};
const directPrf = Buffer.alloc(32, 1);
const directSalt = Buffer.alloc(32, 2);
const gateKey = Buffer.alloc(32, 3);
const additionalSecret = Buffer.alloc(32, 4);

const fieldChange = fc.oneof(
  fc.record({
    field: fc.constantFrom('profileId', 'keyId', 'credentialId', 'slotId'),
    value: fc.string({ minLength: 1, maxLength: 40 }),
  }),
  fc.record({ field: fc.constant('epoch'), value: fc.integer({ min: 1, max: 1_000_000 }) }),
);

describe('Wrap der Direktentsperrung (ADR 0011)', () => {
  it('leitet den kek genau nach ADR 0011 ab', () => {
    const expected = Buffer.from(
      hkdfSync(
        'sha256',
        directPrf,
        directSalt,
        Buffer.from(
          `kryptris/key-unlock/v1|${binding.profileId}|${binding.keyId}|${binding.slotId}`,
          'utf8',
        ),
        32,
      ),
    );
    expect(deriveKeyUnlockKek(directPrf, directSalt, binding)).toEqual(expected);
    expect(keyUnlockWrapAad(binding).toString('utf8')).toBe(
      `kryptris/key-unlock-wrap/v1|${binding.profileId}|${binding.keyId}|${binding.credentialId}|${binding.slotId}|1`,
    );
  });

  it('packt Gate-Key und Schlüsselgeheimnis aus und überschreibt den Klartext', () => {
    const kek = deriveKeyUnlockKek(directPrf, directSalt, binding);
    const envelope = wrapForKeyUnlock(crypto, kek, gateKey, additionalSecret, binding);
    expect(Buffer.from(envelope.ciphertext, 'base64')).toHaveLength(64);
    expect(unwrapForKeyUnlock(crypto, kek, envelope, binding)).toEqual({
      gateKey,
      additionalSecret,
    });

    const onlyGate = wrapForKeyUnlock(crypto, kek, gateKey, null, binding);
    expect(unwrapForKeyUnlock(crypto, kek, onlyGate, binding)).toEqual({
      gateKey,
      additionalSecret: null,
    });
  });

  it('scheitert bei jeder Änderung eines AAD-Felds', () => {
    const kek = deriveKeyUnlockKek(directPrf, directSalt, binding);
    const envelope = wrapForKeyUnlock(crypto, kek, gateKey, additionalSecret, binding);
    fc.assert(
      fc.property(fieldChange, ({ field, value }) => {
        fc.pre(binding[field] !== value);
        const changed = { ...binding, [field]: value };
        expect(() => unwrapForKeyUnlock(crypto, kek, envelope, changed)).toThrow(
          expect.objectContaining({ code: 'AUTH_FAILED' }),
        );
      }),
    );
  });

  it('liefert für jede Änderung der kek-Bindung einen anderen kek', () => {
    const kek = deriveKeyUnlockKek(directPrf, directSalt, binding);
    fc.assert(
      fc.property(
        fc.constantFrom('profileId', 'keyId', 'slotId'),
        fc.string({ minLength: 1, maxLength: 40 }),
        (field, value) => {
          fc.pre(binding[field] !== value);
          expect(
            deriveKeyUnlockKek(directPrf, directSalt, { ...binding, [field]: value }),
          ).not.toEqual(kek);
        },
      ),
    );
  });

  it('öffnet den Slot mit keinem anderen PRF-Ergebnis und keinem anderen Salt', () => {
    const kek = deriveKeyUnlockKek(directPrf, directSalt, binding);
    const envelope = wrapForKeyUnlock(crypto, kek, gateKey, additionalSecret, binding);
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 32, maxLength: 32 }),
        fc.boolean(),
        (bytes, asSalt) => {
          const other = Buffer.from(bytes);
          fc.pre(!other.equals(asSalt ? directSalt : directPrf));
          const wrongKek = asSalt
            ? deriveKeyUnlockKek(directPrf, other, binding)
            : deriveKeyUnlockKek(other, directSalt, binding);
          expect(() => unwrapForKeyUnlock(crypto, wrongKek, envelope, binding)).toThrow(
            expect.objectContaining({ code: 'AUTH_FAILED' }),
          );
        },
      ),
      { numRuns: 50 },
    );
  });

  it('weist einen veränderten Umschlag als Fehlversuch ab', () => {
    const kek = deriveKeyUnlockKek(directPrf, directSalt, binding);
    const envelope = wrapForKeyUnlock(crypto, kek, gateKey, additionalSecret, binding);
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    ciphertext[0] = (ciphertext[0] ?? 0) ^ 1;
    for (const changed of [
      { ...envelope, ciphertext: ciphertext.toString('base64') },
      { ...envelope, tag: Buffer.alloc(16).toString('base64') },
      { ...envelope, nonce: 'kein-base64' },
    ]) {
      expect(() => unwrapForKeyUnlock(crypto, kek, changed, binding)).toThrow(
        expect.objectContaining({ code: 'AUTH_FAILED' }),
      );
    }
  });

  it('verlangt 32 Byte PRF-Ergebnis und Salt', () => {
    expect(() => deriveKeyUnlockKek(Buffer.alloc(16), directSalt, binding)).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
    expect(() => deriveKeyUnlockKek(directPrf, Buffer.alloc(31), binding)).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
  });
});
