import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import {
  GENERATED_PASSWORD_LENGTH,
  GENERATOR_RANGES,
  type PasswordGeneratorOptions,
} from '../../src/shared/models';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';

const OPTIONS: PasswordGeneratorOptions = {
  mode: 'password',
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeSimilar: true,
  excludedCharacters: '',
  requiredCharacters: '',
  minimumUppercase: 1,
  minimumLowercase: 1,
  minimumNumbers: 1,
  minimumSymbols: 1,
  wordCount: 5,
  separator: '-',
  capitalizeWords: false,
  includeNumber: true,
};

function generatorSchema() {
  const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.generatorGenerate];
  if (schema === undefined) throw new Error('Das Schema fehlt.');
  return schema;
}

describe('IPC-Schema des Passwortgenerators', () => {
  it('nimmt genau die Längen an, die der Generator erzeugt', () => {
    const schema = generatorSchema();
    expect(GENERATED_PASSWORD_LENGTH).toEqual({ min: 8, max: 256 });
    for (const length of [GENERATED_PASSWORD_LENGTH.min, 20, GENERATED_PASSWORD_LENGTH.max]) {
      expect(schema.safeParse({ ...OPTIONS, length }).success).toBe(true);
    }
    for (const length of [7, 257, 512, 8.5]) {
      expect(schema.safeParse({ ...OPTIONS, length }).success).toBe(false);
    }
  });

  it('teilt mit Generator und Dialog eine Grenze je Option', () => {
    expect(GENERATOR_RANGES).toEqual({
      wordCount: { min: 3, max: 12 },
      separator: { min: 0, max: 4 },
      minimum: { min: 0, max: 20 },
      characters: { min: 0, max: 256 },
    });
  });

  it('nimmt 3 bis 12 Wörter an', () => {
    const schema = generatorSchema();
    for (const wordCount of [3, 12]) {
      expect(schema.safeParse({ ...OPTIONS, wordCount }).success).toBe(true);
    }
    for (const wordCount of [2, 13, 20, 5.5]) {
      expect(schema.safeParse({ ...OPTIONS, wordCount }).success).toBe(false);
    }
  });

  it('nimmt ein leeres Trennzeichen und höchstens 4 Zeichen an', () => {
    const schema = generatorSchema();
    for (const separator of ['', '-', '----']) {
      expect(schema.safeParse({ ...OPTIONS, separator }).success).toBe(true);
    }
    expect(schema.safeParse({ ...OPTIONS, separator: '-----' }).success).toBe(false);
  });

  it('nimmt je Zeichengruppe eine Mindestanzahl von 0 bis 20 an', () => {
    const schema = generatorSchema();
    for (const key of [
      'minimumUppercase',
      'minimumLowercase',
      'minimumNumbers',
      'minimumSymbols',
    ] as const) {
      for (const value of [0, 20]) {
        expect(schema.safeParse({ ...OPTIONS, [key]: value }).success).toBe(true);
      }
      for (const value of [-1, 21, 512, 1.5]) {
        expect(schema.safeParse({ ...OPTIONS, [key]: value }).success).toBe(false);
      }
    }
  });

  it('nimmt höchstens 256 ausgeschlossene und zwingende Zeichen an', () => {
    const schema = generatorSchema();
    for (const key of ['excludedCharacters', 'requiredCharacters'] as const) {
      expect(schema.safeParse({ ...OPTIONS, [key]: 'a'.repeat(256) }).success).toBe(true);
      expect(schema.safeParse({ ...OPTIONS, [key]: 'a'.repeat(257) }).success).toBe(false);
    }
  });
});
