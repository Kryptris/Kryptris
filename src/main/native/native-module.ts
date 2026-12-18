import path from 'node:path';

/**
 * The native module of Kryptris (ADR-0010), shared by the lazy loaders of Windows Hello
 * (windows-hello.ts) and the browser bridge pipe (browser-pipe.ts). It is loaded at most once per
 * process, so both use the same exports. This file is the only one in src/ that names it.
 */

/** Where electron-builder puts the module: resources/native/ next to app.asar. */
export const NATIVE_MODULE_FILE = 'kryptris_native.node';

export type NativeDlopen = (module: { exports: unknown }, filename: string) => void;

let loaded: unknown;

/**
 * The exports of the module in `resourcesPath`/native/. Throws what process.dlopen throws. A
 * test passes its own `dlopen`; then nothing is cached.
 */
export function loadNativeModule(resourcesPath: string, dlopen?: NativeDlopen): unknown {
  if (dlopen === undefined && loaded !== undefined) return loaded;
  const module = { exports: {} as unknown };
  const open = dlopen ?? ((target, file) => process.dlopen(target, file));
  open(module, path.join(resourcesPath, 'native', NATIVE_MODULE_FILE));
  if (dlopen === undefined) loaded = module.exports;
  return module.exports;
}
