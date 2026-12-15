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
});
