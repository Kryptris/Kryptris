import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

function schemaOf(channel: string) {
  const schema = IPC_REQUEST_SCHEMAS[channel];
  if (schema === undefined) throw new Error(`Das Schema für ${channel} fehlt.`);
  return schema;
}

describe('IPC-Schemas von Windows Hello (ADR 0011)', () => {
  it('nennt die drei Kanäle wie im Plan', () => {
    expect(IPC_CHANNELS.authHelloUnlock).toBe('vaulta:auth:hello-unlock');
    expect(IPC_CHANNELS.factorWindowsHelloEnable).toBe('vaulta:factor:windows-hello-enable');
    expect(IPC_CHANNELS.factorWindowsHelloDisable).toBe('vaulta:factor:windows-hello-disable');
  });

  it('entsperrt ohne jede Eingabe aus dem Renderer', () => {
    const schema = schemaOf(IPC_CHANNELS.authHelloUnlock);
    expect(schema.safeParse(undefined).success).toBe(true);
    // No password, no code, no window handle and no key name come from the renderer.
    for (const input of [
      {},
      { masterPassword: 'geheim' },
      { totpCode: '123456' },
      { window: 'AQID' },
      { credentialName: 'Kryptris-anderes-profil' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('verlangt für die Einrichtung nur das Master-Passwort', () => {
    const schema = schemaOf(IPC_CHANNELS.factorWindowsHelloEnable);
    expect(schema.safeParse({ masterPassword: 'geheim' }).success).toBe(true);
    for (const input of [
      undefined,
      {},
      { masterPassword: '' },
      { masterPassword: 'x'.repeat(1_025) },
      { masterPassword: 'geheim', validUntil: '2099-01-01T00:00:00.000Z' },
      { masterPassword: 'geheim', credentialName: 'Kryptris-anderes-profil' },
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('schaltet ohne Passwort und ohne jede Eingabe aus', () => {
    const schema = schemaOf(IPC_CHANNELS.factorWindowsHelloDisable);
    expect(schema.safeParse(undefined).success).toBe(true);
    for (const input of [{}, { masterPassword: 'geheim' }, { profileId: 'p' }]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });
});
