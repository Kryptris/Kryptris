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

import type { Messages } from '../../shared/i18n';
import { useMessages } from '../i18n';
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

/** The cards by group. Each card is named by the title of the place it opens (ADR 0013). */
function toolGroups(m: Messages): readonly { title: string; cards: readonly ToolCard[] }[] {
  const transfer = m.workspace.transferPage;
  return [
    {
      title: m.tools.groups.data,
      cards: [
        {
          title: m.common.import,
          description: m.tools.cards.import,
          icon: <Import />,
          target: 'import',
        },
        {
          title: transfer.title,
          description: m.tools.cards.transfer,
          icon: <ArchiveRestore />,
          target: 'backup',
          links: [
            { label: transfer.backup, target: 'backup' },
            { label: transfer.export, target: 'export' },
            { label: transfer.package, target: 'package' },
          ],
        },
        {
          title: m.vaultManager.title,
          description: m.tools.cards.vaults,
          icon: <HardDrive />,
          target: 'vaults',
        },
      ],
    },
    {
      title: m.tools.groups.order,
      cards: [
        {
          title: m.nav.manageFolders,
          description: m.tools.cards.folders,
          icon: <FolderClosed />,
          target: 'folders',
        },
        {
          title: m.entryList.filters.manageTags,
          description: m.tools.cards.tags,
          icon: <Tags />,
          target: 'tags',
        },
        {
          title: m.listViews.saved,
          description: m.tools.cards.savedViews,
          icon: <Bookmark />,
          target: 'saved-views',
        },
        {
          title: m.templates.title,
          description: m.tools.cards.templates,
          icon: <Blocks />,
          target: 'templates',
        },
      ],
    },
    {
      title: m.tools.groups.log,
      cards: [
        {
          title: m.auditLog.title,
          description: m.tools.cards.audit,
          icon: <Activity />,
          target: 'audit',
        },
        {
          title: m.nav.help,
          description: m.help.description,
          icon: <CircleHelp />,
          target: 'help',
          links: [{ label: m.commands.labels.shortcuts, target: 'shortcuts' }],
        },
        {
          title: m.about.title,
          description: m.about.description,
          icon: <Info />,
          target: 'about',
        },
      ],
    },
  ];
}

/** The Werkzeuge page: every tool of Kryptris as a card, grouped by what it is for. */
export function ToolsView({ onOpen }: { onOpen: (target: ToolTarget) => void }) {
  const m = useMessages();
  return (
    <ToolPage title={m.nav.tools} description={m.tools.description} className="tools-page">
      {toolGroups(m).map((group) => (
        <ToolSection key={group.title} title={group.title}>
          <div className="tool-cards">
            {group.cards.map((card) => (
              <ToolCardView key={card.target} card={card} onOpen={onOpen} />
            ))}
          </div>
        </ToolSection>
      ))}
    </ToolPage>
  );
}

function ToolCardView({ card, onOpen }: { card: ToolCard; onOpen: (target: ToolTarget) => void }) {
  const m = useMessages();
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
              aria-label={m.tools.link(card.title, link.label)}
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
