import {
  Activity,
  ArchiveRestore,
  Blocks,
  Bookmark,
  CircleHelp,
  FolderClosed,
  HardDrive,
  Import,
  Info,
  Tags,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useId } from 'react';

import { ToolPage, ToolSection } from './ui';

/** Where a card or one of its sub-links leads: a section of the workspace or a dialog. */
export type ToolTarget =
  | 'import'
  | 'backup'
  | 'export'
  | 'package'
  | 'vaults'
  | 'folders'
  | 'tags'
  | 'saved-views'
  | 'templates'
  | 'audit'
  | 'help'
  | 'about'
  | 'shortcuts';

interface ToolCard {
  title: string;
  /** One line. */
  description: string;
  icon: ReactNode;
  target: ToolTarget;
  /** At most three direct links into the tool. */
  links?: readonly { label: string; target: ToolTarget }[];
}

const GROUPS: readonly { title: string; cards: readonly ToolCard[] }[] = [
  {
    title: 'Daten',
    cards: [
      {
        title: 'Importieren',
        description: 'Einträge aus Dateien anderer Passwortmanager übernehmen.',
        icon: <Import />,
        target: 'import',
      },
      {
        title: 'Sichern & Exportieren',
        description: 'Backups anlegen, Daten exportieren, Tresore weitergeben.',
        icon: <ArchiveRestore />,
        target: 'backup',
        links: [
          { label: 'Backup', target: 'backup' },
          { label: 'Export', target: 'export' },
          { label: 'Tresor-Paket', target: 'package' },
        ],
      },
      {
        title: 'Tresore verwalten',
        description: 'Tresore anlegen, umbenennen und löschen.',
        icon: <HardDrive />,
        target: 'vaults',
      },
    ],
  },
  {
    title: 'Ordnung',
    cards: [
      {
        title: 'Ordner verwalten',
        description: 'Ordner anlegen, umbenennen und löschen.',
        icon: <FolderClosed />,
        target: 'folders',
      },
      {
        title: 'Tags verwalten',
        description: 'Tags umbenennen, zusammenführen und löschen.',
        icon: <Tags />,
        target: 'tags',
      },
      {
        title: 'Gespeicherte Ansichten',
        description: 'Gespeicherte Ansichten umbenennen, ordnen und löschen.',
        icon: <Bookmark />,
        target: 'saved-views',
      },
      {
        title: 'Eigene Vorlagen',
        description: 'Vorlagen für neue Einträge anlegen und pflegen.',
        icon: <Blocks />,
        target: 'templates',
      },
    ],
  },
  {
    title: 'Protokoll & Hilfe',
    cards: [
      {
        title: 'Aktivitätsprotokoll',
        description: 'Nachvollziehen, was wann geändert wurde.',
        icon: <Activity />,
        target: 'audit',
      },
      {
        title: 'Hilfe & Datenschutz',
        description: 'Antworten zu Sicherheit, Wiederherstellung und Datenschutz.',
        icon: <CircleHelp />,
        target: 'help',
        links: [{ label: 'Tastenkürzel', target: 'shortcuts' }],
      },
      {
        title: 'Über Kryptris',
        description: 'Version, Lizenz und Hinweise zu verwendeten Komponenten.',
        icon: <Info />,
        target: 'about',
      },
    ],
  },
];

/** The Werkzeuge page: every tool of Kryptris as a card, grouped by what it is for. */
export function ToolsView({ onOpen }: { onOpen: (target: ToolTarget) => void }) {
  return (
    <ToolPage
      title="Werkzeuge"
      description="Daten übernehmen und sichern, Ordnung halten, Änderungen nachvollziehen."
      className="tools-page"
    >
      {GROUPS.map((group) => (
        <ToolSection key={group.title} title={group.title}>
          <div className="tool-cards">
            {group.cards.map((card) => (
              <ToolCardView key={card.title} card={card} onOpen={onOpen} />
            ))}
          </div>
        </ToolSection>
      ))}
    </ToolPage>
  );
}

function ToolCardView({ card, onOpen }: { card: ToolCard; onOpen: (target: ToolTarget) => void }) {
  const descriptionId = useId();
  return (
    <article className="tool-link-card">
      <span className="tool-link-card__icon" aria-hidden="true">
        {card.icon}
      </span>
      <h3>
        <button
          type="button"
          className="tool-link-card__main"
          aria-describedby={descriptionId}
          onClick={() => onOpen(card.target)}
        >
          {card.title}
        </button>
      </h3>
      <p id={descriptionId}>{card.description}</p>
      {card.links && (
        <div className="tool-link-card__links">
          {card.links.map((link) => (
            <button
              type="button"
              key={link.label}
              aria-label={`${card.title}: ${link.label}`}
              onClick={() => onOpen(link.target)}
            >
              {link.label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
