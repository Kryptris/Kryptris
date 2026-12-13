import { VaultaError } from '../../shared/errors';
import { createDefaultEntryLifecycleMetadata, type VaultEntry } from '../../shared/models';

/** The largest realistic fixture. Smaller fixtures are a prefix of the same sequence. */
export const REALISTIC_BENCHMARK_MAX_ENTRIES = 5_000;

/**
 * Password classes of the realistic fixture and their exact share in every block of 100 entries.
 * The mix approximates a vault that was filled by the app's own generator, a browser import and
 * a few hand-made passwords. What makes it realistic is the password length and structure: the
 * strength analysis costs far more for these than for the short markers of the synthetic fixture.
 */
export const REALISTIC_BENCHMARK_MIX = {
  'generator-20': 45,
  'random-16': 10,
  'random-32': 5,
  'word-year-symbol': 15,
  'leet-word': 5,
  passphrase: 5,
  token: 5,
  'keyboard-walk': 3,
  reused: 5,
  'wifi-hex-63': 2,
} as const;

export type RealisticPasswordClass = keyof typeof REALISTIC_BENCHMARK_MIX;

const SEED = 0x4b525950;
const BLOCK_SIZE = 100;

// Same alphabets as PasswordGeneratorService with the renderer's default options (20 characters,
// all four classes, similar characters excluded). Duplicated on purpose: the fixture must stay
// byte-identical even if the generator's defaults change.
const GENERATOR_UPPERCASE = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const GENERATOR_LOWERCASE = 'abcdefghijkmnpqrstuvwxyz';
const GENERATOR_NUMBERS = '23456789';
const GENERATOR_SYMBOLS = '!#$%&()*+,-./:;<=>?@[]^_{}~';
const GENERATOR_CLASSES = [
  GENERATOR_UPPERCASE,
  GENERATOR_LOWERCASE,
  GENERATOR_NUMBERS,
  GENERATOR_SYMBOLS,
] as const;
const GENERATOR_ALPHABET = GENERATOR_CLASSES.join('');
const ALPHANUMERIC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const HEX = '0123456789abcdef';
const BASE64 = `${ALPHANUMERIC}+/`;

// A fixed list instead of the installed zxcvbn dictionary: a dependency update must not change
// the fixture, otherwise measurements before and after the update are not comparable.
const WORDS = [
  'sommer',
  'winter',
  'garten',
  'fenster',
  'schule',
  'kaffee',
  'wasser',
  'blume',
  'katze',
  'hase',
  'berlin',
  'hamburg',
  'fussball',
  'sonne',
  'mond',
  'stern',
  'wolke',
  'regen',
  'schnee',
  'apfel',
  'birne',
  'tisch',
  'lampe',
  'schrank',
  'strasse',
  'bruecke',
  'wald',
  'wiese',
  'urlaub',
  'familie',
  'schatz',
  'drachen',
] as const;
const HUMAN_SYMBOLS = '!?#.*$';
const LEET_SUBSTITUTIONS: Readonly<Record<string, string>> = {
  a: '4',
  e: '3',
  i: '1',
  o: '0',
  s: '5',
};
// Rows and columns of the German QWERTZ layout.
const KEYBOARD_WALKS = [
  'yxcvbnm,.-',
  'qwertzuiop',
  'asdfghjkl',
  '1qay2wsx3edc',
  'poiuztrewq',
  'qaywsxedc',
  'mnbvcxy',
] as const;
const REUSED_PASSWORDS = [
  'Sommer2019!',
  'Garten#2021',
  'Kaffee1999*',
  'Berlin2020?',
  'Hund&Katze12',
  'Urlaub2022!',
] as const;

