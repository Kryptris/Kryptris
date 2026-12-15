import type { UnusableAttachmentItem } from '../../shared/models';
import { describeUnusableAttachment } from '../utils';
import { Button, Modal } from './ui';

/**
 * "Backup ohne unbrauchbare Anhänge erstellen?": lists what main could not read. Escape and
 * "Abbrechen" write nothing; "Abbrechen" has the focus.
 */
export function BackupSkipQuestion({
  items,
  writing,
  onCancel,
  onConfirm,
}: {
  items: UnusableAttachmentItem[];
  writing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancel = () => {
    // The backup is already being written; there is nothing left to cancel.
    if (!writing) onCancel();
  };

  return (
    <Modal open title="Backup ohne unbrauchbare Anhänge erstellen?" onClose={cancel}>
      <div className="stack">
        <p>
          {items.length === 1
            ? 'Ein Anhang ist beschädigt oder fehlt und kann nicht gesichert werden:'
            : `${String(items.length)} Anhänge sind beschädigt oder fehlen und können nicht gesichert werden:`}
        </p>
        <ul className="backup-skip-list">
          {items.map((item, index) => (
            <li key={index}>• {describeUnusableAttachment(item)}</li>
          ))}
        </ul>
        <p>Alle anderen Daten werden gesichert. Ohne Bestätigung wird nichts geschrieben.</p>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" data-autofocus disabled={writing} onClick={cancel}>
            Abbrechen
          </Button>
          <Button type="button" variant="primary" busy={writing} onClick={onConfirm}>
            Ohne diese Anhänge sichern
          </Button>
        </div>
      </div>
    </Modal>
  );
}
