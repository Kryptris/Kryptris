import { describe, expect, it, vi } from 'vitest';

import { VaultaError } from '../../src/shared/errors';
import { setLanguage } from '../../src/shared/i18n';
import {
  ENTRY_TYPES,
  type EntryListQuery,
  type EntryType,
  type VaultEntry,
  WIFI_SECURITY_VALUES,
  type WifiSecurity,
} from '../../src/shared/models';
import {
  SecurityCheckService,
  type SecurityScanOptions,
} from '../../src/main/services/security-check-service';
import { EntryLifecycleService } from '../../src/main/services/entry-lifecycle-service';
import { emptyEntryData, entrySubtitle } from '../../src/main/services/entry-utils';
import { EntryViewService } from '../../src/main/services/entry-view-service';
import { credentialEntry } from './service-fixtures';

const query = (view: EntryListQuery['view']): EntryListQuery => ({
  vaultId: 'vault-1',
  search: '',
  view,
  types: [],
  tags: [],
  folderId: null,
  security: [],
});

/** An entry of the type with every value filled in, lists with two values. */
function filledEntry(type: EntryType): VaultEntry {
  const data = emptyEntryData(type);
  const value = data.value as unknown as Record<string, unknown>;
  for (const [key, current] of Object.entries(value)) {
    if (typeof current === 'string') value[key] = `${key}-wert`;
    else if (key === 'addresses')
      value[key] = [
        {
          id: 'a1',
          label: '',
          street: 'Weg 1',
          postalCode: '1',
          city: 'Ort',
          region: '',
          country: '',
        },
      ];
    else if (Array.isArray(current)) value[key] = [`${key}-1`, `${key}-2`];
  }
  if (data.type === 'credit-card') {
    data.value.expiryMonth = 3;
    data.value.expiryYear = 2030;
  }
  return { ...credentialEntry({ id: `${type}-1` }), data };
}

const detailLabels = (type: EntryType): string[] =>
  new EntryViewService().detail(filledEntry(type)).fields.map((field) => field.label);

const GERMAN_LABELS: Record<EntryType, string[]> = {
  credential: ['Benutzername', 'Passwort', 'Webseite', 'Webseite 2', 'App', 'App 2'],
  'secure-note': ['Inhalt'],
  'credit-card': [
    'Kartenname',
    'Karteninhaber',
    'Kartennummer',
    'Ablaufdatum',
    'CVC/CVV',
    'PIN',
    'Herausgeber',
    'Kartentyp',
    'Rechnungsadresse',
    'Service-Telefon',
    'Webseite',
  ],
  identity: [
    'Anrede',
    'Vorname',
    'Weitere Vornamen',
    'Nachname',
    'Geburtsdatum',
    'E-Mail',
    'E-Mail 2',
    'Telefon',
    'Telefon 2',
    'Adresse 1',
    'Ausweisnummer',
    'Reisepassnummer',
    'Steuerdaten',
  ],
  wifi: [
    'SSID',
    'Passwort',
    'Sicherheitsart',
    'Verstecktes Netzwerk',
    'Router-Adresse',
    'Router-Benutzername',
  ],
  'software-license': [
    'Produkt',
    'Hersteller',
    'Version',
    'Lizenzschlüssel',
    'Lizenziert für',
    'Kaufdatum',
    'Aktivierungsdatum',
    'Ablaufdatum',
    'Bestellnummer',
    'Download-Adresse',
    'Kaufpreis',
  ],
  'ssh-key': [
    'Host',
    'Port',
    'Benutzername',
    'Schlüsseltyp',
    'Fingerabdruck',
    'Öffentlicher Schlüssel',
    'Privater Schlüssel',
    'Passphrase',
  ],
  file: ['Beschreibung'],
  custom: ['Beschreibung'],
};

