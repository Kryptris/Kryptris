import { describe, expect, it } from 'vitest';

import { describeError } from '../../src/renderer/utils';

const GENERIC = {
  message: 'Die Aktion konnte nicht abgeschlossen werden.',
  action: null,
  code: null,
};

describe('describeError', () => {
  it('shows main’s message, action and code as they arrive from the preload', () => {
    expect(
      describeError({
        name: 'KryptrisError',
        code: 'CONFLICT',
        message: 'Die Datei ist gesperrt.',
        action: 'Warte einen Moment und versuche es erneut.',
      }),
    ).toEqual({
      message: 'Die Datei ist gesperrt.',
      action: 'Warte einen Moment und versuche es erneut.',
      code: 'CONFLICT',
    });
    expect(
      describeError({ name: 'KryptrisError', code: 'LOCKED', message: 'Gesperrt.', action: null }),
    ).toEqual({ message: 'Gesperrt.', action: null, code: 'LOCKED' });
  });

  it('never shows the text of any other error', () => {
    expect(describeError(new Error('Cannot read properties of null (reading "value")'))).toEqual(
      GENERIC,
    );
    expect(describeError(new TypeError('Failed to fetch'))).toEqual(GENERIC);
    expect(describeError('some string')).toEqual(GENERIC);
    expect(describeError(null)).toEqual(GENERIC);
    expect(describeError(undefined)).toEqual(GENERIC);
  });

  it('does not take an object for main’s error unless it has main’s shape', () => {
    expect(describeError({ name: 'Error', code: 'INTERNAL', message: 'x', action: null })).toEqual(
      GENERIC,
    );
    expect(describeError({ name: 'KryptrisError', code: 'INTERNAL', message: '  ' })).toEqual(
      GENERIC,
    );
    expect(
      describeError({ name: 'KryptrisError', code: 'INTERNAL', message: 'x', action: 3 }),
    ).toEqual(GENERIC);
    expect(describeError({ name: 'KryptrisError', message: 'x', action: null })).toEqual(GENERIC);
  });

  it('gives a security-key failure a German text by its name or @simplewebauthn code', () => {
    const notAllowed = describeError(
      new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError'),
    );
    expect(notAllowed.message).toBe(
      'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen oder ist abgelaufen.',
    );
    expect(notAllowed.code).toBeNull();
    // @simplewebauthn's WebAuthnError: the DOMException's name, an English message, a code.
    const webAuthnError = Object.assign(new Error('The authenticator was previously registered'), {
      name: 'InvalidStateError',
      code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
    });
    expect(describeError(webAuthnError).message).toBe(
      'Dieser Sicherheitsschlüssel ist bereits registriert.',
    );
    const general = Object.assign(new Error('The authenticator was unable to process'), {
      name: 'UnknownError',
      code: 'ERROR_AUTHENTICATOR_GENERAL_ERROR',
    });
    expect(describeError(general).message).toBe(
      'Der Sicherheitsschlüssel konnte die Anfrage nicht verarbeiten.',
    );
    for (const name of ['AbortError', 'SecurityError', 'NotSupportedError']) {
      const described = describeError(new DOMException('English text', name));
      expect(described.message).not.toBe(GENERIC.message);
      expect(described.message).not.toContain('English');
    }
    expect(describeError(new Error('WebAuthn is not supported in this browser'))).toEqual(GENERIC);
  });

  it('uses the caller’s fallback text for an error that is not main’s', () => {
    expect(describeError(new Error('ENOENT'), 'Prüfe das Sicherungsziel.')).toEqual({
      message: 'Prüfe das Sicherungsziel.',
      action: null,
      code: null,
    });
    expect(
      describeError(
        { name: 'KryptrisError', code: 'INTERNAL', message: 'Von main.', action: null },
        'Prüfe das Sicherungsziel.',
      ).message,
    ).toBe('Von main.');
  });
});
