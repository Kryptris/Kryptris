import { Bookmark, ChevronRight, Clock, Folder, Search, Tag } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { EntryListQuery, EntrySummary } from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { describeError } from '../utils';
import { EntryTypeGlyph } from './EntryIcon';
import { Modal } from './ui';

/** Where a switcher item belongs; the groups are listed in this order. */
export type SwitcherGroup = 'command' | 'folder' | 'tag' | 'saved-view';

export interface SwitcherCommand {
  id: string;
  label: string;
  /** Further words the item is found by. */
  keywords: string;
  group: SwitcherGroup;
  /** A keyboard shortcut that does the same outside the switcher, e.g. 'Strg+N'. */
  shortcut?: string;
  icon?: ReactNode;
  /** Offered while the query is empty. */
  frequent?: boolean;
  run: () => void;
}

/** How long typing has to rest before main is asked for entries. */
export const SWITCHER_SEARCH_DEBOUNCE_MS = 120;
const MAX_ENTRIES = 8;
const MAX_RECENT = 5;

const GROUP_ORDER: SwitcherGroup[] = ['command', 'folder', 'tag', 'saved-view'];
const GROUP_ICONS: Record<SwitcherGroup, ReactNode> = {
  command: <ChevronRight />,
  folder: <Folder />,
  tag: <Tag />,
  'saved-view': <Bookmark />,
};

type Item =
  | { kind: 'entry'; key: string; entry: EntrySummary }
  | { kind: 'command'; key: string; command: SwitcherCommand };

interface Section {
  title: string;
  items: Item[];
}

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('de');

/** An entry search of main with nothing but the text: the same fields as the list search. */
const entryQuery = (vaultId: string, view: 'all' | 'recent', search: string): EntryListQuery => ({
  vaultId,
  view,
  search,
  types: [],
  tags: [],
  folderId: null,
  security: [],
  smartView: null,
});

/** Commands whose label and keywords hold every word of the query; label matches first. */
function matchCommands(commands: SwitcherCommand[], text: string): SwitcherCommand[] {
  const words = normalize(text).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return commands;
  const whole = words.join(' ');
  const rank = (command: SwitcherCommand) => {
    const label = normalize(command.label);
    if (label.startsWith(whole)) return 0;
    if (label.includes(whole)) return 1;
    return 2;
  };
  return commands
    .filter((command) => {
      const haystack = normalize(`${command.label} ${command.keywords}`);
      return words.every((word) => haystack.includes(word));
    })
    .map((command, index) => ({ command, index, rank: rank(command) }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ command }) => command);
}

interface QuickSwitcherProps {
  open: boolean;
  vaultId: string;
  /** Fokusmodus: entries show their title only. */
  focusMode: boolean;
  commands: SwitcherCommand[];
  notify: Notify;
  onOpenEntry: (vaultId: string, entryId: string) => void;
  onClose: () => void;
}

/**
 * Strg+K: finds entries (through main's list search) and every command, folder, tag and saved
 * view. Entries show their title and subtitle only; the only values it hands on are the password
 * and the user name of a credential, and only into the clipboard through entries.copy.
 */
export function QuickSwitcher(props: QuickSwitcherProps) {
  if (!props.open) return null;
  return <QuickSwitcherDialog {...props} />;
}