const ENGLISH_LABELS: Record<EntryType, string[]> = {
  credential: ['Username', 'Password', 'Website', 'Website 2', 'App', 'App 2'],
  'secure-note': ['Content'],
  'credit-card': [
    'Card name',
    'Cardholder',
    'Card number',
    'Expiry date',
    'CVC/CVV',
    'PIN',
    'Issuer',
    'Card type',
    'Billing address',
    'Service phone',
    'Website',
  ],
  identity: [
    'Salutation',
    'First name',
    'Middle names',
    'Last name',
    'Date of birth',
    'Email',
    'Email 2',
    'Phone',
    'Phone 2',
    'Address 1',
    'ID card number',
    'Passport number',
    'Tax details',
  ],
  wifi: [
    'SSID',
    'Password',
    'Security type',
    'Hidden network',
    'Router address',
    'Router username',
  ],
  'software-license': [
    'Product',
    'Manufacturer',
    'Version',
    'Licence key',
    'Licensed to',
    'Purchase date',
    'Activation date',
    'Expiry date',
    'Order number',
    'Download address',
    'Purchase price',
  ],
  'ssh-key': [
    'Host',
    'Port',
    'Username',
    'Key type',
    'Fingerprint',
    'Public key',
    'Private key',
    'Passphrase',
  ],
  file: ['Description'],
  custom: ['Description'],
};

describe('EntryViewService: Anzeigetexte in der aktuellen Sprache (ADR 0013)', () => {
  it('benennt die Felder jedes Typs deutsch und nach einem Wechsel englisch', () => {
    for (const type of ENTRY_TYPES) expect(detailLabels(type)).toEqual(GERMAN_LABELS[type]);
    setLanguage('en');
    for (const type of ENTRY_TYPES) expect(detailLabels(type)).toEqual(ENGLISH_LABELS[type]);
  });

  it('zeigt ohne eigene Angaben den Typ als Untertitel', () => {
    const subtitles = () =>
      ENTRY_TYPES.map((type) =>
        entrySubtitle({ ...credentialEntry({ id: type }), data: emptyEntryData(type) }),
      );
    expect(subtitles()).toEqual([
      'Zugangsdaten',
      'Sichere Notiz',
      'Kreditkarte',
      'Identität',
      'WLAN',
      'Softwarelizenz',
      'SSH-Schlüssel',
      'Datei',
      'Sonstiger Eintrag',
    ]);
    setLanguage('en');
    expect(subtitles()).toEqual([
      'Login',
      'Secure note',
      'Credit card',
      'Identity',
      'Wi-Fi',
      'Software licence',
      'SSH key',
      'File',
      'Other entry',
    ]);
  });

  it('gibt Ein/Aus-Werte zum Kopieren als Ja/Nein der aktuellen Sprache', () => {
    const wifi = filledEntry('wifi');
    const service = new EntryViewService();
    expect(service.fieldValue(wifi, 'data.hidden')).toBe('Nein');
    setLanguage('en');
    expect(service.fieldValue(wifi, 'data.hidden')).toBe('No');
  });
});

describe('EntryViewService: gespeicherte WLAN-Sicherheitswerte (ADR 0013)', () => {
  const wifiWith = (security: WifiSecurity): VaultEntry => {
    const data = emptyEntryData('wifi');
    if (data.type === 'wifi') data.value.security = security;
    return { ...credentialEntry({ id: `wifi-${security}` }), data };
  };
  const shown = (security: WifiSecurity) => {
    const entry = wifiWith(security);
    const service = new EntryViewService();
    const field = service.detail(entry).fields.find(({ path }) => path === 'data.security');
    return [field?.value, service.fieldValue(entry, 'data.security')];
  };

  it('zeigt und kopiert die Sicherheitsart über die Anzeigetabelle, gespeichert bleibt der Wert', () => {
    expect(WIFI_SECURITY_VALUES.map(shown)).toEqual([
      ['WPA3', 'WPA3'],
      ['WPA2', 'WPA2'],
      ['WPA', 'WPA'],
      ['WEP', 'WEP'],
      ['Offen', 'Offen'],
      ['Andere', 'Andere'],
    ]);
    setLanguage('en');
    expect(WIFI_SECURITY_VALUES.map(shown)).toEqual([
      ['WPA3', 'WPA3'],
      ['WPA2', 'WPA2'],
      ['WPA', 'WPA'],
      ['WEP', 'WEP'],
      ['Open', 'Open'],
      ['Other', 'Other'],
    ]);
    const entry = wifiWith('Offen');
    new EntryViewService().detail(entry);
    expect(entry.data.value).toMatchObject({ security: 'Offen' });
    setLanguage('de');
    expect(shown('Andere')).toEqual(['Andere', 'Andere']);
  });
});

