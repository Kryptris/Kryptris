import { describe, expect, it } from 'vitest';

import { VaultaError } from '../../src/shared/errors';
import type { VaultEntry } from '../../src/shared/models';
import { vaultEntryV2Schema } from '../../src/shared/schemas';
import { DuplicateService } from '../../src/main/services/duplicate-service';
import {
  DEFAULT_REALISTIC_BENCHMARK_SIZES,
  PERFORMANCE_BENCHMARK_SIZES,
  REALISTIC_BENCHMARK_SIZES,
  benchmarkRealisticWorkload,
  createSyntheticBenchmarkEntries,
  runPerformanceBenchmark,
} from '../../src/main/services/performance-benchmark';
import {
  REALISTIC_BENCHMARK_MIX,
  createRealisticBenchmarkEntries,
} from '../../src/main/services/performance-benchmark-realistic-fixture';

function passwordClassOf(entry: VaultEntry): string {
  return /\((?<passwordClass>[a-z0-9-]+)\)$/u.exec(entry.note)?.groups?.passwordClass ?? '';
}

function passwordOf(entry: VaultEntry): string {
  return entry.data.type === 'credential' || entry.data.type === 'wifi'
    ? entry.data.value.password
    : '';
}

function countBy(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

describe('Performance-Benchmark-Fixture', () => {
  it('erzeugt fuer jede Roadmap-Groesse deterministische, ausschliesslich synthetische Daten', () => {
    for (const size of PERFORMANCE_BENCHMARK_SIZES) {
      const first = createSyntheticBenchmarkEntries(size);
      const second = createSyntheticBenchmarkEntries(size);

      expect(first).toEqual(second);
      expect(first).toHaveLength(size);
      expect(first.every((entry) => entry.vaultId === 'benchmark-vault')).toBe(true);
      expect(
        first.every((entry) => entry.title.startsWith('Synthetischer Benchmark-Eintrag ')),
      ).toBe(true);
      expect(first.every((entry) => entry.data.type === 'credential')).toBe(true);
      expect(
        first.every(
          (entry) =>
            entry.data.type !== 'credential' || /^x![0-9a-z]+$/u.test(entry.data.value.password),
        ),
      ).toBe(true);
    }
  });

  it('erzeugt wenige, feste Paar-Kandidaten ohne grossflaechige Gleichwerte', async () => {
    const entries = createSyntheticBenchmarkEntries(1_000);
    const usernames = entries.map((entry) =>
      entry.data.type === 'credential' ? entry.data.value.username : '',
    );
    const repeated = usernames.filter((username, index) => usernames.indexOf(username) !== index);

    expect(repeated).toHaveLength(5);
    expect(new Set(repeated)).toHaveLength(5);
    const websites = entries.map((entry) =>
      entry.data.type === 'credential' ? entry.data.value.websites[0] : '',
    );
    expect(websites.filter((website, index) => websites.indexOf(website) !== index)).toHaveLength(
      5,
    );

    const duplicateResult = await new DuplicateService().scan(entries, { candidateLimit: 10_000 });
    expect(duplicateResult).toMatchObject({ activeEntryCount: 1_000, truncated: false });
    expect(duplicateResult.candidates).toHaveLength(5);
  });

  it('lehnt andere oder leere Groessen fail-closed ab', () => {
    expect(() => createSyntheticBenchmarkEntries(999)).toThrow(VaultaError);
    expect(() => createSyntheticBenchmarkEntries(0)).toThrow(/nicht zugelassen/u);
  });

  it('lehnt unzulaessige oder leere Benchmark-Konfigurationen vor der Auswertung ab', async () => {
    await expect(runPerformanceBenchmark({ sizes: [999] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(runPerformanceBenchmark({ sizes: [] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('kennzeichnet die gemessenen Main-Prozess-Pfade und ihre Cache- und Batch-Semantik', async () => {
    const report = await runPerformanceBenchmark({ sizes: [1_000], realisticSizes: [] });
    const dataset = report.datasets[0]!;

    expect(report.scope).toEqual({
      process: 'main',
      entryList:
        'EntryViewService.listAsync: cold list and fresh search with cached security report',
      securityScan:
        'SecurityCheckService.scanAsync: full scan and cooperative authorization cancellation',
      duplicateScan: 'DuplicateService.scan: full scan and cooperative AbortSignal cancellation',
    });
    expect(dataset.entryList).toMatchObject({
      coldList: { resultCount: 1_000 },
      searchWithCachedSecurityReport: {
        resultCount: 1,
        securityReportCache: 'warm',
        searchResultCache: 'not-cached',
      },
    });
    expect(dataset.entryList).not.toHaveProperty('cachedSearch');
    expect(dataset.securityScan.batchScheduling).toEqual({
      usesProductionDefault: true,
      explicitBatchSize: null,
    });
    // The default production batch size is ten entries. Its yield count proves this benchmark
    // uses that default instead of an explicit, benchmark-only override.
    expect(dataset.securityScan.fullScan.yieldCount).toBe(100);
    expect(report.realistic).toEqual({
      dataset: 'realistic-synthetic-v1',
      scope: {
        entryList:
          'EntryViewService.listAsync with an authorization callback: cold, cold next to EntryViewService.securityReportAsync, warm, and after one favourite toggle',
        eventLoop: 'longest gap between two event-loop turns while the measured calls run',
      },
      datasets: [],
    });
  });
});

describe('Realistische Performance-Benchmark-Fixture', () => {
  it('ist deterministisch, schemagültig und wächst als Präfix derselben Folge', () => {
    const largest = createRealisticBenchmarkEntries(1_000);

    expect(createRealisticBenchmarkEntries(1_000)).toEqual(largest);
    expect(createRealisticBenchmarkEntries(100)).toEqual(largest.slice(0, 100));
    expect(createRealisticBenchmarkEntries(300)).toEqual(largest.slice(0, 300));
    expect(new Set(largest.map((entry) => entry.id))).toHaveLength(1_000);
    for (const entry of largest) {
      expect(vaultEntryV2Schema.safeParse(entry).success).toBe(true);
      expect(entry.vaultId).toBe('benchmark-vault');
      expect(entry.note).toMatch(/^Synthetischer Benchmark-Eintrag \(/u);
      // Every address and host lives under the reserved .invalid domain.
      if (entry.data.type === 'credential') {
        expect(entry.data.value.username).toMatch(/^[a-z0-9._-]+(?:@benchmark\.invalid)?$/u);
        expect(entry.data.value.websites).toHaveLength(1);
        expect(entry.data.value.websites[0]).toMatch(
          /^https:\/\/[a-z0-9-]+\.benchmark\.invalid(?:\/login)?$/u,
        );
      } else {
        expect(entry.data).toMatchObject({
          type: 'wifi',
          value: { routerAddress: 'router.benchmark.invalid' },
        });
      }
    }
  });

  it('hält den dokumentierten Passwort-Mix in jedem Hunderterblock exakt ein', () => {
    const entries = createRealisticBenchmarkEntries(300);

    expect(Object.values(REALISTIC_BENCHMARK_MIX).reduce((sum, share) => sum + share, 0)).toBe(100);
    for (const blockStart of [0, 100, 200]) {
      expect(countBy(entries.slice(blockStart, blockStart + 100).map(passwordClassOf))).toEqual(
        REALISTIC_BENCHMARK_MIX,
      );
    }
  });

  it('bildet die Passwortklassen mit realistischer Länge und Struktur ab', () => {
    const entries = createRealisticBenchmarkEntries(1_000);
    const passwordsOf = (passwordClass: string): string[] =>
      entries.filter((entry) => passwordClassOf(entry) === passwordClass).map(passwordOf);

    // Default of the app's generator: 20 characters, all four classes, no similar characters.
    for (const password of passwordsOf('generator-20')) {
      expect(password).toHaveLength(20);
      expect(password).toMatch(/[A-Z]/u);
      expect(password).toMatch(/[a-z]/u);
      expect(password).toMatch(/[0-9]/u);
      expect(password).toMatch(/[^A-Za-z0-9]/u);
      expect(password).not.toMatch(/[Il1O0o|]/u);
    }
    for (const password of passwordsOf('random-16')) expect(password).toMatch(/^[A-Za-z0-9]{16}$/u);
    for (const password of passwordsOf('random-32')) expect(password).toHaveLength(32);
    for (const password of passwordsOf('word-year-symbol')) {
      expect(password).toMatch(/^[A-Z][a-z]+(?:19|20)[0-9]{2}[!?#.*$]$/u);
    }
    for (const password of passwordsOf('leet-word')) {
      expect(password).toMatch(/^[A-Za-z0-9]*[0-9][a-z0-9]*[0-9]{2}$/u);
    }
    for (const password of passwordsOf('passphrase')) {
      expect(password).toMatch(/^[a-z]+[0-9]{0,2}(?:-[a-z]+[0-9]{0,2}){4}$/u);
    }
    for (const password of passwordsOf('token')) {
      expect(password).toMatch(/^(?:[0-9a-f]{32}|[A-Za-z0-9+/]{40})$/u);
    }
    // The bottom row of the German QWERTZ layout.
    expect(passwordsOf('keyboard-walk')).toContain('yxcvbnm,.-');

    const wifiEntries = entries.filter((entry) => entry.data.type === 'wifi');
    expect(wifiEntries).toHaveLength(20);
    for (const entry of wifiEntries) {
      expect(passwordClassOf(entry)).toBe('wifi-hex-63');
      expect(passwordOf(entry)).toMatch(/^[0-9a-f]{63}$/u);
    }
  });

  it('enthält wiederverwendete Passwörter, geteilte Benutzernamen und wiederholte Titel', () => {
    const entries = createRealisticBenchmarkEntries(100);
    const passwordCounts = countBy(entries.map(passwordOf));
    const reused = entries.filter((entry) => passwordClassOf(entry) === 'reused');

    expect(reused).toHaveLength(5);
    expect(reused.every((entry) => (passwordCounts[passwordOf(entry)] ?? 0) >= 2)).toBe(true);

    const usernameCounts = countBy(
      entries.flatMap((entry) =>
        entry.data.type === 'credential' ? [entry.data.value.username] : [],
      ),
    );
    expect(
      Object.keys(usernameCounts)
        .filter((username) => (usernameCounts[username] ?? 0) > 1)
        .sort(),
    ).toEqual([
      'synthetik.arbeit@benchmark.invalid',
      'synthetik.privat@benchmark.invalid',
      'synthetik_nutzer',
    ]);

    const titleCounts = countBy(entries.map((entry) => entry.title));
    expect(Object.values(titleCounts).some((count) => count > 1)).toBe(true);
  });

  it('lehnt ungültige Größen fail-closed ab', async () => {
    expect(() => createRealisticBenchmarkEntries(0)).toThrow(VaultaError);
    expect(() => createRealisticBenchmarkEntries(5_001)).toThrow(/nicht zugelassen/u);
    expect(() => createRealisticBenchmarkEntries(1.5)).toThrow(/nicht zugelassen/u);
    expect(DEFAULT_REALISTIC_BENCHMARK_SIZES).toEqual([100, 300, 1_000]);
    expect(REALISTIC_BENCHMARK_SIZES).toEqual([100, 300, 1_000, 5_000]);
    await expect(
      runPerformanceBenchmark({ sizes: [1_000], realisticSizes: [50] }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('misst kalte, gleichzeitige, warme und nach einer Metadatenänderung erneute Listen', async () => {
    // Only cheap password classes: the full fixture costs seconds per list on purpose.
    const entries = createRealisticBenchmarkEntries(300)
      .filter((entry) => ['leet-word', 'keyboard-walk'].includes(passwordClassOf(entry)))
      .slice(0, 12);
    expect(entries).toHaveLength(12);

    const result = await benchmarkRealisticWorkload(entries, new Date('2030-01-01T12:00:00.000Z'));

    expect(Object.keys(result).sort()).toEqual([
      'coldList',
      'coldListWithConcurrentSecurityScan',
      'listAfterSingleMetadataEdit',
      'warmList',
    ]);
    expect(result.coldList.resultCount).toBe(12);
    expect(result.warmList.resultCount).toBe(12);
    expect(result.listAfterSingleMetadataEdit).toMatchObject({
      resultCount: 12,
      editedEntryCount: 1,
    });
    expect(result.coldListWithConcurrentSecurityScan.resultCount).toBe(12);
    expect(result.coldListWithConcurrentSecurityScan.findingCount).toBeGreaterThan(0);
    for (const timing of [
      result.coldList,
      result.coldListWithConcurrentSecurityScan,
      result.warmList,
      result.listAfterSingleMetadataEdit,
    ]) {
      expect(timing.durationMs).toBeGreaterThan(0);
      expect(timing.longestEventLoopStallMs).toBeGreaterThan(0);
      // A stall is part of the measured call.
      expect(timing.longestEventLoopStallMs).toBeLessThanOrEqual(timing.durationMs);
    }
    expect(result.coldListWithConcurrentSecurityScan.durationMs).toBeGreaterThanOrEqual(
      Math.max(
        result.coldListWithConcurrentSecurityScan.listDurationMs,
        result.coldListWithConcurrentSecurityScan.scanDurationMs,
      ),
    );
  });
});
