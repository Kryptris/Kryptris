import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

const PAIRING_ID = 'AAECAwQFBgcICQoLDA0ODw';

function schemaOf(channel: string) {
  const schema = IPC_REQUEST_SCHEMAS[channel];
  if (schema === undefined) throw new Error(`Das Schema für ${channel} fehlt.`);
  return schema;
}

describe('IPC-Schemas der Browser-Anbindung (ADR 0012)', () => {
  it('liest den Status und bestätigt die Neuregistrierung ohne jede Eingabe', () => {
    for (const channel of [IPC_CHANNELS.browserStatus, IPC_CHANNELS.browserConfirmReregistration]) {
      const schema = schemaOf(channel);
      expect(schema.safeParse(undefined).success).toBe(true);
      for (const input of [{}, { replaceStale: true }, { path: 'C:\\anders.exe' }]) {
        expect(schema.safeParse(input).success).toBe(false);
      }
    }
  });

  it('schaltet ein mit Master-Passwort und nimmt nichts weiter an', () => {
    const schema = schemaOf(IPC_CHANNELS.browserSetEnabled);
    for (const input of [
      { enabled: true, masterPassword: 'geheim' },
      { enabled: false },
      { enabled: false, masterPassword: 'geheim' },
    ]) {
      expect(schema.safeParse(input).success).toBe(true);
    }
    for (const input of [
      undefined,
      {},
      { enabled: 'true', masterPassword: 'geheim' },
      { enabled: true, masterPassword: '' },
      { enabled: true, masterPassword: 'x'.repeat(1_025) },
      { enabled: true, masterPassword: 'geheim', extensionId: 'a'.repeat(32) },
      { enabled: true, masterPassword: 'geheim', pipeName: '\\\\.\\pipe\\anders' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('trennt und aktiviert nur eine Kopplung mit gültiger ID', () => {
    for (const channel of [IPC_CHANNELS.browserRevoke, IPC_CHANNELS.browserResume]) {
      const schema = schemaOf(channel);
      expect(schema.safeParse({ pairingId: PAIRING_ID }).success).toBe(true);
      for (const input of [
        undefined,
        {},
        { pairingId: '' },
        { pairingId: `${PAIRING_ID}A` },
        { pairingId: 'AAECAwQFBgcICQoLDA0OD+' },
        { pairingId: PAIRING_ID, all: true },
      ]) {
        expect(schema.safeParse(input).success).toBe(false);
      }
    }
  });

  it('beantwortet die Kopplungsanfrage mit Entscheidung und Browsernamen, nie mit dem Code', () => {
    const schema = schemaOf(IPC_CHANNELS.browserAnswerPairing);
    const requestId = randomUUID();
    for (const input of [
      { requestId, accept: true, browserName: 'Chrome Arbeit' },
      { requestId, accept: true },
      { requestId, accept: false },
    ]) {
      expect(schema.safeParse(input).success).toBe(true);
    }
    for (const input of [
      undefined,
      { accept: true },
      { requestId: 'keine-uuid', accept: true },
      { requestId, accept: 'ja' },
      { requestId, accept: true, browserName: 'x'.repeat(61) },
      { requestId, accept: true, code: '123456' },
      { requestId, accept: true, pairingId: PAIRING_ID },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });
});
