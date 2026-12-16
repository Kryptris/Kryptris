import { describe, expect, it } from 'vitest';

import type { EntryListQuery, EntrySummary, SecuritySeverity } from '../../src/shared/models';
import {
  activeConstraints,
  entryQueryKey,
  followFilterSubject,
  hiddenSaveOutcome,
  isolateConstraint,
  type ListView,
  neighbourAfterRemoval,
  reconcileSelection,
  revealedChecks,
  sortEntries,
  toListQuery,
  type ViewConstraint,
  withoutConstraints,
  WORK_QUEUE_VIEWS,
} from '../../src/renderer/view-policy';

const summary = (
  id: string,
  title: string,
  updatedAt: string,
  securityState: SecuritySeverity = 'good',
  lastUsedAt: string | null = null,
): EntrySummary => ({
  id,
  vaultId: 'vault-1',
  type: 'credential',
  title,
  subtitle: '',
  favorite: false,
  tags: [],
  folderId: null,
  securityState,
  updatedAt,
  lastUsedAt,
  deletedAt: null,
});
const ids = (entries: readonly EntrySummary[]) => entries.map((entry) => entry.id);
const none = { entryIds: [], primaryEntryId: null };
const plainView: ListView = {
  section: 'all',
  search: '',
  filters: { types: [], tags: [], folderId: null, security: [] },
  smartView: null,
};
const view: ListView = {
  section: 'favorites',
  search: 'bank',
  filters: {
    types: ['credential'],
    tags: ['Privat', 'Bank'],
    folderId: 'f-1',
    security: ['critical'],
  },
  smartView: 'without-two-factor',
};
const unfiltered: EntryListQuery = {
  vaultId: 'vault-1',
  search: '',
  view: 'all',
  types: [],
  tags: [],
  folderId: null,
  security: [],
  smartView: null,
};

describe('Angezeigte Reihenfolge', () => {
  const server = [
    summary('a', 'Alpha', '2026-01-01T00:00:00.000Z', 'warning'),
    summary('b', 'beta', '2026-03-01T00:00:00.000Z', 'good'),
    summary('c', 'Ärger', '2026-02-01T00:00:00.000Z', 'critical'),
    summary('d', 'Alpha', '2026-03-01T00:00:00.000Z', 'critical'),
    summary('e', 'Gamma', '2026-01-01T00:00:00.000Z', 'info'),
  ];

  it('sortiert nach Änderungsdatum absteigend und lässt Gleichstände in Serverreihenfolge', () => {
    expect(ids(sortEntries(server, 'updated'))).toEqual(['b', 'd', 'c', 'a', 'e']);
  });

  it('sortiert nach Titel mit deutscher Sortierfolge und lässt Gleichstände in Serverreihenfolge', () => {
    expect(ids(sortEntries(server, 'title'))).toEqual(['a', 'd', 'c', 'b', 'e']);
  });

  it('sortiert nach Sicherheitszustand vom kritischsten an und lässt Gleichstände in Serverreihenfolge', () => {
    expect(ids(sortEntries(server, 'security'))).toEqual(['c', 'd', 'a', 'e', 'b']);
  });

  it('sortiert nach letzter Nutzung, Gleichstände nach Titel und nie Genutztes zuletzt', () => {
    const usedAt = (id: string, title: string, lastUsedAt: string | null) =>
      summary(id, title, '2026-07-01T00:00:00.000Z', 'good', lastUsedAt);
    const entries = [
      usedAt('never', 'Aaron', null),
      usedAt('old', 'Anton', '2026-07-10T00:00:00.000Z'),
      usedAt('tie-z', 'Zeta', '2026-07-12T00:00:00.000Z'),
      usedAt('newest', 'Mitte', '2026-07-14T00:00:00.000Z'),
      usedAt('tie-a', 'Äpfel', '2026-07-12T00:00:00.000Z'),
    ];
    expect(ids(sortEntries(entries, 'used'))).toEqual(['newest', 'tie-a', 'tie-z', 'old', 'never']);
  });

  it('verändert die übergebene Liste nicht', () => {
    const before = ids(server);
    sortEntries(server, 'title');
    expect(ids(server)).toEqual(before);
  });
});

