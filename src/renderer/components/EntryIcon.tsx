import {
  BadgeHelp,
  CreditCard,
  FileText,
  IdCard,
  KeyRound,
  Laptop,
  NotebookPen,
  ScrollText,
  Wifi,
} from 'lucide-react';

import type { EntryType } from '../../shared/models';
import { avatarHue, avatarLetter } from '../utils';

const icons: Record<EntryType, typeof KeyRound> = {
  credential: KeyRound,
  'secure-note': NotebookPen,
  'credit-card': CreditCard,
  identity: IdCard,
  wifi: Wifi,
  'software-license': ScrollText,
  'ssh-key': Laptop,
  file: FileText,
  custom: BadgeHelp,
};

export function EntryIcon({
  type,
  size = 'medium',
}: {
  type: EntryType;
  size?: 'small' | 'medium';
}) {
  const Icon = icons[type];
  return (
    <span className={`entry-icon entry-icon--${size}`} aria-hidden="true">
      <Icon />
    </span>
  );
}

/** The bare type icon, without the tile: for menus and other monochrome places. */
export function EntryTypeGlyph({ type }: { type: EntryType }) {
  const Icon = icons[type];
  return <Icon aria-hidden="true" />;
}

/** A monogram of the title on one of eight muted colour pairs; decorative, the title is text. */
export function EntryAvatar({ title, large = false }: { title: string; large?: boolean }) {
  return (
    <span
      className={`entry-avatar ${large ? 'entry-avatar--large' : ''} avatar--h${String(avatarHue(title))}`}
      aria-hidden="true"
    >
      {avatarLetter(title)}
    </span>
  );
}
