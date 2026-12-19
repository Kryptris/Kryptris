import { afterEach, describe, expect, it } from 'vitest';

import { UnusableAttachmentError } from '../../src/main/services/attachment-service';
import { DataQualityService } from '../../src/main/services/data-quality-service';
import { EntryLifecycleService } from '../../src/main/services/entry-lifecycle-service';
import { ProductivityService } from '../../src/main/services/productivity-service';
import { ReportService } from '../../src/main/services/report-service';
import { SecurityCheckService } from '../../src/main/services/security-check-service';
import { TemplateService } from '../../src/main/services/template-service';
import { TrashRetentionService } from '../../src/main/services/trash-retention-service';
import {
  parseVaultDocumentV1,
  parseVaultDocumentV2,
  readVaultDocumentFormatVersion,
} from '../../src/main/services/vault-service';
import { VaultaError } from '../../src/shared/errors';
import { catalogue, setLanguage, type Language } from '../../src/shared/i18n';
import {
  createDefaultEntryLifecycleMetadata,
  type EntryTemplate,
  type VaultDocument,
} from '../../src/shared/models';

/** The text of what `action` throws or rejects with, in the given language. */
async function errorIn(
  language: Language,
  action: () => unknown,
): Promise<{ code: string; message: string; action: string | null }> {
  setLanguage(language);
  try {
    await action();
  } catch (error) {
    if (error instanceof VaultaError) {
      return { code: error.code, message: error.message, action: error.action };
    }
    // DataQualityError: main turns it into a VaultaError with the same message.
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
      return { code: error.code, message: error.message, action: null };
    }
    throw error;
  }
  throw new Error('Kein Fehler geworfen.');
}

/** A vault whose entries carry only the tags the tag actions read. */
function taggedVault(tags: string[][]): VaultDocument {
  return {
    formatVersion: 2,
    id: 'vault-1',
    name: 'Privat',
    color: '#22d3c5',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    folders: [],
    entries: tags.map((entryTags, index) => ({ id: `entry-${String(index)}`, tags: entryTags })),
  } as unknown as VaultDocument;
}

