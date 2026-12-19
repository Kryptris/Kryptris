import { describe, expect, it } from 'vitest';

import { SecurityCheckService } from '../../src/main/services/security-check-service';
import { setLanguage } from '../../src/shared/i18n';
import type { VaultEntry } from '../../src/shared/models';
import { credentialEntry, sshEntry } from './service-fixtures';

describe('SecurityCheckService', () => {
  const service = new SecurityCheckService();

  it('findet schwache, wiederverwendete, alte und unvollstaendige Zugaenge', () => {
    const entries = [
      credentialEntry({
        id: 'one',
        title: 'Erster Zugang',
        username: '',
        password: 'password',
        websites: [],
        secretChangedAt: '2020-01-01T00:00:00.000Z',
      }),
      credentialEntry({ id: 'two', title: 'Zweiter Zugang', password: 'password' }),
      sshEntry(),
    ];
    const report = service.scan(entries, { now: new Date('2026-07-14T00:00:00.000Z') });
    const kinds = report.findings.map((finding) => finding.kind);

    expect(kinds).toContain('weak');
    expect(kinds).toContain('reused');
    expect(kinds).toContain('old');
    expect(kinds).toContain('incomplete');
    expect(kinds).toContain('unprotected-key');
    expect(report.networkUsed).toBe(false);
    expect(report.counts.critical).toBeGreaterThan(0);
  });

  it('meldet einen QWERTZ-Tastaturlauf als schwaches Passwort', () => {
    const report = service.scan([credentialEntry({ id: 'walk', password: 'yxcvbnm,.-' })], {
      now: new Date('2026-07-14T00:00:00.000Z'),
    });

    expect(report.findings.filter((finding) => finding.kind === 'weak')).toEqual([
      expect.objectContaining({ entryId: 'walk', severity: 'critical' }),
    ]);
  });

  it('ueberspringt Eintraege im Papierkorb', () => {
    const report = service.scan([
      credentialEntry({ password: 'password', deletedAt: '2026-01-01T00:00:00.000Z' }),
    ]);
    expect(report.findings).toEqual([]);
    expect(report.counts.good).toBe(0);
  });

  it('erkennt sichtbar gespeicherte sensible eigene Felder', () => {
    const report = service.scan([
      credentialEntry({
        customFields: [
          {
            id: 'token',
            label: 'API Token',
            type: 'text',
            value: 'canary',
            secret: false,
            searchable: true,
            order: 0,
          },
        ],
      }),
    ]);
    expect(report.findings.some((finding) => finding.kind === 'sensitive-field')).toBe(true);
  });

  it('liefert asynchron dasselbe Ergebnis und gibt zwischen Arbeitsabschnitten frei', async () => {
    const entries = Array.from({ length: 26 }, (_, index) =>
      credentialEntry({ id: `entry-${index}`, password: `password-${index}` }),
    );
    const options = { now: new Date('2026-07-14T00:00:00.000Z') };

    await expect(service.scanAsync(entries, options)).resolves.toEqual(
      service.scan(entries, options),
    );
  });
});

describe('SecurityCheckService: Befundtexte in der aktuellen Sprache (ADR 0013)', () => {
  const texts = () => {
    const weak = credentialEntry({
      id: 'weak',
      username: '',
      password: 'password',
      websites: [],
      secretChangedAt: '2020-01-01T00:00:00.000Z',
      customFields: [
        {
          id: 'token',
          label: 'API Token',
          type: 'text',
          value: 'canary',
          secret: false,
          searchable: true,
          order: 0,
        },
      ],
    });
    weak.lifecycle = {
      rotationIntervalDays: 30,
      nextRotationDate: '2026-01-01',
      rotationExcluded: false,
      twoFactorStatus: 'inactive',
      expiryReminderDate: null,
    };
    const file: VaultEntry = {
      ...credentialEntry({ id: 'file' }),
      data: { type: 'file', value: { description: 'Vertrag' } },
    };
    file.lifecycle = { ...file.lifecycle, expiryReminderDate: '2026-02-01' };
    const report = new SecurityCheckService().scan(
      [weak, credentialEntry({ id: 'reused', password: 'password' }), sshEntry(), file],
      { now: new Date('2026-07-14T00:00:00.000Z') },
    );
    return Object.fromEntries(
      report.findings.map((finding) => [finding.kind, [finding.title, finding.recommendation]]),
    );
  };

  it('nennt jeden Befund deutsch und nach einem Wechsel englisch', () => {
    expect(texts()).toEqual({
      'rotation-due': [
        'Rotation fällig',
        'Bestätige nach dem Ändern des Geheimnisses die Rotation (fällig seit 2026-01-01).',
      ],
      'two-factor-missing': [
        'Kein lokal bestätigter Zwei-Faktor-Schutz',
        'Prüfe den Anbieter und markiere den lokalen Zwei-Faktor-Status im Eintrag.',
      ],
      'expiry-reminder-due': [
        'Ablauf-Erinnerung fällig',
        'Prüfe Laufzeit oder Gültigkeit und aktualisiere anschließend das Erinnerungsdatum.',
      ],
      weak: [
        'Schwaches Passwort',
        'Ersetze es durch ein langes, einzigartiges Passwort oder eine Passphrase.',
      ],
      old: [
        'Lange nicht geändert',
        'Prüfe, ob dieses Geheimnis nach mehr als 365 Tagen erneuert werden sollte.',
      ],
      incomplete: [
        'Unvollständiger Eintrag',
        'Ergänze die für die Anmeldung erforderlichen Angaben.',
      ],
      'unprotected-key': [
        'Privater Schlüssel ohne Passphrase',
        'Schütze den privaten Schlüssel mit einer starken, separaten Passphrase.',
      ],
      'sensitive-field': [
        'Sichtbares sensibles Feld',
        'Markiere das Feld „API Token“ als Geheimnis.',
      ],
      reused: [
        'Mehrfach verwendetes Passwort',
        'Vergib für jeden Zugang ein eigenes zufälliges Passwort.',
      ],
    });

    setLanguage('en');
    expect(texts()).toEqual({
      'rotation-due': [
        'Rotation due',
        'Once you have changed the secret, confirm the rotation (due since 2026-01-01).',
      ],
      'two-factor-missing': [
        'No locally confirmed two-factor protection',
        'Check your account at the provider and mark the local two-factor status in the entry.',
      ],
      'expiry-reminder-due': [
        'Expiry reminder due',
        'Check the term or validity, then update the reminder date.',
      ],
      weak: ['Weak password', 'Replace it with a long, unique password or a passphrase.'],
      old: [
        'Not changed for a long time',
        'Check whether this secret should be renewed after more than 365 days.',
      ],
      incomplete: ['Incomplete entry', 'Add the details needed to sign in.'],
      'unprotected-key': [
        'Private key without a passphrase',
        'Protect the private key with a strong, separate passphrase.',
      ],
      'sensitive-field': ['Visible sensitive field', 'Mark the field “API Token” as a secret.'],
      reused: ['Reused password', 'Use a separate random password for each login.'],
    });
  });
});
