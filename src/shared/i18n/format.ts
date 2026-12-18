import { catalogue, getLanguage } from './index';
import { listFor } from './shape';

/** Display formats follow the current language; sorting and matching stay pinned (ADR 0013). */
const locale = (): string => catalogue(getLanguage()).meta.locale;

/** Date and time, such as "18.12.2026, 15:20" or "18 Dec 2026, 15:20". */
export const formatDateTime = (value: string): string =>
  new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );

/** A date without time, such as "18.12.2026"; `utc` for calendar dates stored as UTC midnight. */
export const formatDate = (value: Date, options: { readonly utc?: boolean } = {}): string =>
  new Intl.DateTimeFormat(locale(), {
    dateStyle: 'medium',
    ...(options.utc === true ? { timeZone: 'UTC' } : {}),
  }).format(value);

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat(locale()).format(value);

/** A size in kilobytes or megabytes with at most one decimal, such as "1,5 kB". */
export const formatBytes = (bytes: number): string =>
  new Intl.NumberFormat(locale(), {
    style: 'unit',
    unit: bytes >= 1024 * 1024 ? 'megabyte' : 'kilobyte',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(bytes / (bytes >= 1024 * 1024 ? 1024 * 1024 : 1024));

/** Names joined into one list in the current language, such as "Ordner, Tags und Ansichten". */
export const formatList = (values: readonly string[]): string => listFor(locale())(values);
