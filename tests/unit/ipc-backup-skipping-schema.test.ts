import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

describe('IPC-Schema der Rückfrage „Ohne diese Anhänge sichern“', () => {
  it('nimmt nur ein Token und sonst nichts an', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.backupCreateSkipping];
    if (schema === undefined) throw new Error('Das Schema fehlt.');
    expect(schema.safeParse({ token: '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21' }).success).toBe(true);
    for (const input of [
      undefined,
      {},
      { token: 'kein-token' },
      { token: '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21', destination: 'C:\\Backup' },
      { token: '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21', skip: ['vault/attachment'] },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });
});

describe('IPC-Schema des Klartextexports', () => {
  it('leitet das Kryptris-Backup nicht mehr über den Export', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.exportExecute];
    if (schema === undefined) throw new Error('Das Schema fehlt.');
    const input = {
      vaultIds: ['2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21'],
      warningAccepted: true,
      confirmation: 'EXPORTIEREN',
      includeAttachments: false,
    };
    expect(schema.safeParse({ ...input, format: 'json' }).success).toBe(true);
    expect(schema.safeParse({ ...input, format: 'vaulta-backup' }).success).toBe(false);
  });
});
