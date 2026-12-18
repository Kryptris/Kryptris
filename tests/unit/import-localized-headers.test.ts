import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ImportService } from '../../src/main/services/import-service';
import type { ImportFormat, ImportMapping } from '../../src/shared/models';

function fixture(file: string): string {
  return readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'import', file), 'utf8');
}

function mapping(values: Partial<ImportMapping>): ImportMapping {
  return {
    title: '',
    username: '',
    password: '',
    url: '',
    note: '',
    folder: '',
    tags: '',
    ...values,
  };
}

async function previewGeneric(content: string) {
  const service = new ImportService();
  const preview = await service.preview({
    format: 'generic-csv',
    sourceName: 'export.csv',
    content,
  });
  return { service, preview };
}

function credential(service: ImportService, token: string, row: number) {
  const prepared = service.materialize(token, [row])[0];
  const data = prepared?.entry.data;
  if (prepared === undefined || data?.type !== 'credential') {
    throw new Error('Zugangsdaten erwartet.');
  }
  return { prepared, value: data.value };
}

describe('Import mit deutschen und europäischen Spaltennamen', () => {
  it('ordnet einen deutschen Excel-Export mit Semikolon, BOM und Umlauten vollständig zu', async () => {
    const content = fixture('generic-de-semikolon.csv');
    const service = new ImportService();
    expect(service.detectFormat('generic-de-semikolon.csv', content)).toBe('generic-csv');

    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'generic-de-semikolon.csv',
      content,
    });

    expect(preview.errors).toEqual([]);
    expect(preview.mapping).toEqual({
      title: 'Titel',
      username: 'Benutzername',
      password: 'Kennwort',
      url: 'Webseite',
      note: 'Notizen',
      folder: 'Ordner',
      tags: 'Schlagwörter',
    });
    expect(preview.candidates.map((candidate) => candidate.warnings)).toEqual([[], []]);

    const first = credential(service, preview.token, 0);
    expect(first.prepared.folderName).toBe('Finanzen');
    expect(first.prepared.entry).toMatchObject({
      title: 'Bank; Online',
      note: 'Zeile 1\nZeile 2',
      tags: ['Bank', 'Wichtig'],
      favorite: true,
    });
    expect(first.value).toMatchObject({
      username: 'jörg@example.invalid',
      password: 'Erfundenes;"Geheimnis"-ß-1',
      websites: ['https://bank.example.invalid'],
    });
    expect(first.value.totp).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP' });

    const second = credential(service, preview.token, 1);
    expect(second.prepared.entry).toMatchObject({ title: 'Mail Konto', favorite: false });
    expect(second.value).toMatchObject({
      username: 'änne@example.invalid',
      password: 'Erfundenes-Geheimnis-ü-2',
    });
    expect(second.value.totp).toBeUndefined();
  });

  it.each([
    {
      header: 'Name;Benutzer;Passwort;URL;Bemerkung;Gruppe;Stichwörter',
      expected: mapping({
        title: 'Name',
        username: 'Benutzer',
        password: 'Passwort',
        url: 'URL',
        note: 'Bemerkung',
        folder: 'Gruppe',
        tags: 'Stichwörter',
      }),
    },
    {
      header: 'Bezeichnung;Anmeldename;Passwort;Internetadresse;Kommentar;Tresor;Schlagwoerter',
      expected: mapping({
        title: 'Bezeichnung',
        username: 'Anmeldename',
        password: 'Passwort',
        url: 'Internetadresse',
        note: 'Kommentar',
        folder: 'Tresor',
        tags: 'Schlagwoerter',
      }),
    },
    {
      header: 'TITEL;BENUTZER-NAME;KENNWORT;WEB-ADRESSE;ANMERKUNGEN;ORDNER',
      expected: mapping({
        title: 'TITEL',
        username: 'BENUTZER-NAME',
        password: 'KENNWORT',
        url: 'WEB-ADRESSE',
        note: 'ANMERKUNGEN',
        folder: 'ORDNER',
      }),
    },
    {
      header: 'Titel;Nutzername;Passwort;Adresse;Notiz',
      expected: mapping({
        title: 'Titel',
        username: 'Nutzername',
        password: 'Passwort',
        url: 'Adresse',
        note: 'Notiz',
      }),
    },
  ])('erkennt die Kopfzeile $header', async ({ header, expected }) => {
    const { preview } = await previewGeneric(
      `${header}\nPortal;nutzer;Erfundenes-1;https://x.invalid`,
    );
    expect(preview.mapping).toEqual(expected);
  });

  it('übernimmt Passwörter aus einem französischen Export', async () => {
    const { service, preview } = await previewGeneric(fixture('generic-fr.csv'));

    expect(preview.mapping).toEqual(
      mapping({
        username: "Nom d'utilisateur",
        password: 'Mot de passe',
        url: 'Site web',
        note: 'Notes',
      }),
    );
    const { prepared, value } = credential(service, preview.token, 0);
    expect(prepared.entry.note).toBe('Accès, principal');
    expect(value).toMatchObject({
      username: 'élodie@example.invalid',
      password: 'Secret-inventé;1',
      websites: ['https://banque.example.invalid'],
    });
  });

  it.each([
    {
      header: 'Usuario,Contraseña,Sitio web',
      expected: mapping({ username: 'Usuario', password: 'Contraseña', url: 'Sitio web' }),
    },
    {
      header: 'Nombre de usuario,Contrasena,Sitio web',
      expected: mapping({
        username: 'Nombre de usuario',
        password: 'Contrasena',
        url: 'Sitio web',
      }),
    },
    {
      header: 'Nome utente,Password,Sito web',
      expected: mapping({ username: 'Nome utente', password: 'Password', url: 'Sito web' }),
    },
    {
      header: 'Gebruikersnaam,Wachtwoord,Website',
      expected: mapping({ username: 'Gebruikersnaam', password: 'Wachtwoord', url: 'Website' }),
    },
    {
      header: 'Identifiant,Mot de passe,Site web',
      expected: mapping({ username: 'Identifiant', password: 'Mot de passe', url: 'Site web' }),
    },
  ])('ordnet die europäische Kopfzeile $header zu', async ({ header, expected }) => {
    const { preview } = await previewGeneric(`${header}\nnutzer,Erfundenes-1,https://x.invalid`);
    expect(preview.mapping).toEqual(expected);
  });

  it('ordnet einen Einmalpasswort- oder Passwort-ähnlichen Spaltennamen nicht dem Passwort zu', async () => {
    const { service, preview } = await previewGeneric(
      'Titel,Benutzername,Einmalpasswort,Passwort geändert,Kennwortgeber\nPortal,nutzer,JBSWY3DPEHPK3PXP,2026-01-01,x',
    );
    expect(preview.mapping?.password).toBe('');
    expect(preview.candidates[0]?.warnings).toContain('Passwort fehlt.');
    expect(credential(service, preview.token, 0).value.totp).toMatchObject({
      secret: 'JBSWY3DPEHPK3PXP',
    });
  });

  it('ordnet eine mehrdeutige Spalte „Kategorie“ keinem Ordner zu', async () => {
    // In German spreadsheets "Kategorie" often names the kind of entry, not a folder.
    const { preview } = await previewGeneric('Titel,Kategorie,Passwort\nPortal,Login,Erfundenes-1');
    expect(preview.mapping).toEqual(mapping({ title: 'Titel', password: 'Passwort' }));
  });

  it('bevorzugt weiterhin englische Spaltennamen vor deutschen', async () => {
    const { preview } = await previewGeneric(
      'Titel,title,Benutzername,username,Passwort,password,Notiz,notes\na,b,c,d,e,f,g,h',
    );
    expect(preview.mapping).toEqual(
      mapping({ title: 'title', username: 'username', password: 'password', note: 'notes' }),
    );
  });

  it('behält bei Benutzername und E-Mail die Benutzernamen', async () => {
    const { service, preview } = await previewGeneric(
      '\uFEFFTitel;Benutzername;E-Mail;Passwort;Webseite\nBank;jdoe42;j.doe@example.invalid;Erfundenes-1;https://bank.example.invalid',
    );
    expect(preview.mapping).toEqual(
      mapping({ title: 'Titel', username: 'Benutzername', password: 'Passwort', url: 'Webseite' }),
    );
    expect(credential(service, preview.token, 0).value).toMatchObject({
      username: 'jdoe42',
      password: 'Erfundenes-1',
    });
  });

  it('nimmt die E-Mail weiterhin als Benutzernamen, wenn keine Benutzerspalte da ist', async () => {
    const { preview } = await previewGeneric('Titel;E-Mail;Kennwort\nBank;a@example.invalid;x');
    expect(preview.mapping?.username).toBe('E-Mail');
  });
});

