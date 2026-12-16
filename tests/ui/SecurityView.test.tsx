// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SecurityView, type SecurityViewProps } from '../../src/renderer/components/SecurityView';
import type {
  BreachListStatusDto,
  SecurityCenterCardId,
  SecurityCenterReportDto,
  SecurityFindingKind,
} from '../../src/shared/models';

const NOW = '2026-07-14T02:00:00.000Z';
const CARD_IDS: SecurityCenterCardId[] = [
  'credentials',
  'data-quality',
  'factors',
  'backup',
  'recovery',
  'kdf',
  'integrity',
  'breach-list',
];

const centerReport: SecurityCenterReportDto = {
  generatedAt: NOW,
  score: 73,
  cards: CARD_IDS.map((id) => ({
    id,
    severity: id === 'credentials' ? 'warning' : 'good',
    findingCodes: id === 'credentials' ? ['credential-findings'] : [],
    count: id === 'credentials' ? 1 : 0,
    calculatedAt: NOW,
    action: 'none',
  })),
  entryFindings: [
    {
      id: 'finding-1',
      vaultId: 'vault-2',
      vaultName: 'Arbeit',
      entryId: 'entry-2',
      entryTitle: 'Synthetischer Zugang',
      kind: 'old',
      severity: 'warning',
      title: 'Rotation prüfen',
      recommendation: 'Prüfe das Änderungsdatum beim Dienst.',
    },
  ],
  networkUsed: false,
};

const readyBreachStatus: BreachListStatusDto = {
  state: 'ready',
  sourceLabel: 'Anonymisierte Testliste',
  sourceDate: '2026-07-01',
  importedAt: NOW,
  recordCount: 42,
  corpusSha256: '0'.repeat(64),
  networkUsed: false,
};

