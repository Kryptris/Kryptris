import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

const PENDING_ID = '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21';

describe('IPC-Schema des Codeschritts beim Entsperren', () => {
  it('nimmt nur die Abfrage-ID und einen 6- bis 8-stelligen Code an', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.authTotpComplete];
    if (schema === undefined) throw new Error('Das Schema fehlt.');
    for (const totpCode of ['123456', '1234567', '12345678']) {
      expect(schema.safeParse({ pendingId: PENDING_ID, totpCode }).success).toBe(true);
    }
    for (const input of [
      undefined,
      {},
      { pendingId: PENDING_ID },
      { totpCode: '123456' },
      { pendingId: 'keine-id', totpCode: '123456' },
      { pendingId: PENDING_ID, totpCode: '12345' },
      { pendingId: PENDING_ID, totpCode: '123456789' },
      { pendingId: PENDING_ID, totpCode: '123 456' },
      { pendingId: PENDING_ID, totpCode: 123456 },
      // The password step is over: the code step takes no password.
      { pendingId: PENDING_ID, totpCode: '123456', masterPassword: 'geheim' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('nimmt beim Verlassen des Codeschritts nur die Abfrage-ID an', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.authTotpCancel];
    if (schema === undefined) throw new Error('Das Schema fehlt.');
    expect(schema.safeParse({ pendingId: PENDING_ID }).success).toBe(true);
    for (const input of [
      undefined,
      {},
      { pendingId: 'keine-id' },
      { pendingId: PENDING_ID, totpCode: '123456' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });
});
