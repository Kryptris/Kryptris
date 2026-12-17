import { describe, expect, it } from 'vitest';

import { ImportService } from '../../src/main/services/import-service';
import { PROTON_ITEMS, protonExport } from './proton-pass-fixtures';

async function previewJson(items: readonly object[]) {
  const service = new ImportService();
  const preview = await service.preview({
    format: 'protonpass-json',
    sourceName: 'data.json',
    content: protonExport(items),
  });
  const entries = service.materialize(
    preview.token,
    preview.candidates.map((candidate) => candidate.sourceIndex),
  );
  return { preview, entries };
}

describe('Proton-Pass-JSON-Import', () => {
  it('liest Logins mit E-Mail, Benutzername, Autofill-Adressen, TOTP und Zusatzfeldern', async () => {
    const { preview, entries } = await previewJson([PROTON_ITEMS.login, PROTON_ITEMS.emailOnly]);

    expect(preview.errors).toEqual([]);
    const [login, emailOnly] = entries;
    expect(login?.folderName).toBe('Privat');
    expect(login?.entry.title).toBe('Portal');
    expect(login?.entry.note).toBe('Notiz zum Login');
    expect(login?.entry.data).toMatchObject({
      type: 'credential',
      value: {
        username: 'person',
        password: 'login-geheim',
        websites: ['https://portal.example.invalid', 'https://login.example.invalid/'],
        totp: { secret: 'JBSWY3DPEHPK3PXP', issuer: 'Portal' },
      },
    });
    expect(login?.entry.customFields).toEqual([
      expect.objectContaining({ label: 'E-Mail', value: 'person@example.invalid', order: 0 }),
      expect.objectContaining({ label: 'Mandant', value: 'Nord', type: 'text', order: 1 }),
      expect.objectContaining({ label: 'Support-PIN', value: '1234', secret: true, order: 2 }),
    ]);
    expect(emailOnly?.entry.data).toMatchObject({
      type: 'credential',
      value: { username: 'nur-mail@example.invalid', websites: ['https://mail.example.invalid'] },
    });
    expect(emailOnly?.entry.customFields).toEqual([]);
  });

  it('liest Notizen, Kreditkarten und Identitäten als eigene Eintragstypen', async () => {
    const { preview, entries } = await previewJson([
      PROTON_ITEMS.note,
      PROTON_ITEMS.card,
      PROTON_ITEMS.identity,
    ]);

    expect(preview.errors).toEqual([]);
    expect(preview.candidates.map((candidate) => candidate.type)).toEqual([
      'secure-note',
      'credit-card',
      'identity',
    ]);
    expect(entries[0]?.entry.data).toEqual({
      type: 'secure-note',
      value: { markdown: '# Überschrift\nText' },
    });
    expect(entries[1]?.entry.note).toBe('Kartennotiz');
    expect(entries[1]?.entry.data).toEqual({
      type: 'credit-card',
      value: {
        cardName: 'Karte',
        cardholder: 'Erika Beispiel',
        number: '4111111111111111',
        expiryMonth: 7,
        expiryYear: 2030,
        cvc: '123',
        pin: '9876',
        issuer: '',
        cardType: 'Visa',
        billingAddress: '',
        servicePhone: '',
        website: '',
      },
    });
    const identity = entries[2]?.entry;
    expect(identity?.note).toBe('Identitätsnotiz');
    expect(identity?.data).toMatchObject({
      type: 'identity',
      value: {
        firstName: 'Erika',
        middleName: '',
        lastName: 'Beispiel',
        birthDate: '1990-01-31',
        emails: ['erika@example.invalid', 'erika.work@example.invalid'],
        phones: ['+49 30 000000'],
        addresses: [
          {
            label: 'Adresse',
            street: 'Musterweg 1',
            postalCode: '12345',
            city: 'Musterstadt',
            region: 'Berlin',
            country: 'Deutschland',
          },
        ],
        passportNumber: 'C01X00T47',
        taxNumber: '12 345678 A 123',
      },
    });
    expect(identity?.customFields.map((field) => [field.label, field.value])).toEqual([
      ['Vollständiger Name', 'Erika M. Beispiel'],
      ['Geschlecht', 'weiblich'],
      ['Führerscheinnummer', 'B072RRE2I55'],
      ['Webseite', 'https://erika.example.invalid'],
      ['Firma', 'Beispiel GmbH'],
      ['Spitzname', 'Eri'],
    ]);
  });

  it('überspringt Aliasse mit Hinweis und behält unbekannte Typen verborgen', async () => {
    const { preview, entries } = await previewJson([PROTON_ITEMS.alias, PROTON_ITEMS.wifi]);

    expect(preview.errors).toEqual([
      { row: 1, message: 'Proton-Aliasse werden nicht importiert.' },
    ]);
    expect(preview.candidates.map((candidate) => candidate.sourceIndex)).toEqual([1]);
    expect(preview.candidates[0]?.warnings).toContain(
      'Unbekannter Proton-Pass-Eintragstyp; als Zugangsdaten mit verborgenen Zusatzfeldern übernommen.',
    );
    expect(entries[0]?.entry.data).toMatchObject({
      type: 'credential',
      value: { password: 'wlan-geheim' },
    });
    expect(entries[0]?.entry.customFields).toEqual([
      expect.objectContaining({ label: 'ssid', value: 'Heimnetz', secret: true }),
      expect.objectContaining({ label: 'security', value: '2', secret: true }),
    ]);
  });
});