function createProps(overrides: Partial<SecurityViewProps> = {}): SecurityViewProps {
  return {
    progressEvents: [],
    notify: vi.fn(),
    onScanCenter: vi.fn(async () => centerReport),
    onGetRecoveryReadiness: vi.fn(async () => ({
      state: 'ready' as const,
      lastTestedAt: NOW,
      lastTestSucceeded: true,
      staleAfterDays: 180,
    })),
    onTestRecoveryReadiness: vi.fn(async () => ({
      state: 'ready' as const,
      lastTestedAt: NOW,
      lastTestSucceeded: true,
      staleAfterDays: 180,
    })),
    onScanIntegrity: vi.fn(async () => ({
      reportId: 'integrity-report-1',
      generatedAt: NOW,
      success: true,
      scannedVaults: 2,
      scannedEntries: 12,
      scannedAttachments: 1,
      findings: [],
      networkUsed: false as const,
    })),
    onSaveIntegrityReport: vi.fn(async () => true),
    onGetBreachListStatus: vi.fn(async () => readyBreachStatus),
    onImportBreachList: vi.fn(async () => readyBreachStatus),
    onScanBreachList: vi.fn(async () => ({
      generatedAt: NOW,
      checkedEntries: 2,
      checkedPasswords: 2,
      findings: [],
      networkUsed: false as const,
    })),
    onRemoveBreachList: vi.fn(async () => ({
      state: 'not-configured' as const,
      sourceLabel: null,
      sourceDate: null,
      importedAt: null,
      recordCount: 0,
      corpusSha256: null,
      networkUsed: false as const,
    })),
    onCancel: vi.fn(async () => true),
    onNavigate: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenEntry: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'security-request-1') });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Sicherheit › Übersicht', () => {
  it('erklärt den lokalen Vorsorgewert und öffnet Befunde im richtigen Tresor', async () => {
    const props = createProps();
    render(<SecurityView {...props} />);

    expect(await screen.findByLabelText('Lokaler Vorsorgewert 73 von 100')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Einige Bereiche brauchen Aufmerksamkeit' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/keine Aussage über Malware/u)).toBeInTheDocument();
    expect(screen.getByText(/kompromittiertes Windows-System/u)).toBeInTheDocument();
    // The offline promise is made once, in Hilfe; the page carries no offline slogan.
    expect(screen.queryByText(/Kein Netzwerk verwendet/u)).not.toBeInTheDocument();

    // The findings start collapsed in their group; a group opens with its first rows.
    const group = screen.getByRole('button', { name: 'Alt/Rotation fällig, 1 Befund' });
    expect(group).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /Rotation prüfen/u })).not.toBeInTheDocument();
    fireEvent.click(group);
    fireEvent.click(screen.getByRole('button', { name: /Rotation prüfen/u }));
    expect(props.onOpenEntry).toHaveBeenCalledWith('vault-2', 'entry-2');
  });

  it('leert den Wiederherstellungsschlüssel beim Schließen und übergibt ihn nur an die sichere API', async () => {
    const props = createProps();
    render(<SecurityView {...props} />);
    await screen.findByLabelText('Lokaler Vorsorgewert 73 von 100');

    const recoveryPanel = screen
      .getByRole('heading', { name: 'Wiederherstellungsbereitschaft' })
      .closest('section');
    expect(recoveryPanel).not.toBeNull();
    fireEvent.click(within(recoveryPanel!).getByRole('button', { name: 'Schlüssel lokal testen' }));

    let dialog = screen.getByRole('dialog', { name: 'Wiederherstellungsschlüssel testen' });
    const keyInput = within(dialog).getByLabelText('Wiederherstellungsschlüssel');
    fireEvent.change(keyInput, { target: { value: 'SYNTHETISCHER-TESTSCHLUESSEL' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dialog schließen' }));

    fireEvent.click(within(recoveryPanel!).getByRole('button', { name: 'Schlüssel lokal testen' }));
    dialog = screen.getByRole('dialog', { name: 'Wiederherstellungsschlüssel testen' });
    expect(within(dialog).getByLabelText('Wiederherstellungsschlüssel')).toHaveValue('');

    fireEvent.change(within(dialog).getByLabelText('Wiederherstellungsschlüssel'), {
      target: { value: 'SYNTHETISCHER-TESTSCHLUESSEL' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schlüssel lokal prüfen' }));

    await waitFor(() =>
      expect(props.onTestRecoveryReadiness).toHaveBeenCalledWith({
        recoveryKey: 'SYNTHETISCHER-TESTSCHLUESSEL',
      }),
    );
    expect(
      screen.queryByRole('dialog', { name: 'Wiederherstellungsschlüssel testen' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('SYNTHETISCHER-TESTSCHLUESSEL')).not.toBeInTheDocument();
  });

  it('ordnet Fortschritt nach Job und requestId zu und bricht exakt die aktive Prüfung ab', async () => {
    let resolveCenter: ((report: SecurityCenterReportDto) => void) | undefined;
    const centerPromise = new Promise<SecurityCenterReportDto>((resolve) => {
      resolveCenter = resolve;
    });
    const props = createProps({
      progressEvents: [
        {
          requestId: 'security-request-1',
          job: 'integrity',
          phase: 'audit',
          completed: 99,
          total: 100,
        },
        {
          requestId: 'security-request-1',
          job: 'security-center',
          phase: 'entries',
          completed: 2,
          total: 5,
        },
      ],
      onScanCenter: vi.fn(() => centerPromise),
    });
    render(<SecurityView {...props} />);

    expect(
      await screen.findByText(/Einträge werden lokal bewertet · 2 von 5/u),
    ).toBeInTheDocument();
    expect(screen.queryByText(/99 von 100/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(props.onCancel).toHaveBeenCalledWith('security-request-1'));

    resolveCenter?.(centerReport);
    await screen.findByLabelText('Lokaler Vorsorgewert 73 von 100');
  });

  it('fordert Importmetadaten an und schützt das Entfernen mit einer Bestätigung', async () => {
    const props = createProps();
    render(<SecurityView {...props} />);
    await screen.findByText('Anonymisierte Testliste');

    fireEvent.click(screen.getByRole('button', { name: 'Liste ersetzen' }));
    const importDialog = screen.getByRole('dialog', { name: 'Lokale Datenleckliste importieren' });
    fireEvent.change(within(importDialog).getByLabelText(/Bezeichnung der Quelle/u), {
      target: { value: 'Lokaler Stand Juli' },
    });
    fireEvent.change(within(importDialog).getByLabelText(/Stand der Liste/u), {
      target: { value: '2026-07-01' },
    });
    fireEvent.click(within(importDialog).getByRole('button', { name: 'Lokale Datei auswählen' }));

    await waitFor(() =>
      expect(props.onImportBreachList).toHaveBeenCalledWith({
        requestId: 'security-request-1',
        sourceLabel: 'Lokaler Stand Juli',
        sourceDate: '2026-07-01',
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Lokale Datenleckliste importieren' }),
      ).toBeNull(),
    );
    const removeList = screen.getByRole('button', { name: 'Liste entfernen' });
    await waitFor(() => expect(removeList).toBeEnabled());
    expect(removeList).toHaveClass('button--danger-ghost');
    fireEvent.click(removeList);
    const removeDialog = screen.getByRole('dialog', { name: 'Lokale Datenleckliste entfernen?' });
    const removeButton = within(removeDialog).getByRole('button', { name: 'Liste entfernen' });
    expect(removeButton).toBeDisabled();
    expect(removeButton).toHaveClass('button--danger');
    fireEvent.click(
      within(removeDialog).getByRole('checkbox', {
        name: /von diesem Gerät entfernen/u,
      }),
    );
    expect(removeButton).toBeEnabled();
  });

  it('zeigt je Gruppe fünf Befunde, dann alle in Schritten von 100, und öffnet sie mit dem aktuellen Handler', async () => {
    const template = centerReport.entryFindings[0]!;
    const report: SecurityCenterReportDto = {
      ...centerReport,
      cards: centerReport.cards.map((card) =>
        card.id === 'integrity' ? { ...card, action: 'run-integrity' } : card,
      ),
      entryFindings: Array.from({ length: 250 }, (_, index) => ({
        ...template,
        id: `finding-${String(index)}`,
        entryId: `entry-${String(index)}`,
        entryTitle: `Zugang ${String(index).padStart(3, '0')}`,
      })),
    };
    const props = createProps({ onScanCenter: vi.fn(async () => report) });
    const view = render(<SecurityView {...props} />);
    await screen.findByLabelText('Lokaler Vorsorgewert 73 von 100');
    const findingButtons = () => screen.getAllByRole('button', { name: /Zugang \d{3}/u });

    fireEvent.click(screen.getByRole('button', { name: 'Alt/Rotation fällig, 250 Befunde' }));
    expect(findingButtons()).toHaveLength(5);
    expect(screen.getByText('5 von 250 Befunden angezeigt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }));
    expect(findingButtons()).toHaveLength(100);
    expect(screen.getByText('100 von 250 Befunden angezeigt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Weitere 100 anzeigen' }));
    expect(findingButtons()).toHaveLength(200);
    fireEvent.click(screen.getByRole('button', { name: 'Weitere 50 anzeigen' }));
    expect(findingButtons()).toHaveLength(250);
    expect(screen.queryByRole('button', { name: /^Weitere/u })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alle anzeigen' })).not.toBeInTheDocument();

    const latestOpenEntry = vi.fn();
    view.rerender(<SecurityView {...props} onOpenEntry={latestOpenEntry} />);
    fireEvent.click(screen.getByRole('button', { name: /Zugang 249/u }));
    expect(latestOpenEntry).toHaveBeenCalledWith('vault-2', 'entry-249');
    expect(props.onOpenEntry).not.toHaveBeenCalled();

    fireEvent.click(
      within(screen.getByLabelText('Lokale Sicherheitsbereiche')).getByRole('button', {
        name: 'Integrität prüfen',
      }),
    );
    await waitFor(() => expect(props.onScanIntegrity).toHaveBeenCalledTimes(1));
  });
  it('ordnet Befunde in Gruppen mit Zählern und hält die vertiefenden Prüfungen getrennt', async () => {
    const template = centerReport.entryFindings[0]!;
    const finding = (kind: SecurityFindingKind, index: number) => ({
      ...template,
      id: `${kind}-${String(index)}`,
      entryId: `${kind}-entry-${String(index)}`,
      entryTitle: `${kind} ${String(index)}`,
      kind,
    });
    const report: SecurityCenterReportDto = {
      ...centerReport,
      entryFindings: [
        finding('two-factor-missing', 0),
        ...Array.from({ length: 7 }, (_, index) => finding('weak', index)),
        finding('rotation-due', 0),
        finding('reused', 0),
        finding('reused', 1),
        finding('old', 0),
        finding('sensitive-field', 0),
      ],
    };
    render(<SecurityView {...createProps({ onScanCenter: vi.fn(async () => report) })} />);
    await screen.findByLabelText('Lokaler Vorsorgewert 73 von 100');

    const groups = within(
      screen.getByRole('region', { name: 'Einträge mit Handlungsbedarf' }),
    ).getAllByRole('button', { expanded: false });
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
      'Schwach, 7 Befunde',
      'Wiederverwendet, 2 Befunde',
      'Alt/Rotation fällig, 2 Befunde',
      'Ohne Zwei-Faktor-Schutz, 1 Befund',
      'Sichtbare sensible Felder, 1 Befund',
    ]);
    // A collapsed group renders none of its rows.
    expect(screen.queryByRole('button', { name: /weak \d/u })).not.toBeInTheDocument();

    fireEvent.click(groups[0]!);
    expect(groups[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('button', { name: /weak \d/u })).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }));
    expect(screen.getAllByRole('button', { name: /weak \d/u })).toHaveLength(7);

    const deeper = screen.getByRole('region', { name: 'Vertiefende Prüfungen' });
    for (const name of [
      'Wiederherstellungsbereitschaft',
      'Technische Integritätsprüfung',
      'Lokaler Datenleckabgleich',
    ]) {
      expect(within(deeper).getByRole('heading', { name })).toBeInTheDocument();
    }
  });
});
