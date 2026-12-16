import path from 'node:path';

import { build, type Plugin, type Rolldown } from 'vite';
import { describe, expect, it } from 'vitest';

describe('Renderer-Bundle', () => {
  it('enthält keinen Modulepreload-Polyfill, den Chromium nicht braucht', async () => {
    const modules: string[] = [];
    const record: Plugin = {
      name: 'record-modules',
      generateBundle(_options, bundle: Rolldown.OutputBundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === 'chunk') modules.push(...Object.keys(chunk.modules));
        }
      },
    };
    await build({
      configFile: path.resolve('vite.config.ts'),
      logLevel: 'error',
      plugins: [record],
      build: { write: false, sourcemap: false },
    });

    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter((id) => id.includes('modulepreload-polyfill'))).toEqual([]);
  }, 120_000);
});
