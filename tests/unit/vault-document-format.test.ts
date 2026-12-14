import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  entryInputSchema,
  entryTemplateSchema,
  IPC_REQUEST_SCHEMAS,
  savedViewRecordSchema,
  vaultDocumentV2Schema,
} from '../../src/shared/schemas';
import {
  parseVaultDocumentV1,
  parseVaultDocumentV2,
  readVaultDocumentFormatVersion,
} from '../../src/main/services/vault-service';
import { parseAuthenticatedVaultPackageDocument } from '../../src/main/services/vault-package-service';

const fixtures = path.resolve('tests', 'fixtures', 'migrations');
const vaultId = '10000000-0000-4000-8000-000000000001';

describe('VaultDocument V1/V2', () => {
  it('verwendet getrennte, strikte Leser ohne Werte zu normalisieren', async () => {
    const v1 = await readFixture('vault-document-v1.json');
    const v2 = await readFixture('vault-document-v2.json');

    expect(parseVaultDocumentV1(v1, vaultId)).toBe(v1);
    expect(parseVaultDocumentV2(v2, vaultId)).toBe(v2);
    expect(() => parseVaultDocumentV2(v1, vaultId)).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
    expect(() => parseVaultDocumentV1(v2, vaultId)).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
  });

  it('verlangt in V2 Lifecycle-Metadaten und lehnt unbekannte Felder ab', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const missingLifecycle = structuredClone(v2);
    const entries = missingLifecycle.entries as Array<Record<string, unknown>>;
    delete entries[0]?.lifecycle;
    const extraField = { ...v2, unrecognized: true };

    expect(() => parseVaultDocumentV2(missingLifecycle, vaultId)).toThrowError(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );
    expect(() => parseVaultDocumentV2(extraField, vaultId)).toThrowError(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );
  });

  it('ergänzt nur im bereits authentifizierten Paketdecoder fehlende historische V2-Lebenszyklen', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const missingLifecycle = structuredClone(v2);
    const entries = missingLifecycle.entries as Array<Record<string, unknown>>;
    delete entries[0]?.lifecycle;

    const parsed = parseAuthenticatedVaultPackageDocument(missingLifecycle);

    expect(parsed.entries[0]?.lifecycle).toEqual({
      rotationIntervalDays: null,
      nextRotationDate: null,
      rotationExcluded: false,
      twoFactorStatus: 'unknown',
      expiryReminderDate: null,
    });
    expect(() => parseVaultDocumentV2(missingLifecycle, vaultId)).toThrowError(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );
  });

  it('lehnt im Paketdecoder partielle oder sonst ungültige V2-Lebenszyklen weiter ab', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const partialLifecycle = structuredClone(v2);
    const partialEntry = (partialLifecycle.entries as Array<Record<string, unknown>>)[0];
    if (partialEntry === undefined) throw new Error('Fixture-Eintrag fehlt');
    partialEntry.lifecycle = { rotationIntervalDays: null };

    const extraStoredField = structuredClone(v2);
    const entries = extraStoredField.entries as Array<Record<string, unknown>>;
    delete entries[0]?.lifecycle;
    entries[0]!.unrecognized = true;

    for (const invalid of [partialLifecycle, extraStoredField]) {
      expect(() => parseAuthenticatedVaultPackageDocument(invalid)).toThrowError(
        expect.objectContaining({ code: 'CORRUPT_DATA' }),
      );
    }
  });

  it('lehnt Zukunftsversionen fail-closed ab', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const future = { ...v2, formatVersion: 3 };

    expect(() => readVaultDocumentFormatVersion(future)).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
    expect(() => parseVaultDocumentV2(future, vaultId)).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
  });

  it('erzwingt typgebundene Lifecycle-Semantik im gespeicherten V2-Format', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const entry = (v2.entries as Array<Record<string, unknown>>)[0];
    if (entry === undefined) throw new Error('Fixture-Eintrag fehlt');

    const excludedWithSchedule = withLifecycle(v2, {
      rotationIntervalDays: 30,
      nextRotationDate: '2026-08-20',
      rotationExcluded: true,
      twoFactorStatus: 'unknown',
      expiryReminderDate: null,
    });
    const nextWithoutInterval = withLifecycle(v2, {
      rotationIntervalDays: null,
      nextRotationDate: '2026-08-20',
      rotationExcluded: false,
      twoFactorStatus: 'unknown',
      expiryReminderDate: null,
    });
    const nonCredentialRotation = structuredClone(v2);
    const nonCredentialEntry = (nonCredentialRotation.entries as Array<Record<string, unknown>>)[0];
    if (nonCredentialEntry === undefined) throw new Error('Fixture-Eintrag fehlt');
    nonCredentialEntry.data = { type: 'file', value: { description: 'Datei' } };
    nonCredentialEntry.lifecycle = {
      rotationIntervalDays: 30,
      nextRotationDate: null,
      rotationExcluded: false,
      twoFactorStatus: 'inactive',
      expiryReminderDate: null,
    };
    const credentialExpiry = withLifecycle(v2, {
      rotationIntervalDays: null,
      nextRotationDate: null,
      rotationExcluded: false,
      twoFactorStatus: 'unknown',
      expiryReminderDate: '2026-08-20',
    });

    for (const invalid of [
      excludedWithSchedule,
      nextWithoutInterval,
      nonCredentialRotation,
      credentialExpiry,
    ]) {
      expect(vaultDocumentV2Schema.safeParse(invalid).success).toBe(false);
    }
  });

  it('lehnt dieselben ungültigen Kombinationen am normalen Eingaberand ab', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    const stored = (v2.entries as Array<Record<string, unknown>>)[0];
    if (stored === undefined) throw new Error('Fixture-Eintrag fehlt');
    const {
      vaultId: ignoredVaultId,
      attachments: ignoredAttachments,
      createdAt: ignoredCreatedAt,
      updatedAt: ignoredUpdatedAt,
      secretChangedAt: ignoredSecretChangedAt,
      lastUsedAt: ignoredLastUsedAt,
      deletedAt: ignoredDeletedAt,
      ...input
    } = stored;
    void ignoredVaultId;
    void ignoredAttachments;
    void ignoredCreatedAt;
    void ignoredUpdatedAt;
    void ignoredSecretChangedAt;
    void ignoredLastUsedAt;
    void ignoredDeletedAt;
    input.lifecycle = {
      rotationIntervalDays: null,
      nextRotationDate: '2026-08-20',
      rotationExcluded: false,
      twoFactorStatus: 'unknown',
      expiryReminderDate: null,
    };

    expect(entryInputSchema.safeParse(input).success).toBe(false);
  });

  // The grammar of stored timestamps is part of the read contract: a library update must not
  // decide which existing documents still open.
  const readableTimestamps = [
    '2026-06-07T08:09:10.000Z',
    '2026-06-07T08:09:10Z',
    '2026-06-07T08:09:10.123456Z',
    '2026-06-07T08:09Z',
    '2024-02-29T23:59Z',
  ];
  const unreadableTimestamps = [
    '2026-06-07T08:09:10.000',
    '2026-06-07T08:09',
    '2026-06-07T08:09:10+02:00',
    '2026-06-07T08:09+02:00',
    '2026-06-07T08Z',
    '2026-06-07T08:09z',
    '2026-06-07t08:09:10Z',
    '2026-06-07 08:09:10Z',
    '2026-02-30T08:09Z',
    '2026-06-07T24:00Z',
    '2026-06-07T08:60Z',
    '2026-06-07T08:09:10Z\n',
    '',
  ];

  it('liest gespeicherte UTC-Zeitstempel mit und ohne Sekunden und nichts anderes', async () => {
    const v1 = await readFixture('vault-document-v1.json');
    const v2 = await readFixture('vault-document-v2.json');
    const documentFields = ['createdAt', 'updatedAt'];
    const entryFields = ['createdAt', 'updatedAt', 'secretChangedAt', 'lastUsedAt', 'deletedAt'];

    const withTimestamp = (
      document: Record<string, unknown>,
      target: 'document' | 'entry',
      field: string,
      value: string,
    ): Record<string, unknown> => {
      const result = structuredClone(document);
      const entry = (result.entries as Array<Record<string, unknown>>)[0];
      if (entry === undefined) throw new Error('Fixture-Eintrag fehlt');
      (target === 'document' ? result : entry)[field] = value;
      return result;
    };
    const cases = [
      ...documentFields.map((field) => ({ target: 'document' as const, field })),
      ...entryFields.map((field) => ({ target: 'entry' as const, field })),
    ];

    for (const { target, field } of cases) {
      for (const value of readableTimestamps) {
        const changedV2 = withTimestamp(v2, target, field, value);
        expect(parseVaultDocumentV2(changedV2, vaultId), `${field} ${value}`).toBe(changedV2);
        const changedV1 = withTimestamp(v1, target, field, value);
        expect(parseVaultDocumentV1(changedV1, vaultId), `${field} ${value}`).toBe(changedV1);
      }
      for (const value of unreadableTimestamps) {
        expect(
          () => parseVaultDocumentV2(withTimestamp(v2, target, field, value), vaultId),
          `${field} ${JSON.stringify(value)}`,
        ).toThrowError(expect.objectContaining({ code: 'CORRUPT_DATA' }));
        expect(
          () => parseVaultDocumentV1(withTimestamp(v1, target, field, value), vaultId),
          `${field} ${JSON.stringify(value)}`,
        ).toThrowError(expect.objectContaining({ code: 'CORRUPT_DATA' }));
      }
    }
  });

  it('nimmt einen lesbaren Zeitstempel auch als Revisionsangabe und in Ansichten an', () => {
    const trash = IPC_REQUEST_SCHEMAS['vaulta:entry:trash'];
    if (trash === undefined) throw new Error('Schema fehlt');
    const reference = { vaultId, entryId: '10000000-0000-4000-8000-000000000002' };
    const savedView = {
      id: '10000000-0000-4000-8000-000000000003',
      vaultId,
      name: 'Ansicht',
      filters: {
        search: '',
        view: 'all',
        types: [],
        tags: [],
        folderId: null,
        security: [],
        smartView: null,
      },
      order: 0,
      createdAt: '2026-06-07T08:09:10.000Z',
    };

    for (const updatedAt of readableTimestamps) {
      expect(trash.safeParse({ ...reference, updatedAt }).success, updatedAt).toBe(true);
      expect(savedViewRecordSchema.safeParse({ ...savedView, updatedAt }).success).toBe(true);
    }
    for (const updatedAt of unreadableTimestamps) {
      expect(trash.safeParse({ ...reference, updatedAt }).success, updatedAt).toBe(false);
      expect(savedViewRecordSchema.safeParse({ ...savedView, updatedAt }).success).toBe(false);
    }
  });

  it('liest gespeicherte Vorlagen mit und ohne Sekunden, auch mit UTC-Versatz', () => {
    const template = {
      id: '10000000-0000-4000-8000-000000000004',
      name: 'Vorlage',
      entryType: 'credential',
      fields: [],
      createdAt: '2026-06-07T08:09:10.000Z',
    };

    for (const updatedAt of [
      '2026-06-07T08:09:10.000Z',
      '2026-06-07T08:09:10+02:00',
      '2026-06-07T08:09Z',
      '2026-06-07T08:09+02:00',
    ]) {
      expect(entryTemplateSchema.safeParse({ ...template, updatedAt }).success, updatedAt).toBe(
        true,
      );
    }
    for (const updatedAt of [
      '2026-06-07T08:09',
      '2026-06-07T08:09+0200',
      '2026-06-07T08Z',
      '2026-06-07 08:09Z',
      '2026-02-30T08:09Z',
    ]) {
      expect(entryTemplateSchema.safeParse({ ...template, updatedAt }).success, updatedAt).toBe(
        false,
      );
    }
  });

  it('lehnt einen eigenen __proto__-Schlüssel in strikten Objekten ab', async () => {
    const v2 = await readFixture('vault-document-v2.json');
    // JSON.parse creates an own property; an object literal would set the prototype instead.
    const withOwnProto = (value: unknown): Record<string, unknown> =>
      JSON.parse(`${JSON.stringify(value).slice(0, -1)},"__proto__":{"polluted":true}}`) as Record<
        string,
        unknown
      >;

    const pollutedDocument = withOwnProto(v2);
    expect(Object.keys(pollutedDocument)).toContain('__proto__');
    expect(() => parseVaultDocumentV2(pollutedDocument, vaultId)).toThrowError(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );

    const pollutedEntry = structuredClone(v2);
    const entries = pollutedEntry.entries as Array<Record<string, unknown>>;
    entries[0] = withOwnProto(entries[0]);
    expect(() => parseVaultDocumentV2(pollutedEntry, vaultId)).toThrowError(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );

    const restore = IPC_REQUEST_SCHEMAS['vaulta:entry:restore'];
    if (restore === undefined) throw new Error('Schema fehlt');
    const reference = { vaultId, entryId: '10000000-0000-4000-8000-000000000002' };
    expect(restore.safeParse(reference).success).toBe(true);
    expect(restore.safeParse(withOwnProto(reference)).success).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

async function readFixture(fileName: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path.join(fixtures, fileName), 'utf8')) as Record<
    string,
    unknown
  >;
}

function withLifecycle(
  document: Record<string, unknown>,
  lifecycle: Record<string, unknown>,
): Record<string, unknown> {
  const result = structuredClone(document);
  const entry = (result.entries as Array<Record<string, unknown>>)[0];
  if (entry === undefined) throw new Error('Fixture-Eintrag fehlt');
  entry.lifecycle = lifecycle;
  return result;
}
