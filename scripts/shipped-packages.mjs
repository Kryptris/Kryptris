// The packages whose code ships in Kryptris: (1) the production closure of package.json
// "dependencies" (`pnpm licenses list --prod`), which electron-builder packs into app.asar, and
// (2) every package vite bundles into dist/renderer or dist/main/preload, taken from the module
// graph of an in-memory build (nothing is written). Electron itself is added by the callers.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Modules the bundler inserts itself, and the package their code comes from. */
const VIRTUAL_MODULES = new Map([
  ['\0rolldown/runtime.js', { name: 'rolldown', from: 'vite' }],
  ['\0vite/modulepreload-polyfill.js', { name: 'vite', from: null }],
]);

export function packageInfo(dir) {
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  return { name: manifest.name, version: manifest.version, dir: realpathSync(dir), manifest };
}

/** The package folder as Node finds it (node_modules upwards), ignoring "exports". */
export function resolvePackageDir(name, fromDir) {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return realpathSync(candidate);
    if (path.dirname(dir) === dir) throw new Error(`Paket ${name} nicht gefunden (ab ${fromDir}).`);
  }
}

/** Runs the repository's own pnpm with the current Node, as check-licenses.mjs does. */
export function runPnpm(root, args, { allowedStatus = [0] } = {}) {
  const pnpmDir = resolvePackageDir('pnpm', root);
  const pnpmManifest = JSON.parse(readFileSync(path.join(pnpmDir, 'package.json'), 'utf8'));
  const pnpmCli = path.join(pnpmDir, pnpmManifest.bin.pnpm);
  const result = spawnSync(process.execPath, [pnpmCli, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  if (result.error !== undefined) throw result.error;
  if (!allowedStatus.includes(result.status)) {
    throw new Error(
      `pnpm ${args.join(' ')} wurde mit Status ${result.status ?? 'unbekannt'} beendet:\n${result.stderr}`,
    );
  }
  return result.stdout;
}

export function productionPackages(root) {
  const report = JSON.parse(runPnpm(root, ['licenses', 'list', '--prod', '--json']));
  const packages = [];
  for (const list of Object.values(report))
    for (const entry of list) for (const dir of entry.paths) packages.push(packageInfo(dir));
  return packages;
}

/** The package folder of a module id, or null for a module outside node_modules. */
export function packageDirOf(moduleId) {
  const id = moduleId.replaceAll('\\', '/');
  const at = id.lastIndexOf('/node_modules/');
  if (at === -1) return null;
  const rest = id.slice(at + '/node_modules/'.length).split('/');
  const nameParts = rest[0].startsWith('@') ? 2 : 1;
  return id.slice(0, at + '/node_modules/'.length) + rest.slice(0, nameParts).join('/');
}

/**
 * The packages whose code a rollup/rolldown bundle (generateBundle) contains: modules under
 * node_modules and the modules the bundler inserts itself (VIRTUAL_MODULES).
 */
export function packagesOfBundle(bundle, root) {
  const found = [];
  for (const chunk of Object.values(bundle)) {
    if (chunk.type !== 'chunk') continue;
    for (const [id, info] of Object.entries(chunk.modules)) {
      if (info.renderedLength === 0) continue;
      if (id.startsWith('\0')) {
        const origin = VIRTUAL_MODULES.get(id.split('?')[0]);
        if (origin === undefined) {
          throw new Error(`Unbekanntes virtuelles Modul im Bundle: ${JSON.stringify(id)}`);
        }
        const base = origin.from === null ? root : resolvePackageDir(origin.from, root);
        found.push(packageInfo(resolvePackageDir(origin.name, base)));
        continue;
      }
      const dir = packageDirOf(id);
      if (dir !== null) found.push(packageInfo(dir));
    }
  }
  return found;
}

export async function bundledPackages(root) {
  const viteDir = resolvePackageDir('vite', root);
  const viteEntry = JSON.parse(readFileSync(path.join(viteDir, 'package.json'), 'utf8')).exports[
    '.'
  ];
  const entryFile =
    typeof viteEntry === 'string' ? viteEntry : (viteEntry.import ?? viteEntry.default);
  const vite = await import(pathToFileURL(path.join(viteDir, entryFile)).href);
  const found = [];
  const record = {
    name: 'kryptris-record-bundled-packages',
    generateBundle(_options, bundle) {
      found.push(...packagesOfBundle(bundle, root));
    },
  };
  const cwd = process.cwd();
  // The release build runs without NODE_ENV; a value such as "test" (vitest) or "development"
  // makes vite bundle development builds with other dependencies (debug, ms, ...).
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.chdir(root);
  try {
    for (const configFile of ['vite.config.ts', 'vite.preload.config.ts']) {
      await vite.build({
        configFile: path.join(root, configFile),
        logLevel: 'error',
        plugins: [record],
        build: { write: false, sourcemap: false },
      });
    }
  } finally {
    process.chdir(cwd);
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  }
  return found;
}

/** The shipped set without duplicates, keyed by name@version. */
export async function shippedPackages(root) {
  const shipped = new Map();
  for (const pkg of [...productionPackages(root), ...(await bundledPackages(root))]) {
    shipped.set(`${pkg.name}@${pkg.version}`, pkg);
  }
  return shipped;
}