describe('EntryViewService', () => {
  it('serialisiert boolesche Felder eindeutig und respektiert Reihenfolge sowie Maskierung', () => {
    const entry = credentialEntry({
      customFields: [
        {
          id: 'second',
          label: 'Geheim',
          type: 'text',
          value: 'verborgen',
          secret: true,
          searchable: false,
          order: 2,
        },
        {
          id: 'first',
          label: 'Aktiv',
          type: 'boolean',
          value: true,
          secret: false,
          searchable: true,
          order: 1,
        },
      ],
    });

    const fields = new EntryViewService().detail(entry).fields;
    const firstIndex = fields.findIndex((field) => field.path === 'custom.first');
    const secondIndex = fields.findIndex((field) => field.path === 'custom.second');
    expect(fields[firstIndex]).toMatchObject({ kind: 'boolean', value: 'true', secret: false });
    expect(fields[secondIndex]).toMatchObject({ secret: true });
    expect(fields[secondIndex]).not.toHaveProperty('value');
    expect(firstIndex).toBeLessThan(secondIndex);
  });

  it('sagt, ob ein TOTP gespeichert ist, ohne das Geheimnis zu nennen', () => {
    const plain = credentialEntry();
    const withTotp = credentialEntry({ id: 'totp-1' });
    if (withTotp.data.type !== 'credential') throw new Error('Zugangsdaten erwartet');
    withTotp.data.value.totp = {
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'Beispiel',
      account: 'user@example.de',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    };

    expect(new EntryViewService().detail(plain).totpConfigured).toBe(false);
    const detail = new EntryViewService().detail(withTotp);
    expect(detail.totpConfigured).toBe(true);
    expect(JSON.stringify(detail)).not.toContain('JBSWY3DPEHPK3PXP');
  });

  it('sagt bei geheimen Feldern nur, ob etwas gespeichert ist, nie den Wert', () => {
    const secretCustom = {
      id: 'pin',
      label: 'PIN',
      type: 'text' as const,
      secret: true,
      searchable: false,
      order: 1,
    };
    const empty = new EntryViewService().detail(
      credentialEntry({ password: '', customFields: [{ ...secretCustom, value: '' }] }),
    );
    const stored = new EntryViewService().detail(
      credentialEntry({ customFields: [{ ...secretCustom, value: '4711' }] }),
    );

    for (const path of ['data.password', 'custom.pin']) {
      const emptyField = empty.fields.find((field) => field.path === path);
      const storedField = stored.fields.find((field) => field.path === path);
      expect(emptyField).toMatchObject({ secret: true, empty: true, copyable: false });
      expect(emptyField).not.toHaveProperty('value');
      expect(storedField).toMatchObject({ secret: true, empty: false, copyable: true });
      expect(storedField).not.toHaveProperty('value');
    }
    expect(JSON.stringify(stored)).not.toContain('wL8@N3!yR7#qP2$zK9');
    expect(JSON.stringify(stored)).not.toContain('4711');
    // Fields that are not secret carry their value and no emptiness bit.
    expect(empty.fields.find((field) => field.path === 'data.username')).not.toHaveProperty(
      'empty',
    );
  });

  it('kennzeichnet den Inhalt sicherer Notizen als Markdown', () => {
    const note: VaultEntry = {
      ...credentialEntry({ id: 'note-1' }),
      data: { type: 'secure-note', value: { markdown: '# Überschrift' } },
    };
    expect(new EntryViewService().detail(note).fields[0]).toMatchObject({
      path: 'data.markdown',
      kind: 'markdown',
      value: '# Überschrift',
    });
  });

  it('sortiert Zuletzt-verwendet nach Nutzung statt Bearbeitungsdatum', async () => {
    const olderUse = {
      ...credentialEntry({ id: 'older', title: 'A', updatedAt: '2026-07-14T12:00:00.000Z' }),
      lastUsedAt: '2026-07-13T12:00:00.000Z',
    };
    const newerUse = {
      ...credentialEntry({ id: 'newer', title: 'Z', updatedAt: '2026-07-12T12:00:00.000Z' }),
      lastUsedAt: '2026-07-14T12:00:00.000Z',
    };
    expect(
      (await new EntryViewService().listAsync([olderUse, newerUse], query('recent'))).map(
        ({ id }) => id,
      ),
    ).toEqual(['newer', 'older']);
  });

  it('gibt den Nutzungszeitpunkt in der Zusammenfassung mit, damit die Anzeige danach sortiert', async () => {
    const usedOnce = {
      ...credentialEntry({ id: 'used', title: 'A' }),
      lastUsedAt: '2026-07-13T12:00:00.000Z',
    };
    const neverUsed = credentialEntry({ id: 'never', title: 'B' });
    expect(
      (await new EntryViewService().listAsync([usedOnce, neverUsed], query('all'))).map(
        ({ id, lastUsedAt }) => ({ id, lastUsedAt }),
      ),
    ).toEqual([
      { id: 'used', lastUsedAt: '2026-07-13T12:00:00.000Z' },
      { id: 'never', lastUsedAt: null },
    ]);
  });

  it('sortiert Titel exakt wie der frühere localeCompare-Vergleich', async () => {
    // Umlauts, ß, case-only differences, digits, punctuation and empty titles.
    const titles = [
      'Zebra',
      'apfel',
      'Apfel',
      'APFEL',
      'Äpfel',
      'äpfel',
      'Aepfel',
      'Ärger',
      'Arger',
      'Straße',
      'Strasse',
      'STRASSE',
      'strasse 2',
      'ß',
      'ss',
      'Öl',
      'Ol',
      'Oel',
      'öl',
      'Über',
      'Uber',
      'ueber',
      'Müller',
      'Mueller',
      'muller',
      'Zürich',
      'zurich',
      '10 Konto',
      '9 Konto',
      '2 Konto',
      '100',
      'Konto 10',
      'Konto 9',
      'konto 2',
      '',
      ' ',
      '',
      'é',
      'e',
      'E',
      '_intern',
      '-privat',
      '@handle',
    ];
    const entries = titles.map((title, index) => credentialEntry({ id: `entry-${index}`, title }));
    const expected = [...entries]
      .sort((left, right) => left.title.localeCompare(right.title, 'de', { sensitivity: 'base' }))
      .map(({ id }) => id);
    const service = new EntryViewService();

    expect((await service.listAsync(entries, query('all'))).map(({ id }) => id)).toEqual(expected);
    // 'apfel', 'Apfel' and 'APFEL' are equal for this order and keep their input order.
    expect(expected.indexOf('entry-2') - expected.indexOf('entry-1')).toBe(1);
    expect(expected.indexOf('entry-3') - expected.indexOf('entry-2')).toBe(1);
  });

  it('berechnet den Sicherheitsstatus bei unveraenderten Eintraegen nur einmal', async () => {
    const scanAsync = vi.fn(() => Promise.resolve({ findings: [] }));
    const service = new EntryViewService({ scanAsync } as never);
    const entries = [credentialEntry({ id: 'cached-entry' })];

    await service.listAsync(entries, query('all'));
    await service.listAsync(entries, { ...query('favorites'), search: 'cached' });

    expect(scanAsync).toHaveBeenCalledTimes(1);
  });

  it('aktualisiert den Sicherheitsstatus nach einer Eintragsaenderung', async () => {
    const scanAsync = vi.fn(() => Promise.resolve({ findings: [] }));
    const service = new EntryViewService({ scanAsync } as never);
    const entry = credentialEntry({ id: 'changed-entry' });

    await service.listAsync([entry], query('all'));
    await service.listAsync([{ ...entry, updatedAt: '2026-07-16T12:00:00.000Z' }], query('all'));

    expect(scanAsync).toHaveBeenCalledTimes(2);
  });

  it('wendet intelligente Ansichten deterministisch und kombinierbar an', async () => {
    const current = new Date('2026-07-21T12:00:00.000Z');
    const service = new EntryViewService(undefined, () => current);
    const recent = credentialEntry({
      id: 'recent',
      title: 'Recent',
      updatedAt: '2026-07-20T12:00:00.000Z',
      secretChangedAt: '2026-07-20T12:00:00.000Z',
    });
    const old = {
      ...credentialEntry({
        id: 'old',
        title: 'A',
        updatedAt: '2026-05-01T12:00:00.000Z',
        secretChangedAt: '2025-01-01T00:00:00.000Z',
      }),
      folderId: 'folder-1',
      tags: ['Arbeit'],
      lifecycle: {
        rotationIntervalDays: 90,
        nextRotationDate: '2025-04-01',
        rotationExcluded: false,
        twoFactorStatus: 'unknown' as const,
        expiryReminderDate: null,
      },
    };
    const future = credentialEntry({
      id: 'future',
      updatedAt: '2026-08-01T12:00:00.000Z',
    });

    expect(
      (
        await service.listAsync([old, recent, future], {
          ...query('all'),
          smartView: 'recently-changed',
        })
      ).map(({ id }) => id),
    ).toEqual(['recent']);
    expect(
      (
        await service.listAsync([old, recent], { ...query('all'), smartView: 'without-folder' })
      ).map(({ id }) => id),
    ).toEqual(['recent']);
    expect(
      (await service.listAsync([old, recent], { ...query('all'), smartView: 'without-tags' })).map(
        ({ id }) => id,
      ),
    ).toEqual(['recent']);
    expect(
      (await service.listAsync([old, recent], { ...query('all'), smartView: 'rotation-due' })).map(
        ({ id }) => id,
      ),
    ).toEqual(['old']);
    expect(
      (
        await service.listAsync([old, recent], {
          ...query('all'),
          smartView: 'without-folder',
          search: 'recent',
        })
      ).map(({ id }) => id),
    ).toEqual(['recent']);
  });

  it('findet fehlende Zwei-Faktor-Konfigurationen, Anhänge und Tags normalisiert', async () => {
    const service = new EntryViewService();
    const withoutTotp = {
      ...credentialEntry({ id: 'without-totp' }),
      tags: ['Ａｒｂｅｉｔ'],
      attachments: [
        {
          id: 'attachment-1',
          name: 'beleg.pdf',
          mediaType: 'application/pdf',
          size: 42,
          sha256: 'a'.repeat(64),
          createdAt: '2026-07-20T12:00:00.000Z',
          previewable: true,
        },
      ],
    };
    const withTotp = credentialEntry({ id: 'with-totp' });
    if (withTotp.data.type !== 'credential') throw new Error('Test-Fixture hat den falschen Typ.');
    withTotp.data.value.totp = {
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'Kryptris',
      account: 'test@example.test',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    };

    expect(
      (
        await service.listAsync([withTotp, withoutTotp], {
          ...query('all'),
          smartView: 'without-two-factor',
        })
      ).map(({ id }) => id),
    ).toEqual(['without-totp']);
    expect(
      (
        await service.listAsync([withTotp, withoutTotp], {
          ...query('all'),
          smartView: 'with-attachments',
        })
      ).map(({ id }) => id),
    ).toEqual(['without-totp']);
    expect(
      (
        await service.listAsync([withTotp, withoutTotp], { ...query('all'), tags: [' arbeit '] })
      ).map(({ id }) => id),
    ).toEqual(['without-totp']);
  });

  it('findet Zugangsdaten für den Schnellzugriff nach Titel, Benutzername und Domain, nie nach dem Passwort', async () => {
    const service = new EntryViewService();
    const entries = [
      credentialEntry({ id: 'by-title', title: 'GitHub', websites: ['https://example.de'] }),
      credentialEntry({ id: 'by-username', title: 'Code', username: 'githubber@example.de' }),
      credentialEntry({ id: 'by-domain', title: 'Arbeit', websites: ['https://github.com/acme'] }),
      credentialEntry({ id: 'by-password', title: 'Bank', password: 'gith-nur-im-Passwort-7#' }),
    ];

    const found = await service.listAsync(entries, { ...query('all'), search: 'gith' });

    expect(found.map(({ id }) => id).sort()).toEqual(['by-domain', 'by-title', 'by-username']);
  });

  it('arbeitet bei großen Listen in 10er-Batches und verwendet den warmen Sicherheitscache', async () => {
    const scanAsync = vi.fn(
      async (activeEntries: readonly VaultEntry[], options: SecurityScanOptions) => {
        expect(options.batchSize).toBe(10);
        for (let index = 0; index < activeEntries.length; index += 1) {
          options.assertAuthorized?.();
          if ((index + 1) % 10 === 0) {
            await options.yieldControl?.();
            options.assertAuthorized?.();
          }
        }
        return {
          generatedAt: '2026-07-21T12:00:00.000Z',
          score: 100,
          counts: { good: activeEntries.length, info: 0, warning: 0, critical: 0 },
          findings: [],
          networkUsed: false,
        };
      },
    );
    const service = new EntryViewService({ scanAsync } as never);
    const entries = Array.from({ length: 20 }, (_value, index) =>
      credentialEntry({ id: `entry-${index}`, title: `Titel ${index}` }),
    );
    const yieldControl = vi.fn(() => Promise.resolve());

    const first = await service.listAsync(entries, query('all'), { yieldControl });
    const cached = await service.listAsync(
      entries,
      { ...query('all'), search: 'titel' },
      {
        yieldControl,
      },
    );

    expect(first).toHaveLength(20);
    expect(cached).toHaveLength(20);
    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(yieldControl).toHaveBeenCalledTimes(10);
  });

  it('koalesziert parallele asynchrone Listen derselben Revision zu einem Sicherheits-Scan', async () => {
    let announceScanStarted: () => void = () => undefined;
    const scanStarted = new Promise<void>((resolve) => {
      announceScanStarted = resolve;
    });
    let releaseScan: () => void = () => undefined;
    const waitForRelease = new Promise<void>((resolve) => {
      releaseScan = resolve;
    });
    const scanAsync = vi.fn(
      async (activeEntries: readonly VaultEntry[], options: SecurityScanOptions) => {
        options.assertAuthorized?.();
        announceScanStarted();
        await waitForRelease;
        return {
          generatedAt: '2026-07-21T12:00:00.000Z',
          score: 100,
          counts: { good: activeEntries.length, info: 0, warning: 0, critical: 0 },
          findings: [],
          networkUsed: false,
        };
      },
    );
    const service = new EntryViewService({ scanAsync } as never);
    const entries = [credentialEntry({ id: 'shared-entry' })];
    const first = service.listAsync(entries, query('all'), {
      yieldControl: () => Promise.resolve(),
    });
    await scanStarted;
    const second = service.listAsync(entries, query('all'), {
      yieldControl: () => Promise.resolve(),
    });
    releaseScan();

    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.arrayContaining([expect.objectContaining({ id: 'shared-entry' })]),
      expect.arrayContaining([expect.objectContaining({ id: 'shared-entry' })]),
    ]);
    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(privatePendingSecurityReports(service).size).toBe(0);
  });

  it('bricht nach einem Yield ohne Sicherheitscache ab, wenn die Authentisierung endet', async () => {
    const service = new EntryViewService();
    const entries = Array.from({ length: 11 }, (_value, index) =>
      credentialEntry({ id: `entry-${index}`, title: `Titel ${index}` }),
    );
    let authorized = true;
    const assertAuthorized = vi.fn(() => {
      if (!authorized) throw new VaultaError('LOCKED', 'Der Tresor wurde gesperrt.');
    });
    const yieldControl = vi.fn(() => {
      authorized = false;
      return Promise.resolve();
    });

    await expect(
      service.listAsync(entries, query('all'), { assertAuthorized, batchSize: 10, yieldControl }),
    ).rejects.toMatchObject({ code: 'LOCKED' });

    expect(yieldControl).toHaveBeenCalledTimes(1);
    expect(assertAuthorized.mock.calls.length).toBeGreaterThan(10);
    expect(privateSecurityReports(service).size).toBe(0);
    expect(privatePendingSecurityReports(service).size).toBe(0);
  });

  it('fasst einen Eintrag mit dem Status des ganzen Tresors zusammen, ohne dessen Bericht zu ersetzen', async () => {
    const security = new SecurityCheckService();
    const scan = vi.spyOn(security, 'scan');
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security);
    const first = credentialEntry({ id: 'first', password: 'Geteilt-Synthetisch-7!xQ#42' });
    const second = credentialEntry({ id: 'second', password: 'Geteilt-Synthetisch-7!xQ#42' });
    const trashed = credentialEntry({
      id: 'trashed',
      password: 'Geteilt-Synthetisch-7!xQ#42',
      deletedAt: '2026-07-20T12:00:00.000Z',
    });
    const vault = [first, second, trashed];

    const listed = await service.listAsync(vault, query('all'));
    const summary = await service.summaryAsync(first, vault);
    const trashedSummary = await service.summaryAsync(trashed, vault);

    expect(summary).toEqual(listed.find(({ id }) => id === 'first'));
    expect(summary.securityState).toBe('critical');
    expect(trashedSummary).toMatchObject({
      id: 'trashed',
      securityState: 'good',
      deletedAt: '2026-07-20T12:00:00.000Z',
    });
    expect(scan).not.toHaveBeenCalled();
    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(privateSecurityReports(service).size).toBe(1);
  });

  it('koalesziert eine Eintragszusammenfassung mit einer parallelen Liste derselben Revision', async () => {
    const security = new SecurityCheckService();
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security);
    const entries = [credentialEntry({ id: 'shared-entry' }), credentialEntry({ id: 'other' })];

    const [summary, listed] = await Promise.all([
      service.summaryAsync(entries[0]!, entries),
      service.listAsync(entries, query('all')),
    ]);

    expect(summary).toEqual(listed.find(({ id }) => id === 'shared-entry'));
    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(privatePendingSecurityReports(service).size).toBe(0);
  });

  it('liefert den Sicherheitsbericht aus demselben Scan wie eine parallele Liste', async () => {
    const now = new Date('2026-07-21T12:00:00.000Z');
    const security = new SecurityCheckService();
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security, () => now);
    const vault = [
      credentialEntry({ id: 'first', title: 'Zebra', password: 'Geteilt-Synthetisch-7!xQ#42' }),
      credentialEntry({ id: 'second', title: 'Ärger', password: 'Geteilt-Synthetisch-7!xQ#42' }),
      credentialEntry({ id: 'weak', title: 'apfel', password: 'passwort' }),
      credentialEntry({
        id: 'trashed',
        password: 'passwort',
        deletedAt: '2026-07-20T12:00:00.000Z',
      }),
    ];

    const [report, listed] = await Promise.all([
      service.securityReportAsync(vault),
      service.listAsync(vault, query('all')),
    ]);
    const again = await service.securityReportAsync(vault);

    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(privatePendingSecurityReports(service).size).toBe(0);
    // The same result as the independent scan of the active entries that it replaces.
    expect(report).toEqual(
      await new SecurityCheckService().scanAsync(
        vault.filter((entry) => entry.deletedAt === null),
        { now },
      ),
    );
    expect(report.findings.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['first:reused', 'second:reused', 'weak:weak', 'first:old']),
    );
    expect(report.findings.some(({ entryId }) => entryId === 'trashed')).toBe(false);
    expect(again).toBe(report);
    expect(listed.find(({ id }) => id === 'first')?.securityState).toBe('critical');
  });

  it('gibt den gecachten Sicherheitsbericht mit seinem Berechnungszeitpunkt zurück, bis sich die Revision ändert', async () => {
    let now = new Date('2026-07-21T12:00:00.000Z');
    const security = new SecurityCheckService();
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security, () => now);
    const entry = credentialEntry({ id: 'unchanged' });

    const computed = await service.securityReportAsync([entry]);
    now = new Date('2026-07-21T23:59:59.999Z');
    const cached = await service.securityReportAsync([entry]);
    const recomputed = await service.securityReportAsync([
      { ...entry, updatedAt: '2026-07-21T13:00:00.000Z' },
    ]);

    // Like the list, the report of an unchanged revision is as of its computation.
    expect(cached).toBe(computed);
    expect(cached.generatedAt).toBe('2026-07-21T12:00:00.000Z');
    expect(recomputed.generatedAt).toBe('2026-07-21T23:59:59.999Z');
    expect(scanAsync).toHaveBeenCalledTimes(2);
  });

  it('berechnet Bericht und Liste neu, sobald ein neuer UTC-Tag begonnen hat', async () => {
    let now = new Date('2026-07-21T23:59:59.000Z');
    const security = new SecurityCheckService();
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security, () => now);
    const entry = {
      ...credentialEntry({ id: 'rotating' }),
      lifecycle: {
        rotationIntervalDays: 90,
        nextRotationDate: '2026-07-22',
        rotationExcluded: false,
        twoFactorStatus: 'active' as const,
        expiryReminderDate: null,
      },
    };

    const before = await service.securityReportAsync([entry]);
    const listedBefore = await service.listAsync([entry], query('all'));
    now = new Date('2026-07-22T00:00:00.000Z');
    const after = await service.securityReportAsync([entry]);
    const listedAfter = await service.listAsync([entry], query('all'));
    const sameDay = await service.securityReportAsync([entry]);

    expect(before.findings.map(({ kind }) => kind)).not.toContain('rotation-due');
    expect(after.generatedAt).toBe('2026-07-22T00:00:00.000Z');
    expect(after.findings.map(({ kind }) => kind)).toContain('rotation-due');
    expect(listedAfter[0]?.securityState).not.toBe(listedBefore[0]?.securityState);
    expect(sameDay).toBe(after);
    expect(scanAsync).toHaveBeenCalledTimes(2);
  });

  it('bricht den Sicherheitsbericht am nächsten Eintrag ab, wenn die Authentisierung endet', async () => {
    const lifecycle = new EntryLifecycleService();
    const inspected = vi.spyOn(lifecycle, 'status');
    const service = new EntryViewService(new SecurityCheckService(lifecycle));
    const entries = Array.from({ length: 25 }, (_value, index) =>
      credentialEntry({ id: `entry-${index}`, title: `Titel ${index}` }),
    );
    let authorized = true;
    const assertAuthorized = (): void => {
      if (!authorized) throw new VaultaError('LOCKED', 'Der Tresor wurde gesperrt.');
    };
    const yieldControl = vi.fn(() => {
      authorized = false;
      return Promise.resolve();
    });

    await expect(
      service.securityReportAsync(entries, { assertAuthorized, batchSize: 10, yieldControl }),
    ).rejects.toMatchObject({ code: 'LOCKED' });

    expect(yieldControl).toHaveBeenCalledTimes(1);
    expect(inspected).toHaveBeenCalledTimes(10);
    expect(privateSecurityReports(service).size).toBe(0);
    expect(privatePendingSecurityReports(service).size).toBe(0);
  });

  it('verwirft den Sicherheitsbericht, wenn die Caches während des Scans geleert werden', async () => {
    const security = new SecurityCheckService();
    const scanAsync = vi.spyOn(security, 'scanAsync');
    const service = new EntryViewService(security);
    const entries = Array.from({ length: 11 }, (_value, index) =>
      credentialEntry({ id: `entry-${index}`, title: `Titel ${index}` }),
    );
    // The invalidation lands while the scan is parked at its first yield.
    const yieldControl = vi.fn(async () => {
      await Promise.resolve();
      service.clearCaches();
    });

    const report = service.securityReportAsync(entries, { batchSize: 10, yieldControl });
    const list = service.listAsync(entries, query('all'));

    await expect(report).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(list).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(scanAsync).toHaveBeenCalledTimes(1);
    expect(privateSecurityReports(service).size).toBe(0);
    expect(privatePendingSecurityReports(service).size).toBe(0);
  });
});

function privateSecurityReports(service: EntryViewService): Map<string, unknown> {
  return Reflect.get(service, 'securityReports') as Map<string, unknown>;
}

function privatePendingSecurityReports(service: EntryViewService): Map<string, unknown> {
  return Reflect.get(service, 'pendingSecurityReports') as Map<string, unknown>;
}
