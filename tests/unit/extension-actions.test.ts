import { afterEach, describe, expect, it, vi } from 'vitest';

import { ActionError, type Failure, inspectTab } from '../../extension/src/actions';
import type { PageProbe } from '../../extension/src/page';

/**
 * inspectTab (ADR 0012) with a stubbed `chrome`: the tab's whole address is checked before its
 * origin is taken, and the top frame must be an https document of exactly that origin.
 */
const PAGE: PageProbe = {
  origin: 'https://kryptris.test',
  protocol: 'https:',
  opaque: false,
  fillable: true,
};

function stubPage(page: PageProbe): ReturnType<typeof vi.fn> {
  const executeScript = vi.fn(() => Promise.resolve([{ frameId: 0, result: page }]));
  vi.stubGlobal('chrome', { scripting: { executeScript } });
  return executeScript;
}

async function failureFor(url: string): Promise<Failure> {
  try {
    await inspectTab({ id: 7, url });
  } catch (error) {
    if (error instanceof ActionError) return error.failure;
    throw error;
  }
  throw new Error(`${url} wurde angenommen`);
}

describe('inspectTab der Erweiterung', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('nimmt eine https-Seite mit derselben Origin im obersten Frame an', async () => {
    stubPage(PAGE);
    await expect(
      inspectTab({ id: 7, url: 'https://KRYPTRIS.test:443/login?x=1' }),
    ).resolves.toEqual({
      tabId: 7,
      origin: 'https://kryptris.test',
      host: 'kryptris.test',
      pageOrigin: 'https://kryptris.test',
      fillable: true,
    });
  });

  it('lehnt blob:, Benutzerinformation und andere Schemata ab, bevor es die Seite ansieht', async () => {
    const executeScript = stubPage(PAGE);
    for (const url of [
      'blob:https://kryptris.test/0f1e2d3c-aaaa-bbbb-cccc-000000000000',
      'https://u:p@kryptris.test/',
      'https://u@kryptris.test/',
      'https://:p@kryptris.test/',
      'filesystem:https://kryptris.test/temporary/login.html',
      'data:text/html,<input type=password>',
      'about:blank',
      'chrome://settings/',
      'kein URL',
    ]) {
      expect(await failureFor(url), url).toBe('unsupported');
    }
    expect(await failureFor('http://kryptris.test/login')).toBe('not-https');
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('lehnt ein Dokument ab, das nicht selbst https ist, auch bei gleicher Origin', async () => {
    stubPage({ ...PAGE, protocol: 'blob:' });
    expect(await failureFor('https://kryptris.test/login')).toBe('unsupported');
  });

  it('lehnt eine opake oder andere Origin im obersten Frame ab', async () => {
    stubPage({ ...PAGE, opaque: true });
    expect(await failureFor('https://kryptris.test/login')).toBe('sandboxed');
    stubPage({ ...PAGE, origin: 'https://evil.kryptris.test' });
    expect(await failureFor('https://kryptris.test/login')).toBe('origin-changed');
  });
});
