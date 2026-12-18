// Licence gate over the shipped set (scripts/shipped-packages.mjs): every package whose code ends
// up in Kryptris (packed into app.asar or bundled by vite) must carry a licence from the allowlist,
// which holds only licences compatible with Kryptris' own GPL-3.0-or-later. An SPDX "OR" (or the
// legacy "/") passes when one alternative is allowed; AND and WITH fail closed unless a package
// has a reviewed exception (scripts/license-expression.mjs).
//
// The Rust standard library supplement (native/rust-std-licenses.json, ADR-0010) is checked on
// every run: it must belong to the toolchain that native/rust-toolchain.toml pins, and each of its
// crates must pass the same allowlist. --include-native adds the crates linked into the native
// module (cargo metadata over native/; needs cargo and the crates).
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { cargoPackages } from './cargo-packages.mjs';
import { packageLicense } from './license-expression.mjs';
import { toolchainPin } from './rust-std-notices.mjs';
import { shippedPackages } from './shipped-packages.mjs';

const PROJECT_LICENSE = 'GPL-3.0-or-later';
const allowedLicenses = new Set(['0BSD', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'MIT']);

const root = process.cwd();
const includeNative = process.argv.slice(2).includes('--include-native');
const project = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (project.license !== PROJECT_LICENSE) {
  throw new Error(`package.json muss die Lizenz ${PROJECT_LICENSE} tragen.`);
}

const rejected = [];
const found = new Set();
const check = (key, name, license) => {
  const result = packageLicense(name, license, allowedLicenses);
  if (result === null) rejected.push(`${key} (${JSON.stringify(license ?? null)})`);
  else found.add(result.license);
};

// The std supplement first: it needs neither pnpm nor cargo.
const nativeDir = path.join(root, 'native');
const pin = toolchainPin(nativeDir);
const std = JSON.parse(readFileSync(path.join(nativeDir, 'rust-std-licenses.json'), 'utf8'));
if (std.toolchain !== pin.channel || std.targets.join() !== pin.targets.join()) {
  throw new Error(
    `native/rust-toolchain.toml pinnt Rust ${pin.channel} (${pin.targets.join(', ')}), ` +
      `native/rust-std-licenses.json gehört zu Rust ${std.toolchain} (${std.targets.join(', ')}). ` +
      'Neu erzeugen mit: node scripts/rust-std-notices.mjs',
  );
}
for (const pkg of std.packages) {
  const key = `${pkg.name}@${pkg.version} (Rust-Standardbibliothek)`;
  if (pkg.texts.length === 0 || pkg.texts.some(({ id }) => std.texts[id] === undefined)) {
    rejected.push(`${key} (Lizenztext fehlt)`);
  }
  check(key, pkg.name, pkg.license);
}
const fail = () => {
  if (rejected.length > 0) {
    throw new Error(
      `Nicht freigegebene Lizenz(en) in ausgelieferten Paketen: ${rejected.join(', ')}`,
    );
  }
};
fail();

const shipped = await shippedPackages(root);
for (const [key, pkg] of shipped) {
  // A licence object or a legacy "licenses" array fails closed for review.
  check(key, pkg.name, pkg.manifest.license);
}

const crates = includeNative ? cargoPackages(nativeDir) : new Map();
for (const [key, pkg] of crates) check(`${key} (Rust-Crate)`, pkg.name, pkg.license);

fail();

process.stdout.write(
  `Lizenz-Allowlist bestanden: ${shipped.size} ausgelieferte Pakete, ` +
    `${std.packages.length} Crates der Rust-Standardbibliothek ${std.toolchain}` +
    `${includeNative ? `, ${crates.size} Rust-Crates` : ''} unter ${[...found].sort().join(', ')}.\n`,
);
