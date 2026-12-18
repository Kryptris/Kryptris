import { type CatalogueTree, pluralFor, type Shape } from './shape';

const LOCALE = 'de-DE';
const plural = pluralFor<'one'>(LOCALE);
const number = (value: number): string => new Intl.NumberFormat(LOCALE).format(value);

/** The German catalogue. It defines the keys and parameters every other language must have. */
export const de = {
  meta: { endonym: 'Deutsch', locale: LOCALE, chromiumLang: 'de' },
  common: {
    cancel: 'Abbrechen',
    retry: 'Erneut versuchen',
    entryCount: (count: number) =>
      plural(count, { one: `${number(count)} Eintrag`, other: `${number(count)} Einträge` }),
  },
} as const satisfies CatalogueTree;

export type Messages = Shape<typeof de>;