describe('Zuordnung auf Spalten, die die Datei nicht hat', () => {
  const content = 'Titel;Benutzername;Geheimwort\nBank;jdoe42;Erfundenes-1';

  it('zeigt eine gespeicherte Passwort-Spalte, die in der CSV fehlt, als nicht zugeordnet', async () => {
    const { service, preview } = await previewGeneric(content);
    const remapped = await service.remap(
      preview.token,
      mapping({ title: 'Titel', username: 'Benutzername', password: 'Kennwort' }),
    );
    expect(remapped.mapping).toEqual(mapping({ title: 'Titel', username: 'Benutzername' }));
    expect(remapped.candidates[0]?.warnings).toContain('Passwort fehlt.');
  });

  it('schreibt eine Spalte so, wie die Datei sie schreibt, und liest ihre Werte', async () => {
    const { service, preview } = await previewGeneric(content);
    const remapped = await service.remap(
      preview.token,
      mapping({ title: 'titel', username: 'BENUTZERNAME', password: 'geheimwort' }),
    );
    expect(remapped.mapping).toEqual(
      mapping({ title: 'Titel', username: 'Benutzername', password: 'Geheimwort' }),
    );
    expect(credential(service, remapped.token, 0).value.password).toBe('Erfundenes-1');
  });

  it('lässt verschachtelte Felder eines generischen JSON unverändert', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'generic-json',
      sourceName: 'export.json',
      content: JSON.stringify([{ title: 'Bank', login: { password: 'Erfundenes-1' } }]),
      mapping: mapping({ title: 'title', password: 'login.password' }),
    });
    expect(preview.mapping?.password).toBe('login.password');
    expect(credential(service, preview.token, 0).value.password).toBe('Erfundenes-1');
  });
});

