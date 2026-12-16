import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { DataFolderDecision } from '../../src/main/data-folder';
import {
  DATA_FOLDER_NOTE_FILE,
  noteDataFolderDecision,
  readDataFolderNote,
} from '../../src/main/data-folder-note';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function tempFolder(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kryptris-datenordner-notiz-'));
  roots.push(root);
  return root;
}

function decision(folder: string, overrides: Partial<DataFolderDecision> = {}): DataFolderDecision {
  return {
    folder,
    outcome: 'moved',
    code: null,
    identity: null,
    legacyIdentity: null,
    showHint: false,
    legacyHoldsData: false,
    ...overrides,
  };
}

function recorder() {
  const lines: Array<{ reason: string; code: unknown }> = [];
  const report = (reason: string, error: Error | undefined): void => {
    lines.push({ reason, code: (error as NodeJS.ErrnoException | undefined)?.code });
  };
  return { lines, report };
}

describe('noteDataFolderDecision', () => {
  it('meldet den Umzug genau einmal', () => {
    const folder = tempFolder();
    const { lines, report } = recorder();

    noteDataFolderDecision(decision(folder), report);
    noteDataFolderDecision(decision(folder), report);

    expect(lines).toEqual([{ reason: 'moved', code: undefined }]);
    expect(readDataFolderNote(folder)).toEqual({
      outcome: 'moved',
      code: null,
      legacy: null,
      hintShownFor: null,
    });
  });

  it('meldet den Normalfall nicht und legt dafür keine Datei an', () => {
    const folder = tempFolder();
    const { lines, report } = recorder();

    noteDataFolderDecision(decision(folder, { outcome: 'fresh' }), report);
    noteDataFolderDecision(decision(folder, { outcome: 'already-moved' }), report);

    expect(lines).toEqual([]);
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it('meldet einen wiederkehrenden Rückfall nur, wenn er sich ändert', () => {
    const folder = tempFolder();
    const { lines, report } = recorder();
    const failed = decision(folder, { outcome: 'rename-failed', code: 'EPERM', identity: '1:2' });

    noteDataFolderDecision(failed, report);
    noteDataFolderDecision(failed, report);
    noteDataFolderDecision({ ...failed, code: 'EBUSY' }, report);
    noteDataFolderDecision(decision(folder, { outcome: 'legacy-in-use', identity: '1:2' }), report);

    expect(lines).toEqual([
      { reason: 'rename-failed', code: 'EPERM' },
      { reason: 'rename-failed', code: 'EBUSY' },
      { reason: 'legacy-in-use', code: undefined },
    ]);
  });

  it('hält in der Notiz keinen Pfad fest, nur Ergebnis, Code und Ordnerkennung', () => {
    const folder = tempFolder();
    noteDataFolderDecision(
      decision(folder, { outcome: 'both-with-data', legacyIdentity: '66306:1234' }),
      () => undefined,
    );

    const raw = fs.readFileSync(path.join(folder, DATA_FOLDER_NOTE_FILE), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      outcome: 'both-with-data',
      code: null,
      legacy: '66306:1234',
      hintShownFor: null,
    });
    expect(raw).not.toContain(folder);
    expect(fs.readdirSync(folder)).toEqual([DATA_FOLDER_NOTE_FILE]);
  });

  it('legt den gewählten Ordner nie selbst an', () => {
    const missing = path.join(tempFolder(), 'Kryptris');
    const { lines, report } = recorder();

    noteDataFolderDecision(decision(missing, { outcome: 'legacy-not-directory' }), report);

    expect(lines).toEqual([{ reason: 'legacy-not-directory', code: undefined }]);
    expect(fs.existsSync(missing)).toBe(false);
  });

  it('meldet bei einer beschädigten Notiz erneut, statt zu scheitern', () => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, DATA_FOLDER_NOTE_FILE), '{"outcome":');
    const { lines, report } = recorder();

    noteDataFolderDecision(decision(folder), report);

    expect(lines).toEqual([{ reason: 'moved', code: undefined }]);
    expect(readDataFolderNote(folder)?.outcome).toBe('moved');
  });
});
