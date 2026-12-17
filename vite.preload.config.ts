import { resolve } from 'node:path';

import { defineConfig } from 'vite';

/** pnpm build:e2e-flags writes its own tree; dist/ only ever holds release or experimental. */
const outRoot = process.env.KRYPTRIS_BUILD_VARIANT === 'e2e-flags' ? 'dist-e2e-flags' : 'dist';

export default defineConfig({
  build: {
    target: 'node24',
    outDir: `${outRoot}/main/preload`,
    emptyOutDir: true,
    copyPublicDir: false,
    sourcemap: false,
    minify: false,
    lib: {
      entry: resolve(process.cwd(), 'src/preload/index.ts'),
      formats: ['cjs'],
      fileName: () => 'index.js',
    },
    rollupOptions: {
      external: ['electron'],
    },
  },
});
