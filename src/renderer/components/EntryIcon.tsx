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
  size?: 'small' | 'medium' | 'large';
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