describe('Schlüssel einer Listenabfrage', () => {
  it('ist für gleiche Abfragen gleich, auch wenn die Smart-Ansicht fehlt statt null zu sein', () => {
    const query = toListQuery('vault-1', view);
    const withoutSmartView: EntryListQuery = {
      vaultId: 'vault-1',
      search: '',
      view: 'all',
      types: [],
      tags: [],
      folderId: null,
      security: [],
    };
    expect(entryQueryKey(query)).toBe(entryQueryKey({ ...query, tags: [...query.tags] }));
    expect(entryQueryKey(withoutSmartView)).toBe(entryQueryKey(unfiltered));
  });

  it('unterscheidet sich, sobald sich ein Teil der Abfrage unterscheidet', () => {
    const query = toListQuery('vault-1', view);
    const keys = [
      query,
      { ...query, vaultId: 'vault-2' },
      { ...query, view: 'trash' as const },
      { ...query, search: 'bank ' },
      { ...query, types: [] },
      { ...query, tags: ['Privat'] },
      { ...query, folderId: null },
      { ...query, security: [] },
      { ...query, smartView: null },
    ].map(entryQueryKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('baut die Abfrage aus Bereich, Suche, Filtern und Smart-Ansicht', () => {
    expect(toListQuery('vault-1', view)).toEqual({
      vaultId: 'vault-1',
      search: 'bank',
      view: 'favorites',
      types: ['credential'],
      tags: ['Privat', 'Bank'],
      folderId: 'f-1',
      security: ['critical'],
      smartView: 'without-two-factor',
    });
  });
});

describe('Auswahl nach einer Listenantwort', () => {
  it('Regel 1: wählt aufzudeckende Einträge aus, wenn sie gelistet sind', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a', 'b'],
      nextOrder: ['a', 's', 'b', 't'],
      selection: { entryIds: ['a', 'b'], primaryEntryId: 'a' },
      reveal: ['t', 'x', 's'],
      sameList: true,
    });
    expect(outcome).toEqual({
      selection: { entryIds: ['t', 's'], primaryEntryId: 't' },
      reveal: true,
      missing: false,
    });
  });

  it('Regel 1: öffnet einen einzelnen aufgedeckten Eintrag, ohne ihn anzuhaken', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a', 'b'],
      nextOrder: ['a', 's', 'b'],
      selection: { entryIds: ['s'], primaryEntryId: 's' },
      reveal: ['s'],
      sameList: true,
    });
    expect(outcome).toEqual({
      selection: { entryIds: [], primaryEntryId: 's' },
      reveal: true,
      missing: false,
    });
    expect(revealedChecks(['s'])).toEqual([]);
    expect(revealedChecks(['s', 't'])).toEqual(['s', 't']);
  });

  it('Regel 1: meldet aufzudeckende Einträge als fehlend, ohne die Auswahl zu ändern', () => {
    const selection = { entryIds: ['s'], primaryEntryId: 's' };
    const outcome = reconcileSelection({
      previousOrder: ['a'],
      nextOrder: ['a'],
      selection,
      reveal: ['s'],
      sameList: false,
    });
    expect(outcome.missing).toBe(true);
    expect(outcome.reveal).toBe(false);
    expect(outcome.selection).toBe(selection);
  });

  it('Regel 2: lässt den weiterhin gelisteten Eintrag ausgewählt, auch in einer anderen Liste', () => {
    for (const sameList of [true, false]) {
      const outcome = reconcileSelection({
        previousOrder: ['a', 'b'],
        nextOrder: ['c', 'b', 'a'],
        selection: { entryIds: ['a'], primaryEntryId: 'a' },
        reveal: null,
        sameList,
      });
      expect(outcome).toEqual({
        selection: { entryIds: ['a'], primaryEntryId: 'a' },
        reveal: false,
        missing: false,
      });
    }
  });

  it('Regel 2: entfernt angehakte Einträge, die die Liste verlassen haben', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a', 'b', 'c'],
      nextOrder: ['a', 'c'],
      selection: { entryIds: ['a', 'b', 'c'], primaryEntryId: 'a' },
      reveal: null,
      sameList: true,
    });
    expect(outcome.selection).toEqual({ entryIds: ['a', 'c'], primaryEntryId: 'a' });
  });

  it('Regel 2: macht den ersten verbliebenen angehakten Eintrag zum geöffneten, wenn der geöffnete fehlt', () => {
    for (const sameList of [true, false]) {
      const outcome = reconcileSelection({
        previousOrder: ['a', 'b', 'c', 'd'],
        nextOrder: ['a', 'c', 'd'],
        selection: { entryIds: ['b', 'd', 'c'], primaryEntryId: 'b' },
        reveal: null,
        sameList,
      });
      expect(outcome.selection).toEqual({ entryIds: ['d', 'c'], primaryEntryId: 'd' });
    }
  });

  it('Regel 3: öffnet in einer anderen Liste den ersten angezeigten Eintrag, nicht den ersten des Servers', () => {
    const server = [
      summary('a', 'Alpha', '2026-01-01T00:00:00.000Z'),
      summary('b', 'Beta', '2026-03-01T00:00:00.000Z'),
      summary('c', 'Gamma', '2026-02-01T00:00:00.000Z'),
    ];
    const displayed = ids(sortEntries(server, 'updated'));
    expect(displayed).toEqual(['b', 'c', 'a']);
    for (const selection of [none, { entryIds: ['x'], primaryEntryId: 'x' }]) {
      const outcome = reconcileSelection({
        previousOrder: ['x', 'y'],
        nextOrder: displayed,
        selection,
        reveal: null,
        sameList: false,
      });
      // Only the open entry is set: the batch toolbar belongs to what the user checked.
      expect(outcome).toEqual({
        selection: { entryIds: [], primaryEntryId: 'b' },
        reveal: false,
        missing: false,
      });
    }
  });

  it('Regel 3: wählt in einer anderen, leeren Liste nichts aus', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a'],
      nextOrder: [],
      selection: { entryIds: ['a'], primaryEntryId: 'a' },
      reveal: null,
      sameList: false,
    });
    expect(outcome.selection).toEqual(none);
  });

  it('Regel 4: öffnet in derselben Liste den Nachbarn der angezeigten Reihenfolge', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a', 'b', 'c'],
      nextOrder: ['c', 'a'],
      selection: { entryIds: ['b'], primaryEntryId: 'b' },
      reveal: null,
      sameList: true,
    });
    expect(outcome).toEqual({
      selection: { entryIds: [], primaryEntryId: 'c' },
      reveal: false,
      missing: false,
    });
  });

  it('Regel 5: lässt in derselben Liste eine leere Auswahl leer', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a', 'b'],
      nextOrder: ['a', 'b', 'c'],
      selection: none,
      reveal: null,
      sameList: true,
    });
    expect(outcome).toEqual({ selection: none, reveal: false, missing: false });
  });

  it('Regel 5: öffnet ohne geöffneten Eintrag keinen angehakten, die Haken bleiben', () => {
    for (const sameList of [true, false]) {
      const outcome = reconcileSelection({
        previousOrder: ['a', 'b', 'c'],
        nextOrder: ['a', 'b', 'c'],
        selection: { entryIds: ['b', 'x'], primaryEntryId: null },
        reveal: null,
        sameList,
      });
      expect(outcome.selection).toEqual({
        entryIds: ['b'],
        primaryEntryId: sameList ? null : 'a',
      });
    }
  });

  it('behandelt eine leere Aufdeckliste wie keine', () => {
    const outcome = reconcileSelection({
      previousOrder: ['a'],
      nextOrder: ['a'],
      selection: { entryIds: ['a'], primaryEntryId: 'a' },
      reveal: [],
      sameList: true,
    });
    expect(outcome.missing).toBe(false);
    expect(outcome.selection.primaryEntryId).toBe('a');
  });
});

