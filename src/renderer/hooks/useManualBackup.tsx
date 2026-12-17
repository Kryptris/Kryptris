import { useCallback, useEffect, useRef, useState } from 'react';

import {
  needsBackupConfirmation,
  type BackupCreateResult,
  type BackupInfo,
  type UnusableAttachmentItem,
} from '../../shared/models';
import { BackupSkipQuestion } from '../components/BackupSkipQuestion';

export interface ManualBackupOutcome {
  backup: BackupInfo;
  /** The attachments the user agreed to leave out; empty for a complete backup. */
  skipped: UnusableAttachmentItem[];
}

interface Question {
  items: UnusableAttachmentItem[];
  answer: (confirmed: boolean) => void;
}

/**
 * A manual backup that may ask first: when main reports missing or damaged attachments, an
 * in-app question lists them, and only "Ohne diese Anhänge sichern" writes a backup. The list
 * lives in component state only.
 */
export function useManualBackup() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [writing, setWriting] = useState(false);
  // The button that started the backup. It is busy (disabled) while the backup and the question
  // run, so neither the question nor Chromium can keep the focus on it; it gets it back here.
  const opener = useRef<HTMLElement | null>(null);
  // True from the click until run() returns. A render in between (one whose effects were still
  // pending at the click, or the one before the button turns busy) must not take the opener yet.
  const running = useRef(false);

  useEffect(() => {
    const target = opener.current;
    if (target === null || running.current || question !== null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active !== target) {
      opener.current = null;
      return;
    }
    if (!target.isConnected) {
      opener.current = null;
      return;
    }
    if (target instanceof HTMLButtonElement && target.disabled) return;
    opener.current = null;
    if (active !== target) target.focus();
  });

  const run = useCallback(
    async (
      create: () => Promise<BackupCreateResult | null>,
    ): Promise<ManualBackupOutcome | null> => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      running.current = true;
      try {
        let result = await create();
        let skipped: UnusableAttachmentItem[] = [];
        while (result !== null && needsBackupConfirmation(result)) {
          const { items, token } = result;
          const confirmed = await new Promise<boolean>((answer) => {
            setQuestion({ items, answer });
          });
          if (!confirmed) return null;
          setWriting(true);
          try {
            const next = await window.vaulta.backup.createSkipping({ token });
            if (!needsBackupConfirmation(next)) skipped = next.skippedAttachments;
            result = next;
          } finally {
            setWriting(false);
          }
        }
        return result === null ? null : { backup: result, skipped };
      } finally {
        setQuestion(null);
        running.current = false;
      }
    },
    [],
  );

  const dialog =
    question === null ? null : (
      <BackupSkipQuestion
        items={question.items}
        writing={writing}
        onCancel={() => question.answer(false)}
        onConfirm={() => question.answer(true)}
      />
    );

  return { run, dialog };
}
