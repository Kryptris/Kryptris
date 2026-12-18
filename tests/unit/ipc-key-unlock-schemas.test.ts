import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

const ID = '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21';

const assertion = {
  id: 'Y3JlZGVudGlhbA',
  rawId: 'Y3JlZGVudGlhbA',
  type: 'public-key',
  clientExtensionResults: {},
  response: { clientDataJSON: 'e30', authenticatorData: 'AAAA', signature: 'c2ln' },
};

/** A registration answer (navigator.credentials.create) is no assertion. */
const registration = {
  ...assertion,
  response: { clientDataJSON: 'e30', attestationObject: 'AAAA' },
};

function schemaOf(channel: string) {
  const schema = IPC_REQUEST_SCHEMAS[channel];
  if (schema === undefined) throw new Error(`Das Schema für ${channel} fehlt.`);
  return schema;
}

describe('IPC-Schemas der Direktentsperrung (ADR 0011)', () => {
  it('beginnt die Entsperrung ohne jede Eingabe', () => {
    const schema = schemaOf(IPC_CHANNELS.authKeyUnlockBegin);
    expect(schema.safeParse(undefined).success).toBe(true);
    for (const input of [{}, { masterPassword: 'geheim' }, { keyId: ID }]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('schließt die Entsperrung nur mit Abfrage-ID, Assertion und PRF-Ergebnis ab', () => {
    const schema = schemaOf(IPC_CHANNELS.authKeyUnlockComplete);
    expect(
      schema.safeParse({ challengeId: ID, response: assertion, prfResult: 'AAAA' }).success,
    ).toBe(true);
    expect(schema.safeParse({ challengeId: ID, response: assertion }).success).toBe(true);
    for (const input of [
      undefined,
      { challengeId: 'keine-id', response: assertion },
      { challengeId: ID, response: registration },
      { challengeId: ID, response: { ...assertion, extra: true } },
      { challengeId: ID, response: assertion, prfResult: 'A'.repeat(513) },
      // No master password and no code on this path.
      { challengeId: ID, response: assertion, masterPassword: 'geheim' },
      { challengeId: ID, response: assertion, totpCode: '123456' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('verlangt für die Einrichtung Schlüssel-ID und Master-Passwort', () => {
    const schema = schemaOf(IPC_CHANNELS.factorKeyUnlockBegin);
    expect(schema.safeParse({ keyId: ID, masterPassword: 'geheim' }).success).toBe(true);
    for (const input of [
      undefined,
      { keyId: ID },
      { keyId: ID, masterPassword: '' },
      { keyId: 'keine-id', masterPassword: 'geheim' },
      { keyId: ID, masterPassword: 'geheim', directSalt: 'AAAA' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('schließt die Einrichtung nur mit zwei Assertionen ab', () => {
    const schema = schemaOf(IPC_CHANNELS.factorKeyUnlockComplete);
    const step = { response: assertion, prfResult: 'AAAA' };
    expect(schema.safeParse({ enrolmentId: ID, first: step, second: step }).success).toBe(true);
    for (const input of [
      { enrolmentId: ID, first: step },
      { enrolmentId: ID, first: step, second: { response: registration, prfResult: 'AAAA' } },
      { enrolmentId: ID, first: step, second: { ...step, gateKey: 'AAAA' } },
      { enrolmentId: ID, first: step, second: step, masterPassword: 'geheim' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('schaltet die Direktentsperrung nur mit der Schlüssel-ID und ohne Passwort aus', () => {
    const schema = schemaOf(IPC_CHANNELS.factorKeyUnlockDisable);
    expect(schema.safeParse({ keyId: ID }).success).toBe(true);
    for (const input of [undefined, {}, { keyId: 'keine-id' }, { keyId: ID, slotId: ID }]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });
});