describe('Nachbar eines entfernten Eintrags', () => {
  it('nimmt in der Mitte den nächsten Eintrag', () => {
    expect(neighbourAfterRemoval(['a', 'b', 'c'], new Set(['a', 'c']), 'b')).toBe('c');
  });

  it('nimmt am Ende den vorherigen Eintrag', () => {
    expect(neighbourAfterRemoval(['a', 'b', 'c'], new Set(['a', 'b']), 'c')).toBe('b');
  });

  it('findet für die einzige Zeile keinen Nachbarn', () => {
    expect(neighbourAfterRemoval(['a'], new Set(), 'a')).toBeNull();
  });

  it('überspringt weitere entfernte Einträge, erst nach unten, dann nach oben', () => {
    expect(neighbourAfterRemoval(['a', 'b', 'c', 'd'], new Set(['a', 'd']), 'b')).toBe('d');
    expect(neighbourAfterRemoval(['a', 'b', 'c', 'd'], new Set(['a']), 'c')).toBe('a');
  });

  it('findet keinen Nachbarn für einen Eintrag, der vorher nicht angezeigt wurde', () => {
    expect(neighbourAfterRemoval(['a', 'b'], new Set(['a', 'b']), 'x')).toBeNull();
  });
});

describe('Was einen Eintrag verbergen kann', () => {
  it('kennt in der ungefilterten Ansicht keine Bedingung', () => {
    expect(activeConstraints(plainView)).toEqual([]);
    expect(activeConstraints({ ...plainView, search: '   ' })).toEqual([]);
  });

  it('nennt jede aktive Bedingung, jedes Tag einzeln', () => {
    expect(activeConstraints(view)).toEqual([
      { kind: 'section' },
      { kind: 'search' },
      { kind: 'types' },
      { kind: 'tag', tag: 'Privat' },
      { kind: 'tag', tag: 'Bank' },
      { kind: 'folder' },
      { kind: 'security' },
      { kind: 'smartView' },
    ]);
  });

  const cases: Array<[ViewConstraint, Partial<EntryListQuery>, ListView]> = [
    [{ kind: 'section' }, { view: 'favorites' }, { ...view, section: 'all' }],
    [{ kind: 'search' }, { search: 'bank' }, { ...view, search: '' }],
    [
      { kind: 'types' },
      { types: ['credential'] },
      { ...view, filters: { ...view.filters, types: [] } },
    ],
    [
      { kind: 'tag', tag: 'Bank' },
      { tags: ['Bank'] },
      { ...view, filters: { ...view.filters, tags: ['Privat'] } },
    ],
    [
      { kind: 'folder' },
      { folderId: 'f-1' },
      { ...view, filters: { ...view.filters, folderId: null } },
    ],
    [
      { kind: 'security' },
      { security: ['critical'] },
      { ...view, filters: { ...view.filters, security: [] } },
    ],
    [{ kind: 'smartView' }, { smartView: 'without-two-factor' }, { ...view, smartView: null }],
  ];

  it.each(cases)(
    'fragt für %o nur diese Bedingung ab und entfernt nur sie',
    (constraint, only, cleared) => {
      expect(isolateConstraint('vault-1', view, constraint)).toEqual({ ...unfiltered, ...only });
      expect(withoutConstraints(view, [constraint])).toEqual(cleared);
    },
  );

  it('entfernt ein Tag unabhängig von seiner Schreibweise und lässt das andere stehen', () => {
    const cleared = withoutConstraints(view, [{ kind: 'tag', tag: ' privat ' }]);
    expect(cleared.filters.tags).toEqual(['Bank']);
  });

  it('entfernt mehrere Bedingungen zusammen und gibt ohne Bedingung dieselbe Ansicht zurück', () => {
    expect(withoutConstraints(view, [{ kind: 'search' }, { kind: 'tag', tag: 'bank' }])).toEqual({
      ...view,
      search: '',
      filters: { ...view.filters, tags: ['Privat'] },
    });
    expect(activeConstraints(withoutConstraints(view, activeConstraints(view)))).toEqual([]);
    expect(withoutConstraints(view, [])).toBe(view);
  });
});

