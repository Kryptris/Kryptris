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

/** The forms of one plural; `other` is required because every language has it. */
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { readonly other: string };

/** Picks the plural form for a count by the rules of the given locale. */
export function pluralFor(locale: string): (count: number, forms: PluralForms) => string {
  const rules = new Intl.PluralRules(locale);
  return (count, forms) => forms[rules.select(count)] ?? forms.other;
}