const SERVICES = [
  { name: 'E-Mail', slug: 'e-mail' },
  { name: 'Online-Banking', slug: 'online-banking' },
  { name: 'Online-Shop', slug: 'online-shop' },
  { name: 'Streaming', slug: 'streaming' },
  { name: 'Forum', slug: 'forum' },
  { name: 'Cloud-Speicher', slug: 'cloud-speicher' },
  { name: 'Mobilfunk', slug: 'mobilfunk' },
  { name: 'Stromanbieter', slug: 'stromanbieter' },
  { name: 'Krankenkasse', slug: 'krankenkasse' },
  { name: 'Versicherung', slug: 'versicherung' },
  { name: 'Bahnportal', slug: 'bahnportal' },
  { name: 'Bibliothek', slug: 'bibliothek' },
  { name: 'Sportverein', slug: 'sportverein' },
  { name: 'Steuerportal', slug: 'steuerportal' },
  { name: 'Reiseportal', slug: 'reiseportal' },
  { name: 'Lieferdienst', slug: 'lieferdienst' },
  { name: 'Spieleplattform', slug: 'spieleplattform' },
  { name: 'Nachrichtenportal', slug: 'nachrichtenportal' },
  { name: 'Jobportal', slug: 'jobportal' },
  { name: 'Fotodienst', slug: 'fotodienst' },
] as const;
const WIFI_PLACES = ['Zuhause', 'Büro', 'Gästenetz', 'Ferienwohnung', 'Werkstatt'] as const;
/** Shared by most credentials, as in a real vault: two addresses and one plain user name. */
const SHARED_USERNAMES = [
  'synthetik.privat@benchmark.invalid',
  'synthetik.arbeit@benchmark.invalid',
  'synthetik_nutzer',
] as const;
const TAG_SETS = [
  [],
  [],
  ['privat'],
  ['arbeit'],
  ['privat', 'finanzen'],
  ['einkauf'],
] as const satisfies readonly (readonly string[])[];
const FOLDER_IDS = ['benchmark-folder-a', 'benchmark-folder-b', 'benchmark-folder-c'] as const;
const CREATED_TIMESTAMPS = [
  '2027-03-01T09:00:00.000Z',
  '2028-06-15T18:30:00.000Z',
  '2029-02-10T07:45:00.000Z',
  '2029-11-20T21:15:00.000Z',
] as const;
const LAST_USED_TIMESTAMP = '2029-12-01T12:00:00.000Z';

type Random = () => number;

/** Position of every password class within a block of 100 entries, shuffled once with the seed. */
const BLOCK_SCHEDULE: readonly RealisticPasswordClass[] = shuffle(
  (Object.keys(REALISTIC_BENCHMARK_MIX) as RealisticPasswordClass[]).flatMap((passwordClass) =>
    Array.from({ length: REALISTIC_BENCHMARK_MIX[passwordClass] }, () => passwordClass),
  ),
  mulberry32(SEED),
);
/** How many earlier slots of the same block carry a reused password. */
const REUSED_ORDINALS: readonly number[] = BLOCK_SCHEDULE.map(
  (_, slot) => BLOCK_SCHEDULE.slice(0, slot).filter((value) => value === 'reused').length,
);

/**
 * Creates deterministic entries with realistic password lengths and structures. Everything is
 * derived from a fixed seed; nothing here is a real secret, a real account or personal data, and
 * the data is never persisted. The note of every entry names its password class.
 *
 * The entries are valid stored entries, but only below the IPC layer: their ids, the vault id
 * and the folder ids are readable names, not UUIDs, and the folders exist in no vault. A profile
 * for measurements through the real app has to give every entry a UUID and its own vault id,
 * otherwise the list loads while detail, edit, favourite and trash requests are rejected.
 */
export function createRealisticBenchmarkEntries(entryCount: number): VaultEntry[] {
  if (
    !Number.isSafeInteger(entryCount) ||
    entryCount < 1 ||
    entryCount > REALISTIC_BENCHMARK_MAX_ENTRIES
  ) {
    throw new VaultaError(
      'INVALID_INPUT',
      'Die Größe des realistischen Benchmark-Datensatzes ist nicht zugelassen.',
    );
  }
  return Array.from({ length: entryCount }, (_, index) => createEntry(index));
}

