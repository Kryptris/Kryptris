import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  ERROR_LOG_FILE,
  ERROR_LOG_PREVIOUS_FILE,
  ErrorLog,
  sanitizeError,
} from '../../src/main/diagnostics/error-log';
import { VaultaError } from '../../src/shared/errors';

const SECRETS = [
  'Sparkasse Girokonto', // entry title
  'Hunter2-Geheim!', // password
  'Max Mustermann', // user name inside a path
  'geheim-export.csv', // user file name
  'Privat-Tresor', // vault name
  'JBSWY3DPEHPK3PXP', // TOTP secret
  'Users', // any home path
  os.homedir(),
];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function freshLog(appRoot = process.cwd(), maxBytes?: number) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-log-'));
  dirs.push(directory);
  return { directory, log: new ErrorLog({ directory, appRoot, version: '0.9.0', maxBytes }) };
}

function assertContentFree(text: string): void {
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

describe('OD5 Fehlerprotokoll: kein Inhalt im Protokoll', () => {
  it('schreibt aus Meldung, Pfad, Ursache und Feldern nichts von Nutzerdaten', async () => {
    const { directory, log } = await freshLog();
    const cause = Object.assign(
      new Error(
        `ENOENT: no such file or directory, open 'C:\\Users\\Max Mustermann\\geheim-export.csv'`,
      ),
      { code: 'ENOENT', syscall: 'open', path: 'C:\\Users\\Max Mustermann\\geheim-export.csv' },
    );
    const error = new VaultaError(
      'CORRUPT_DATA',
      'Ein Anhang ist beschädigt.',
      'Entferne den Anhang von „Sparkasse Girokonto“ im Tresor „Privat-Tresor“.',
      { cause },
    );
    Object.assign(error, { entry: { title: 'Sparkasse Girokonto', password: 'Hunter2-Geheim!' } });
    log.record('background.automatic-backup', error);
    log.record('main.rejection', 'Hunter2-Geheim!');
    log.record(
      'main.uncaught',
      new SyntaxError('Unexpected token J in JSON: {"totp":"JBSWY3DPEHPK3PXP"}'),
    );
    await log.flush();
    const text = await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8');
    assertContentFree(text);
    const lines = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({
      v: 1,
      app: '0.9.0',
      area: 'background.automatic-backup',
      error: [
        { name: 'VaultaError', code: 'CORRUPT_DATA' },
        { name: 'Error', code: 'ENOENT', syscall: 'open' },
      ],
    });
    expect(lines[1]).toMatchObject({
      area: 'main.rejection',
      error: [{ name: 'non-error:string', frames: [] }],
    });
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(['app', 'area', 'error', 'os', 't', 'v']);
  });

  it('nimmt keine Stack-Zeilen aus einer mehrzeiligen Meldung und keine fremden Pfade', () => {
    const appRoot = 'C:\\Program Files\\Kryptris\\resources\\app.asar';
    const error = new Error(
      'Zeile 1\n    at Sparkasse (C:\\Users\\Max Mustermann\\geheim-export.csv:1:1)',
    );
    error.stack = [
      'Error: Zeile 1',
      '    at Sparkasse (C:\\Users\\Max Mustermann\\geheim-export.csv:1:1)',
      '    at VaultaController.createManualBackup (C:\\Program Files\\Kryptris\\resources\\app.asar\\dist\\main\\main\\vaulta-controller.js:2451:41)',
      '    at async Promise.all (index 0)',
      '    at Object.<anonymous> (C:\\Program Files\\Kryptris\\resources\\app.asar\\node_modules\\hash-wasm\\dist\\index.umd.js:1:1)',
      '    at node:internal/process/task_queues:105:5',
      '    at C:\\Program Files\\Kryptris\\resources\\app.asar\\dist\\main\\main\\index.js:12:3',
      '    at Foo.bar [as baz] (C:\\Program Files\\Kryptris\\resources\\app.asar\\dist\\main\\main\\x.js:1:2)',
    ].join('\n');
    const [entry] = sanitizeError(error, appRoot);
    expect(entry?.frames).toEqual([
      'VaultaController.createManualBackup (dist/main/main/vaulta-controller.js:2451:41)',
      'dist/main/main/index.js:12:3',
      'Foo.bar [as baz] (dist/main/main/x.js:1:2)',
    ]);
    assertContentFree(JSON.stringify(entry));
  });

  it('nimmt keinen Rest eines fremden Pfads auf, der länger ist als der App-Pfad', () => {
    // Without the root check, slicing a longer foreign path by the root length leaves a tail
    // such as 'Temp/geheim-export-2026.csv' that looks like a relative app path.
    const appRoot = 'C:\\Kryptris\\app';
    const error = new Error('x');
    error.stack = [
      'Error: x',
      '    at C:\\Users\\Max Mustermann\\AppData\\Local\\Temp\\geheim-export-2026.csv:1:1',
      '    at Export.run (C:\\Users\\Max Mustermann\\AppData\\Local\\Temp\\geheim-export-2026.csv:2:3)',
      '    at C:\\Kryptris\\app\\dist\\main\\main\\index.js:12:3',
    ].join('\n');
    const [entry] = sanitizeError(error, appRoot);
    expect(entry?.frames).toEqual(['dist/main/main/index.js:12:3']);
    expect(JSON.stringify(entry)).not.toMatch(/geheim|Temp|Local|AppData/u);
  });

  it('übernimmt einen Namen oder Code aus Daten nicht', () => {
    const error = Object.assign(new Error('x'), { name: 'Sparkasse', code: 'Hunter2-Geheim!' });
    const spoofed = Object.assign(new Error('x'), {
      name: 'Sparkasse Girokonto',
      code: 'SPARKASSE',
    });
    expect(sanitizeError(error, process.cwd())[0]).toMatchObject({ name: 'Error' });
    expect(sanitizeError(error, process.cwd())[0]).not.toHaveProperty('code');
    expect(sanitizeError(spoofed, process.cwd())[0]).toMatchObject({ name: 'Error' });
    expect(sanitizeError(spoofed, process.cwd())[0]).not.toHaveProperty('code');
  });

  it('übernimmt nur echte errno-Codes und bekannte Syscalls, keine ähnlich geformten Daten', () => {
    const real = Object.assign(new Error('x'), { code: 'ENOENT', syscall: 'open' });
    const shaped = Object.assign(new Error('x'), { code: 'EGEHEIMTITEL', syscall: 'sparkasse' });
    expect(sanitizeError(real, process.cwd())[0]).toMatchObject({
      code: 'ENOENT',
      syscall: 'open',
    });
    const [entry] = sanitizeError(shaped, process.cwd());
    expect(entry).not.toHaveProperty('code');
    expect(entry).not.toHaveProperty('syscall');
  });

  it('nimmt echte Frames des App-Codes relativ auf', () => {
    const appRoot = path.resolve(__dirname, '..', '..');
    const [entry] = sanitizeError(new Error('Hunter2-Geheim!'), appRoot);
    expect(entry?.frames.length).toBeGreaterThan(0);
    expect(entry?.frames[0]).toMatch(/tests\/unit\/error-log\.test\.ts:\d+:\d+/u);
    assertContentFree(JSON.stringify(entry));
  });
});

describe('OD5 Fehlerprotokoll: Größe, Rotation, nie ein zweiter Fehler', () => {
  it('hält Datei und Vorgänger unter der Grenze', async () => {
    const { directory, log } = await freshLog(process.cwd(), 4096);
    for (let index = 0; index < 400; index += 1) {
      log.record('background.trash-sweep', new Error('x'));
      if (index % 20 === 19) await log.flush();
    }
    await log.flush();
    const files = (await readdir(directory)).sort();
    expect(files).toEqual(['kryptris-fehler.1.jsonl', 'kryptris-fehler.jsonl']);
    for (const file of files)
      expect((await stat(path.join(directory, file))).size).toBeLessThanOrEqual(4096);
  });

  it('begrenzt die Zeilen pro Minute und zählt verworfene', async () => {
    const { directory, log } = await freshLog();
    for (let index = 0; index < 100; index += 1) log.record('main.rejection', new Error('x'));
    await log.flush();
    const lines = (await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8')).trim().split('\n');
    expect(lines.length).toBeLessThanOrEqual(30);
  });

  it('wirft nie, auch wenn der Ordner nicht anlegbar ist', async () => {
    const { directory } = await freshLog();
    const blocker = path.join(directory, 'datei');
    await writeFile(blocker, 'x');
    const log = new ErrorLog({
      directory: path.join(blocker, 'logs'),
      appRoot: process.cwd(),
      version: '1',
    });
    expect(() => log.record('main.uncaught', new Error('x'))).not.toThrow();
    expect(() => log.recordSync('startup.failed', new Error('x'))).not.toThrow();
    await expect(log.flush()).resolves.toBeUndefined();
  });
});

describe('OD5 Fehlerprotokoll: Ursachenkette, Sofortzeile, Öffnen', () => {
  it('nimmt Frames nur für den ersten und den letzten Eintrag der Kette auf', () => {
    const appRoot = path.resolve(__dirname, '..', '..');
    const innermost = new Error('innen');
    const middle = new Error('mitte', { cause: innermost });
    const outer = new Error('außen', { cause: middle });
    const chain = sanitizeError(outer, appRoot);
    expect(chain).toHaveLength(3);
    expect(chain[0]?.frames.length).toBeGreaterThan(0);
    expect(chain[1]?.frames).toEqual([]);
    expect(chain[2]?.frames.length).toBeGreaterThan(0);
  });

  it('begrenzt die Kette auf vier Einträge und schreibt dann die Frames des vierten', () => {
    const appRoot = path.resolve(__dirname, '..', '..');
    let error = new Error('0');
    for (let index = 1; index < 6; index += 1) error = new Error(String(index), { cause: error });
    const chain = sanitizeError(error, appRoot);
    expect(chain).toHaveLength(4);
    expect(chain[3]?.frames.length).toBeGreaterThan(0);
  });

  it('zählt verworfene Zeilen in die nächste geschriebene Zeile', async () => {
    let now = Date.parse('2026-01-01T00:00:00Z');
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-log-'));
    dirs.push(directory);
    const log = new ErrorLog({
      directory,
      appRoot: process.cwd(),
      version: '1',
      now: () => new Date(now),
    });
    for (let index = 0; index < 35; index += 1) log.record('main.rejection');
    await log.flush();
    now += 60_000;
    log.record('main.uncaught');
    await log.flush();
    const lines = (await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { area: string; dropped?: number; t: string });
    expect(lines).toHaveLength(31);
    expect(lines.at(-1)).toMatchObject({
      area: 'main.uncaught',
      dropped: 5,
      t: '2026-01-01T00:01:00.000Z',
    });
    expect(lines.slice(0, 30).every((line) => line.dropped === undefined)).toBe(true);
  });

  it('schreibt beim sofortigen Ende synchron, mit Größengrenze und nur für den Besitzer lesbar', async () => {
    const { directory, log } = await freshLog(process.cwd(), 1024);
    for (let index = 0; index < 40; index += 1) log.recordSync('startup.failed', new Error('x'));
    const files = (await readdir(directory)).sort();
    expect(files).toEqual([ERROR_LOG_PREVIOUS_FILE, ERROR_LOG_FILE]);
    for (const file of files) {
      const info = await stat(path.join(directory, file));
      expect(info.size).toBeLessThanOrEqual(1024);
      if (process.platform !== 'win32') expect(info.mode & 0o777).toBe(0o600);
    }
  });

  it('öffnet den Ordner auch ohne Einträge und meldet, ob das Protokoll leer ist', async () => {
    const { directory, log } = await freshLog();
    const shown: string[] = [];
    await expect(log.reveal((file) => shown.push(file))).resolves.toEqual({ empty: true });
    expect(shown).toEqual([path.join(directory, ERROR_LOG_FILE)]);
    log.record('renderer.gone', undefined, { reason: 'crashed', exitCode: 5 });
    await expect(log.reveal((file) => shown.push(file))).resolves.toEqual({ empty: false });
    const [line] = (await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8'))
      .trim()
      .split('\n');
    expect(JSON.parse(line ?? '')).toMatchObject({
      area: 'renderer.gone',
      reason: 'crashed',
      exitCode: 5,
    });
  });

  it('öffnet bei schnell wiederholtem Aufruf kein weiteres Fenster', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-log-'));
    dirs.push(directory);
    let now = Date.parse('2026-07-14T10:00:00.000Z');
    const log = new ErrorLog({
      directory,
      appRoot: process.cwd(),
      version: '0.9.0',
      now: () => new Date(now),
    });
    const shown: string[] = [];
    const show = (file: string) => shown.push(file);
    await expect(log.reveal(show)).resolves.toEqual({ empty: true });
    now += 500;
    await expect(log.reveal(show)).resolves.toEqual({ empty: true });
    expect(shown).toHaveLength(1);
    now += 1500;
    await log.reveal(show);
    expect(shown).toHaveLength(2);
  });

  it('nimmt einen Grund nur als Token auf', async () => {
    const { directory, log } = await freshLog();
    log.record('storage.damaged', undefined, { reason: 'C:\\Users\\Max Mustermann' });
    await log.flush();
    const text = await readFile(path.join(directory, ERROR_LOG_FILE), 'utf8');
    expect(JSON.parse(text)).not.toHaveProperty('reason');
    assertContentFree(text);
  });
});
