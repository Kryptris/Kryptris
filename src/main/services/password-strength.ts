import { createHmac, randomBytes } from 'node:crypto';

import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as german from '@zxcvbn-ts/language-de';

import { messages } from '../../shared/i18n';

export interface PasswordStrength {
  score: number;
  label: string;
  crackTime: string;
}

const evaluator = new ZxcvbnFactory({
  translations: german.translations,
  graphs: common.adjacencyGraphs,
  dictionary: {
    ...common.dictionary,
    ...german.dictionary,
  },
});

/**
 * One memo entry per distinct pair of password and user inputs, so roughly one per vault entry.
 * The limit is twice the largest benchmarked vault and holds about 3 MB; a session that exceeds
 * it starts over instead of growing without bound.
 */
export const PASSWORD_STRENGTH_MEMO_LIMIT = 20_000;

// Keyed by an HMAC under a random per-session key, so the memo never holds a password or anything
// that can be matched against a password once the key is gone.
const memo = new Map<string, PasswordStrength>();
let memoKey = randomBytes(32);

/**
 * Rates a password. The rating is remembered for the unlocked session, because a scan repeats it
 * for every entry after each vault change. Use evaluatePasswordUncached for values that never
 * recur.
 */
export function evaluatePassword(password: string, userInputs: string[] = []): PasswordStrength {
  const inputs = relevantInputs(userInputs);
  const key = memoKeyFor(password, inputs);
  let strength = memo.get(key);
  if (strength === undefined) {
    strength = evaluate(password, inputs);
    if (memo.size >= PASSWORD_STRENGTH_MEMO_LIMIT) memo.clear();
    memo.set(key, strength);
  }
  // A copy, so that no caller can change what the next one receives.
  return { ...strength };
}

export function evaluatePasswordUncached(
  password: string,
  userInputs: string[] = [],
): PasswordStrength {
  return evaluate(password, relevantInputs(userInputs));
}

/**
 * Drops every remembered rating and the key they were stored under. Must run on every lock and on
 * every language switch, because a rating holds its label and crack time as text.
 */
export function clearPasswordStrengthMemo(): void {
  memo.clear();
  memoKey.fill(0);
  memoKey = randomBytes(32);
}

function relevantInputs(userInputs: string[]): string[] {
  return userInputs.filter((value) => value.trim().length > 0);
}

function evaluate(password: string, inputs: string[]): PasswordStrength {
  const result = evaluator.check(password, inputs);

  return {
    score: result.score,
    label: messages().strength.labels[result.score],
    crackTime: formatCrackTime(result.crackTimes.offlineSlowHashingXPerSecond.seconds),
  };
}

const SECOND = 1;
const MINUTE = SECOND * 60;
const HOUR = MINUTE * 60;
const DAY = HOUR * 24;
const MONTH = DAY * 31;
const YEAR = MONTH * 12;
const CENTURY = YEAR * 100;

/**
 * The estimated time to crack in the current language. A copy of displayTime in zxcvbn-ts 4.3.0
 * (TimeEstimates): the same buckets, a month of 31 days, Math.round and the bare whole number, so
 * the German text equals zxcvbn's own German display.
 */
export function formatCrackTime(seconds: number): string {
  const words = messages().strength.crackTime;
  if (seconds < SECOND) return words.lessThanSecond;
  if (seconds < MINUTE) return words.seconds(Math.round(seconds / SECOND));
  if (seconds < HOUR) return words.minutes(Math.round(seconds / MINUTE));
  if (seconds < DAY) return words.hours(Math.round(seconds / HOUR));
  if (seconds < MONTH) return words.days(Math.round(seconds / DAY));
  if (seconds < YEAR) return words.months(Math.round(seconds / MONTH));
  if (seconds < CENTURY) return words.years(Math.round(seconds / YEAR));
  return words.centuries;
}

function memoKeyFor(password: string, inputs: string[]): string {
  const hmac = createHmac('sha256', memoKey);
  // Length-prefixed UTF-16 code units: no two different lists of strings share an encoding.
  for (const value of [password, ...inputs]) {
    hmac.update(`${value.length}:`);
    hmac.update(value, 'utf16le');
  }
  return hmac.digest('base64');
}