describe('Gespeicherter Eintrag in einer Arbeitsliste', () => {
  const queue = (smartView: ListView['smartView'], search = ''): ListView => ({
    ...plainView,
    search,
    smartView,
  });
  const decide = (
    current: ListView,
    hiders: ViewConstraint[],
    options: { edit?: boolean; entryId?: string; listed?: string[] } = {},
  ) =>
    hiddenSaveOutcome({
      view: current,
      hiders,
      edit: options.edit ?? true,
      entryId: options.entryId ?? 'b',
      orderAtSave: ['a', 'b', 'c'],
      listed: new Set(options.listed ?? ['a', 'c']),
    });

  it('kennt genau „Ohne 2FA“ und „Rotation fällig“ als Arbeitslisten', () => {
    expect(WORK_QUEUE_VIEWS).toEqual(['without-two-factor', 'rotation-due']);
  });

  it.each(WORK_QUEUE_VIEWS)(
    'wählt nach dem Verlassen von %s den nächsten, sonst den vorigen, sonst keinen Eintrag',
    (smartView) => {
      const current = queue(smartView);
      const hiders: ViewConstraint[] = [{ kind: 'smartView' }];
      expect(decide(current, hiders)).toEqual({ leftQueue: 'c' });
      expect(decide(current, hiders, { entryId: 'c', listed: ['a', 'b'] })).toEqual({
        leftQueue: 'b',
      });
      expect(decide(current, hiders, { listed: [] })).toEqual({ leftQueue: null });
    },
  );

  it('leert nichts, wenn der Eintrag die Arbeitsliste und zugleich die Suche verlässt', () => {
    expect(
      decide(queue('rotation-due', 'bank'), [{ kind: 'search' }, { kind: 'smartView' }]),
    ).toEqual({ leftQueue: 'c' });
  });

  it('leert nur die Suche, wenn der Eintrag in der Arbeitsliste bleibt und die Suche ihn ausblendet', () => {
    expect(decide(queue('without-two-factor', 'bank'), [{ kind: 'search' }])).toEqual({
      clear: [{ kind: 'search' }],
    });
  });

  it('zeigt einen neu angelegten Eintrag wie bisher, indem es die Arbeitsliste verlässt', () => {
    expect(decide(queue('without-two-factor'), [{ kind: 'smartView' }], { edit: false })).toEqual({
      clear: [{ kind: 'smartView' }],
    });
  });

  it.each(['without-tags', 'recently-changed', 'with-attachments'] as const)(
    'leert in der Ansicht %s weiterhin genau, was den Eintrag ausblendet',
    (smartView) => {
      expect(decide(queue(smartView, 'bank'), [{ kind: 'smartView' }])).toEqual({
        clear: [{ kind: 'smartView' }],
      });
    },
  );
});

