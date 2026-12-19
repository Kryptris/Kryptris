import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { setLanguage } from '../../src/shared/i18n';
import type { DataFolderDecision } from '../../src/main/data-folder';
import {
  DATA_FOLDER_NOTE_FILE,
  legacyFolderHint,
  markDataFolderHintShown,
  markDataFolderHintWhenSeen,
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

describe('Hinweis auf den älteren Datenordner', () => {
  const both = (folder: string, legacyIdentity: string | null = '66306:1234') =>
    decision(folder, { outcome: 'both-with-data', showHint: true, legacyIdentity });

  it('wird gezeigt, bis er das Fenster erreicht hat, und dann für diesen Ordner nie wieder', () => {
    const folder = tempFolder();
    const { lines, report } = recorder();

    expect(noteDataFolderDecision(both(folder), report)).toBe(true);
    // The window never loaded: the next start shows it again, but logs nothing new.
    expect(noteDataFolderDecision(both(folder), report)).toBe(true);
    markDataFolderHintShown(both(folder));
    expect(noteDataFolderDecision(both(folder), report)).toBe(false);

    expect(lines).toEqual([{ reason: 'both-with-data', code: undefined }]);
    expect(readDataFolderNote(folder)).toEqual({
      outcome: 'both-with-data',
      code: null,
      legacy: '66306:1234',
      hintShownFor: '66306:1234',
    });
  });

  it('gilt erst als gezeigt, wenn das Fenster den Fokus hat (Start im Infobereich)', () => {
    const folder = tempFolder();
    noteDataFolderDecision(both(folder), () => undefined);
    const window = Object.assign(new EventEmitter(), { focused: false });
    const hintWindow = { isFocused: () => window.focused, once: window.once.bind(window) };

    markDataFolderHintWhenSeen(hintWindow, both(folder));
    // Loaded but hidden in the tray: the next start would show it again.
    expect(readDataFolderNote(folder)?.hintShownFor).toBeNull();
    expect(noteDataFolderDecision(both(folder), () => undefined)).toBe(true);

    window.focused = true;
    window.emit('focus');
    expect(readDataFolderNote(folder)?.hintShownFor).toBe('66306:1234');
    expect(noteDataFolderDecision(both(folder), () => undefined)).toBe(false);
  });

  it('gilt sofort als gezeigt, wenn das geladene Fenster den Fokus schon hat', () => {
    const folder = tempFolder();
    noteDataFolderDecision(both(folder), () => undefined);

    markDataFolderHintWhenSeen({ isFocused: () => true, once: () => undefined }, both(folder));

    expect(readDataFolderNote(folder)?.hintShownFor).toBe('66306:1234');
  });

  it('erscheint für einen anderen alten Ordner erneut', () => {
    const folder = tempFolder();
    noteDataFolderDecision(both(folder), () => undefined);
    markDataFolderHintShown(both(folder));

    expect(noteDataFolderDecision(both(folder, '66306:9999'), () => undefined)).toBe(true);
  });

  it('erscheint nur, wenn beide Ordner Daten haben und der alte Ordner erkannt wurde', () => {
    const folder = tempFolder();

    expect(noteDataFolderDecision(both(folder, null), () => undefined)).toBe(false);
    expect(
      noteDataFolderDecision(
        decision(folder, { outcome: 'target-without-data', legacyIdentity: '1:2' }),
        () => undefined,
      ),
    ).toBe(false);
  });

  it('ist ein ruhiger Hinweis ohne Aktion, der beide Ordner nennt', () => {
    expect(legacyFolderHint()).toMatchObject({
      title: 'Älterer Datenordner gefunden',
      tone: 'info',
      action: null,
    });
    expect(legacyFolderHint().message).toContain('%APPDATA%\\Kryptris');
    expect(legacyFolderHint().message).toContain('%APPDATA%\\Vaulta');
  });

  it('steht in der Sprache, die beim Anzeigen gilt, und nennt auf Englisch dieselben Ordner', () => {
    setLanguage('en');
    const hint = legacyFolderHint();

    expect(hint).toEqual({
      title: 'Older data folder found',
      tone: 'info',
      message:
        'Kryptris uses your data folder at %APPDATA%\\Kryptris. At %APPDATA%\\Vaulta there is still an older data folder with a vault from an earlier version. Kryptris has not changed it and will not change it. If you no longer need it, you can back it up or delete it yourself.',
      action: null,
    });

    setLanguage('de');
    expect(legacyFolderHint().title).toBe('Älterer Datenordner gefunden');
  });
});
