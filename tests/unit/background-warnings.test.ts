import { describe, expect, it, vi } from 'vitest';

import {
  BackgroundWarningDelivery,
  BackgroundWarnings,
} from '../../src/main/services/background-warnings';
import { VaultaError } from '../../src/shared/errors';

describe('BackgroundWarnings', () => {
  it('meldet jede Art höchstens einmal pro Sitzung, bis sie wieder gelingt', () => {
    const deliver = vi.fn();
    const warnings = new BackgroundWarnings(deliver);

    expect(warnings.report('trash-sweep', 'Papierkorb fehlgeschlagen.')).toBe(true);
    expect(warnings.report('trash-sweep', 'Papierkorb fehlgeschlagen.')).toBe(false);
    expect(
      warnings.report('automatic-backup', {
        message: 'Sicherung fehlgeschlagen.',
        action: 'Prüfe.',
      }),
    ).toBe(true);
    warnings.succeeded('trash-sweep');
    expect(warnings.report('trash-sweep', 'Papierkorb erneut fehlgeschlagen.')).toBe(true);

    expect(deliver.mock.calls).toEqual([
      [{ message: 'Papierkorb fehlgeschlagen.', action: null }],
      [{ message: 'Sicherung fehlgeschlagen.', action: 'Prüfe.' }],
      [{ message: 'Papierkorb erneut fehlgeschlagen.', action: null }],
    ]);
  });

  it('meldet nach dem nächsten Entsperren wieder', () => {
    const deliver = vi.fn();
    const warnings = new BackgroundWarnings(deliver);
    warnings.report('state-push', 'Anzeige veraltet.');

    warnings.resetSession();

    expect(warnings.report('state-push', 'Anzeige veraltet.')).toBe(true);
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it('meldet keine Arbeit, die eine Sperre oder ein Abbruch beendet hat', () => {
    const deliver = vi.fn();
    const warnings = new BackgroundWarnings(deliver);

    warnings.report('automatic-backup', 'x', new VaultaError('LOCKED', 'Kryptris ist gesperrt.'));
    warnings.report('trash-sweep', 'x', new VaultaError('CANCELLED', 'Abgebrochen.'));

    expect(deliver).not.toHaveBeenCalled();
    // A skipped report does not use up the kind.
    expect(warnings.report('automatic-backup', 'echt', new Error('ENOSPC'))).toBe(true);
  });

  it('wirft nicht, wenn das Fenster die Warnung nicht mehr annimmt', () => {
    const warnings = new BackgroundWarnings(() => {
      throw new Error('Object has been destroyed');
    });

    expect(() => warnings.report('tray', 'x')).not.toThrow();
  });
});

describe('BackgroundWarningDelivery', () => {
  const first = { message: 'Erste', action: null };
  const second = { message: 'Zweite', action: 'Tu etwas.' };

  it('hält Warnungen zurück, bis die Seite geladen ist', () => {
    const send = vi.fn();
    const delivery = new BackgroundWarningDelivery(send);

    delivery.push(first);
    expect(send).not.toHaveBeenCalled();

    delivery.rendererLoaded();
    delivery.push(second);

    expect(send.mock.calls).toEqual([[first], [second]]);
  });

  it('zeigt jede Warnung nach einem Neuladen genau einmal erneut', () => {
    const send = vi.fn();
    const delivery = new BackgroundWarningDelivery(send);
    delivery.push(first);
    delivery.rendererLoaded();
    delivery.push(second);
    send.mockClear();

    delivery.rendererLoading(true);
    delivery.rendererLoaded();
    expect(send.mock.calls).toEqual([[first], [second]]);

    send.mockClear();
    delivery.rendererLoading(true);
    delivery.rendererLoaded();
    expect(send).not.toHaveBeenCalled();
  });

  it('hält eine Warnung zurück, die während des Neuladens entsteht', () => {
    const send = vi.fn();
    const delivery = new BackgroundWarningDelivery(send);
    delivery.rendererLoaded();

    delivery.rendererLoading(true);
    delivery.push(first);
    expect(send).not.toHaveBeenCalled();

    delivery.rendererLoaded();
    expect(send.mock.calls).toEqual([[first]]);
  });

  it('stellt weiter zu, wenn nur ein Unterrahmen wie die PDF-Vorschau lädt', () => {
    const send = vi.fn();
    const delivery = new BackgroundWarningDelivery(send);
    delivery.rendererLoaded();

    // An iframe starts a load that never ends in did-finish-load.
    delivery.rendererLoading(false);
    delivery.push(first);

    expect(send.mock.calls).toEqual([[first]]);
  });

  it('bringt nach einer Sperre keine Warnung der beendeten Sitzung zurück', () => {
    const send = vi.fn();
    const delivery = new BackgroundWarningDelivery(send);
    delivery.rendererLoaded();
    delivery.push(first);

    delivery.sessionEnded();
    // The lock's own cleanup warning comes after the lock and is kept.
    delivery.push(second);
    send.mockClear();
    delivery.rendererLoading(true);
    delivery.rendererLoaded();

    expect(send.mock.calls).toEqual([[second]]);
  });
});