function template(fields: EntryTemplate['fields'], name = 'Server'): EntryTemplate {
  return {
    id: 'template-1',
    name,
    entryType: 'secure-note',
    fields,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

afterEach(() => {
  setLanguage('de');
});

describe('Fehler zu Tresorinhalten in der Sprache beim Werfen', () => {
  it('nennt neuere und alte Formatversionen mit den Versionsnummern', async () => {
    const newer = () => readVaultDocumentFormatVersion({ formatVersion: 3 });
    expect(await errorIn('de', newer)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message:
        'Kryptris-Tresorinhalt verwendet die neuere Formatversion 3; unterstützt wird Version 2.',
      action:
        'Öffne diese Daten mit einer neueren Kryptris-Version. Die Datei wurde nicht verändert.',
    });
    expect(await errorIn('en', newer)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message:
        'The Kryptris vault content uses the newer format version 3; version 2 is supported.',
      action: 'Open this data with a newer version of Kryptris. The file has not been changed.',
    });

    const legacy = () => parseVaultDocumentV2({ formatVersion: 1 }, 'vault-1');
    expect(await errorIn('de', legacy)).toMatchObject({
      message:
        'Der Tresorinhalt verwendet Formatversion 1 und muss vor der normalen Verwendung auf Version 2 migriert werden.',
      action: 'Die Datei wurde nicht verändert.',
    });
    expect(await errorIn('en', legacy)).toMatchObject({
      message:
        'The vault content uses format version 1 and must be migrated to version 2 before normal use.',
      action: 'The file has not been changed.',
    });

    const v1Reader = () => parseVaultDocumentV1({ formatVersion: 2 }, 'vault-1');
    expect((await errorIn('de', v1Reader)).message).toBe(
      'Der V1-Leser akzeptiert keine Tresorinhalte der Formatversion 2.',
    );
    expect((await errorIn('en', v1Reader)).message).toBe(
      'The V1 reader does not accept vault content in format version 2.',
    );

    const damaged = () => readVaultDocumentFormatVersion(null);
    expect((await errorIn('de', damaged)).message).toBe('Der Tresorcontainer ist beschädigt.');
    expect((await errorIn('en', damaged)).message).toBe('The vault container is damaged.');
  });

  it('nennt bei Vorlagen die Grenzen aus den Konstanten und das Feld des Nutzers', async () => {
    const service = new TemplateService();
    const longName = () => service.save(template([], 'x'.repeat(81)));
    expect((await errorIn('de', longName)).message).toBe(
      'Der Vorlagenname muss zwischen 1 und 80 Zeichen lang sein.',
    );
    expect((await errorIn('en', longName)).message).toBe(
      'The template name must be between 1 and 80 characters long.',
    );

    const manyFields = () =>
      service.save(
        template(
          Array.from({ length: 101 }, (_, index) => ({
            label: `Feld ${String(index)}`,
            type: 'text' as const,
            secret: false,
            defaultValue: '',
          })),
        ),
      );
    expect((await errorIn('de', manyFields)).message).toBe(
      'Eine Vorlage darf höchstens 100 Felder enthalten.',
    );
    expect((await errorIn('en', manyFields)).message).toBe(
      'A template can contain at most 100 fields.',
    );

    const toggle = () =>
      service.save(
        template([{ label: 'Aktiv', type: 'boolean', secret: false, defaultValue: 'ja' }]),
      );
    expect((await errorIn('de', toggle)).message).toBe(
      'Das Feld „Aktiv“ benötigt einen Ein/Aus-Standardwert.',
    );
    expect((await errorIn('en', toggle)).message).toBe(
      'The field “Aktiv” needs an on/off default value.',
    );

    const missing = () => service.delete('unknown');
    expect(await errorIn('de', missing)).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Die Vorlage wurde nicht gefunden.',
    });
    expect(await errorIn('en', missing)).toMatchObject({
      code: 'NOT_FOUND',
      message: 'The template was not found.',
    });
  });

  it('meldet Tags, Stapelaktionen und Lebenszyklusdaten', async () => {
    const productivity = new ProductivityService();
    const vault = taggedVault([['Arbeit'], ['Privat']]);
    const targetExists = () => productivity.renameTag(vault, 'Arbeit', 'Privat');
    expect((await errorIn('de', targetExists)).message).toBe(
      'Der Ziel-Tag existiert bereits. Verwende Zusammenführen.',
    );
    expect((await errorIn('en', targetExists)).message).toBe(
      'The target tag already exists. Use Merge.',
    );

    const wrongVault = () =>
      productivity.applyBatch(vault, {
        vaultId: 'vault-2',
        entryIds: ['entry-0'],
        action: { type: 'favorite', value: true },
      });
    expect((await errorIn('de', wrongVault)).message).toBe(
      'Batch-Aktion und Tresor passen nicht zusammen.',
    );
    expect((await errorIn('en', wrongVault)).message).toBe(
      'The batch action and the vault do not match.',
    );

    const lifecycle = new EntryLifecycleService();
    const badDate = () =>
      lifecycle.assertShape({
        ...createDefaultEntryLifecycleMetadata(),
        nextRotationDate: '2026-02-30',
      });
    expect((await errorIn('de', badDate)).message).toBe('Das nächste Rotationsdatum ist ungültig.');
    expect((await errorIn('en', badDate)).message).toBe('The next rotation date is invalid.');

    const trash = () => new TrashRetentionService({ sweepIntervalMs: 0 });
    expect((await errorIn('de', trash)).message).toBe('Das Papierkorb-Prüfintervall ist ungültig.');
    expect((await errorIn('en', trash)).message).toBe(
      'The check interval of the trash is invalid.',
    );
  });

  it('nennt bei fehlenden und beschädigten Anhängen Tresor und Eintrag', async () => {
    const unnamed = () => {
      throw new UnusableAttachmentError('missing', {
        vaultId: 'vault-1',
        attachmentId: 'attachment-1',
        entryTitle: null,
        fileName: null,
        vaultName: 'Privat',
      });
    };
    expect(await errorIn('de', unnamed)).toEqual({
      code: 'CONFLICT',
      message: 'Die Datei eines Anhangs fehlt.',
      action:
        'Öffne den Tresor „Privat“ und starte das Backup erneut, dann nennt Kryptris den Eintrag. Oder stelle den Anhang aus einem Backup wieder her.',
    });
    expect(await errorIn('en', unnamed)).toEqual({
      code: 'CONFLICT',
      message: 'The file of an attachment is missing.',
      action:
        'Open the vault “Privat” and start the backup again; Kryptris then names the entry. Or restore the attachment from a backup.',
    });

    const named = () => {
      throw new UnusableAttachmentError('damaged', {
        vaultId: 'vault-1',
        attachmentId: 'attachment-1',
        entryTitle: 'Bank',
        fileName: 'vertrag.pdf',
        vaultName: 'Privat',
      });
    };
    expect(await errorIn('de', named)).toEqual({
      code: 'CORRUPT_DATA',
      message: 'Ein Anhang ist beschädigt.',
      action:
        'Entferne den Anhang von „Bank“ im Tresor „Privat“ oder stelle ihn aus einem Backup wieder her.',
    });
    expect(await errorIn('en', named)).toEqual({
      code: 'CORRUPT_DATA',
      message: 'An attachment is damaged.',
      action:
        'Remove the attachment from “Bank” in the vault “Privat” or restore it from a backup.',
    });
  });

  it('meldet Prüfungen, Bericht und Datenqualität', async () => {
    const report = () => new ReportService().generate([], { now: new Date(Number.NaN) });
    expect((await errorIn('de', report)).message).toBe('Der Berichtszeitpunkt ist ungültig.');
    expect((await errorIn('en', report)).message).toBe('The time of the report is invalid.');

    const check = () => new SecurityCheckService().scan([], { now: new Date(Number.NaN) });
    expect((await errorIn('de', check)).message).toBe('Der Prüfzeitpunkt ist ungültig.');
    expect((await errorIn('en', check)).message).toBe('The time of the check is invalid.');

    const quality = () =>
      new DataQualityService().scan({ document: taggedVault([]) }, { batchSize: 0 });
    expect(await errorIn('de', quality)).toEqual({
      code: 'INVALID_INPUT',
      message: 'Die Batch-Größe ist ungültig.',
      action: null,
    });
    expect(await errorIn('en', quality)).toEqual({
      code: 'INVALID_INPUT',
      message: 'The batch size is invalid.',
      action: null,
    });
  });

  it('benennt die Sammlung einer mehrdeutigen ID als ganzen Satz', () => {
    const de = catalogue('de').errors.duplicates.ambiguousId;
    const en = catalogue('en').errors.duplicates.ambiguousId;
    expect(de.message('customFields')).toBe('Eigene Felder enthalten eine mehrdeutige ID.');
    expect(de.message('addresses')).toBe('Adressen enthalten eine mehrdeutige ID.');
    expect(de.message('attachments')).toBe('Anhänge enthalten eine mehrdeutige ID.');
    expect(en.message('customFields')).toBe('Custom fields contain an ambiguous ID.');
    expect(en.message('attachments')).toBe('Attachments contain an ambiguous ID.');
  });

  it('sagt beim Zusammenführen „carried over“ wie das Ergebnis der Zusammenführung', () => {
    const de = catalogue('de').errors.duplicates;
    const en = catalogue('en').errors.duplicates;
    expect(de.foreignFolder.message).toBe(
      'Ein Ordner aus einem anderen Tresor kann nicht direkt übernommen werden.',
    );
    expect(de.attachmentNeedsReservedId.message).toBe(
      'Ein übernommener Anhang benötigt eine neue, zuvor reservierte Ziel-ID.',
    );
    expect(de.attachmentGone.message).toBe('Der zu übernehmende Anhang ist nicht mehr vorhanden.');
    expect(en.foreignFolder.message).toBe(
      'A folder from another vault cannot be carried over directly.',
    );
    expect(en.attachmentNeedsReservedId.message).toBe(
      'An attachment that is carried over needs a new target ID reserved beforehand.',
    );
    expect(en.attachmentGone.message).toBe('The attachment to be carried over no longer exists.');
    expect(catalogue('en').dataQuality.duplicates.copiedAttachments(1)).toBe(
      'One attachment was carried over.',
    );
  });
});