describe('Herstellerformate behalten ihre bisherige Zuordnung', () => {
  const expectations: Array<{ file: string; format: ImportFormat; mapping: ImportMapping }> = [
    {
      file: '1password.csv',
      format: 'onepassword-csv',
      mapping: mapping({
        title: 'Title',
        username: 'Username',
        password: 'Password',
        url: 'Url',
        note: 'Notes',
        tags: 'Tags',
      }),
    },
    {
      file: 'chrome.csv',
      format: 'chrome-csv',
      mapping: mapping({
        title: 'name',
        username: 'username',
        password: 'password',
        url: 'url',
        note: 'note',
      }),
    },
    {
      file: 'edge.csv',
      format: 'chrome-csv',
      mapping: mapping({ title: 'name', username: 'username', password: 'password', url: 'url' }),
    },
    {
      file: 'dashlane-credentials.csv',
      format: 'dashlane-csv',
      mapping: mapping({
        title: 'title',
        username: 'username',
        password: 'password',
        url: 'url',
        note: 'note',
        folder: 'category',
      }),
    },
    {
      file: 'firefox.csv',
      format: 'firefox-csv',
      mapping: mapping({ username: 'username', password: 'password', url: 'url' }),
    },
    {
      file: 'keepass.csv',
      format: 'keepass-csv',
      mapping: mapping({
        title: 'Title',
        username: 'Username',
        password: 'Password',
        url: 'URL',
        note: 'Notes',
        folder: 'Group',
      }),
    },
    {
      file: 'lastpass.csv',
      format: 'lastpass-csv',
      mapping: mapping({
        title: 'name',
        username: 'username',
        password: 'password',
        url: 'url',
        note: 'extra',
        folder: 'grouping',
      }),
    },
    {
      file: 'nordpass.csv',
      format: 'nordpass-csv',
      mapping: mapping({
        title: 'name',
        username: 'username',
        password: 'password',
        url: 'url',
        note: 'note',
        folder: 'folder',
      }),
    },
    {
      file: 'roboform.csv',
      format: 'roboform-csv',
      mapping: mapping({
        title: 'Name',
        username: 'Login',
        password: 'Pwd',
        url: 'Url',
        note: 'Note',
        folder: 'Folder',
      }),
    },
  ];

  it.each(expectations)(
    '$file wird als $format erkannt und gleich zugeordnet',
    async (expected) => {
      const service = new ImportService();
      const content = fixture(expected.file);
      expect(service.detectFormat(expected.file, content)).toBe(expected.format);

      const preview = await service.preview({
        format: expected.format,
        content,
        sourceName: expected.file,
      });

      expect(preview.mapping).toEqual(expected.mapping);
      const { value } = credential(service, preview.token, 0);
      expect(value.password.length).toBeGreaterThan(0);
    },
  );
});
