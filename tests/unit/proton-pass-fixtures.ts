import Papa from 'papaparse';

/** Synthetic items in the shape of a current Proton Pass JSON export (`data.json`). */
export const PROTON_ITEMS = {
  login: {
    itemId: 'item-login',
    shareId: 'share-a',
    data: {
      type: 'login',
      metadata: { name: 'Portal', note: 'Notiz zum Login', itemUuid: 'u1' },
      content: {
        itemEmail: 'person@example.invalid',
        itemUsername: 'person',
        password: 'login-geheim',
        urls: ['https://alt.example.invalid'],
        autofillUrls: [
          { url: 'https://portal.example.invalid', mode: 0 },
          { url: 'https://login.example.invalid/', mode: 1 },
          { url: 'https://portal.example.invalid', mode: 0 },
        ],
        totpUri: 'otpauth://totp/Portal:person?secret=JBSWY3DPEHPK3PXP&issuer=Portal',
        passkeys: [],
      },
      extraFields: [
        { fieldName: 'Mandant', type: 'text', data: { content: 'Nord' } },
        { fieldName: 'Support-PIN', type: 'hidden', data: { content: '1234' } },
      ],
    },
    state: 1,
    aliasEmail: null,
    createTime: 1_700_000_000,
    modifyTime: 1_700_000_100,
  },
  emailOnly: {
    data: {
      type: 'login',
      metadata: { name: 'Nur E-Mail', note: '' },
      content: {
        itemEmail: 'nur-mail@example.invalid',
        itemUsername: '',
        password: 'mail-geheim',
        urls: ['https://mail.example.invalid'],
        totpUri: '',
      },
      extraFields: [],
    },
  },
  note: {
    data: {
      type: 'note',
      metadata: { name: 'Geheime Notiz', note: '# Überschrift\nText' },
      content: {},
      extraFields: [],
    },
  },
  card: {
    data: {
      type: 'creditCard',
      metadata: { name: 'Karte', note: 'Kartennotiz' },
      content: {
        cardholderName: 'Erika Beispiel',
        cardType: 2,
        number: '4111111111111111',
        verificationNumber: '123',
        expirationDate: '2030-07',
        pin: '9876',
      },
      extraFields: [],
    },
  },
  identity: {
    data: {
      type: 'identity',
      metadata: { name: 'Ausweis', note: 'Identitätsnotiz' },
      content: {
        fullName: 'Erika M. Beispiel',
        email: 'erika@example.invalid',
        phoneNumber: '+49 30 000000',
        firstName: 'Erika',
        middleName: '',
        lastName: 'Beispiel',
        birthdate: '1990-01-31',
        gender: 'weiblich',
        extraPersonalDetails: [{ fieldName: 'Spitzname', type: 'text', data: { content: 'Eri' } }],
        organization: '',
        streetAddress: 'Musterweg 1',
        zipOrPostalCode: '12345',
        city: 'Musterstadt',
        stateOrProvince: 'Berlin',
        countryOrRegion: 'Deutschland',
        floor: '',
        county: '',
        extraAddressDetails: [],
        socialSecurityNumber: '12 345678 A 123',
        passportNumber: 'C01X00T47',
        licenseNumber: 'B072RRE2I55',
        website: 'https://erika.example.invalid',
        xHandle: '',
        secondPhoneNumber: '',
        linkedin: '',
        reddit: '',
        facebook: '',
        yahoo: '',
        instagram: '',
        extraContactDetails: [],
        company: 'Beispiel GmbH',
        jobTitle: '',
        personalWebsite: '',
        workPhoneNumber: '',
        workEmail: 'erika.work@example.invalid',
        extraWorkDetails: [],
        extraSections: [],
      },
      extraFields: [],
    },
  },
  alias: {
    data: {
      type: 'alias',
      metadata: { name: 'Alias', note: '' },
      content: {},
      extraFields: [],
    },
    aliasEmail: 'alias.1234@example.invalid',
  },
  wifi: {
    data: {
      type: 'wifi',
      metadata: { name: 'WLAN', note: '' },
      content: { ssid: 'Heimnetz', password: 'wlan-geheim', security: 2, sections: [] },
      extraFields: [],
    },
  },
} as const;

export function protonExport(items: readonly object[], vaultName = 'Privat'): string {
  return JSON.stringify({
    version: '1.31.0',
    userId: 'synthetic-user',
    encrypted: false,
    vaults: { 'share-a': { name: vaultName, description: '', display: {}, items } },
  });
}

interface FixtureItem {
  readonly data: {
    readonly type: string;
    readonly metadata: { readonly name: string; readonly note: string };
    readonly content: Readonly<Record<string, unknown>>;
  };
  readonly aliasEmail?: string | null;
}

/**
 * Writes items the way Proton Pass writes its CSV export (webclients, export/csv.ts): cards and
 * identities as JSON in the note column. `legacy` leaves out the columns older exports lacked.
 */
export function protonCsv(
  items: readonly FixtureItem[],
  vaultName = 'Privat',
  legacy = false,
): string {
  const rows = items.map(({ data, aliasEmail }) => {
    const content = data.content;
    const autofill = Array.isArray(content.autofillUrls)
      ? (content.autofillUrls as Array<{ url: string; mode: number }>)
      : [];
    const urls = Array.isArray(content.urls) ? (content.urls as string[]) : [];
    const login = data.type === 'login';
    const row: Record<string, string> = {
      type: data.type,
      name: data.metadata.name,
      url: (autofill.length > 0
        ? autofill.filter((url) => url.mode === 0).map((url) => url.url)
        : urls
      ).join(', '),
      autofillUrls: autofill.length > 0 ? JSON.stringify(autofill) : '',
      email: login ? String(content.itemEmail) : data.type === 'alias' ? (aliasEmail ?? '') : '',
      username: login ? String(content.itemUsername) : '',
      password: typeof content.password === 'string' ? content.password : '',
      note:
        data.type === 'creditCard' || data.type === 'identity'
          ? JSON.stringify({ ...content, note: data.metadata.note })
          : data.metadata.note,
      totp: typeof content.totpUri === 'string' ? content.totpUri : '',
      createTime: '1700000000',
      modifyTime: '1700000100',
      vault: vaultName,
    };
    if (legacy) {
      row.username = login ? String(content.itemEmail) : '';
      delete row.email;
      delete row.autofillUrls;
    }
    return row;
  });
  return Papa.unparse(rows);
}
