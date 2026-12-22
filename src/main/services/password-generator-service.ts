import { randomInt } from 'node:crypto';

import { VaultaError } from '../../shared/errors';
import { type GeneratorCharacterGroup, messages } from '../../shared/i18n';
import {
  type GeneratedSecret,
  GENERATED_PASSWORD_LENGTH,
  GENERATOR_RANGES,
  type PasswordGeneratorOptions,
} from '../../shared/models';
import { GERMAN_PASSPHRASE_WORDS } from './german-word-list';
import { evaluatePasswordUncached } from './password-strength';

const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const NUMBERS = '0123456789';
const SYMBOLS = '!#$%&()*+,-./:;<=>?@[]^_{|}~';
const SIMILAR_CHARACTERS = new Set(Array.from('Il1O0o|'));

interface CharacterClass {
  enabled: boolean;
  minimum: number;
  characters: string;
  group: GeneratorCharacterGroup;
}

export class PasswordGeneratorService {
  public generate(options: PasswordGeneratorOptions): GeneratedSecret {
    const value =
      options.mode === 'password'
        ? this.generatePassword(options)
        : this.generatePassphrase(options);
    // A freshly generated value never recurs, so it must not occupy the strength memo.
    const strength = evaluatePasswordUncached(value);

    return { value, ...strength };
  }

  private generatePassword(options: PasswordGeneratorOptions): string {
    const texts = messages().errors.generator;
    if (
      !Number.isInteger(options.length) ||
      options.length < GENERATED_PASSWORD_LENGTH.min ||
      options.length > GENERATED_PASSWORD_LENGTH.max
    ) {
      throw invalid(
        texts.length.message(GENERATED_PASSWORD_LENGTH.min, GENERATED_PASSWORD_LENGTH.max),
      );
    }

    const excluded = new Set(Array.from(options.excludedCharacters));
    if (options.excludeSimilar) {
      for (const character of SIMILAR_CHARACTERS) excluded.add(character);
    }

    const required = [...new Set(Array.from(options.requiredCharacters))];
    const conflicting = required.find((character) => excluded.has(character));
    if (conflicting !== undefined) {
      throw invalid(texts.requiredExcluded.message);
    }

    const classes: CharacterClass[] = [
      {
        enabled: options.uppercase,
        minimum: options.minimumUppercase,
        characters: filterCharacters(UPPERCASE, excluded),
        group: 'uppercase',
      },
      {
        enabled: options.lowercase,
        minimum: options.minimumLowercase,
        characters: filterCharacters(LOWERCASE, excluded),
        group: 'lowercase',
      },
      {
        enabled: options.numbers,
        minimum: options.minimumNumbers,
        characters: filterCharacters(NUMBERS, excluded),
        group: 'numbers',
      },
      {
        enabled: options.symbols,
        minimum: options.minimumSymbols,
        characters: filterCharacters(SYMBOLS, excluded),
        group: 'symbols',
      },
    ];

    for (const characterClass of classes) {
      if (
        !Number.isInteger(characterClass.minimum) ||
        characterClass.minimum < GENERATOR_RANGES.minimum.min ||
        characterClass.minimum > GENERATOR_RANGES.minimum.max
      ) {
        throw invalid(texts.minimumInvalid.message(characterClass.group));
      }
      if (!characterClass.enabled && characterClass.minimum > 0) {
        throw invalid(texts.minimumWhileDisabled.message(characterClass.group));
      }
      if (characterClass.enabled && characterClass.characters.length === 0) {
        throw invalid(texts.groupExcluded.message(characterClass.group));
      }
    }

    const enabledClasses = classes.filter((characterClass) => characterClass.enabled);
    const combinedPool = enabledClasses.map((characterClass) => characterClass.characters).join('');
    const fillPool = combinedPool.length > 0 ? combinedPool : required.join('');
    if (fillPool.length === 0) {
      throw invalid(texts.noCharacters.message);
    }

    const result = [...required];
    for (const characterClass of enabledClasses) {
      const alreadyPresent = result.filter((character) =>
        characterClass.characters.includes(character),
      ).length;
      for (let index = alreadyPresent; index < characterClass.minimum; index += 1) {
        result.push(randomCharacter(characterClass.characters));
      }
    }

    if (result.length > options.length) {
      throw invalid(texts.tooShort.message);
    }
    while (result.length < options.length) result.push(randomCharacter(fillPool));

    return shuffle(result).join('');
  }

  private generatePassphrase(options: PasswordGeneratorOptions): string {
    const texts = messages().errors.generator;
    if (
      !Number.isInteger(options.wordCount) ||
      options.wordCount < GENERATOR_RANGES.wordCount.min ||
      options.wordCount > GENERATOR_RANGES.wordCount.max
    ) {
      throw invalid(
        texts.wordCount.message(GENERATOR_RANGES.wordCount.min, GENERATOR_RANGES.wordCount.max),
      );
    }
    if (
      options.separator.length > GENERATOR_RANGES.separator.max ||
      /[\r\n\0]/u.test(options.separator)
    ) {
      throw invalid(texts.separator.message);
    }

    const available = Array.from(GERMAN_PASSPHRASE_WORDS);
    const words: string[] = [];
    for (let index = 0; index < options.wordCount; index += 1) {
      const selectedIndex = randomInt(available.length);
      const selected = available.splice(selectedIndex, 1)[0];
      if (selected === undefined) throw new Error('Die lokale Wortliste ist unvollständig.');
      words.push(options.capitalizeWords ? capitalize(selected) : selected);
    }

    if (options.includeNumber) {
      const wordIndex = randomInt(words.length);
      words[wordIndex] = `${words[wordIndex] ?? ''}${randomInt(10, 100)}`;
    }
    return words.join(options.separator);
  }
}

function filterCharacters(characters: string, excluded: ReadonlySet<string>): string {
  return Array.from(characters)
    .filter((character) => !excluded.has(character))
    .join('');
}

function randomCharacter(characters: string): string {
  const values = Array.from(characters);
  const value = values[randomInt(values.length)];
  if (value === undefined) throw new Error('Leere Zeichenauswahl.');
  return value;
}

function shuffle(values: string[]): string[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = randomInt(index + 1);
    [values[index], values[target]] = [values[target] ?? '', values[index] ?? ''];
  }
  return values;
}

function capitalize(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
}

function invalid(message: string): VaultaError {
  return new VaultaError('INVALID_INPUT', message);
}
