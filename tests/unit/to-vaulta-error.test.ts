import { describe, expect, it } from 'vitest';

import { toVaultaError, VaultaError } from '../../src/shared/errors';

const PATH = 'C:\\Users\\synthetisch\\AppData\\Roaming\\Vaulta\\data\\vaults\\a.vaulta';

function nodeError(code: string): Error {
  return Object.assign(new Error(`${code}: simuliert, rename '${PATH}'`), { code, path: PATH });
}

describe('toVaultaError', () => {
  it.each([
    ['ENOSPC', 'Auf dem Datenträger ist kein Speicherplatz mehr frei.', 'Gib Speicherplatz frei'],
    ['EDQUOT', 'Auf dem Datenträger ist kein Speicherplatz mehr frei.', 'Gib Speicherplatz frei'],
    ['EBUSY', 'von einem anderen Programm verwendet', 'Warte einen Moment'],
    ['EPERM', 'von einem anderen Programm verwendet', 'Warte einen Moment'],
    ['EACCES', 'von einem anderen Programm verwendet', 'Warte einen Moment'],
    ['EROFS', 'Der Speicherort ist schreibgeschützt.', 'Wähle einen beschreibbaren Ordner.'],
    ['ENAMETOOLONG', 'Der Dateipfad ist zu lang.', 'Wähle einen kürzeren Ordnerpfad.'],
  ])('nennt bei %s Ursache und Abhilfe ohne Pfad', (code, message, action) => {
    const sent = toVaultaError(nodeError(code)).serialize();

    expect(sent.code).toBe('INTERNAL');
    expect(sent.message).toContain(message);
    expect(sent.action).toContain(action);
    expect(`${sent.message} ${sent.action}`).not.toMatch(/Users|AppData|vaulta|\\\\|\//u);
  });

  it('findet den Dateifehler auch in der Ursachenkette', () => {
    const wrapped = new Error('Schreiben fehlgeschlagen', {
      cause: new Error('Umbenennen fehlgeschlagen', { cause: nodeError('EBUSY') }),
    });

    expect(toVaultaError(wrapped).message).toContain('von einem anderen Programm verwendet');
  });

  it('meldet andere Fehler allgemein, ohne die interne Meldung und mit dem Namen Kryptris', () => {
    const sent = toVaultaError(new Error(`interner Text ${PATH}`)).serialize();

    expect(sent).toEqual({
      code: 'INTERNAL',
      message: 'Kryptris konnte die Aktion nicht abschließen.',
      action: 'Versuche es erneut. Falls der Fehler bleibt, starte Kryptris neu.',
    });
    expect(toVaultaError(Object.assign(new Error('x'), { code: 'ENOENT' })).message).toBe(
      'Kryptris konnte die Aktion nicht abschließen.',
    );
  });

  it('lässt einen VaultaError unverändert', () => {
    const error = new VaultaError('LOCKED', 'Kryptris ist gesperrt.', null, {
      cause: nodeError('ENOSPC'),
    });

    expect(toVaultaError(error)).toBe(error);
  });
});
