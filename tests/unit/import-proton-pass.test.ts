import { describe, expect, it } from 'vitest';

import { ImportService } from '../../src/main/services/import-service';
import { PROTON_ITEMS, protonCsv, protonExport } from './proton-pass-fixtures';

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
      'Unbekannter Proton-Pass-Eintragstyp; als Zugangsdaten übernommen.',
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

  it('übernimmt Ordner innerhalb eines Tresors als Pfad unter dem Tresornamen', async () => {
    const inFolder = (folderId: string, name: string) => ({
      ...PROTON_ITEMS.note,
      folderId,
      data: {
        ...PROTON_ITEMS.note.data,
        metadata: { ...PROTON_ITEMS.note.data.metadata, name },
      },
    });
    const service = new ImportService();
    const preview = await service.preview({
      format: 'protonpass-json',
      sourceName: 'data.json',
      content: JSON.stringify({
        version: '1.31.0',
        encrypted: false,
        vaults: {
          'share-a': {
            name: 'Persönlich',
            folders: [
              { folderId: 'f-bank', parentFolderId: null, name: 'Banken' },
              { folderId: 'f-konten', parentFolderId: 'f-bank', name: 'Konten' },
              { folderId: 'f-a', parentFolderId: 'f-b', name: 'Kreis A' },
              { folderId: 'f-b', parentFolderId: 'f-a', name: 'Kreis B' },
            ],
            items: [
              inFolder('f-bank', 'Bank'),
              inFolder('f-konten', 'Girokonto'),
              inFolder('f-a', 'Zyklus'),
              inFolder('f-fehlt', 'Unbekannter Ordner'),
              PROTON_ITEMS.note,
            ],
          },
        },
      }),
    });
    const entries = service.materialize(
      preview.token,
      preview.candidates.map((candidate) => candidate.sourceIndex),
    );

    expect(entries.map((entry) => [entry.entry.title, entry.folderName])).toEqual([
      ['Bank', 'Persönlich/Banken'],
      ['Girokonto', 'Persönlich/Banken/Konten'],
      ['Zyklus', 'Persönlich/Kreis B/Kreis A'],
      ['Unbekannter Ordner', 'Persönlich'],
      ['Geheime Notiz', 'Persönlich'],
    ]);
  });
});

async function previewCsv(content: string) {
  const service = new ImportService();
  const preview = await service.preview({
    format: 'protonpass-csv',
    sourceName: 'Proton Pass_export.csv',
    content,
  });
  const entries = service.materialize(
    preview.token,
    preview.candidates.map((candidate) => candidate.sourceIndex),
  );
  return { service, preview, entries };
}

/** Entry content without the random ids of fields and addresses. */
function comparable(entry: object): unknown {
  return JSON.parse(
    JSON.stringify(entry, (key, value: unknown) => (key === 'id' ? undefined : value)),
  );
}

