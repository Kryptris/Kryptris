import { describe, expect, it } from 'vitest';

import { DuplicateService } from '../../src/main/services/duplicate-service';
import { ImportService } from '../../src/main/services/import-service';
import { credentialEntry } from './service-fixtures';

const TOTP_OMITTED = 'Der TOTP-Wert war ungültig und wurde ausgelassen.';

function csv(...rows: string[]): string {
  return rows.join('\n');
}

function quoted(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function previewCsv(content: string) {
  const service = new ImportService();
  const preview = await service.preview({
    format: 'generic-csv',
    sourceName: 'grenzen.csv',
    content,
  });
  return { service, preview };
}

async function previewBitwarden(items: unknown[]) {
  const service = new ImportService();
  const preview = await service.preview({
    format: 'bitwarden-json',
    sourceName: 'bitwarden.json',
    content: JSON.stringify({ encrypted: false, items }),
  });
  return { service, preview };
}

describe('ImportService', () => {
  it('unterstützt generisches CSV mit expliziter Feldzuordnung', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'eigene-spalten.csv',
      content: [
        'Bezeichnung,Zugang,Geheimnis,Ziel,Kommentar,Ablage,Schlagworte',
        'Portal,lauri,secret123,https://example.de,Lokale Notiz,Arbeit,"wichtig,intern"',
      ].join('\n'),
      mapping: {
        title: 'Bezeichnung',
        username: 'Zugang',
        password: 'Geheimnis',
        url: 'Ziel',
        note: 'Kommentar',
        folder: 'Ablage',
        tags: 'Schlagworte',
      },
    });
    const result = service.materialize(preview.token, [0]);

    expect(preview.errors).toEqual([]);
    expect(result[0]?.folderName).toBe('Arbeit');
    expect(result[0]?.entry).toMatchObject({
      title: 'Portal',
      note: 'Lokale Notiz',
      tags: ['wichtig', 'intern'],
      data: {
        type: 'credential',
        value: {
          username: 'lauri',
          password: 'secret123',
          websites: ['https://example.de'],
        },
      },
    });
  });

  it('rät bei einer CSV-Datei unter einem JSON-Format, das Format zu wählen', async () => {
    await expect(
      new ImportService().preview({
        format: 'bitwarden-json',
        content: 'name,url,username,password\nBeispiel,https://example.de,user,secret',
        sourceName: 'export.csv',
        existingEntries: [],
      }),
    ).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die JSON-Importdatei ist ungültig.',
      action:
        'Wähle das Format, in dem die Datei exportiert wurde (z. B. CSV), und versuche es erneut.',
    });
  });

  it('importiert Bitwarden-Typen und erkennt vorhandene Dubletten', async () => {
    const service = new ImportService();
    const content = JSON.stringify({
      encrypted: false,
      folders: [{ id: 'folder-1', name: 'Privat' }],
      items: [
        {
          type: 1,
          name: 'Beispiel',
          folderId: 'folder-1',
          login: {
            username: 'user@example.de',
            password: 'secret123',
            uris: [{ uri: 'https://example.de' }],
          },
        },
        { type: 2, name: 'Notiz', notes: '# Lokal' },
      ],
    });
    const preview = await service.preview({
      format: 'bitwarden-json',
      content,
      sourceName: 'C:\\Users\\person\\Desktop\\bitwarden.json',
      existingEntries: [credentialEntry()],
    });

    expect(preview.sourceName).toBe('bitwarden.json');
    expect(preview.candidates.map((item) => item.type)).toEqual(['credential', 'secure-note']);
    expect(preview.candidates[0]?.duplicateOf).toBe('entry-1');
    expect(preview.candidates[0]?.selected).toBe(false);
    expect(JSON.stringify(preview)).not.toContain('Users');
  });

  it('nutzt für bestehende Einträge die normalisierten typspezifischen Merkmale', async () => {
    const service = new ImportService();
    const existing = credentialEntry({
      id: 'existing-entry',
      title: 'Bestehender Titel',
      username: 'User@Example.DE',
      websites: ['https://login.example.de/account'],
    });
    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'normalisiert.csv',
      content: [
        'name,username,password,url',
        'Abweichender Titel,user@example.de,anderes-passwort,login.example.de/neuer-pfad',
      ].join('\n'),
      existingEntries: [existing],
    });

    expect(preview.candidates[0]).toMatchObject({
      duplicateOf: 'existing-entry',
      selected: false,
    });
    expect(preview.candidates[0]?.warnings).toContain('Mögliche Dublette erkannt.');
  });

  it('erkennt Dubletten innerhalb derselben Importdatei über denselben Matcher', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'interne-dubletten.csv',
      content: [
        'name,username,password,url',
        'Erster Titel,konto@example.de,erstes-passwort,https://portal.example.de/eins',
        'Zweiter Titel,konto@example.de,zweites-passwort,https://portal.example.de/zwei',
      ].join('\n'),
    });

    expect(preview.candidates).toHaveLength(2);
    expect(preview.candidates[0]).toMatchObject({ duplicateOf: null, selected: true });
    expect(preview.candidates[1]).toMatchObject({
      duplicateOf: 'import:0',
      selected: false,
    });
    expect(preview.candidates[1]?.warnings).toContain('Mögliche Dublette erkannt.');
  });

  it('vergleicht Geheimnisse nur im kurzlebigen Matcher und redigiert die Vorschau', async () => {
    const comparisonKey = Buffer.alloc(32, 0x5a);
    const canary = 'CANARY_IMPORT_SECRET_DO_NOT_EXPOSE';
    const service = new ImportService({
      duplicates: new DuplicateService({
        createHmacKey: () => comparisonKey,
        yieldControl: () => Promise.resolve(),
      }),
    });
    const preview = await service.preview({
      format: 'bitwarden-json',
      sourceName: 'notizen.json',
      content: JSON.stringify({
        encrypted: false,
        items: [
          { type: 2, name: 'Lokale Notiz A', notes: canary },
          { type: 2, name: 'Lokale Notiz B', notes: canary },
        ],
      }),
    });

    expect(preview.candidates[1]).toMatchObject({
      duplicateOf: 'import:0',
      selected: false,
    });
    expect(JSON.stringify(preview)).not.toContain(canary);
    expect(comparisonKey.every((value) => value === 0)).toBe(true);
    expect(service.materialize(preview.token, [1])[0]?.entry.data).toMatchObject({
      type: 'secure-note',
      value: { markdown: canary },
    });
  });

  it('importiert Proton Pass und behaelt den Tresornamen als Ordnerhinweis', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'protonpass-json',
      sourceName: '/home/person/proton.json',
      content: JSON.stringify({
        vaults: {
          a: {
            name: 'Arbeit',
            items: [
              {
                data: {
                  metadata: { name: 'Proton Portal', note: 'lokal' },
                  content: {
                    itemType: 'login',
                    itemUsername: 'user',
                    itemPassword: 'secret',
                    urls: ['https://proton.example'],
                  },
                },
              },
            ],
          },
        },
      }),
    });
    const result = service.materialize(preview.token, [0]);
    expect(result[0]?.folderName).toBe('Arbeit');
    expect(result[0]?.entry.title).toBe('Proton Portal');
    expect(preview.sourceName).toBe('proton.json');
  });

  it('unterstuetzt generisches JSON mit expliziter Feldzuordnung', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'generic-json',
      sourceName: 'generic.json',
      content: JSON.stringify([{ bez: 'Portal', konto: 'lauri', geheim: 'pw' }]),
      mapping: {
        title: 'bez',
        username: 'konto',
        password: 'geheim',
        url: '',
        note: '',
        folder: '',
        tags: '',
      },
    });
    expect(service.materialize(preview.token, [0])[0]?.entry.data).toMatchObject({
      type: 'credential',
      value: { username: 'lauri', password: 'pw' },
    });
  });

  it('übernimmt TOTP aus der Spalte login_totp eines Bitwarden-CSV-Exports', async () => {
    const service = new ImportService();
    const content = csv(
      'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
      'Arbeit,1,login,Portal,Notiz,,0,https://portal.example,user,secret,JBSWY3DPEHPK3PXP',
      `,,login,Bank,,,0,https://bank.example,kunde,pw2,${quoted('otpauth://totp/Bank:kunde?secret=KRSXG5CTMVRXEZLU&issuer=Bank')}`,
      ',,login,Kaputt,,,0,https://kaputt.example,u3,pw3,kein-geheimnis',
    );
    expect(service.detectFormat('bitwarden.csv', content)).toBe('generic-csv');

    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'bitwarden.csv',
      content,
    });

    expect(preview.errors).toEqual([]);
    expect(preview.candidates).toHaveLength(3);
    expect(preview.candidates[0]?.warnings).not.toContain(TOTP_OMITTED);
    expect(preview.candidates[1]?.warnings).not.toContain(TOTP_OMITTED);
    expect(preview.candidates[2]?.warnings).toContain(TOTP_OMITTED);
    const [portal, bank, kaputt] = service.materialize(preview.token, [0, 1, 2]);
    expect(portal?.folderName).toBe('Arbeit');
    expect(portal?.entry.favorite).toBe(true);
    expect(portal?.entry.data.type === 'credential' && portal.entry.data.value.totp).toMatchObject({
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'Portal',
      account: 'user',
    });
    expect(bank?.entry.data.type === 'credential' && bank.entry.data.value.totp).toMatchObject({
      secret: 'KRSXG5CTMVRXEZLU',
      issuer: 'Bank',
      account: 'kunde',
    });
    expect(
      kaputt?.entry.data.type === 'credential' && kaputt.entry.data.value.totp,
    ).toBeUndefined();
    expect(JSON.stringify(preview)).not.toContain('JBSWY3DP');
    expect(JSON.stringify(preview)).not.toContain('KRSXG5CT');
  });
});

