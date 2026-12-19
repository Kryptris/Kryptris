import { describe, expect, it } from 'vitest';

import { toVaultaError, VaultaError } from '../../src/shared/errors';
import { setLanguage } from '../../src/shared/i18n';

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

  it('liest Meldung und Abhilfe erst beim Fehler, in der eingestellten Sprache', () => {
    setLanguage('en');
    expect(toVaultaError(nodeError('EBUSY')).serialize()).toEqual({
      code: 'INTERNAL',
      message:
        'A Kryptris file is in use by another program or locked (for example by a virus scanner or OneDrive).',
      action: 'Wait a moment and try again.',
    });
    expect(toVaultaError(nodeError('ENOSPC')).serialize()).toMatchObject({
      message: 'There is no free space left on the drive.',
      action: 'Free up some space and try again.',
    });
    expect(toVaultaError(nodeError('EROFS')).serialize()).toMatchObject({
      message: 'The location is read-only.',
      action: 'Choose a folder that can be written to.',
    });
    expect(toVaultaError(nodeError('ENAMETOOLONG')).serialize()).toMatchObject({
      message: 'The file path is too long.',
      action: 'Choose a shorter folder path.',
    });
    expect(toVaultaError(new Error(`interner Text ${PATH}`)).serialize()).toEqual({
      code: 'INTERNAL',
      message: 'Kryptris could not complete the action.',
      action: 'Try again. If the error persists, restart Kryptris.',
    });

    setLanguage('de');
    expect(toVaultaError(nodeError('ENOSPC')).message).toBe(
      'Auf dem Datenträger ist kein Speicherplatz mehr frei.',
    );
  });
});

describe('VaultaError.from', () => {
  it('übernimmt Meldung und Abhilfe eines Katalogeintrags, ohne Abhilfe null', () => {
    const cause = nodeError('EBUSY');
    const error = VaultaError.from(
      'CONFLICT',
      { message: 'Meldung.', action: 'Abhilfe.' },
      { cause },
    );

    expect(error).toBeInstanceOf(VaultaError);
    expect(error.serialize()).toEqual({
      code: 'CONFLICT',
      message: 'Meldung.',
      action: 'Abhilfe.',
    });
    expect(error.cause).toBe(cause);
    expect(error.reason).toBeNull();
    expect(VaultaError.from('NOT_FOUND', { message: 'Nur Meldung.' }).action).toBeNull();
  });

  it('behält den Grund in main und sendet ihn nicht an den Renderer', () => {
    const error = VaultaError.from(
      'NOT_FOUND',
      { message: 'Fehlt.' },
      { reason: 'unavailable-vault' },
    );

    expect(error.reason).toBe('unavailable-vault');
    expect(error.serialize()).toEqual({ code: 'NOT_FOUND', message: 'Fehlt.', action: null });
  });
});
