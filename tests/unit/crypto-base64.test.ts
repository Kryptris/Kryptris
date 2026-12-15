import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isPaddedBase64 } from '../../src/main/security/crypto-service';

/** The check that decodeBase64 used before the table loop. */
function regexCheck(value: string): boolean {
  return /^[A-Za-z0-9+/]*={0,2}$/.test(value) && value.length % 4 === 0;
}

describe('Base64-Prüfung der verschlüsselten Daten', () => {
  it('nimmt genau dieselben Zeichenketten an wie der bisherige reguläre Ausdruck', () => {
    const cases = [
      '',
      'AAAA',
      'QUJD',
      'QUI=',
      'QQ==',
      'AB==',
      'A===',
      '====',
      '=AAA',
      'AA=A',
      'QQ==QQ==',
      'QUJDRA',
      'QUJ',
      'QUJD\n',
      '\nQUJD',
      'QU JD',
      'QU-D',
      'QU_D',
      'QUé=',
      'QU\u0000D',
      'QU\uD83DD',
      '++//',
      'z9+/',
    ];
    for (const value of cases) expect(isPaddedBase64(value), value).toBe(regexCheck(value));
  });

  it('stimmt auch für beliebige Zeichenketten mit Rand- und Fremdzeichen überein', () => {
    const character = fc.constantFrom(
      ...'ABCXYZabcxyz0189+/=-_ \n\t.é\u0000'.split(''),
      ...String.fromCharCode(0xff, 0x100, 0xd83d, 0xffff).split(''),
    );
    fc.assert(
      fc.property(fc.array(character, { maxLength: 24 }), (characters) => {
        const value = characters.join('');
        expect(isPaddedBase64(value)).toBe(regexCheck(value));
      }),
      { numRuns: 5_000 },
    );
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        const value = Buffer.from(bytes).toString('base64');
        expect(isPaddedBase64(value)).toBe(true);
        expect(isPaddedBase64(`${value}=`)).toBe(regexCheck(`${value}=`));
      }),
      { numRuns: 1_000 },
    );
  });
});
