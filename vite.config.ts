import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // Chromium supports modulepreload natively; the polyfill would only ship dead code.
    modulePreload: { polyfill: false },
    sourcemap: process.env.VAULTA_E2E_MODE === 'workspace',
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
