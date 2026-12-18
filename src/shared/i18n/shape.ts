/** A catalogue value: finished text, or a function of its parameters that returns the text. */
type Leaf = string | ((...args: never[]) => string);

/** What every catalogue satisfies: nested objects of texts, without arrays (ADR 0013). */
export interface CatalogueTree {
  readonly [key: string]: Leaf | CatalogueTree;
}

/**
 * The type of a catalogue, built from the German one: every text widens to `string`, every
 * function keeps its parameters. Another language typed with it must have exactly these keys.
 */
export type Shape<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : { readonly [K in keyof T]: Shape<T[K]> };

/**
 * The forms of one plural: `other`, which every language has, and the forms that the language
 * of the catalogue needs, so that a missing form does not compile.
 */
export type PluralForms<Needed extends Intl.LDMLPluralRule = never> = Partial<
  Record<Intl.LDMLPluralRule, string>
> & { readonly other: string } & Readonly<Record<Needed, string>>;

/** Picks the plural form for a count by the rules of the given locale. */
export function pluralFor<Needed extends Intl.LDMLPluralRule = never>(
  locale: string,
): (count: number, forms: PluralForms<Needed>) => string {
  const rules = new Intl.PluralRules(locale);
  return (count, forms) => forms[rules.select(count)] ?? forms.other;
}

/** Joins names into one list by the rules of the given locale: "A, B und C", "A, B and C". */
export function listFor(locale: string): (values: readonly string[]) => string {
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  return (values) => list.format(values);
}
