import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc';
import { GENERATED_PASSWORD_LENGTH, type PasswordGeneratorOptions } from '../../src/shared/models';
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

describe('IPC-Schema des Passwortgenerators', () => {
  it('nimmt genau die Längen an, die der Generator erzeugt', () => {
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.generatorGenerate];
    if (schema === undefined) throw new Error('Das Schema fehlt.');
    expect(GENERATED_PASSWORD_LENGTH).toEqual({ min: 8, max: 256 });
    for (const length of [GENERATED_PASSWORD_LENGTH.min, 20, GENERATED_PASSWORD_LENGTH.max]) {
      expect(schema.safeParse({ ...OPTIONS, length }).success).toBe(true);
    }
    for (const length of [7, 257, 512, 8.5]) {
      expect(schema.safeParse({ ...OPTIONS, length }).success).toBe(false);
    }
  });
});
