// Licence gate over the shipped set (scripts/shipped-packages.mjs): every package whose code ends
// up in Kryptris (packed into app.asar or bundled by vite) must carry a licence from the allowlist,
// which holds only licences compatible with Kryptris' own GPL-3.0-or-later.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { shippedPackages } from './shipped-packages.mjs';

const PROJECT_LICENSE = 'GPL-3.0-or-later';
const allowedLicenses = new Set(['0BSD', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'MIT']);

const root = process.cwd();
const project = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (project.license !== PROJECT_LICENSE) {
  throw new Error(`package.json muss die Lizenz ${PROJECT_LICENSE} tragen.`);
}

const shipped = await shippedPackages(root);
const rejected = [];
const found = new Set();
for (const [key, pkg] of shipped) {
  // A licence object, a legacy "licenses" array or an SPDX expression fails closed for review.
  const license = pkg.manifest.license;
  if (typeof license === 'string' && allowedLicenses.has(license)) found.add(license);
  else rejected.push(`${key} (${JSON.stringify(license ?? null)})`);
}
if (rejected.length > 0) {
  throw new Error(
    `Nicht freigegebene Lizenz(en) in ausgelieferten Paketen: ${rejected.join(', ')}`,
  );
}

process.stdout.write(
  `Lizenz-Allowlist bestanden: ${shipped.size} ausgelieferte Pakete unter ${[...found].sort().join(', ')}.\n`,
);
