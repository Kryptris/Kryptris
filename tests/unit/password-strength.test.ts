import { describe, expect, it } from 'vitest';

import { evaluatePassword } from '../../src/main/services/password-strength';

describe('evaluatePassword', () => {
  // These walks only rate as weak when the keyboard graphs reach zxcvbn in the shape it expects.
  // With @zxcvbn-ts/language-common 4.1.2 they arrived wrapped and all three scored 3 ("Stark").
  it.each(['yxcvbnm,.-', 'poiuztrewq', '1qay2wsx3edc'])(
    'bewertet den QWERTZ-Tastaturlauf %s nicht als stark',
    (password) => {
      const strength = evaluatePassword(password);

      expect(strength.score).toBeLessThanOrEqual(2);
      expect(['Sehr schwach', 'Schwach', 'Ausreichend']).toContain(strength.label);
    },
  );

  it.each([
    ['yxcvbnm,.-', 'vn,x.my-cb'],
    ['poiuztrewq', 'ztqpwoieur'],
  ])('bewertet %s schwächer als dieselben Zeichen ohne Tastaturmuster (%s)', (walk, shuffled) => {
    expect([...shuffled].sort()).toEqual([...walk].sort());
    expect(evaluatePassword(walk).score).toBeLessThan(evaluatePassword(shuffled).score);
  });

  it('erkennt auch Läufe mit Umschalttaste und auf dem US-Layout', () => {
    expect(evaluatePassword('QWERTZUIOP').score).toBeLessThanOrEqual(1);
    expect(evaluatePassword('zxcvbnm,./').score).toBeLessThanOrEqual(1);
  });

  it('bewertet ein langes Zufallspasswort weiterhin als sehr stark', () => {
    expect(evaluatePassword('kT9#mQ2$vL8@xR4&pW6z')).toEqual({
      score: 4,
      label: 'Sehr stark',
      crackTime: 'Jahrhunderte',
    });
  });
});