describe('Filter folgen dem, worauf sie filtern', () => {
  const filters = view.filters;

  it('folgt einem umbenannten Tag', () => {
    expect(
      followFilterSubject(filters, { kind: 'tag-renamed', from: 'privat', to: ' Persönlich ' }),
    ).toEqual({ ...filters, tags: ['Persönlich', 'Bank'] });
  });

  it('führt den Filter zusammen, wenn ein Tag in ein ebenfalls gefiltertes umbenannt wird', () => {
    expect(
      followFilterSubject(filters, { kind: 'tag-renamed', from: 'Privat', to: 'bank' }).tags,
    ).toEqual(['bank']);
  });

  it('folgt zusammengeführten Tags zum Ziel', () => {
    expect(
      followFilterSubject(filters, { kind: 'tags-merged', from: ['Privat', 'Bank'], to: 'Alles' })
        .tags,
    ).toEqual(['Alles']);
    expect(
      followFilterSubject(filters, { kind: 'tags-merged', from: ['Privat'], to: 'Bank' }).tags,
    ).toEqual(['Bank']);
  });

  it('verwirft den Filter auf ein gelöschtes Tag und lässt das andere stehen', () => {
    expect(followFilterSubject(filters, { kind: 'tag-deleted', tag: 'BANK' })).toEqual({
      ...filters,
      tags: ['Privat'],
    });
  });

  it('verwirft den Filter auf einen gelöschten Ordner', () => {
    expect(followFilterSubject(filters, { kind: 'folder-deleted', folderId: 'f-1' })).toEqual({
      ...filters,
      folderId: null,
    });
  });

  it('verwirft bei einem Tresorwechsel Tags und Ordner und behält Typ und Sicherheitszustand', () => {
    expect(followFilterSubject(filters, { kind: 'vault-changed' })).toEqual({
      types: ['credential'],
      tags: [],
      folderId: null,
      security: ['critical'],
    });
  });

  it('gibt dasselbe Objekt zurück, wenn sich nichts ändert', () => {
    const untouched = { ...filters, tags: [], folderId: null };
    expect(followFilterSubject(filters, { kind: 'tag-renamed', from: 'Fremd', to: 'Neu' })).toBe(
      filters,
    );
    expect(followFilterSubject(filters, { kind: 'tags-merged', from: ['Fremd'], to: 'Bank' })).toBe(
      filters,
    );
    expect(followFilterSubject(filters, { kind: 'tag-deleted', tag: 'Fremd' })).toBe(filters);
    expect(followFilterSubject(filters, { kind: 'folder-deleted', folderId: 'f-2' })).toBe(filters);
    expect(followFilterSubject(untouched, { kind: 'vault-changed' })).toBe(untouched);
  });
});
