import { describe, expect, it } from 'vitest';

import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

const VAULT_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = '22222222-2222-4222-8222-222222222222';

// Each emoji is one code point and two UTF-16 units.
const KEY = '🔑';
const sixKeys = KEY.repeat(6);
const emojiPackagePassword = 'Tresor🔑🔒🗝🧷📦';

function accepts(channel: string, input: unknown): boolean {
  const schema = IPC_REQUEST_SCHEMAS[channel];
  if (schema === undefined) throw new Error(`Kein Schema für ${channel}.`);
  return schema.safeParse(input).success;
}

// Every channel that takes a new password or the password of a vault package.
const passwordChannels: ReadonlyArray<{
  channel: string;
  maximum: number;
  input: (password: string) => unknown;
}> = [
  {
    channel: 'vaulta:setup:begin',
    maximum: 1_024,
    input: (password) => ({ masterPassword: password, vaultName: 'Privat', enableRecovery: true }),
  },
  {
    channel: 'vaulta:auth:recover',
    maximum: 1_024,
    input: (password) => ({ recoveryKey: 'A'.repeat(32), newMasterPassword: password }),
  },
  {
    channel: 'vaulta:auth:change-master-password',
    maximum: 1_024,
    input: (password) => ({ currentPassword: 'x', newPassword: password }),
  },
  {
    channel: 'vaulta:backup:restore',
    maximum: 1_024,
    input: (password) => ({
      credential: { type: 'recovery', value: 'A'.repeat(32) },
      newMasterPassword: password,
    }),
  },
  {
    channel: 'vaulta:vault-package:export',
    maximum: 4_096,
    input: (password) => ({
      vaultId: VAULT_ID,
      exportPassword: password,
      includeAttachments: false,
    }),
  },
  {
    channel: 'vaulta:vault-package:preview-import',
    maximum: 4_096,
    input: (password) => ({ exportPassword: password }),
  },
  {
    channel: 'vaulta:vault-package:import',
    maximum: 4_096,
    input: (password) => ({
      token: TOKEN,
      exportPassword: password,
      targetVaultName: 'Import',
      allowNameConflict: false,
    }),
  },
];

describe('Passwortlängen der IPC-Schemas', () => {
  it.each(passwordChannels)(
    '$channel misst das Passwort in UTF-16-Einheiten wie Oberfläche und Dienste',
    ({ channel, maximum, input }) => {
      expect(emojiPackagePassword).toHaveLength(16);
      expect([...emojiPackagePassword]).toHaveLength(11);

      // Twelve units from six emoji pass the same `length >= 12` gate the forms use.
      expect(accepts(channel, input(sixKeys))).toBe(true);
      expect(accepts(channel, input(emojiPackagePassword))).toBe(true);
      expect(accepts(channel, input('a'.repeat(12)))).toBe(true);

      expect(accepts(channel, input('a'.repeat(11)))).toBe(false);
      expect(accepts(channel, input(`${KEY.repeat(5)}a`))).toBe(false);

      expect(accepts(channel, input('a'.repeat(maximum)))).toBe(true);
      expect(accepts(channel, input(KEY.repeat(maximum / 2)))).toBe(true);
      expect(accepts(channel, input('a'.repeat(maximum + 1)))).toBe(false);
      expect(accepts(channel, input(`${KEY.repeat(maximum / 2)}a`))).toBe(false);
    },
  );

  it('lässt das Entsperren mit einem kurzen vorhandenen Passwort unverändert zu', () => {
    expect(accepts('vaulta:auth:unlock', { masterPassword: KEY })).toBe(true);
    expect(accepts('vaulta:auth:unlock', { masterPassword: '' })).toBe(false);
  });
});
