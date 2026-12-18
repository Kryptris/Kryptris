import { describe, expect, it } from 'vitest';

import { setLanguage } from '../../src/shared/i18n';
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatList,
  formatNumber,
} from '../../src/shared/i18n/format';

// Local time without a zone, so the expectation holds in every time zone of a test runner.
const LOCAL_AFTERNOON = '2026-12-18T15:20:00';
const CALENDAR_DATE = new Date(Date.UTC(2026, 11, 18));

describe('Formate der Anzeige', () => {
  it('formatieren deutsch wie bisher mit de-DE', () => {
    expect(formatDateTime(LOCAL_AFTERNOON)).toBe('18.12.2026, 15:20');
    expect(formatDate(CALENDAR_DATE, { utc: true })).toBe('18.12.2026');
    expect(formatNumber(1_234_567.5)).toBe('1.234.567,5');
    expect(formatBytes(1536)).toBe('1,5 kB');
    expect(formatBytes(5.3 * 1024 * 1024)).toBe('5,3 MB');
    expect(formatList(['Ordner', 'Tags', 'Ansichten'])).toBe('Ordner, Tags und Ansichten');
  });

  it('formatieren englisch mit en-GB', () => {
    setLanguage('en');

    expect(formatDateTime(LOCAL_AFTERNOON)).toBe('18 Dec 2026, 15:20');
    expect(formatDate(CALENDAR_DATE, { utc: true })).toBe('18 Dec 2026');
    expect(formatNumber(1_234_567.5)).toBe('1,234,567.5');
    expect(formatBytes(1536)).toBe('1.5 kB');
    expect(formatBytes(5.3 * 1024 * 1024)).toBe('5.3 MB');
    expect(formatList(['folders', 'tags', 'views'])).toBe('folders, tags and views');
  });

  it('zeigen ein UTC-Datum als denselben Kalendertag', () => {
    expect(formatDate(new Date(Date.UTC(2026, 0, 1)), { utc: true })).toBe('01.01.2026');
  });
});
