import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { AtomicFileWriter } from '../../src/main/storage/atomic-file';
import {
  withExclusiveFileAccess,
  withSharedFileAccess,
} from '../../src/main/storage/file-replace-lock';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

async function ticks(count = 5): Promise<void> {
  for (let index = 0; index < count; index += 1) await Promise.resolve();
}

describe('Sperre für das Ersetzen einer Datei', () => {
  it('lässt Leser gleichzeitig zu und das Ersetzen erst nach ihnen', async () => {
    const file = path.join(os.tmpdir(), 'sperre-a', 'profile.json');
    const order: string[] = [];
    const firstReader = gate();
    const reading = [
      withSharedFileAccess(file, async () => {
        order.push('leser-1');
        await firstReader.opened;
        order.push('leser-1-fertig');
      }),
      withSharedFileAccess(file, () => {
        order.push('leser-2');
        return Promise.resolve();
      }),
    ];
    await ticks();
    const replacing = withExclusiveFileAccess(file, () => {
      order.push('ersetzen');
      return Promise.resolve();
    });
    // A reader that arrives after the waiting replace queues behind it instead of starving it.
    const late = withSharedFileAccess(file, () => {
      order.push('leser-3');
      return Promise.resolve();
    });
    await ticks();
    expect(order).toEqual(['leser-1', 'leser-2']);

    firstReader.open();
    await Promise.all([...reading, replacing, late]);

    expect(order).toEqual(['leser-1', 'leser-2', 'leser-1-fertig', 'ersetzen', 'leser-3']);
  });

  it('gibt die Sperre auch nach einem Fehler frei und trennt verschiedene Dateien', async () => {
    const file = path.join(os.tmpdir(), 'sperre-b', 'profile.json');
    await expect(
      withExclusiveFileAccess(file, () => Promise.reject(new Error('synthetischer Fehler'))),
    ).rejects.toThrow('synthetischer Fehler');

    const other = gate();
    const holding = withExclusiveFileAccess(`${file}.anderer`, async () => other.opened);
    await expect(withSharedFileAccess(file, () => Promise.resolve('gelesen'))).resolves.toBe(
      'gelesen',
    );
    other.open();
    await holding;
  });

  it('nimmt beim Lesen einen unterbrochenen Stand zurück und liest ihn', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'vaulta-read-committed-'));
    roots.push(root);
    const target = path.join(root, 'audit.vaulta');
    await writeFile(target, 'letzter bestätigter Stand');
    await rename(target, `${target}.previous`);

    const writer = new AtomicFileWriter();
    await expect(writer.readCommitted(target, async () => readFile(target, 'utf8'))).resolves.toBe(
      'letzter bestätigter Stand',
    );
    await expect(
      writer.readCommitted(path.join(root, 'fehlt'), async () =>
        readFile(path.join(root, 'fehlt')),
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