function createEntry(index: number): VaultEntry {
  // Every entry has its own generator so that a fixture is a prefix of every larger one.
  const random = mulberry32(SEED ^ Math.imul(index + 1, 0x9e3779b1));
  const slot = index % BLOCK_SIZE;
  const passwordClass = BLOCK_SCHEDULE[slot]!;
  const block = Math.floor(index / BLOCK_SIZE);
  const password =
    passwordClass === 'reused'
      ? REUSED_PASSWORDS[(block * 2 + (REUSED_ORDINALS[slot]! % 2)) % REUSED_PASSWORDS.length]!
      : createPassword(passwordClass, random);
  const ordinal = String(index + 1).padStart(5, '0');
  const createdAt = pick(CREATED_TIMESTAMPS, random);
  const common = {
    id: `benchmark-entry-${ordinal}`,
    vaultId: 'benchmark-vault',
    folderId: random() < 0.3 ? pick(FOLDER_IDS, random) : null,
    favorite: random() < 0.06,
    note: `Synthetischer Benchmark-Eintrag (${passwordClass})`,
    customFields: [],
    attachments: [],
    createdAt,
    updatedAt: createdAt,
    secretChangedAt: createdAt,
    lastUsedAt: random() < 0.3 ? LAST_USED_TIMESTAMP : null,
    deletedAt: null,
  };

  if (passwordClass === 'wifi-hex-63') {
    return {
      ...common,
      title: `WLAN ${pick(WIFI_PLACES, random)} ${ordinal}`,
      tags: ['netzwerk'],
      data: {
        type: 'wifi',
        value: {
          ssid: `Benchmark-Netz-${ordinal}`,
          password,
          security: 'WPA2',
          hidden: false,
          routerAddress: 'router.benchmark.invalid',
          routerUsername: 'admin',
        },
      },
      lifecycle: createDefaultEntryLifecycleMetadata(),
    };
  }

  const service = pick(SERVICES, random);
  // Some entries share a bare title and host, as several accounts at one provider do.
  const repeatedTitle = random() < 0.12;
  const usernameChoice = random();
  return {
    ...common,
    title: repeatedTitle ? service.name : `${service.name} ${ordinal}`,
    tags: [...pick(TAG_SETS, random)],
    data: {
      type: 'credential',
      value: {
        username:
          usernameChoice < 0.4
            ? SHARED_USERNAMES[0]
            : usernameChoice < 0.6
              ? SHARED_USERNAMES[1]
              : usernameChoice < 0.7
                ? SHARED_USERNAMES[2]
                : `nutzer-${ordinal}@benchmark.invalid`,
        password,
        websites: [
          repeatedTitle
            ? `https://${service.slug}.benchmark.invalid`
            : `https://${service.slug}-${ordinal}.benchmark.invalid/login`,
        ],
        appNames: [],
      },
    },
    lifecycle: {
      ...createDefaultEntryLifecycleMetadata(),
      twoFactorStatus: random() < 0.2 ? 'active' : 'unknown',
    },
  };
}

function createPassword(
  passwordClass: Exclude<RealisticPasswordClass, 'reused'>,
  random: Random,
): string {
  switch (passwordClass) {
    case 'generator-20': {
      // One character of every class first, as the generator's minimum counts require.
      const characters = GENERATOR_CLASSES.map((characterClass) => pick(characterClass, random));
      while (characters.length < 20) characters.push(pick(GENERATOR_ALPHABET, random));
      return shuffle(characters, random).join('');
    }
    case 'random-16':
      return randomString(16, ALPHANUMERIC, random);
    case 'random-32':
      return randomString(32, GENERATOR_ALPHABET, random);
    case 'word-year-symbol':
      return `${capitalize(pick(WORDS, random))}${randomYear(random)}${pick(HUMAN_SYMBOLS, random)}`;
    case 'leet-word': {
      const word = Array.from(
        pick(WORDS, random),
        (character) => LEET_SUBSTITUTIONS[character] ?? character,
      ).join('');
      return `${capitalize(word)}${String(integer(100, random)).padStart(2, '0')}`;
    }
    case 'passphrase': {
      // Shape of the generator's passphrase default: five lower-case words, one with a number.
      const words: string[] = Array.from({ length: 5 }, () => pick(WORDS, random));
      const numbered = integer(words.length, random);
      words[numbered] = `${words[numbered]!}${String(10 + integer(90, random))}`;
      return words.join('-');
    }
    case 'token':
      return random() < 0.5 ? randomString(32, HEX, random) : randomString(40, BASE64, random);
    case 'keyboard-walk': {
      const walk = pick(KEYBOARD_WALKS, random);
      return random() < 0.5 ? walk : `${walk}${String(10 + integer(90, random))}`;
    }
    case 'wifi-hex-63':
      return randomString(63, HEX, random);
  }
}

/** Small, well-known 32-bit generator. Good enough for fixtures and stable across platforms. */
function mulberry32(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function integer(exclusiveMaximum: number, random: Random): number {
  return Math.floor(random() * exclusiveMaximum);
}

function pick<T>(values: ArrayLike<T>, random: Random): T {
  return values[integer(values.length, random)]!;
}

function randomString(length: number, alphabet: string, random: Random): string {
  return Array.from({ length }, () => pick(alphabet, random)).join('');
}

function randomYear(random: Random): number {
  return 1960 + integer(65, random);
}

function shuffle<T>(values: T[], random: Random): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = integer(index + 1, random);
    [values[index], values[target]] = [values[target]!, values[index]!];
  }
  return values;
}

function capitalize(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
}
