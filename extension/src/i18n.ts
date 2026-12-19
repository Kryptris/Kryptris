// The extension's texts come from _locales/<language>/messages.json through chrome.i18n, in the
// browser's display language: German for every German variant (de, de-AT, de-CH, …), English
// otherwise (default_locale en), the same rule as Kryptris itself (ADR 0013).
import type messages from '../_locales/en/messages.json';

export type MessageKey = keyof typeof messages;

export function t(key: MessageKey, ...substitutions: string[]): string {
  return chrome.i18n.getMessage(key, substitutions);
}
