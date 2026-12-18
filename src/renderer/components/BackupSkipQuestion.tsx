import type { UnusableAttachmentItem } from '../../shared/models';
import { useMessages } from '../i18n';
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
  const m = useMessages();
  const cancel = () => {
    // The backup is already being written; there is nothing left to cancel.
    if (!writing) onCancel();
  };

  return (
    <Modal open title={m.backupSkip.title} onClose={cancel}>
      <div className="stack">
        <p>{m.backupSkip.count(items.length)}</p>
        <ul className="backup-skip-list">
          {items.map((item, index) => (
            <li key={index}>• {describeUnusableAttachment(item)}</li>
          ))}
        </ul>
        <p>{m.backupSkip.rest}</p>
        <div className="modal__inline-actions">
          <Button type="button" variant="ghost" data-autofocus disabled={writing} onClick={cancel}>
            {m.common.cancel}
          </Button>
          <Button type="button" variant="primary" busy={writing} onClick={onConfirm}>
            {m.backupSkip.confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