describe('ImportService: Grenzen des gespeicherten Eintrags', () => {
  it('kürzt einen zu langen Titel mit Hinweis, ohne ein Ersatzpaar zu trennen', async () => {
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password,url',
        `${'T'.repeat(201)},user,secret,https://example.de`,
        `  ${'a'.repeat(199)}😀😀  ,user,secret,https://example.de`,
      ),
    );

    expect(preview.errors).toEqual([]);
    expect(preview.candidates.map((candidate) => candidate.title)).toEqual([
      'T'.repeat(200),
      `${'a'.repeat(199)}😀`,
    ]);
    for (const candidate of preview.candidates) {
      expect(candidate.warnings).toContain('Titel wurde auf 200 Zeichen gekürzt.');
    }
    expect(service.materialize(preview.token, [1])[0]?.entry.title).toBe(`${'a'.repeat(199)}😀`);
  });

  it('lässt zu lange Tags aus, auch wenn erst die Normalisierung sie verlängert', async () => {
    const expanding = '\ufdfa'.repeat(5);
    expect(expanding.length).toBeLessThanOrEqual(80);
    expect(expanding.normalize('NFKC').length).toBeGreaterThan(80);
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password,url,tags',
        `Portal,user,secret,https://example.de,${quoted(`wichtig,${'t'.repeat(81)}`)}`,
        `Zweites Portal,user,secret,https://example.de,${quoted(`privat,${expanding}`)}`,
      ),
    );

    expect(preview.errors).toEqual([]);
    expect(preview.candidates[0]?.warnings).toContain('Zu lange Tags wurden ausgelassen.');
    expect(preview.candidates[1]?.warnings).toContain('Zu lange Tags wurden ausgelassen.');
    const prepared = service.materialize(preview.token, [0, 1]);
    expect(prepared.map((item) => item.entry.tags)).toEqual([['wichtig'], ['privat']]);
  });

  it('übernimmt von mehr als 50 Tags die ersten 50 mit Hinweis', async () => {
    const tags = Array.from({ length: 51 }, (_, index) => `tag${String(index)}`);
    const { service, preview } = await previewCsv(
      csv('title,username,password,url,tags', `Portal,user,secret,x,${quoted(tags.join(','))}`),
    );

    expect(preview.errors).toEqual([]);
    expect(preview.candidates[0]?.warnings).toContain('Nur die ersten 50 Tags wurden übernommen.');
    expect(service.materialize(preview.token, [0])[0]?.entry.tags).toEqual(tags.slice(0, 50));
  });

  it('lässt eine TOTP-Konfiguration aus, die der gespeicherte Tresor ablehnen würde', async () => {
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password,url,totp',
        'Kurz,user,secret,x,JBSWY3DP',
        `Periode,user,secret,x,${quoted('otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&period=10')}`,
      ),
    );

    expect(preview.errors).toEqual([]);
    expect(preview.candidates).toHaveLength(2);
    for (const candidate of preview.candidates) expect(candidate.warnings).toContain(TOTP_OMITTED);
    for (const { entry } of service.materialize(preview.token, [0, 1])) {
      expect(entry.data.type === 'credential' && entry.data.value.totp).toBeUndefined();
    }
    expect(JSON.stringify(preview)).not.toContain('JBSWY3DP');
  });

  it('kürzt nur zu lange TOTP-Bezeichnungen und behält die TOTP-Konfiguration', async () => {
    const uri = `otpauth://totp/${'k'.repeat(500)}?secret=JBSWY3DPEHPK3PXP&issuer=${'i'.repeat(300)}`;
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password,url,totp',
        `Link,user,secret,x,${quoted(uri)}`,
        `Konto,${'u'.repeat(400)},secret,x,JBSWY3DPEHPK3PXP`,
      ),
    );

    expect(preview.errors).toEqual([]);
    const totps = service
      .materialize(preview.token, [0, 1])
      .map(({ entry }) => (entry.data.type === 'credential' ? entry.data.value.totp : undefined));
    expect(totps[0]).toMatchObject({
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'i'.repeat(200),
      account: 'k'.repeat(320),
    });
    expect(totps[1]).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP', account: 'u'.repeat(320) });
    for (const candidate of preview.candidates) {
      expect(candidate.warnings).toContain('Die Bezeichnung des TOTP-Werts wurde gekürzt.');
      expect(candidate.warnings).not.toContain(TOTP_OMITTED);
    }
  });

  it('kürzt keine Geheimnisse, sondern meldet die Zeile als Fehler ohne ihren Wert', async () => {
    const canary = 'KANARIE_GEHEIM_';
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password,url,notes',
        'Gut,user,secret,https://example.de,Notiz',
        `Benutzer,${canary}${'u'.repeat(2_000)},secret,x,`,
        `Passwort,user,${canary}${'p'.repeat(1_000_000)},x,`,
        `Webseite,user,secret,https://${canary}${'w'.repeat(2_048)},`,
        `Notiz,user,secret,x,${canary}${'n'.repeat(1_000_000)}`,
      ),
    );

    expect(preview.candidates.map((candidate) => candidate.sourceIndex)).toEqual([0]);
    expect(preview.errors).toEqual([
      {
        row: 2,
        message:
          'Der Benutzername ist länger als 2.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
      {
        row: 3,
        message:
          'Das Passwort ist länger als 1.000.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
      {
        row: 4,
        message:
          'Eine Webseite ist länger als 2.048 Zeichen. Der Datensatz wurde nicht importiert.',
      },
      {
        row: 5,
        message:
          'Die Notiz ist länger als 1.000.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
    ]);
    expect(JSON.stringify(preview)).not.toContain(canary);
    expect(service.materialize(preview.token, [0, 1, 2, 3, 4])).toHaveLength(1);
    expect(service.summary(preview.token)).toMatchObject({ newEntries: 1, invalidRows: 4 });
  });

  it('meldet zu lange Kartendaten und Zusatzfelder aus Bitwarden als Zeilenfehler', async () => {
    const canary = 'KANARIE_KARTE_';
    const { service, preview } = await previewBitwarden([
      {
        type: 3,
        name: 'Karte',
        card: { cardholderName: 'Lauri', number: `${canary}${'4'.repeat(40)}`, code: '123' },
      },
      {
        type: 1,
        name: 'Zugang',
        login: { username: 'user', password: 'secret', uris: [{ uri: 'https://example.de' }] },
        fields: [{ name: 'Wiederherstellung', value: `${canary}${'v'.repeat(1_000_000)}` }],
      },
      {
        type: 1,
        name: 'Langes Feld',
        login: { username: 'user', password: 'secret', uris: [{ uri: 'https://example.de' }] },
        fields: [{ name: 'F'.repeat(101), value: 'kurz', type: 1 }],
      },
    ]);

    expect(preview.errors).toEqual([
      {
        row: 1,
        message:
          'Die Kartennummer ist länger als 40 Zeichen. Der Datensatz wurde nicht importiert.',
      },
      {
        row: 2,
        message:
          'Der Wert eines Zusatzfelds ist länger als 1.000.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
    ]);
    expect(preview.candidates.map((candidate) => candidate.sourceIndex)).toEqual([2]);
    expect(preview.candidates[0]?.warnings).toContain(
      'Zu lange Feldnamen wurden auf 100 Zeichen gekürzt.',
    );
    expect(service.materialize(preview.token, [2])[0]?.entry.customFields[0]).toMatchObject({
      label: 'F'.repeat(100),
      value: 'kurz',
      secret: true,
    });
    expect(JSON.stringify(preview)).not.toContain(canary);
  });

  it('meldet jede andere Grenzverletzung allgemein als Fehler der Zeile', async () => {
    const { preview } = await previewBitwarden([
      { type: 3, name: 'Karte', card: { number: '4111111111111111', expMonth: '13' } },
      { type: 2, name: 'Notiz', notes: 'lokal' },
    ]);

    expect(preview.errors).toEqual([
      {
        row: 1,
        message: 'Der Datensatz überschreitet eine Grenze von Kryptris und wurde nicht importiert.',
      },
    ]);
    expect(preview.candidates.map((candidate) => candidate.type)).toEqual(['secure-note']);
    expect(JSON.stringify(preview)).not.toContain('4111111111111111');
  });

  it('meldet eine zu lange Proton-Pass-Webseite und kürzt den Titel', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'protonpass-json',
      sourceName: 'proton.json',
      content: JSON.stringify({
        vaults: {
          a: {
            name: 'Arbeit',
            items: [
              {
                data: {
                  metadata: { name: 'P'.repeat(250) },
                  content: { itemType: 'login', itemUsername: 'user', itemPassword: 'secret' },
                },
              },
              {
                data: {
                  metadata: { name: 'Zu lang' },
                  content: {
                    itemType: 'login',
                    itemUsername: 'user',
                    itemPassword: 'secret',
                    urls: [`https://${'w'.repeat(2_048)}`],
                  },
                },
              },
            ],
          },
        },
      }),
    });

    expect(preview.candidates).toHaveLength(1);
    expect(preview.candidates[0]).toMatchObject({ sourceIndex: 0, title: 'P'.repeat(200) });
    expect(preview.candidates[0]?.warnings).toContain('Titel wurde auf 200 Zeichen gekürzt.');
    expect(preview.errors).toEqual([
      {
        row: 2,
        message:
          'Eine Webseite ist länger als 2.048 Zeichen. Der Datensatz wurde nicht importiert.',
      },
    ]);
  });

  it('meldet CSV-Lesehinweise importierbarer Zeilen als Hinweis statt als Zeilenfehler', async () => {
    const { service, preview } = await previewCsv(
      csv(
        'title,username,password',
        'Mehr Spalten,user,secret,extra,more',
        'Gut,user,secret',
        `Zu lang,${'u'.repeat(2_001)},secret,extra`,
      ),
    );
    const csvNotice = 'Eine CSV-Zeile konnte nicht eindeutig gelesen werden.';

    expect(preview.candidates.map((candidate) => candidate.sourceIndex)).toEqual([0, 1]);
    expect(preview.candidates[0]?.warnings).toContain(csvNotice);
    expect(preview.candidates[1]?.warnings).not.toContain(csvNotice);
    expect(preview.errors).toEqual([
      { row: 3, message: csvNotice },
      {
        row: 3,
        message:
          'Der Benutzername ist länger als 2.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
    ]);
    expect(service.materialize(preview.token, [0]).map((item) => item.entry.title)).toEqual([
      'Mehr Spalten',
    ]);
  });

  it('liest das Trennzeichen aus der Kopfzeile, auch bei fehlenden Spalten am Zeilenende', async () => {
    const service = new ImportService();
    const content = csv(
      'name,url,username,password',
      'A|1|2,https://a.example,u,p;x',
      'B|1|2,https://b.example,u',
      'C|1|2,https://c.example,u,p;y',
      'D|1|2,https://d.example',
    );

    expect(service.detectFormat('chrome.csv', content)).toBe('chrome-csv');
    const preview = await service.preview({
      format: 'chrome-csv',
      sourceName: 'chrome.csv',
      content,
    });
    const entries = service.materialize(preview.token, [0, 1, 2, 3]).map((item) => item.entry);

    expect(entries.map((entry) => entry.title)).toEqual(['A|1|2', 'B|1|2', 'C|1|2', 'D|1|2']);
    expect(entries[0]?.data).toMatchObject({
      type: 'credential',
      value: { username: 'u', password: 'p;x', websites: ['https://a.example'] },
    });
  });

  it('liest Semikolon-CSV mit Kommas in den Werten spaltengetreu', async () => {
    const { service, preview } = await previewCsv(
      csv('title;username;password;notes', 'Portal;user;geheim;Notiz, mit Komma', 'Bank;kunde;pin'),
    );

    expect(preview.errors).toEqual([]);
    const entries = service.materialize(preview.token, [0, 1]).map((item) => item.entry);
    expect(entries.map((entry) => entry.title)).toEqual(['Portal', 'Bank']);
    expect(entries[0]).toMatchObject({
      note: 'Notiz, mit Komma',
      data: { type: 'credential', value: { username: 'user', password: 'geheim' } },
    });
  });
});