function QuickSwitcherDialog({
  vaultId,
  focusMode,
  commands,
  notify,
  onOpenEntry,
  onClose,
}: QuickSwitcherProps) {
  const m = useMessages();
  const [query, setQuery] = useState('');
  // The highlighted item by key, so that entries arriving later do not move it; null: the first.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [recent, setRecent] = useState<EntrySummary[] | null>(null);
  // The entries main found, with the query they answer: an answer for another query is not shown.
  const [found, setFound] = useState<{
    query: string;
    entries: EntrySummary[];
    failed: boolean;
  } | null>(null);
  const [copying, setCopying] = useState(false);
  const sequence = useRef(0);
  const mounted = useRef(true);
  const listId = useId();
  const optionId = (key: string) => `${listId}-${key}`;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A lock ends the session: the switcher closes and every answer still on its way is dropped.
  useEffect(
    () =>
      window.vaulta.events.onLocked(() => {
        mounted.current = false;
        onClose();
      }),
    [onClose],
  );

  useEffect(() => {
    let current = true;
    window.vaulta.entries.list(entryQuery(vaultId, 'recent', '')).then(
      (entries) => {
        if (current && mounted.current) setRecent(entries.slice(0, MAX_RECENT));
      },
      () => {
        if (current && mounted.current) setRecent([]);
      },
    );
    return () => {
      current = false;
    };
  }, [vaultId]);

  const trimmed = query.trim();
  const commandsOnly = trimmed.startsWith('>');
  const entrySearch = commandsOnly ? '' : trimmed;

  useEffect(() => {
    // Every change of the text supersedes the answer on its way.
    const request = ++sequence.current;
    if (entrySearch === '') return;
    const timer = window.setTimeout(() => {
      window.vaulta.entries.list(entryQuery(vaultId, 'all', entrySearch)).then(
        (entries) => {
          if (request !== sequence.current || !mounted.current) return;
          setFound({ query: entrySearch, entries: entries.slice(0, MAX_ENTRIES), failed: false });
        },
        () => {
          if (request !== sequence.current || !mounted.current) return;
          setFound({ query: entrySearch, entries: [], failed: true });
        },
      );
    }, SWITCHER_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [entrySearch, vaultId]);

  const current = found !== null && found.query === entrySearch ? found : null;

  const sections = useMemo<Section[]>(() => {
    const entryItems = (entries: EntrySummary[]): Item[] =>
      entries.map((entry) => ({ kind: 'entry', key: `entry-${entry.id}`, entry }));
    const commandItems = (list: SwitcherCommand[]): Item[] =>
      list.map((command) => ({ kind: 'command', key: `command-${command.id}`, command }));
    if (trimmed === '') {
      return [
        { title: m.switcher.recent, items: entryItems(recent ?? []) },
        {
          title: m.switcher.groups.command,
          items: commandItems(commands.filter((command) => command.frequent === true)),
        },
      ];
    }
    if (commandsOnly) {
      return [
        {
          title: m.switcher.groups.command,
          items: commandItems(
            matchCommands(
              commands.filter((command) => command.group === 'command'),
              trimmed.slice(1),
            ),
          ),
        },
      ];
    }
    const matched = matchCommands(commands, trimmed);
    return [
      { title: m.switcher.entries, items: entryItems(current?.entries ?? []) },
      ...GROUP_ORDER.map((group) => ({
        title: m.switcher.groups[group],
        items: commandItems(matched.filter((command) => command.group === group)),
      })),
    ];
  }, [commands, commandsOnly, current, m, recent, trimmed]);

  const items = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === activeKey),
  );
  const active = items[activeIndex] ?? null;
  const activeCredential =
    active?.kind === 'entry' && active.entry.type === 'credential' ? active.entry : null;

  const activeOptionId = active === null ? null : optionId(active.key);
  useEffect(() => {
    if (activeOptionId === null) return;
    document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId]);

  const run = (item: Item) => {
    onClose();
    if (item.kind === 'entry') onOpenEntry(item.entry.vaultId, item.entry.id);
    else item.command.run();
  };

  const copy = async (entry: EntrySummary, field: 'password' | 'username') => {
    if (copying) return;
    setCopying(true);
    try {
      await window.vaulta.entries.copy({
        vaultId: entry.vaultId,
        entryId: entry.id,
        fieldPath: field === 'password' ? 'data.password' : 'data.username',
      });
      notify(
        'success',
        field === 'password' ? m.switcher.passwordCopied : m.switcher.usernameCopied,
        m.switcher.clipboardClears,
      );
      if (mounted.current) onClose();
    } catch (error: unknown) {
      notify('error', m.switcher.copyFailed, describeError(error));
    } finally {
      if (mounted.current) setCopying(false);
    }
  };

  const searching = entrySearch !== '' && current === null;

  return (
    <Modal open title={m.switcher.title} size="medium" onClose={onClose}>
      <div className="quick-switcher">
        <label className="quick-switcher__search">
          <Search aria-hidden="true" />
          <span className="sr-only">{m.switcher.searchLabel}</span>
          <input
            role="combobox"
            value={query}
            placeholder={m.switcher.placeholder}
            spellCheck={false}
            autoComplete="off"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded="true"
            aria-activedescendant={activeOptionId ?? undefined}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setActiveKey(null);
            }}
            onKeyDown={(event) => {
              const modifier = event.ctrlKey || event.metaKey;
              const key = event.key.toLowerCase();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                const next = items[Math.min(activeIndex + 1, items.length - 1)];
                if (next) setActiveKey(next.key);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                const previous = items[Math.max(0, activeIndex - 1)];
                if (previous) setActiveKey(previous.key);
              } else if (event.key === 'Enter') {
                if (active === null) return;
                event.preventDefault();
                run(active);
              } else if (modifier && (key === 'c' || key === 'b') && activeCredential !== null) {
                // Strg+C with selected text in the field stays the usual copy of that text.
                const input = event.currentTarget;
                if (key === 'c' && input.selectionStart !== input.selectionEnd) return;
                event.preventDefault();
                void copy(activeCredential, key === 'c' ? 'password' : 'username');
              }
            }}
          />
        </label>
        <div
          id={listId}
          className="quick-switcher__results"
          role="listbox"
          aria-label={m.switcher.results}
        >
          {sections.map((section) =>
            section.items.length === 0 ? null : (
              <div
                key={section.title}
                role="group"
                aria-label={section.title}
                className="quick-switcher__group"
              >
                <div className="quick-switcher__group-title" aria-hidden="true">
                  {section.title}
                </div>
                {section.items.map((item) => {
                  const selected = item === active;
                  return (
                    <div
                      key={item.key}
                      id={optionId(item.key)}
                      role="option"
                      aria-selected={selected}
                      className={`quick-switcher__option ${selected ? 'is-active' : ''}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => {
                        if (!selected) setActiveKey(item.key);
                      }}
                      onClick={() => run(item)}
                    >
                      <span className="quick-switcher__icon" aria-hidden="true">
                        {item.kind === 'entry' ? (
                          <EntryTypeGlyph type={item.entry.type} />
                        ) : (
                          (item.command.icon ?? GROUP_ICONS[item.command.group])
                        )}
                      </span>
                      {item.kind === 'entry' ? (
                        <span className="quick-switcher__text">
                          <span className="quick-switcher__label">{item.entry.title}</span>
                          {!focusMode && item.entry.subtitle !== '' && (
                            <>
                              {' '}
                              <span className="quick-switcher__subtitle">
                                {item.entry.subtitle}
                              </span>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="quick-switcher__text">
                          <span className="quick-switcher__label">{item.command.label}</span>
                        </span>
                      )}
                      {item.kind === 'command' && item.command.shortcut !== undefined && (
                        <kbd className="quick-switcher__shortcut" aria-hidden="true">
                          {item.command.shortcut}
                        </kbd>
                      )}
                    </div>
                  );
                })}
              </div>
            ),
          )}
          {trimmed === '' && recent !== null && recent.length === 0 && (
            <p className="quick-switcher__note">
              <Clock aria-hidden="true" />
              {m.switcher.noRecent}
            </p>
          )}
          {current?.failed === true && (
            <p className="quick-switcher__note" role="alert">
              {m.switcher.searchFailed}
            </p>
          )}
          {trimmed !== '' && items.length === 0 && !searching && (
            <p className="quick-switcher__note">{m.switcher.noMatches}</p>
          )}
        </div>
        <p className="quick-switcher__hints">
          <span>
            <kbd>↑↓</kbd> {m.switcher.hints.select}
          </span>
          <span>
            <kbd>Enter</kbd> {m.switcher.hints.open}
          </span>
          {activeCredential !== null && (
            <>
              <span>
                <kbd>{m.keys.ctrl} C</kbd> {m.switcher.hints.copyPassword}
              </span>
              <span>
                <kbd>{m.keys.ctrl} B</kbd> {m.switcher.hints.copyUsername}
              </span>
            </>
          )}
          <span>
            <kbd>&gt;</kbd> {m.switcher.hints.commandsOnly}
          </span>
          <span>
            <kbd>Esc</kbd> {m.switcher.hints.close}
          </span>
        </p>
      </div>
    </Modal>
  );
}