describe('Proton-Pass-CSV-Import', () => {
  it('liefert für jeden Typ dasselbe Ergebnis wie der JSON-Export derselben Einträge', async () => {
    const items = [
      PROTON_ITEMS.login,
      PROTON_ITEMS.emailOnly,
      PROTON_ITEMS.note,
      PROTON_ITEMS.card,
      PROTON_ITEMS.identity,
      PROTON_ITEMS.alias,
    ];
    const csv = await previewCsv(protonCsv(items, 'Arbeit'));
    const json = await previewJson(items.map((item) => item));

    expect(csv.preview.format).toBe('protonpass-csv');
    expect(csv.preview.errors).toEqual([
      { row: 6, message: 'Proton-Aliasse werden nicht importiert.' },
    ]);
    expect(csv.preview.candidates.map((candidate) => candidate.type)).toEqual([
      'credential',
      'credential',
      'secure-note',
      'credit-card',
      'identity',
    ]);
    expect(csv.entries.map((entry) => entry.folderName)).toEqual(Array(5).fill('Arbeit'));
    for (const [index, entry] of csv.entries.entries()) {
      const fromJson = json.entries[index]!.entry;
      // The CSV export of Proton Pass leaves out the extra fields of an item.
      const expected = {
        ...fromJson,
        customFields: fromJson.customFields.filter(
          (field) => field.label !== 'Mandant' && field.label !== 'Support-PIN',
        ),
      };
      expect(comparable(entry.entry), entry.entry.title).toEqual(comparable(expected));
    }
    const login = csv.entries[0]!.entry;
    expect(login.data).toMatchObject({
      type: 'credential',
      value: {
        username: 'person',
        websites: ['https://portal.example.invalid', 'https://login.example.invalid/'],
        totp: { secret: 'JBSWY3DPEHPK3PXP' },
      },
    });
    expect(login.customFields).toEqual([
      expect.objectContaining({ label: 'E-Mail', value: 'person@example.invalid', type: 'text' }),
    ]);
  });

  it('liest ältere Exporte ohne E-Mail-Spalte mit der E-Mail im Benutzernamen', async () => {
    const content = protonCsv([PROTON_ITEMS.login, PROTON_ITEMS.emailOnly], 'Alt', true);
    expect(content.split(/\r?\n/u)[0]).toBe(
      'type,name,url,username,password,note,totp,createTime,modifyTime,vault',
    );
    const { preview, entries } = await previewCsv(content);

    expect(preview.errors).toEqual([]);
    expect(entries.map((entry) => entry.entry.data)).toMatchObject([
      {
        type: 'credential',
        value: {
          username: 'person@example.invalid',
          password: 'login-geheim',
          // Without autofillUrls only the URLs of the default mode were written.
          websites: ['https://portal.example.invalid'],
        },
      },
      { type: 'credential', value: { username: 'nur-mail@example.invalid' } },
    ]);
    expect(entries.flatMap((entry) => entry.entry.customFields)).toEqual([]);
    expect(entries.map((entry) => entry.folderName)).toEqual(['Alt', 'Alt']);
  });

  it('teilt mehrere Adressen der url-Spalte und entfernt Dubletten', async () => {
    const { entries } = await previewCsv(
      [
        'type,name,url,autofillUrls,email,username,password,note,totp,vault',
        'login,Mehrfach,"https://a.example.invalid, https://b.example.invalid, , https://a.example.invalid",,,nutzer,pw,,,Privat',
        'login,Kaputte Liste,https://c.example.invalid,"[{""url"": kein json",,nutzer,pw,,,Privat',
      ].join('\n'),
    );
    expect(entries[0]?.entry.data).toMatchObject({
      value: { websites: ['https://a.example.invalid', 'https://b.example.invalid'] },
    });
    expect(entries[1]?.entry.data).toMatchObject({
      value: { websites: ['https://c.example.invalid'] },
    });
  });

  it('behält unlesbare Karten als Notiz und unbekannte Typen als Zugangsdaten mit Hinweis', async () => {
    const { preview, entries } = await previewCsv(
      [
        'type,name,url,email,username,password,note,totp,vault',
        'creditCard,Defekte Karte,,,,,"{kein json",,Privat',
        'wifi,WLAN,,,,wlan-geheim,Router im Flur,,Privat',
        'login,Falsches TOTP,,,nutzer,pw,,nicht-base32!,Privat',
      ].join('\n'),
    );

    expect(preview.errors).toEqual([]);
    expect(entries[0]?.entry.data).toEqual({
      type: 'secure-note',
      value: { markdown: '{kein json' },
    });
    expect(preview.candidates[0]?.warnings).toContain(
      'Die Karten- oder Identitätsdaten waren nicht lesbar und wurden als sichere Notiz übernommen.',
    );
    expect(entries[1]?.entry.data).toMatchObject({
      type: 'credential',
      value: { password: 'wlan-geheim' },
    });
    expect(entries[1]?.entry.note).toBe('Router im Flur');
    expect(preview.candidates[1]?.warnings).toContain(
      'Unbekannter Proton-Pass-Eintragstyp; als Zugangsdaten übernommen.',
    );
    expect(preview.candidates[2]?.warnings).toContain(
      'Der TOTP-Wert war ungültig und wurde ausgelassen.',
    );
  });

  it('wendet die Grenzen des gespeicherten Eintrags wie bei jedem Import an', async () => {
    const { preview } = await previewCsv(
      [
        'type,name,url,email,username,password,note,totp,vault',
        `login,${'P'.repeat(250)},https://ok.example.invalid,,nutzer,pw,,,Privat`,
        `login,Zu lang,https://${'w'.repeat(2_048)}.example.invalid,,nutzer,pw,,,Privat`,
        'alias,Alias,,alias@example.invalid,,,,,Privat',
      ].join('\n'),
    );
    expect(preview.candidates.map((candidate) => candidate.title)).toEqual(['P'.repeat(200)]);
    expect(preview.candidates[0]?.warnings).toContain('Titel wurde auf 200 Zeichen gekürzt.');
    expect(preview.errors).toEqual([
      {
        row: 2,
        message:
          'Eine Webseite ist länger als 2.048 Zeichen. Der Datensatz wurde nicht importiert.',
      },
      { row: 3, message: 'Proton-Aliasse werden nicht importiert.' },
    ]);
  });

  it('erkennt Proton-CSV vor Chrome-CSV und verweigert fremde Spalten', async () => {
    const service = new ImportService();
    const items = [PROTON_ITEMS.login];
    expect(service.detectFormat('x.csv', protonCsv(items))).toBe('protonpass-csv');
    expect(service.detectFormat('x.csv', protonCsv(items, 'Alt', true))).toBe('protonpass-csv');
    expect(
      service.detectFormat(
        'x.csv',
        'name,url,username,password,note\nBeispiel,https://example.invalid,nutzer,pw,\n',
      ),
    ).toBe('chrome-csv');

    await expect(
      service.preview({
        format: 'protonpass-csv',
        sourceName: 'chrome.csv',
        content: 'name,url,username,password\nBeispiel,https://example.invalid,nutzer,pw\n',
      }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Die Importdatei besitzt nicht die Spalten eines CSV-Exports von Proton Pass.',
    });
  });
});
