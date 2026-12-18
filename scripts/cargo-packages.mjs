// The crates linked into the native module (ADR-0010): `cargo metadata --locked
// --filter-platform <triple>` over native/, walked from the workspace members along normal
// dependency edges only. Build dependencies, dev dependencies and proc macros (with everything
// they pull in) run on the build machine and are not linked; the workspace's own crates are
// Kryptris itself. The Rust standard library comes from native/rust-std-licenses.json instead.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export const NATIVE_TARGETS = ['x86_64-pc-windows-msvc', 'aarch64-pc-windows-msvc'];

export function cargoMetadata(nativeDir, triple) {
  const result = spawnSync(
    'cargo',
    ['metadata', '--locked', '--format-version', '1', '--filter-platform', triple],
    {
      cwd: nativeDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: false,
      windowsHide: true,
    },
  );
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `cargo metadata für ${triple} wurde mit Status ${result.status ?? 'unbekannt'} beendet:\n${result.stderr}`,
    );
  }
  return JSON.parse(result.stdout);
}

/** The linked packages of one metadata document: name, version, licence, folder, repository. */
export function linkedPackages(metadata) {
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const members = new Set(metadata.workspace_members);
  const isProcMacro = (pkg) => pkg.targets.some((target) => target.kind.includes('proc-macro'));
  const seen = new Set();
  const queue = [...members];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const node = nodes.get(id);
    if (node === undefined) throw new Error(`cargo metadata: ${id} fehlt im Abhängigkeitsgraphen.`);
    for (const dep of node.deps) {
      if (!dep.dep_kinds.some((kind) => kind.kind === null)) continue;
      const pkg = packages.get(dep.pkg);
      if (pkg === undefined) throw new Error(`cargo metadata: ${dep.pkg} fehlt in der Paketliste.`);
      if (!isProcMacro(pkg)) queue.push(dep.pkg);
    }
  }
  return [...seen]
    .filter((id) => !members.has(id))
    .map((id) => {
      const pkg = packages.get(id);
      if (pkg.source !== 'registry+https://github.com/rust-lang/crates.io-index') {
        throw new Error(`${pkg.name}@${pkg.version} stammt nicht von crates.io (${pkg.source}).`);
      }
      return {
        name: pkg.name,
        version: pkg.version,
        license: pkg.license,
        dir: path.dirname(pkg.manifest_path),
        repository: pkg.repository ?? undefined,
      };
    });
}

/** The linked crates of every native target, keyed by name@version, with their targets. */
export function cargoPackages(nativeDir, triples = NATIVE_TARGETS) {
  const all = new Map();
  for (const triple of triples) {
    for (const pkg of linkedPackages(cargoMetadata(nativeDir, triple))) {
      const key = `${pkg.name}@${pkg.version}`;
      const entry = all.get(key) ?? { ...pkg, targets: [] };
      entry.targets.push(triple);
      all.set(key, entry);
    }
  }
  return all;
}
